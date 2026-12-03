import express from 'express';
import type { Db } from '../db.ts';
import { requireAuth } from './auth.ts';
import { getUserBadgesPayload } from '../services/badges.ts';
import { createRateLimiter, decryptText, slugifyNickname } from '../services/security.ts';
import {
  buildReactionSummaries,
  canViewerSeeOwnerRatings,
  createAndPushNotification,
  evaluateScopeAccess,
  getRelationship,
  isBlockedEitherWay,
  parseVisibility,
  pushSseEvent,
  registerSseClient,
  unregisterSseClient,
  VALID_REACTION_SET,
  type AllowlistScope,
  type NotificationType,
  type ReactionKey,
} from '../services/socialHelpers.ts';
import type { VisibilityMode } from '../types.ts';

const VALID_VISIBILITIES = new Set<VisibilityMode>(['everyone', 'friends', 'selected', 'nobody']);

async function resolveTargetUser(db: Db, rawParam: unknown) {
  const rawStr = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  let decoded = '';
  try {
    decoded = decodeURIComponent(String(rawStr || ''));
  } catch {
    decoded = String(rawStr || '');
  }
  const clean = decoded.trim().replace(/^@/, '');
  if (!clean) return undefined;

  const cols = `id, slug, display_name, avatar_url, bio, ratings_visibility, notes_visibility, connections_visibility, created_at`;
  if (/^\d+$/.test(clean)) {
    const byId = await db.get<Record<string, unknown>>(`SELECT ${cols} FROM users WHERE id = ?`, [
      Number(clean),
    ]);
    if (byId) return byId;
  }
  return db.get<Record<string, unknown>>(
    `SELECT ${cols} FROM users WHERE lower(slug) = lower(?)`,
    [clean]
  );
}

function mapPublicUserCard(r: Record<string, unknown>) {
  const iFollow = Boolean(Number(r.i_follow || 0));
  const followsMe = Boolean(Number(r.follows_me || 0));
  return {
    id: Number(r.id),
    slug: r.slug ? String(r.slug) : slugifyNickname(String(r.display_name || '')),
    displayName: String(r.display_name),
    avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
    bio: r.bio ? String(r.bio) : '',
    iFollow,
    followsMe,
    isFriend: iFollow && followsMe,
    createdAt: String(r.created_at),
  };
}

