import type express from 'express';
import type { Db } from '../db.ts';
import type { UserDTO, VisibilityMode } from '../types.ts';
import { sendTelegramNotification } from './telegramBot.ts';

export const REACTION_KEYS = [
  'heart',
  'thumbs_up',
  'thumbs_down',
  'fire',
  'laugh',
  'mind_blown',
  'broken_heart',
  'smiling_hearts',
  'clap',
  'grin',
  'thinking',
  'scream',
  'cursing',
  'cry',
  'party',
  'star_struck',
  'vomit',
  'poop',
  'pray',
  'ok_hand',
  'dove',
  'clown',
  'yawn',
  'woozy',
  'heart_eyes',
  'whale',
  'heart_on_fire',
  'new_moon_face',
  'hotdog',
  'hundred',
  'rofl',
  'zap',
  'banana',
  'trophy',
  'raised_eyebrow',
  'neutral',
  'strawberry',
  'champagne',
  'kiss',
  'middle_finger',
  'smiling_imp',
  'sleeping',
  'sob',
  'nerd',
  'ghost',
  'technologist',
  'eyes',
  'jack_o_lantern',
  'see_no_evil',
  'innocent',
  'fearful',
  'handshake',
  'writing_hand',
  'hugging',
  'saluting',
  'santa',
  'christmas_tree',
  'snowman',
  'nail_care',
  'zany',
  'moai',
  'cool',
  'cupid',
  'hear_no_evil',
  'unicorn',
  'kissing_heart',
  'pill',
  'speak_no_evil',
  'sunglasses',
  'alien_monster',
  'man_shrugging',
  'shrug',
  'woman_shrugging',
  'rage',
] as const;

export type ReactionKey = (typeof REACTION_KEYS)[number];

export const VALID_REACTION_SET = new Set<string>(REACTION_KEYS);

export type NotificationType =
  | 'new_follower'
  | 'became_friends'
  | 'rating_comment'
  | 'comment_reply'
  | 'rating_reaction'
  | 'comment_reaction'
  | 'new_message'
  | 'message_reaction';

export interface ReactionSummaryDTO {
  emoji: ReactionKey;
  count: number;
  reacted: boolean;
}

export interface Relationship {
  iFollow: boolean;
  followsMe: boolean;
  isFriend: boolean;
}

export type AllowlistScope = 'ratings' | 'notes' | 'connections';

const sseClients = new Map<number, Set<express.Response>>();

export function registerSseClient(userId: number, res: express.Response): void {
  let set = sseClients.get(userId);
  if (!set) {
    set = new Set();
    sseClients.set(userId, set);
  }
  set.add(res);
}

export function unregisterSseClient(userId: number, res: express.Response): void {
  const current = sseClients.get(userId);
  if (current) {
    current.delete(res);
    if (current.size === 0) {
      sseClients.delete(userId);
    }
  }
}

export function pushSseEvent(userId: number, eventName: string, data: unknown): void {
  const clients = sseClients.get(userId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const client of clients) {
    try {
      client.write(payload);
    } catch {
      // Closed client cleans up on 'close'
    }
  }
}

export function parseVisibility(raw: unknown, fallback: VisibilityMode): VisibilityMode {
  return raw === 'everyone' || raw === 'friends' || raw === 'selected' || raw === 'nobody'
    ? raw
    : fallback;
}

export async function getRelationship(
  db: Db,
  viewerId: number,
  targetId: number
): Promise<Relationship> {
  if (viewerId === targetId) {
    return { iFollow: false, followsMe: false, isFriend: false };
  }
  const rows = await db.all<{ follower_id: number; following_id: number }>(
    `SELECT follower_id, following_id FROM user_follows
     WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`,
    [viewerId, targetId, targetId, viewerId]
  );
  const iFollow = rows.some(
    (r) => Number(r.follower_id) === viewerId && Number(r.following_id) === targetId
  );
  const followsMe = rows.some(
    (r) => Number(r.follower_id) === targetId && Number(r.following_id) === viewerId
  );
  return { iFollow, followsMe, isFriend: iFollow && followsMe };
}

export async function isBlockedEitherWay(
  db: Db,
  userA: number | null,
  userB: number | null
): Promise<boolean> {
  if (!userA || !userB || userA === userB) return false;
  const row = await db.get<{ 1: number }>(
    `SELECT 1 FROM user_blocks
     WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)
     LIMIT 1`,
    [userA, userB, userB, userA]
  );
  return Boolean(row);
}

export async function evaluateScopeAccess(
  db: Db,
  ownerId: number,
  viewerId: number | null,
  mode: VisibilityMode,
  scope: AllowlistScope,
  isFriend: boolean
): Promise<boolean> {
  if (viewerId !== null && ownerId === viewerId) return true;
  if (mode === 'everyone') return true;
  if (viewerId === null) return false;
  if (mode === 'nobody') return false;
  if (!isFriend) return false;
  if (mode === 'friends') return true;
  const hit = await db.get<{ viewer_id: number }>(
    `SELECT viewer_id FROM user_privacy_allowlist
     WHERE owner_id = ? AND viewer_id = ? AND scope = ?`,
    [ownerId, viewerId, scope]
  );
  return Boolean(hit);
}

export async function canViewerSeeOwnerRatings(
  db: Db,
  ownerId: number,
  viewerId: number | null
): Promise<boolean> {
  if (viewerId !== null && ownerId === viewerId) return true;
  if (viewerId !== null && (await isBlockedEitherWay(db, ownerId, viewerId))) return false;
  const ownerRow = await db.get<{ ratings_visibility: string }>(
    `SELECT ratings_visibility FROM users WHERE id = ?`,
    [ownerId]
  );
  if (!ownerRow) return false;
  const mode = parseVisibility(ownerRow.ratings_visibility, 'everyone');
  if (viewerId === null) return mode === 'everyone';
  const rel = await getRelationship(db, viewerId, ownerId);
  return evaluateScopeAccess(db, ownerId, viewerId, mode, 'ratings', rel.isFriend);
}

export function buildReactionSummaries(
  rows: { emoji: string; user_id: number }[],
  viewerId: number | null
): ReactionSummaryDTO[] {
  const counts = new Map<ReactionKey, number>();
  let myEmoji: ReactionKey | null = null;
  for (const r of rows) {
    if (!VALID_REACTION_SET.has(r.emoji)) continue;
    const key = r.emoji as ReactionKey;
    counts.set(key, (counts.get(key) || 0) + 1);
    if (viewerId !== null && Number(r.user_id) === viewerId) {
      myEmoji = key;
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([emoji, count]) => ({
      emoji,
      count,
      reacted: myEmoji === emoji,
    }));
}

export async function createAndPushNotification(
  db: Db,
  params: {
    recipientId: number;
    actor: UserDTO;
    type: NotificationType;
    metadata?: Record<string, unknown> | null;
    relationship?: Relationship;
  }
): Promise<void> {
  const { recipientId, actor, type, metadata, relationship } = params;
  if (recipientId === actor.id) return;

  const nowIso = new Date().toISOString();
  if (type === 'new_follower' || type === 'became_friends') {
    await db.run(
      `DELETE FROM notifications
       WHERE recipient_id = ? AND actor_id = ? AND is_read = 0 AND type IN ('new_follower', 'became_friends')`,
      [recipientId, actor.id]
    );
  }

  const metaJson = metadata ? JSON.stringify(metadata) : null;
  const ins = await db.run(
    `INSERT INTO notifications (recipient_id, actor_id, type, metadata_json, is_read, created_at)
     VALUES (?, ?, ?, ?, 0, ?)`,
    [recipientId, actor.id, type, metaJson, nowIso]
  );

  const [unreadRow, rel] = await Promise.all([
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_id = ? AND is_read = 0`,
      [recipientId]
    ),
    relationship ? Promise.resolve(relationship) : getRelationship(db, recipientId, actor.id),
  ]);

  pushSseEvent(recipientId, 'notification', {
    unreadCount: Number(unreadRow?.cnt || 1),
    notification: {
      id: Number(ins.lastInsertRowid),
      type,
      metadata: metadata || null,
      isRead: false,
      createdAt: nowIso,
      actor: {
        id: actor.id,
        slug: actor.slug,
        displayName: actor.displayName,
        avatarUrl: actor.avatarUrl,
        bio: actor.bio,
        iFollow: rel.iFollow,
        followsMe: rel.followsMe,
        isFriend: rel.isFriend,
        createdAt: actor.createdAt,
      },
    },
  });

  if (type === 'new_message') {
    void sendTelegramNotification(db, recipientId, 'dm', {
      kind: 'dm',
      actorName: actor.displayName,
      preview: typeof metadata?.preview === 'string' ? metadata.preview : '',
    });
  } else if (type === 'message_reaction') {
    void sendTelegramNotification(db, recipientId, 'dm', {
      kind: 'dm',
      actorName: actor.displayName,
      reactionEmoji: typeof metadata?.emoji === 'string' ? metadata.emoji : undefined,
      preview: typeof metadata?.preview === 'string' ? metadata.preview : '',
    });
  } else if (type === 'new_follower' || type === 'became_friends') {
    void sendTelegramNotification(db, recipientId, 'social', {
      kind: 'social',
      actorName: actor.displayName,
      actorSlug: actor.slug,
      event: type,
    });
  } else if (
    type === 'rating_comment' ||
    type === 'comment_reply' ||
    type === 'rating_reaction' ||
    type === 'comment_reaction'
  ) {
    void sendTelegramNotification(db, recipientId, 'comments', {
      kind: 'comments',
      actorName: actor.displayName,
      ownerSlug:
        typeof metadata?.ownerSlug === 'string' && metadata.ownerSlug
          ? metadata.ownerSlug
          : String(metadata?.ownerId || recipientId),
      event: type,
      preview: typeof metadata?.preview === 'string' ? metadata.preview : undefined,
      emoji: typeof metadata?.emoji === 'string' ? metadata.emoji : undefined,
    });
  }
}