async function loadUserNotifications(db: Db, userId: number) {
  const [unreadRow, rows] = await Promise.all([
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_id = ? AND is_read = 0`,
      [userId]
    ),
    db.all<Record<string, unknown>>(
      `SELECT
        n.id, n.type, n.metadata_json, n.is_read, n.created_at,
        u.id AS actor_id, u.slug, u.display_name, u.avatar_url, u.bio, u.created_at AS actor_created_at,
        EXISTS(SELECT 1 FROM user_follows f1 WHERE f1.follower_id = ? AND f1.following_id = u.id) AS i_follow,
        EXISTS(SELECT 1 FROM user_follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) AS follows_me
       FROM notifications n
       JOIN users u ON u.id = n.actor_id
       WHERE n.recipient_id = ?
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT 40`,
      [userId, userId, userId]
    ),
  ]);

  return {
    unreadCount: Number(unreadRow?.cnt || 0),
    notifications: rows.map((r) => {
      let metadata: Record<string, unknown> | null = null;
      if (r.metadata_json) {
        try {
          metadata = JSON.parse(String(r.metadata_json));
        } catch {
          metadata = null;
        }
      }
      return {
        id: Number(r.id),
        type: String(r.type) as NotificationType,
        metadata,
        isRead: Boolean(Number(r.is_read || 0)),
        createdAt: String(r.created_at),
        actor: mapPublicUserCard({
          id: r.actor_id,
          slug: r.slug,
          display_name: r.display_name,
          avatar_url: r.avatar_url,
          bio: r.bio,
          i_follow: r.i_follow,
          follows_me: r.follows_me,
          created_at: r.actor_created_at,
        }),
      };
    }),
  };
}

export function createSocialRouter(getDbFn: () => Promise<Db>) {
  const router = express.Router();

  router.get('/notifications', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const data = await loadUserNotifications(db, req.user!.id);
    res.json(data);
  });

  router.get('/notifications/stream', requireAuth, (req, res) => {
    const userId = req.user!.id;
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    req.socket?.setNoDelay?.(true);
    res.flushHeaders?.();

    registerSseClient(userId, res);

    try {
      res.write(`event: connected\ndata: {"ok":true}\n\n`);
    } catch {
      // ignore closed write
    }

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        // ignore closed write
      }
    }, 25_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unregisterSseClient(userId, res);
    });
  });

  router.post('/notifications/read', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const rawId = req.body?.id;
    const notifId = Number(rawId);

    if (rawId !== undefined && Number.isInteger(notifId) && notifId > 0) {
      await db.run(
        `UPDATE notifications SET is_read = 1 WHERE recipient_id = ? AND id = ?`,
        [userId, notifId]
      );
    } else {
      await db.run(
        `UPDATE notifications SET is_read = 1 WHERE recipient_id = ? AND is_read = 0`,
        [userId]
      );
    }

    const row = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_id = ? AND is_read = 0`,
      [userId]
    );
    const unreadCount = Number(row?.cnt || 0);
    pushSseEvent(userId, 'unread_sync', { unreadCount });
    res.json({ ok: true, unreadCount });
  });

  router.delete('/notifications/read', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const del = await db.run(
      `DELETE FROM notifications WHERE recipient_id = ? AND is_read = 1`,
      [userId]
    );
    res.json({ ok: true, deletedCount: del.changes });
  });

  router.get('/overview', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;

    const [relationRows, userRow, allowRows] = await Promise.all([
      db.all<Record<string, unknown>>(
        `SELECT
          u.id, u.slug, u.display_name, u.avatar_url, u.bio, u.created_at,
          EXISTS(SELECT 1 FROM user_follows f1 WHERE f1.follower_id = ? AND f1.following_id = u.id) AS i_follow,
          EXISTS(SELECT 1 FROM user_follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) AS follows_me
         FROM users u
         WHERE u.id != ?
           AND (
             EXISTS(SELECT 1 FROM user_follows f1 WHERE f1.follower_id = ? AND f1.following_id = u.id)
             OR EXISTS(SELECT 1 FROM user_follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?)
           )
         ORDER BY lower(u.display_name) ASC`,
        [userId, userId, userId, userId, userId]
      ),
      db.get<{
        ratings_visibility: string;
        notes_visibility: string;
        connections_visibility: string;
      }>(
        `SELECT ratings_visibility, notes_visibility, connections_visibility FROM users WHERE id = ?`,
        [userId]
      ),
      db.all<{ viewer_id: number; scope: AllowlistScope }>(
        `SELECT viewer_id, scope FROM user_privacy_allowlist WHERE owner_id = ?`,
        [userId]
      ),
    ]);

    const cards = relationRows.map(mapPublicUserCard);
    const friends = cards.filter((c) => c.isFriend);
    const followers = cards.filter((c) => c.followsMe);
    const following = cards.filter((c) => c.iFollow);

    const friendIdSet = new Set(friends.map((f) => f.id));

    res.json({
      friends,
      followers,
      following,
      privacy: {
        ratingsVisibility: parseVisibility(userRow?.ratings_visibility, 'everyone'),
        notesVisibility: parseVisibility(userRow?.notes_visibility, 'nobody'),
        connectionsVisibility: parseVisibility(userRow?.connections_visibility, 'everyone'),
        selectedRatingsFriendIds: allowRows
          .filter((a) => a.scope === 'ratings' && friendIdSet.has(Number(a.viewer_id)))
          .map((a) => Number(a.viewer_id)),
        selectedNotesFriendIds: allowRows
          .filter((a) => a.scope === 'notes' && friendIdSet.has(Number(a.viewer_id)))
          .map((a) => Number(a.viewer_id)),
        selectedConnectionsFriendIds: allowRows
          .filter((a) => a.scope === 'connections' && friendIdSet.has(Number(a.viewer_id)))
          .map((a) => Number(a.viewer_id)),
      },
    });
  });

  router.get('/search', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const rawQ = String(req.query.q || '').trim();
    const urlMatch = rawQ.match(/\/users\/([^/?#]+)/i);
    let cleanQ = rawQ;
    if (urlMatch) {
      try {
        cleanQ = decodeURIComponent(urlMatch[1]);
      } catch {
        cleanQ = urlMatch[1];
      }
    }
    cleanQ = cleanQ.trim().replace(/^@/, '');

    const hasAlnum = /[a-z0-9\u0400-\u04ff]/i.test(cleanQ);
    const translitSlug = hasAlnum ? slugifyNickname(cleanQ) : '';

    const rows = cleanQ
      ? await db.all<Record<string, unknown>>(
          `SELECT
            u.id, u.slug, u.display_name, u.avatar_url, u.bio, u.created_at,
            EXISTS(SELECT 1 FROM user_follows f1 WHERE f1.follower_id = ? AND f1.following_id = u.id) AS i_follow,
            EXISTS(SELECT 1 FROM user_follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) AS follows_me
           FROM users u
           WHERE u.id != ?
             AND (
               lower(u.display_name) LIKE ?
               OR lower(COALESCE(u.slug, '')) LIKE ?
               OR (? != '' AND lower(COALESCE(u.slug, '')) LIKE ?)
             )
           ORDER BY lower(u.display_name) ASC
           LIMIT 25`,
          [
            userId,
            userId,
            userId,
            `%${cleanQ.toLowerCase()}%`,
            `%${cleanQ.toLowerCase()}%`,
            translitSlug,
            `%${translitSlug}%`,
          ]
        )
      : await db.all<Record<string, unknown>>(
          `SELECT
            u.id, u.slug, u.display_name, u.avatar_url, u.bio, u.created_at,
            EXISTS(SELECT 1 FROM user_follows f1 WHERE f1.follower_id = ? AND f1.following_id = u.id) AS i_follow,
            EXISTS(SELECT 1 FROM user_follows f2 WHERE f2.follower_id = u.id AND f2.following_id = ?) AS follows_me
           FROM users u
           WHERE u.id != ?
           ORDER BY COALESCE(u.last_seen_at, u.created_at) DESC
           LIMIT 24`,
          [userId, userId, userId]
        );

    res.json({ users: rows.map(mapPublicUserCard) });
  });

  router.post('/follow/:idOrSlug', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const targetRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!targetRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const targetId = Number(targetRow.id);
    if (targetId === userId) {
      res.status(400).json({ error: 'Неможливо підписатися на себе.' });
      return;
    }
    if (await isBlockedEitherWay(db, userId, targetId)) {
      res.status(403).json({ error: 'Підписка недоступна через блокування.' });
      return;
    }

    const nowIso = new Date().toISOString();
    const ins = await db.run(
      `INSERT OR IGNORE INTO user_follows (follower_id, following_id, created_at) VALUES (?, ?, ?)`,
      [userId, targetId, nowIso]
    );

    const relationship = await getRelationship(db, userId, targetId);

    if (ins.changes > 0) {
      const notifType: NotificationType = relationship.isFriend ? 'became_friends' : 'new_follower';
      await createAndPushNotification(db, {
        recipientId: targetId,
        actor: req.user!,
        type: notifType,
        relationship: {
          iFollow: relationship.followsMe,
          followsMe: relationship.iFollow,
          isFriend: relationship.isFriend,
        },
      });
    }

    res.json({ ok: true, relationship });
  });

  router.delete('/follow/:idOrSlug', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const targetRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!targetRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const targetId = Number(targetRow.id);
    if (targetId === userId) {
      res.status(400).json({ error: 'Некоректний користувач.' });
      return;
    }

    await db.run(`DELETE FROM user_follows WHERE follower_id = ? AND following_id = ?`, [
      userId,
      targetId,
    ]);
    // Breaking mutual follow removes "selected friend" exceptions cleanly
    await db.run(
      `DELETE FROM user_privacy_allowlist
       WHERE (owner_id = ? AND viewer_id = ?) OR (owner_id = ? AND viewer_id = ?)`,
      [userId, targetId, targetId, userId]
    );

    const relationship = await getRelationship(db, userId, targetId);
    res.json({ ok: true, relationship });
  });

  router.put('/privacy', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const ratingsVisibility = req.body?.ratingsVisibility;
    const notesVisibility = req.body?.notesVisibility;
    const rawConnections = req.body?.connectionsVisibility;
    const connectionsVisibility =
      rawConnections === undefined ? 'everyone' : rawConnections;

    if (
      !VALID_VISIBILITIES.has(ratingsVisibility) ||
      !VALID_VISIBILITIES.has(notesVisibility) ||
      !VALID_VISIBILITIES.has(connectionsVisibility)
    ) {
      res.status(400).json({ error: 'Некоректний режим приватності.' });
      return;
    }

    await db.run(
      `UPDATE users
       SET ratings_visibility = ?, notes_visibility = ?, connections_visibility = ?, updated_at = datetime('now')
       WHERE id = ?`,
      [ratingsVisibility, notesVisibility, connectionsVisibility, userId]
    );

    // Fetch current mutual friends so only real mutual friends can stay in selected allowlist
    const mutualRows = await db.all<{ id: number }>(
      `SELECT f1.following_id AS id
       FROM user_follows f1
       JOIN user_follows f2 ON f2.follower_id = f1.following_id AND f2.following_id = f1.follower_id
       WHERE f1.follower_id = ?`,
      [userId]
    );
    const friendIds = new Set(mutualRows.map((m) => Number(m.id)));

    const rawRatingsIds: unknown[] = Array.isArray(req.body?.selectedRatingsFriendIds)
      ? req.body.selectedRatingsFriendIds
      : [];
    const rawNotesIds: unknown[] = Array.isArray(req.body?.selectedNotesFriendIds)
      ? req.body.selectedNotesFriendIds
      : [];
    const rawConnectionsIds: unknown[] = Array.isArray(req.body?.selectedConnectionsFriendIds)
      ? req.body.selectedConnectionsFriendIds
      : [];

    const selectedRatingsFriendIds = Array.from(
      new Set(rawRatingsIds.map(Number).filter((id) => friendIds.has(id)))
    );
    const selectedNotesFriendIds = Array.from(
      new Set(rawNotesIds.map(Number).filter((id) => friendIds.has(id)))
    );
    const selectedConnectionsFriendIds = Array.from(
      new Set(rawConnectionsIds.map(Number).filter((id) => friendIds.has(id)))
    );

    const nowIso = new Date().toISOString();
    await db.run(`DELETE FROM user_privacy_allowlist WHERE owner_id = ?`, [userId]);

    const inserts = [
      ...selectedRatingsFriendIds.map((vid) => ({
        sql: `INSERT INTO user_privacy_allowlist (owner_id, viewer_id, scope, created_at) VALUES (?, ?, 'ratings', ?)`,
        args: [userId, vid, nowIso],
      })),
      ...selectedNotesFriendIds.map((vid) => ({
        sql: `INSERT INTO user_privacy_allowlist (owner_id, viewer_id, scope, created_at) VALUES (?, ?, 'notes', ?)`,
        args: [userId, vid, nowIso],
      })),
      ...selectedConnectionsFriendIds.map((vid) => ({
        sql: `INSERT INTO user_privacy_allowlist (owner_id, viewer_id, scope, created_at) VALUES (?, ?, 'connections', ?)`,
        args: [userId, vid, nowIso],
      })),
    ];
    if (inserts.length > 0) {
      await db.batch(inserts);
    }

    res.json({
      ok: true,
      privacy: {
        ratingsVisibility,
        notesVisibility,
        connectionsVisibility,
        selectedRatingsFriendIds,
        selectedNotesFriendIds,
        selectedConnectionsFriendIds,
      },
    });
  });

  router.get('/users/:idOrSlug', async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user ? req.user.id : null;
    const ownerRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!ownerRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const targetId = Number(ownerRow.id);
    if (viewerId !== null && (await isBlockedEitherWay(db, viewerId, targetId))) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }

    const relationship =
      viewerId !== null
        ? await getRelationship(db, viewerId, targetId)
        : { iFollow: false, followsMe: false, isFriend: false };
    const ratingsMode = parseVisibility(ownerRow.ratings_visibility, 'everyone');
    const notesMode = parseVisibility(ownerRow.notes_visibility, 'nobody');
    const connectionsMode = parseVisibility(ownerRow.connections_visibility, 'everyone');

    const [canViewRatings, canViewNotes, canViewConnections] = await Promise.all([
      evaluateScopeAccess(db, targetId, viewerId, ratingsMode, 'ratings', relationship.isFriend),
      evaluateScopeAccess(db, targetId, viewerId, notesMode, 'notes', relationship.isFriend),
      evaluateScopeAccess(
        db,
        targetId,
        viewerId,
        connectionsMode,
        'connections',
        relationship.isFriend
      ),
    ]);

    const profile = {
      id: Number(ownerRow.id),
      slug: ownerRow.slug ? String(ownerRow.slug) : slugifyNickname(String(ownerRow.display_name || '')),
      displayName: String(ownerRow.display_name),
      avatarUrl: ownerRow.avatar_url ? String(ownerRow.avatar_url) : null,
      bio: ownerRow.bio ? String(ownerRow.bio) : '',
      ratingsVisibility: ratingsMode,
      notesVisibility: notesMode,
      connectionsVisibility: connectionsMode,
      createdAt: String(ownerRow.created_at),
    };

    const connectionsPromise = canViewConnections
      ? db.all<Record<string, unknown>>(
          `SELECT
            u.id, u.slug, u.display_name, u.avatar_url, u.bio, u.created_at,
            EXISTS(SELECT 1 FROM user_follows tf WHERE tf.follower_id = ? AND tf.following_id = u.id) AS target_follows,
            EXISTS(SELECT 1 FROM user_follows ft WHERE ft.follower_id = u.id AND ft.following_id = ?) AS follows_target,
            EXISTS(SELECT 1 FROM user_follows vf WHERE vf.follower_id = ? AND vf.following_id = u.id) AS i_follow,
            EXISTS(SELECT 1 FROM user_follows vm WHERE vm.follower_id = u.id AND vm.following_id = ?) AS follows_me
           FROM users u
           WHERE u.id != ?
             AND (
               EXISTS(SELECT 1 FROM user_follows tf WHERE tf.follower_id = ? AND tf.following_id = u.id)
               OR EXISTS(SELECT 1 FROM user_follows ft WHERE ft.follower_id = u.id AND ft.following_id = ?)
             )
           ORDER BY lower(u.display_name) ASC`,
          [targetId, targetId, viewerId ?? 0, viewerId ?? 0, targetId, targetId, targetId]
        )
      : Promise.resolve([] as Record<string, unknown>[]);

    const contentPromise =
      canViewRatings || canViewNotes
        ? Promise.all([
            db.all<Record<string, unknown>>(
              `SELECT
                a.id, a.name, a.slug, a.image_url,
                (SELECT COUNT(*) FROM songs s WHERE s.artist_id = a.id) AS totalSongs,
                (SELECT COUNT(*) FROM song_ratings sr JOIN songs s ON s.id = sr.song_id WHERE s.artist_id = a.id AND sr.user_id = ?) AS ratedSongs,
                (SELECT ROUND(AVG(sr.rating), 1) FROM song_ratings sr JOIN songs s ON s.id = sr.song_id WHERE s.artist_id = a.id AND sr.user_id = ?) AS averageSongRating
               FROM user_artists ua
               JOIN artists a ON a.id = ua.artist_id
               WHERE ua.user_id = ?
               ORDER BY lower(a.name) ASC`,
              [targetId, targetId, targetId]
            ),
            db.all<Record<string, unknown>>(
              `SELECT
                s.id, s.title, s.version_tag, s.category, s.cover_url, s.spotify_url,
                a.id AS artist_id, a.name AS artist_name,
                pr.id AS release_id, pr.title AS release_title, pr.slug AS release_slug,
                pr.release_year AS release_year, pr.cover_url AS release_cover_url,
                (SELECT COUNT(*) FROM release_songs rs WHERE rs.release_id = pr.id) AS release_total_tracks,
                CASE WHEN ua.artist_id IS NULL THEN 1 ELSE 0 END AS is_standalone,
                sr.rating, sr.rank_order, sr.rated_at AS rating_rated_at, sr.updated_at AS rating_updated_at,
                COALESCE(n.content_enc, '') AS note_enc, n.updated_at AS note_updated_at
               FROM songs s
               JOIN artists a ON a.id = s.artist_id
               LEFT JOIN user_artists ua ON ua.artist_id = s.artist_id AND ua.user_id = ?
               LEFT JOIN releases pr ON pr.id = s.primary_release_id
               LEFT JOIN song_ratings sr ON sr.song_id = s.id AND sr.user_id = ?
               LEFT JOIN notes n ON n.user_id = ? AND n.target_type = 'song' AND n.target_id = s.id
               WHERE (ua.user_id IS NOT NULL OR sr.rating IS NOT NULL OR (n.content_enc IS NOT NULL AND n.content_enc != ''))
                 AND (
                   (? = 1 AND sr.rating IS NOT NULL)
                   OR (? = 1 AND n.content_enc IS NOT NULL AND n.content_enc != '')
                 )
               ORDER BY
                 CASE WHEN ? = 1 AND sr.rating IS NOT NULL THEN 0 ELSE 1 END ASC,
                 CASE WHEN ? = 1 THEN sr.rating ELSE 0 END DESC,
                 CASE WHEN ? = 1 THEN COALESCE(sr.rank_order, 999999) ELSE 999999 END ASC,
                 COALESCE(sr.rated_at, sr.updated_at, n.updated_at) DESC,
                 s.id ASC
               LIMIT 300`,
              [
                targetId,
                targetId,
                targetId,
                canViewRatings ? 1 : 0,
                canViewNotes ? 1 : 0,
                canViewRatings ? 1 : 0,
                canViewRatings ? 1 : 0,
                canViewRatings ? 1 : 0,
              ]
            ),
            db.all<Record<string, unknown>>(
              `SELECT
                r.id, r.slug, r.title, r.category, r.release_type, r.release_year, r.cover_url, r.spotify_url,
                a.id AS artist_id, a.name AS artist_name,
                rr.rating, rr.rated_at AS rating_rated_at, rr.updated_at AS rating_updated_at,
                COALESCE(n.content_enc, '') AS note_enc, n.updated_at AS note_updated_at,
                bs.title AS best_song_title
               FROM user_artists ua
               JOIN releases r ON r.artist_id = ua.artist_id
               JOIN artists a ON a.id = r.artist_id
               LEFT JOIN release_ratings rr ON rr.release_id = r.id AND rr.user_id = ?
               LEFT JOIN notes n ON n.user_id = ? AND n.target_type = 'release' AND n.target_id = r.id
               LEFT JOIN release_best_tracks rbt ON rbt.release_id = r.id AND rbt.user_id = ?
               LEFT JOIN songs bs ON bs.id = rbt.song_id
               WHERE ua.user_id = ?
                 AND (
                   (? = 1 AND rr.rating IS NOT NULL)
                   OR (? = 1 AND n.content_enc IS NOT NULL AND n.content_enc != '')
                 )
               ORDER BY
                 CASE WHEN ? = 1 AND rr.rating IS NOT NULL THEN 0 ELSE 1 END ASC,
                 CASE WHEN ? = 1 THEN rr.rating ELSE 0 END DESC,
                 COALESCE(rr.rated_at, rr.updated_at, n.updated_at) DESC
               LIMIT 120`,
              [
                targetId,
                targetId,
                targetId,
                targetId,
                canViewRatings ? 1 : 0,
                canViewNotes ? 1 : 0,
                canViewRatings ? 1 : 0,
                canViewRatings ? 1 : 0,
              ]
            ),
          ])
        : Promise.resolve([[], [], []] as [
            Record<string, unknown>[],
            Record<string, unknown>[],
            Record<string, unknown>[],
          ]);

    const [connRows, [artistRows, songRows, releaseRows]] = await Promise.all([
      connectionsPromise,
      contentPromise,
    ]);

    const bestBySongMap = new Map<number, { id: number; slug: string; title: string }[]>();
    const songReactionMap = new Map<number, ReturnType<typeof buildReactionSummaries>>();
    const songCommentCountMap = new Map<number, number>();
    const releaseReactionMap = new Map<number, ReturnType<typeof buildReactionSummaries>>();
    const releaseCommentCountMap = new Map<number, number>();

    if (canViewRatings && songRows.length > 0) {
      const sIds = songRows.map((s) => Number(s.id));
      const ph = sIds.map(() => '?').join(',');
      const [bestRows, songReactRows, songCommentRows] = await Promise.all([
        db.all<Record<string, unknown>>(
          `SELECT rbt.song_id, r.id AS release_id, r.slug AS release_slug, r.title AS release_title
           FROM release_best_tracks rbt
           JOIN releases r ON r.id = rbt.release_id
           WHERE rbt.user_id = ? AND rbt.song_id IN (${ph})
           ORDER BY r.release_year ASC, r.id ASC`,
          [targetId, ...sIds]
        ),
        db.all<{ target_id: number; emoji: string; user_id: number }>(
          `SELECT target_id, emoji, user_id
           FROM rating_reactions
           WHERE owner_id = ? AND target_type = 'song' AND target_id IN (${ph})`,
          [targetId, ...sIds]
        ),
        db.all<{ target_id: number; cnt: number }>(
          `SELECT target_id, COUNT(*) AS cnt
           FROM rating_comments
           WHERE owner_id = ? AND target_type = 'song' AND target_id IN (${ph})
           GROUP BY target_id`,
          [targetId, ...sIds]
        ),
      ]);
      for (const b of bestRows) {
        const sid = Number(b.song_id);
        if (!bestBySongMap.has(sid)) bestBySongMap.set(sid, []);
        bestBySongMap.get(sid)!.push({
          id: Number(b.release_id),
          slug: String(b.release_slug),
          title: String(b.release_title),
        });
      }
      const groupedSongReacts = new Map<number, { emoji: string; user_id: number }[]>();
      for (const r of songReactRows) {
        const sid = Number(r.target_id);
        if (!groupedSongReacts.has(sid)) groupedSongReacts.set(sid, []);
        groupedSongReacts.get(sid)!.push({ emoji: String(r.emoji), user_id: Number(r.user_id) });
      }
      for (const [sid, list] of groupedSongReacts.entries()) {
        songReactionMap.set(sid, buildReactionSummaries(list, viewerId));
      }
      for (const c of songCommentRows) {
        songCommentCountMap.set(Number(c.target_id), Number(c.cnt || 0));
      }
    }

    if (canViewRatings && releaseRows.length > 0) {
      const rIds = releaseRows.map((r) => Number(r.id));
      const ph = rIds.map(() => '?').join(',');
      const [relReactRows, relCommentRows] = await Promise.all([
        db.all<{ target_id: number; emoji: string; user_id: number }>(
          `SELECT target_id, emoji, user_id
           FROM rating_reactions
           WHERE owner_id = ? AND target_type = 'release' AND target_id IN (${ph})`,
          [targetId, ...rIds]
        ),
        db.all<{ target_id: number; cnt: number }>(
          `SELECT target_id, COUNT(*) AS cnt
           FROM rating_comments
           WHERE owner_id = ? AND target_type = 'release' AND target_id IN (${ph})
           GROUP BY target_id`,
          [targetId, ...rIds]
        ),
      ]);
      const groupedRelReacts = new Map<number, { emoji: string; user_id: number }[]>();
      for (const r of relReactRows) {
        const rid = Number(r.target_id);
        if (!groupedRelReacts.has(rid)) groupedRelReacts.set(rid, []);
        groupedRelReacts.get(rid)!.push({ emoji: String(r.emoji), user_id: Number(r.user_id) });
      }
      for (const [rid, list] of groupedRelReacts.entries()) {
        releaseReactionMap.set(rid, buildReactionSummaries(list, viewerId));
      }
      for (const c of relCommentRows) {
        releaseCommentCountMap.set(Number(c.target_id), Number(c.cnt || 0));
      }
    }

    const friendsList = canViewConnections
      ? connRows
          .filter((r) => Boolean(Number(r.target_follows || 0)) && Boolean(Number(r.follows_target || 0)))
          .map(mapPublicUserCard)
      : [];
    const followersList = canViewConnections
      ? connRows.filter((r) => Boolean(Number(r.follows_target || 0))).map(mapPublicUserCard)
      : [];
    const followingList = canViewConnections
      ? connRows.filter((r) => Boolean(Number(r.target_follows || 0))).map(mapPublicUserCard)
      : [];

    const badgePayload = canViewRatings
      ? await getUserBadgesPayload(db, targetId)
      : null;
    const publicBadges =
      canViewRatings && badgePayload && badgePayload.showBadges ? badgePayload.showcase : [];

    res.json({
      profile,
      counts: {
        friends: friendsList.length,
        followers: followersList.length,
        following: followingList.length,
      },
      relationship,
      badges: publicBadges,
      canViewRatings,
      canViewNotes,
      canViewConnections,
      connections: {
        friends: friendsList,
        followers: followersList,
        following: followingList,
      },
      artists: artistRows.map((a) => ({
        id: Number(a.id),
        name: String(a.name),
        slug: String(a.slug),
        image_url: a.image_url ? String(a.image_url) : null,
        totalSongs: Number(a.totalSongs || 0),
        ratedSongs: canViewRatings ? Number(a.ratedSongs || 0) : 0,
        averageSongRating:
          canViewRatings && a.averageSongRating !== null ? Number(a.averageSongRating) : null,
      })),
      ratedSongs: songRows.map((s) => ({
        id: Number(s.id),
        title: String(s.title),
        version_tag: s.version_tag ? String(s.version_tag) : null,
        category: String(s.category),
        cover_url: s.cover_url ? String(s.cover_url) : null,
        spotify_url: s.spotify_url ? String(s.spotify_url) : null,
        artist_id: Number(s.artist_id),
        artist_name: String(s.artist_name),
        release_id: s.release_id !== null && s.release_id !== undefined ? Number(s.release_id) : null,
        release_title: s.release_title ? String(s.release_title) : null,
        release_slug: s.release_slug ? String(s.release_slug) : null,
        release_year:
          s.release_year !== null && s.release_year !== undefined ? Number(s.release_year) : null,
        release_cover_url: s.release_cover_url ? String(s.release_cover_url) : null,
        release_total_tracks:
          s.release_total_tracks !== null && s.release_total_tracks !== undefined
            ? Number(s.release_total_tracks)
            : 0,
        isStandalone: Boolean(Number(s.is_standalone || 0)),
        rating: canViewRatings && s.rating !== null ? Number(s.rating) : null,
        note: canViewNotes && s.note_enc ? decryptText(String(s.note_enc)) : null,
        best_of_releases: canViewRatings ? bestBySongMap.get(Number(s.id)) || [] : [],
        reactions: canViewRatings ? songReactionMap.get(Number(s.id)) || [] : [],
        commentCount: canViewRatings ? songCommentCountMap.get(Number(s.id)) || 0 : 0,
        ratedAt: canViewRatings
          ? s.rating_rated_at
            ? String(s.rating_rated_at)
            : s.rating_updated_at
            ? String(s.rating_updated_at)
            : null
          : null,
        updatedAt: String(s.rating_updated_at || s.note_updated_at || ''),
      })),
      ratedReleases: releaseRows.map((r) => ({
        id: Number(r.id),
        slug: String(r.slug),
        title: String(r.title),
        category: String(r.category),
        release_type: String(r.release_type),
        release_year: r.release_year !== null ? Number(r.release_year) : null,
        cover_url: r.cover_url ? String(r.cover_url) : null,
        spotify_url: r.spotify_url ? String(r.spotify_url) : null,
        artist_id: Number(r.artist_id),
        artist_name: String(r.artist_name),
        rating: canViewRatings && r.rating !== null ? Number(r.rating) : null,
        note: canViewNotes && r.note_enc ? decryptText(String(r.note_enc)) : null,
        best_song_title: canViewRatings && r.best_song_title ? String(r.best_song_title) : null,
        reactions: canViewRatings ? releaseReactionMap.get(Number(r.id)) || [] : [],
        commentCount: canViewRatings ? releaseCommentCountMap.get(Number(r.id)) || 0 : 0,
        ratedAt: canViewRatings
          ? r.rating_rated_at
            ? String(r.rating_rated_at)
            : r.rating_updated_at
            ? String(r.rating_updated_at)
            : null
          : null,
        updatedAt: String(r.rating_updated_at || r.note_updated_at || ''),
      })),
    });
  });

  router.get('/users/:idOrSlug/compare', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const ownerRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!ownerRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const targetId = Number(ownerRow.id);
    if (targetId === viewerId) {
      res.json({ available: false, reason: 'self' });
      return;
    }
    if (await isBlockedEitherWay(db, viewerId, targetId)) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }

    const relationship = await getRelationship(db, viewerId, targetId);
    const ratingsMode = parseVisibility(ownerRow.ratings_visibility, 'everyone');
    const canViewRatings = await evaluateScopeAccess(
      db,
      targetId,
      viewerId,
      ratingsMode,
      'ratings',
      relationship.isFriend
    );

    if (!canViewRatings) {
      res.json({ available: false, reason: 'private' });
      return;
    }

    const commonSongs = await db.all<{
      song_id: number;
      title: string;
      artist_name: string;
      cover_url: string | null;
      release_slug: string | null;
      my_rating: number;
      their_rating: number;
    }>(
      `SELECT
        s.id AS song_id,
        s.title,
        a.name AS artist_name,
        COALESCE(s.cover_url, pr.cover_url) AS cover_url,
        pr.slug AS release_slug,
        sr_me.rating AS my_rating,
        sr_them.rating AS their_rating
      FROM song_ratings sr_me
      JOIN song_ratings sr_them ON sr_them.song_id = sr_me.song_id AND sr_them.user_id = ? AND sr_them.rating IS NOT NULL
      JOIN songs s ON s.id = sr_me.song_id
      JOIN artists a ON a.id = s.artist_id
      LEFT JOIN releases pr ON pr.id = s.primary_release_id
      WHERE sr_me.user_id = ? AND sr_me.rating IS NOT NULL`,
      [targetId, viewerId]
    );

    const commonReleasesRow = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM release_ratings rr_me
       JOIN release_ratings rr_them
         ON rr_them.release_id = rr_me.release_id
        AND rr_them.user_id = ?
        AND rr_them.rating IS NOT NULL
       WHERE rr_me.user_id = ? AND rr_me.rating IS NOT NULL`,
      [targetId, viewerId]
    );

    const commonSongsCount = commonSongs.length;
    const commonReleasesCount = Number(commonReleasesRow?.cnt || 0);

    const mapped = commonSongs.map((row) => {
      const myRating = Number(row.my_rating);
      const theirRating = Number(row.their_rating);
      const diff = Math.abs(myRating - theirRating);
      return {
        songId: Number(row.song_id),
        title: String(row.title),
        artistName: String(row.artist_name),
        coverUrl: row.cover_url ? String(row.cover_url) : null,
        releaseSlug: row.release_slug ? String(row.release_slug) : null,
        myRating,
        theirRating,
        diff,
      };
    });

    const compatibilityPercent =
      commonSongsCount >= 3
        ? Math.max(
            0,
            Math.round(
              100 - mapped.reduce((sum, item) => sum + item.diff, 0) / commonSongsCount
            )
          )
        : null;

    const perfectMatches = mapped
      .filter((x) => x.myRating >= 90 && x.theirRating >= 90)
      .sort(
        (a, b) =>
          b.myRating + b.theirRating - (a.myRating + a.theirRating) ||
          a.diff - b.diff ||
          a.title.localeCompare(b.title)
      )
      .slice(0, 8);

    const biggestClashes = mapped
      .filter((x) => x.diff >= 15)
      .sort(
        (a, b) =>
          b.diff - a.diff ||
          b.myRating + b.theirRating - (a.myRating + a.theirRating) ||
          a.title.localeCompare(b.title)
      )
      .slice(0, 8);

    res.json({
      available: true,
      commonSongsCount,
      commonReleasesCount,
      compatibilityPercent,
      perfectMatches,
      biggestClashes,
    });
  });

  router.get('/users/:idOrSlug/badges', async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user ? req.user.id : null;
    const ownerRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!ownerRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const targetId = Number(ownerRow.id);
    if (viewerId !== null && (await isBlockedEitherWay(db, viewerId, targetId))) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const relationship =
      viewerId !== null
        ? await getRelationship(db, viewerId, targetId)
        : { iFollow: false, followsMe: false, isFriend: false };
    const ratingsMode = parseVisibility(ownerRow.ratings_visibility, 'everyone');
    const canViewRatings = await evaluateScopeAccess(
      db,
      targetId,
      viewerId,
      ratingsMode,
      'ratings',
      relationship.isFriend
    );
    if (!canViewRatings) {
      res.json({ badges: [] });
      return;
    }
    const payload = await getUserBadgesPayload(db, targetId);
    res.json({ badges: payload.showBadges ? payload.showcase : [] });
  });

  // ---------------------------------------------------------------------------
  // Stage 2: Rating Comments, Replies & Apple-Emoji Reactions
  // ---------------------------------------------------------------------------
  async function loadRatingTargetMeta(
    db: Db,
    ownerId: number,
    targetType: 'song' | 'release',
    targetId: number
  ): Promise<{ exists: boolean; title: string; ownerSlug: string }> {
    const ownerRow = await db.get<{ slug: string }>('SELECT slug FROM users WHERE id = ?', [ownerId]);
    if (targetType === 'song') {
      const row = await db.get<{ title: string }>(
        `SELECT s.title
         FROM song_ratings sr
         JOIN songs s ON s.id = sr.song_id
         WHERE sr.user_id = ? AND sr.song_id = ? AND sr.rating IS NOT NULL`,
        [ownerId, targetId]
      );
      return {
        exists: Boolean(row),
        title: row?.title || '',
        ownerSlug: ownerRow?.slug || String(ownerId),
      };
    }
    const row = await db.get<{ title: string }>(
      `SELECT r.title
       FROM release_ratings rr
       JOIN releases r ON r.id = rr.release_id
       WHERE rr.user_id = ? AND rr.release_id = ? AND rr.rating IS NOT NULL`,
      [ownerId, targetId]
    );
    return {
      exists: Boolean(row),
      title: row?.title || '',
      ownerSlug: ownerRow?.slug || String(ownerId),
    };
  }

  async function hydrateCommentList(
    db: Db,
    ownerId: number,
    targetType: 'song' | 'release',
    targetId: number,
    viewerId: number | null
  ) {
    const rows = await db.all<Record<string, unknown>>(
      `SELECT
        c.*,
        u.slug AS author_slug, u.display_name AS author_name, u.avatar_url AS author_avatar,
        rc.content AS reply_content, ru.display_name AS reply_author_name, ru.slug AS reply_author_slug
       FROM rating_comments c
       JOIN users u ON u.id = c.author_id
       LEFT JOIN rating_comments rc ON rc.id = c.reply_to_comment_id
       LEFT JOIN users ru ON ru.id = rc.author_id
       WHERE c.owner_id = ? AND c.target_type = ? AND c.target_id = ?
       ORDER BY c.created_at ASC, c.id ASC`,
      [ownerId, targetType, targetId]
    );

    const cIds = rows.map((r) => Number(r.id));
    const reactRows =
      cIds.length > 0
        ? await db.all<{ comment_id: number; emoji: string; user_id: number }>(
            `SELECT comment_id, emoji, user_id
             FROM comment_reactions
             WHERE comment_id IN (${cIds.map(() => '?').join(',')})`,
            cIds
          )
        : [];
    const groupedReacts = new Map<number, { emoji: string; user_id: number }[]>();
    for (const rr of reactRows) {
      const cid = Number(rr.comment_id);
      if (!groupedReacts.has(cid)) groupedReacts.set(cid, []);
      groupedReacts.get(cid)!.push({ emoji: String(rr.emoji), user_id: Number(rr.user_id) });
    }

    return rows.map((r) => {
      const cid = Number(r.id);
      const created = String(r.created_at);
      const updated = String(r.updated_at);
      const replyId = r.reply_to_comment_id ? Number(r.reply_to_comment_id) : null;
      return {
        id: cid,
        ownerId,
        targetType,
        targetId,
        content: String(r.content),
        createdAt: created,
        updatedAt: updated,
        edited: updated !== created,
        isOwn: Number(r.author_id) === viewerId,
        author: {
          id: Number(r.author_id),
          slug: r.author_slug ? String(r.author_slug) : slugifyNickname(String(r.author_name || '')),
          displayName: String(r.author_name || ''),
          avatarUrl: r.author_avatar ? String(r.author_avatar) : null,
        },
        replyTo:
          replyId && r.reply_content
            ? {
                id: replyId,
                authorName: String(r.reply_author_name || ''),
                authorSlug: String(r.reply_author_slug || ''),
                content: String(r.reply_content).slice(0, 140),
              }
            : null,
        reactions: buildReactionSummaries(groupedReacts.get(cid) || [], viewerId),
      };
    });
  }

  router.get('/ratings/:ownerId/:targetType/:targetId/interactions', async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user ? req.user.id : null;
    const ownerId = Number(req.params.ownerId);
    const targetType = req.params.targetType === 'release' ? 'release' : req.params.targetType === 'song' ? 'song' : null;
    const targetId = Number(req.params.targetId);

    if (!Number.isInteger(ownerId) || ownerId <= 0 || !targetType || !Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Некоректні параметри оцінки.' });
      return;
    }

    const allowed = await canViewerSeeOwnerRatings(db, ownerId, viewerId);
    if (!allowed) {
      res.status(403).json({ error: 'Доступ до цієї оцінки обмежено налаштуваннями приватності.' });
      return;
    }

    const [reactRows, comments] = await Promise.all([
      db.all<{ emoji: string; user_id: number }>(
        `SELECT emoji, user_id
         FROM rating_reactions
         WHERE owner_id = ? AND target_type = ? AND target_id = ?`,
        [ownerId, targetType, targetId]
      ),
      hydrateCommentList(db, ownerId, targetType, targetId, viewerId),
    ]);

    res.json({
      reactions: buildReactionSummaries(reactRows, viewerId),
      comments,
    });
  });

  router.put('/ratings/:ownerId/:targetType/:targetId/reaction', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const ownerId = Number(req.params.ownerId);
    const targetType = req.params.targetType === 'release' ? 'release' : req.params.targetType === 'song' ? 'song' : null;
    const targetId = Number(req.params.targetId);
    const rawEmoji = req.body?.emoji;

    if (!Number.isInteger(ownerId) || ownerId <= 0 || !targetType || !Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Некоректні параметри оцінки.' });
      return;
    }
    if (rawEmoji !== null && rawEmoji !== undefined && !VALID_REACTION_SET.has(String(rawEmoji))) {
      res.status(400).json({ error: 'Непідтримувана реакція.' });
      return;
    }

    const allowed = await canViewerSeeOwnerRatings(db, ownerId, viewerId);
    if (!allowed) {
      res.status(403).json({ error: 'Доступ до цієї оцінки обмежено налаштуваннями приватності.' });
      return;
    }

    const meta = await loadRatingTargetMeta(db, ownerId, targetType, targetId);
    if (!meta.exists) {
      res.status(404).json({ error: 'Оцінку не знайдено.' });
      return;
    }

    if (!rawEmoji) {
      await db.run(
        `DELETE FROM rating_reactions
         WHERE owner_id = ? AND target_type = ? AND target_id = ? AND user_id = ?`,
        [ownerId, targetType, targetId, viewerId]
      );
    } else {
      const emoji = String(rawEmoji) as ReactionKey;
      const nowIso = new Date().toISOString();
      await db.run(
        `INSERT INTO rating_reactions (owner_id, target_type, target_id, user_id, emoji, created_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(owner_id, target_type, target_id, user_id)
         DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
        [ownerId, targetType, targetId, viewerId, emoji, nowIso]
      );

      await createAndPushNotification(db, {
        recipientId: ownerId,
        actor: req.user!,
        type: 'rating_reaction',
        metadata: {
          ownerId,
          ownerSlug: meta.ownerSlug,
          targetType,
          targetId,
          targetTitle: meta.title,
          emoji,
        },
      });
    }

    const rows = await db.all<{ emoji: string; user_id: number }>(
      `SELECT emoji, user_id FROM rating_reactions
       WHERE owner_id = ? AND target_type = ? AND target_id = ?`,
      [ownerId, targetType, targetId]
    );

    res.json({ ok: true, reactions: buildReactionSummaries(rows, viewerId) });
  });

  router.post('/ratings/:ownerId/:targetType/:targetId/comments', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const ownerId = Number(req.params.ownerId);
    const targetType = req.params.targetType === 'release' ? 'release' : req.params.targetType === 'song' ? 'song' : null;
    const targetId = Number(req.params.targetId);
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
    const replyToId = req.body?.replyToCommentId ? Number(req.body.replyToCommentId) : null;

    if (!Number.isInteger(ownerId) || ownerId <= 0 || !targetType || !Number.isInteger(targetId) || targetId <= 0) {
      res.status(400).json({ error: 'Некоректні параметри оцінки.' });
      return;
    }
    if (!content || content.length > 1000) {
      res.status(400).json({ error: 'Коментар повинен містити від 1 до 1000 символів.' });
      return;
    }

    const allowed = await canViewerSeeOwnerRatings(db, ownerId, viewerId);
    if (!allowed) {
      res.status(403).json({ error: 'Доступ до цієї оцінки обмежено налаштуваннями приватності.' });
      return;
    }

    const meta = await loadRatingTargetMeta(db, ownerId, targetType, targetId);
    if (!meta.exists) {
      res.status(404).json({ error: 'Оцінку не знайдено.' });
      return;
    }

    let validReplyAuthorId: number | null = null;
    if (replyToId) {
      const parentComment = await db.get<{ id: number; author_id: number }>(
        `SELECT id, author_id FROM rating_comments
         WHERE id = ? AND owner_id = ? AND target_type = ? AND target_id = ?`,
        [replyToId, ownerId, targetType, targetId]
      );
      if (!parentComment) {
        res.status(400).json({ error: 'Батьківський коментар для відповіді не знайдено.' });
        return;
      }
      validReplyAuthorId = Number(parentComment.author_id);
    }

    const nowIso = new Date().toISOString();
    const ins = await db.run(
      `INSERT INTO rating_comments (
        owner_id, target_type, target_id, author_id, reply_to_comment_id, content, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [ownerId, targetType, targetId, viewerId, replyToId || null, content, nowIso, nowIso]
    );
    const newId = Number(ins.lastInsertRowid);

    const list = await hydrateCommentList(db, ownerId, targetType, targetId, viewerId);
    const createdComment = list.find((c) => c.id === newId)!;

    await createAndPushNotification(db, {
      recipientId: ownerId,
      actor: req.user!,
      type: 'rating_comment',
      metadata: {
        ownerId,
        ownerSlug: meta.ownerSlug,
        targetType,
        targetId,
        targetTitle: meta.title,
        preview: content.slice(0, 90),
      },
    });

    if (validReplyAuthorId && validReplyAuthorId !== ownerId) {
      await createAndPushNotification(db, {
        recipientId: validReplyAuthorId,
        actor: req.user!,
        type: 'comment_reply',
        metadata: {
          ownerId,
          ownerSlug: meta.ownerSlug,
          targetType,
          targetId,
          targetTitle: meta.title,
          preview: content.slice(0, 90),
        },
      });
    }

    res.status(201).json({ ok: true, comment: createdComment });
  });

  router.put('/comments/:commentId', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const commentId = Number(req.params.commentId);
    const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';

    if (!Number.isInteger(commentId) || commentId <= 0 || !content || content.length > 1000) {
      res.status(400).json({ error: 'Некоректний текст коментаря.' });
      return;
    }

    const existing = await db.get<{
      id: number;
      owner_id: number;
      target_type: 'song' | 'release';
      target_id: number;
      author_id: number;
    }>(`SELECT id, owner_id, target_type, target_id, author_id FROM rating_comments WHERE id = ?`, [
      commentId,
    ]);
    if (!existing) {
      res.status(404).json({ error: 'Коментар не знайдено.' });
      return;
    }
    if (Number(existing.author_id) !== viewerId) {
      res.status(403).json({ error: 'Можна редагувати лише власні коментарі.' });
      return;
    }

    await db.run(`UPDATE rating_comments SET content = ?, updated_at = ? WHERE id = ?`, [
      content,
      new Date().toISOString(),
      commentId,
    ]);

    const list = await hydrateCommentList(
      db,
      Number(existing.owner_id),
      existing.target_type,
      Number(existing.target_id),
      viewerId
    );
    const updated = list.find((c) => c.id === commentId)!;
    res.json({ ok: true, comment: updated });
  });

  router.delete('/comments/:commentId', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const commentId = Number(req.params.commentId);

    const existing = await db.get<{ id: number; author_id: number }>(
      `SELECT id, author_id FROM rating_comments WHERE id = ?`,
      [commentId]
    );
    if (!existing) {
      res.status(404).json({ error: 'Коментар не знайдено.' });
      return;
    }
    if (Number(existing.author_id) !== viewerId) {
      res.status(403).json({ error: 'Можна видаляти лише власні коментарі.' });
      return;
    }

    await db.run(`DELETE FROM rating_comments WHERE id = ?`, [commentId]);
    res.json({ ok: true });
  });

  router.put('/comments/:commentId/reaction', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const commentId = Number(req.params.commentId);
    const rawEmoji = req.body?.emoji;

    if (rawEmoji !== null && rawEmoji !== undefined && !VALID_REACTION_SET.has(String(rawEmoji))) {
      res.status(400).json({ error: 'Непідтримувана реакція.' });
      return;
    }

    const comment = await db.get<{
      id: number;
      owner_id: number;
      target_type: 'song' | 'release';
      target_id: number;
      author_id: number;
      content: string;
    }>(
      `SELECT id, owner_id, target_type, target_id, author_id, content
       FROM rating_comments WHERE id = ?`,
      [commentId]
    );
    if (!comment) {
      res.status(404).json({ error: 'Коментар не знайдено.' });
      return;
    }

    const allowed = await canViewerSeeOwnerRatings(db, Number(comment.owner_id), viewerId);
    if (!allowed) {
      res.status(403).json({ error: 'Доступ обмежено налаштуваннями приватності.' });
      return;
    }

    if (!rawEmoji) {
      await db.run(`DELETE FROM comment_reactions WHERE comment_id = ? AND user_id = ?`, [
        commentId,
        viewerId,
      ]);
    } else {
      const emoji = String(rawEmoji) as ReactionKey;
      const nowIso = new Date().toISOString();
      await db.run(
        `INSERT INTO comment_reactions (comment_id, user_id, emoji, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(comment_id, user_id)
         DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
        [commentId, viewerId, emoji, nowIso]
      );

      const ownerRow = await db.get<{ slug: string }>('SELECT slug FROM users WHERE id = ?', [
        Number(comment.owner_id),
      ]);
      await createAndPushNotification(db, {
        recipientId: Number(comment.author_id),
        actor: req.user!,
        type: 'comment_reaction',
        metadata: {
          ownerId: Number(comment.owner_id),
          ownerSlug: ownerRow?.slug || String(comment.owner_id),
          targetType: comment.target_type,
          targetId: Number(comment.target_id),
          emoji,
          preview: comment.content.slice(0, 80),
        },
      });
    }

    const rows = await db.all<{ emoji: string; user_id: number }>(
      `SELECT emoji, user_id FROM comment_reactions WHERE comment_id = ?`,
      [commentId]
    );
    res.json({ ok: true, reactions: buildReactionSummaries(rows, viewerId) });
  });

  // ---------------------------------------------------------------------------
  // Stage 6: User Blocks & Content Moderation Reports
  // ---------------------------------------------------------------------------
  const reportLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 15,
    message: 'Забагато скарг за короткий час. Спробуйте пізніше.',
  });

  router.get('/blocks', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const rows = await db.all<Record<string, unknown>>(
      `SELECT u.id, u.slug, u.display_name, u.avatar_url, ub.created_at
       FROM user_blocks ub
       JOIN users u ON u.id = ub.blocked_id
       WHERE ub.blocker_id = ?
       ORDER BY ub.created_at DESC`,
      [req.user!.id]
    );
    res.json({
      blocks: rows.map((r) => ({
        id: Number(r.id),
        slug: r.slug ? String(r.slug) : String(r.id),
        displayName: String(r.display_name || ''),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        createdAt: String(r.created_at),
      })),
    });
  });

  router.post('/block/:idOrSlug', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const targetRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!targetRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    const targetId = Number(targetRow.id);
    if (targetId === viewerId) {
      res.status(400).json({ error: 'Неможливо заблокувати себе.' });
      return;
    }

    await db.run(
      `INSERT OR IGNORE INTO user_blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)`,
      [viewerId, targetId, new Date().toISOString()]
    );
    await db.run(
      `DELETE FROM user_follows
       WHERE (follower_id = ? AND following_id = ?) OR (follower_id = ? AND following_id = ?)`,
      [viewerId, targetId, targetId, viewerId]
    );
    res.json({ ok: true, blockedUserId: targetId });
  });

  router.delete('/block/:idOrSlug', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const viewerId = req.user!.id;
    const targetRow = await resolveTargetUser(db, req.params.idOrSlug);
    if (!targetRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    await db.run(`DELETE FROM user_blocks WHERE blocker_id = ? AND blocked_id = ?`, [
      viewerId,
      Number(targetRow.id),
    ]);
    res.json({ ok: true });
  });

  router.post('/reports', requireAuth, reportLimiter, async (req, res) => {
    const db = await getDbFn();
    const reporterId = req.user!.id;
    const targetUserId = Number(req.body?.targetUserId);
    const targetType =
      req.body?.targetType === 'comment'
        ? 'comment'
        : req.body?.targetType === 'message'
          ? 'message'
          : req.body?.targetType === 'user'
            ? 'user'
            : null;
    const targetId =
      req.body?.targetId !== undefined && req.body?.targetId !== null
        ? Number(req.body.targetId)
        : null;
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';

    if (!Number.isInteger(targetUserId) || targetUserId <= 0 || !targetType) {
      res.status(400).json({ error: 'Некоректні параметри скарги.' });
      return;
    }
    if (targetUserId === reporterId) {
      res.status(400).json({ error: 'Неможливо поскаржитись на себе.' });
      return;
    }
    if (reason.length < 3 || reason.length > 500) {
      res.status(400).json({ error: 'Причина повинна містити від 3 до 500 символів.' });
      return;
    }

    const targetExists = await db.get<{ id: number }>(`SELECT id FROM users WHERE id = ?`, [targetUserId]);
    if (!targetExists) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }

    const ins = await db.run(
      `INSERT INTO content_reports (reporter_id, target_user_id, target_type, target_id, reason, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'open', ?)`,
      [
        reporterId,
        targetUserId,
        targetType,
        targetId && Number.isInteger(targetId) && targetId > 0 ? targetId : null,
        reason,
        new Date().toISOString(),
      ]
    );
    res.status(201).json({ ok: true, reportId: ins.lastInsertRowid });
  });

  return router;
}
