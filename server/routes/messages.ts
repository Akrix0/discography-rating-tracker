import express from 'express';
import type { Db } from '../db.ts';
import { requireAuth } from './auth.ts';
import { decryptText, slugifyNickname } from '../services/security.ts';
import {
  buildReactionSummaries,
  canViewerSeeOwnerRatings,
  createAndPushNotification,
  evaluateScopeAccess,
  getRelationship,
  isBlockedEitherWay,
  parseVisibility,
  VALID_REACTION_SET,
  type ReactionKey,
} from '../services/socialHelpers.ts';
import { isUserOnline, pushWsEvent } from '../ws.ts';

export interface SharedRatingSnapshot {
  ownerId: number;
  ownerSlug: string;
  ownerName: string;
  targetType: 'song' | 'release';
  targetId: number;
  title: string;
  artistName: string;
  coverUrl: string | null;
  rating: number;
  note: string | null;
  releaseSlug: string | null;
}

function parseSharedRatingJson(raw: unknown): SharedRatingSnapshot | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    return JSON.parse(raw) as SharedRatingSnapshot;
  } catch {
    return null;
  }
}

async function hydrateMessages(db: Db, rows: Record<string, unknown>[], viewerId: number) {
  if (rows.length === 0) return [];
  const msgIds = rows.map((r) => Number(r.id));
  const ph = msgIds.map(() => '?').join(',');

  const reactRows = await db.all<{ message_id: number; emoji: string; user_id: number }>(
    `SELECT message_id, emoji, user_id
     FROM message_reactions
     WHERE message_id IN (${ph})`,
    msgIds
  );
  const groupedReacts = new Map<number, { emoji: string; user_id: number }[]>();
  for (const r of reactRows) {
    const mid = Number(r.message_id);
    if (!groupedReacts.has(mid)) groupedReacts.set(mid, []);
    groupedReacts.get(mid)!.push({ emoji: String(r.emoji), user_id: Number(r.user_id) });
  }

  return rows.map((r) => {
    const id = Number(r.id);
    const sharedRating = parseSharedRatingJson(r.shared_rating_json);
    const replyShared = parseSharedRatingJson(r.reply_shared_rating_json);
    const replyId = r.reply_to_message_id ? Number(r.reply_to_message_id) : null;
    return {
      id,
      senderId: Number(r.sender_id),
      recipientId: Number(r.recipient_id),
      body: String(r.body || ''),
      sharedRating,
      replyTo: replyId
        ? {
            id: replyId,
            senderId: Number(r.reply_sender_id || 0),
            senderName: String(r.reply_sender_name || ''),
            body: String(r.reply_body || ''),
            sharedRatingTitle: replyShared ? `${replyShared.title} (${replyShared.rating}/100)` : null,
          }
        : null,
      isRead: Boolean(Number(r.is_read || 0)),
      isOwn: Number(r.sender_id) === viewerId,
      editedAt: r.edited_at ? String(r.edited_at) : null,
      createdAt: String(r.created_at),
      reactions: buildReactionSummaries(groupedReacts.get(id) || [], viewerId),
    };
  });
}

async function loadSingleMessage(db: Db, messageId: number, viewerId: number) {
  const row = await db.get<Record<string, unknown>>(
    `SELECT
      m.*,
      rm.sender_id AS reply_sender_id,
      rm.body AS reply_body,
      rm.shared_rating_json AS reply_shared_rating_json,
      ru.display_name AS reply_sender_name
     FROM direct_messages m
     LEFT JOIN direct_messages rm ON rm.id = m.reply_to_message_id
     LEFT JOIN users ru ON ru.id = rm.sender_id
     WHERE m.id = ?`,
    [messageId]
  );
  if (!row) return null;
  const list = await hydrateMessages(db, [row], viewerId);
  return list[0] || null;
}

export function createMessagesRouter(getDbFn: () => Promise<Db>) {
  const router = express.Router();

  router.get('/unread-count', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const row = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM direct_messages WHERE recipient_id = ? AND is_read = 0`,
      [req.user!.id]
    );
    res.json({ unreadCount: Number(row?.cnt || 0) });
  });

  router.get('/conversations', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;

    const friendRows = await db.all<Record<string, unknown>>(
      `SELECT
        u.id, u.slug, u.display_name, u.avatar_url, u.bio, u.last_seen_at, u.created_at,
        (
          SELECT COUNT(*) FROM direct_messages dm
          WHERE dm.sender_id = u.id AND dm.recipient_id = ? AND dm.is_read = 0
        ) AS unread_count,
        (
          SELECT dm.id FROM direct_messages dm
          WHERE (dm.sender_id = ? AND dm.recipient_id = u.id)
             OR (dm.sender_id = u.id AND dm.recipient_id = ?)
          ORDER BY dm.created_at DESC, dm.id DESC
          LIMIT 1
        ) AS last_message_id
       FROM users u
       JOIN user_follows f1 ON f1.follower_id = ? AND f1.following_id = u.id
       JOIN user_follows f2 ON f2.follower_id = u.id AND f2.following_id = ?
       WHERE u.id != ?
         AND NOT EXISTS (
           SELECT 1 FROM user_blocks ub
           WHERE (ub.blocker_id = ? AND ub.blocked_id = u.id)
              OR (ub.blocker_id = u.id AND ub.blocked_id = ?)
         )
       ORDER BY lower(u.display_name) ASC`,
      [userId, userId, userId, userId, userId, userId, userId, userId]
    );

    const lastIds = friendRows
      .map((r) => (r.last_message_id ? Number(r.last_message_id) : null))
      .filter((id): id is number => id !== null);
    const lastMsgMap = new Map<number, Record<string, unknown>>();
    if (lastIds.length > 0) {
      const msgRows = await db.all<Record<string, unknown>>(
        `SELECT id, sender_id, recipient_id, body, shared_rating_json, is_read, created_at
         FROM direct_messages
         WHERE id IN (${lastIds.map(() => '?').join(',')})`,
        lastIds
      );
      for (const m of msgRows) {
        lastMsgMap.set(Number(m.id), m);
      }
    }

    const conversations = friendRows
      .map((r) => {
        const peerId = Number(r.id);
        const lastId = r.last_message_id ? Number(r.last_message_id) : null;
        const lastRow = lastId ? lastMsgMap.get(lastId) : undefined;
        const shared = lastRow ? parseSharedRatingJson(lastRow.shared_rating_json) : null;
        return {
          peer: {
            id: peerId,
            slug: r.slug ? String(r.slug) : slugifyNickname(String(r.display_name || '')),
            displayName: String(r.display_name),
            avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
            bio: r.bio ? String(r.bio) : '',
            online: isUserOnline(peerId),
            lastSeenAt: r.last_seen_at ? String(r.last_seen_at) : null,
          },
          unreadCount: Number(r.unread_count || 0),
          lastMessage: lastRow
            ? {
                id: Number(lastRow.id),
                senderId: Number(lastRow.sender_id),
                body: String(lastRow.body || ''),
                sharedRatingTitle: shared ? `${shared.title} (${shared.rating}/100)` : null,
                isRead: Boolean(Number(lastRow.is_read || 0)),
                createdAt: String(lastRow.created_at),
              }
            : null,
        };
      })
      .sort((a, b) => {
        const ta = a.lastMessage?.createdAt || '';
        const tb = b.lastMessage?.createdAt || '';
        if (ta !== tb) return ta < tb ? 1 : -1;
        return a.peer.displayName.localeCompare(b.peer.displayName);
      });

    const unreadTotal = conversations.reduce((sum, c) => sum + c.unreadCount, 0);
    res.json({ unreadTotal, conversations });
  });

  router.get('/conversations/:peerId/messages', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const peerId = Number(req.params.peerId);
    if (!Number.isInteger(peerId) || peerId <= 0) {
      res.status(400).json({ error: 'Некоректний ідентифікатор співрозмовника.' });
      return;
    }

    if (await isBlockedEitherWay(db, userId, peerId)) {
      res.status(403).json({ error: 'Листування заблоковане.' });
      return;
    }

    const rel = await getRelationship(db, userId, peerId);
    if (!rel.isFriend) {
      res.status(403).json({ error: 'Листування доступне лише між взаємними друзями.' });
      return;
    }

    const limit = Math.min(80, Math.max(10, Number(req.query.limit) || 50));
    const beforeId = req.query.beforeId ? Number(req.query.beforeId) : null;

    const rows = await db.all<Record<string, unknown>>(
      `SELECT
        m.*,
        rm.sender_id AS reply_sender_id,
        rm.body AS reply_body,
        rm.shared_rating_json AS reply_shared_rating_json,
        ru.display_name AS reply_sender_name
       FROM direct_messages m
       LEFT JOIN direct_messages rm ON rm.id = m.reply_to_message_id
       LEFT JOIN users ru ON ru.id = rm.sender_id
       WHERE ((m.sender_id = ? AND m.recipient_id = ?) OR (m.sender_id = ? AND m.recipient_id = ?))
         ${beforeId ? 'AND m.id < ?' : ''}
       ORDER BY m.id DESC
       LIMIT ?`,
      beforeId ? [userId, peerId, peerId, userId, beforeId, limit] : [userId, peerId, peerId, userId, limit]
    );

    const chronological = [...rows].reverse();
    const messages = await hydrateMessages(db, chronological, userId);
    res.json({ messages });
  });

  router.post('/conversations/:peerId/messages', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const peerId = Number(req.params.peerId);
    if (!Number.isInteger(peerId) || peerId <= 0 || peerId === userId) {
      res.status(400).json({ error: 'Некоректний співрозмовник.' });
      return;
    }

    if (await isBlockedEitherWay(db, userId, peerId)) {
      res.status(403).json({ error: 'Листування заблоковане.' });
      return;
    }

    const rel = await getRelationship(db, userId, peerId);
    if (!rel.isFriend) {
      res.status(403).json({ error: 'Листування доступне лише між взаємними друзями.' });
      return;
    }

    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
    const replyToId = req.body?.replyToMessageId ? Number(req.body.replyToMessageId) : null;
    const rawShare = req.body?.sharedRating as
      | { targetType?: string; targetId?: number; ownerId?: number }
      | undefined;

    if (!body && !rawShare) {
      res.status(400).json({ error: 'Повідомлення не може бути порожнім.' });
      return;
    }
    if (body.length > 2000) {
      res.status(400).json({ error: 'Максимальна довжина повідомлення — 2000 символів.' });
      return;
    }

    if (replyToId) {
      const parent = await db.get<{ id: number }>(
        `SELECT id FROM direct_messages
         WHERE id = ?
           AND ((sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?))`,
        [replyToId, userId, peerId, peerId, userId]
      );
      if (!parent) {
        res.status(400).json({ error: 'Повідомлення для відповіді не знайдено.' });
        return;
      }
    }

    let snapshot: SharedRatingSnapshot | null = null;
    if (rawShare) {
      const targetType = rawShare.targetType === 'release' ? 'release' : rawShare.targetType === 'song' ? 'song' : null;
      const targetId = Number(rawShare.targetId);
      const ownerId = rawShare.ownerId ? Number(rawShare.ownerId) : userId;

      if (!targetType || !Number.isInteger(targetId) || targetId <= 0 || !Number.isInteger(ownerId) || ownerId <= 0) {
        res.status(400).json({ error: 'Некоректні параметри оцінки для поширення.' });
        return;
      }

      const senderCanView = await canViewerSeeOwnerRatings(db, ownerId, userId);
      const peerCanView = await canViewerSeeOwnerRatings(db, ownerId, peerId);
      if (!senderCanView || !peerCanView) {
        res.status(403).json({ error: 'Налаштування приватності не дозволяють поширити цю оцінку.' });
        return;
      }

      const ownerRow = await db.get<{
        id: number;
        slug: string;
        display_name: string;
        notes_visibility: string;
      }>(`SELECT id, slug, display_name, notes_visibility FROM users WHERE id = ?`, [ownerId]);
      if (!ownerRow) {
        res.status(404).json({ error: 'Власника оцінки не знайдено.' });
        return;
      }

      const notesMode = parseVisibility(ownerRow.notes_visibility, 'nobody');
      const [senderPeerRel, senderOwnerRel] = await Promise.all([
        getRelationship(db, peerId, ownerId),
        getRelationship(db, userId, ownerId),
      ]);
      const [canPeerSeeNotes, canSenderSeeNotes] = await Promise.all([
        evaluateScopeAccess(db, ownerId, peerId, notesMode, 'notes', senderPeerRel.isFriend),
        evaluateScopeAccess(db, ownerId, userId, notesMode, 'notes', senderOwnerRel.isFriend),
      ]);
      const includeNote = canPeerSeeNotes && canSenderSeeNotes;

      if (targetType === 'song') {
        const sRow = await db.get<Record<string, unknown>>(
          `SELECT s.id, s.title, s.cover_url, a.name AS artist_name, pr.slug AS release_slug,
                  sr.rating, COALESCE(n.content_enc, '') AS note_enc
           FROM song_ratings sr
           JOIN songs s ON s.id = sr.song_id
           JOIN artists a ON a.id = s.artist_id
           LEFT JOIN releases pr ON pr.id = s.primary_release_id
           LEFT JOIN notes n ON n.user_id = ? AND n.target_type = 'song' AND n.target_id = s.id
           WHERE sr.user_id = ? AND sr.song_id = ? AND sr.rating IS NOT NULL`,
          [ownerId, ownerId, targetId]
        );
        if (!sRow) {
          res.status(404).json({ error: 'Оцінку треку не знайдено.' });
          return;
        }
        const decryptedNote = includeNote && sRow.note_enc ? decryptText(String(sRow.note_enc)) : '';
        snapshot = {
          ownerId,
          ownerSlug: ownerRow.slug ? String(ownerRow.slug) : slugifyNickname(String(ownerRow.display_name)),
          ownerName: String(ownerRow.display_name),
          targetType: 'song',
          targetId,
          title: String(sRow.title),
          artistName: String(sRow.artist_name),
          coverUrl: sRow.cover_url ? String(sRow.cover_url) : null,
          rating: Number(sRow.rating),
          note: decryptedNote || null,
          releaseSlug: sRow.release_slug ? String(sRow.release_slug) : null,
        };
      } else {
        const rRow = await db.get<Record<string, unknown>>(
          `SELECT r.id, r.slug, r.title, r.cover_url, a.name AS artist_name,
                  rr.rating, COALESCE(n.content_enc, '') AS note_enc
           FROM release_ratings rr
           JOIN releases r ON r.id = rr.release_id
           JOIN artists a ON a.id = r.artist_id
           LEFT JOIN notes n ON n.user_id = ? AND n.target_type = 'release' AND n.target_id = r.id
           WHERE rr.user_id = ? AND rr.release_id = ? AND rr.rating IS NOT NULL`,
          [ownerId, ownerId, targetId]
        );
        if (!rRow) {
          res.status(404).json({ error: 'Оцінку релізу не знайдено.' });
          return;
        }
        const decryptedNote = includeNote && rRow.note_enc ? decryptText(String(rRow.note_enc)) : '';
        snapshot = {
          ownerId,
          ownerSlug: ownerRow.slug ? String(ownerRow.slug) : slugifyNickname(String(ownerRow.display_name)),
          ownerName: String(ownerRow.display_name),
          targetType: 'release',
          targetId,
          title: String(rRow.title),
          artistName: String(rRow.artist_name),
          coverUrl: rRow.cover_url ? String(rRow.cover_url) : null,
          rating: Number(rRow.rating),
          note: decryptedNote || null,
          releaseSlug: rRow.slug ? String(rRow.slug) : null,
        };
      }
    }

    const nowIso = new Date().toISOString();
    const ins = await db.run(
      `INSERT INTO direct_messages (
        sender_id, recipient_id, body, reply_to_message_id, shared_rating_json, is_read, created_at
      ) VALUES (?, ?, ?, ?, ?, 0, ?)`,
      [userId, peerId, body, replyToId || null, snapshot ? JSON.stringify(snapshot) : null, nowIso]
    );
    const msgId = Number(ins.lastInsertRowid);

    const [forSender, forRecipient, unreadRow] = await Promise.all([
      loadSingleMessage(db, msgId, userId),
      loadSingleMessage(db, msgId, peerId),
      db.get<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM direct_messages WHERE recipient_id = ? AND is_read = 0`,
        [peerId]
      ),
    ]);

    pushWsEvent(userId, { type: 'message:new', peerId, message: forSender });
    pushWsEvent(peerId, {
      type: 'message:new',
      peerId: userId,
      message: forRecipient,
      unreadTotal: Number(unreadRow?.cnt || 1),
    });

    await createAndPushNotification(db, {
      recipientId: peerId,
      actor: req.user!,
      type: 'new_message',
      metadata: {
        peerId: userId,
        messageId: msgId,
        preview: body ? body.slice(0, 90) : snapshot ? `${snapshot.title} (${snapshot.rating}/100)` : '',
      },
      relationship: { iFollow: true, followsMe: true, isFriend: true },
    });

    res.status(201).json({ ok: true, message: forSender });
  });

  router.put('/messages/:messageId', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const messageId = Number(req.params.messageId);
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';

    if (!Number.isInteger(messageId) || messageId <= 0 || !body || body.length > 2000) {
      res.status(400).json({ error: 'Некоректний текст повідомлення.' });
      return;
    }

    const row = await db.get<{ id: number; sender_id: number; recipient_id: number }>(
      `SELECT id, sender_id, recipient_id FROM direct_messages WHERE id = ?`,
      [messageId]
    );
    if (!row) {
      res.status(404).json({ error: 'Повідомлення не знайдено.' });
      return;
    }
    if (Number(row.sender_id) !== userId) {
      res.status(403).json({ error: 'Можна редагувати лише власні повідомлення.' });
      return;
    }

    const peerId = Number(row.recipient_id);
    await db.run(`UPDATE direct_messages SET body = ?, edited_at = ? WHERE id = ?`, [
      body,
      new Date().toISOString(),
      messageId,
    ]);

    const [forSender, forRecipient] = await Promise.all([
      loadSingleMessage(db, messageId, userId),
      loadSingleMessage(db, messageId, peerId),
    ]);

    pushWsEvent(userId, { type: 'message:updated', peerId, message: forSender });
    pushWsEvent(peerId, { type: 'message:updated', peerId: userId, message: forRecipient });

    res.json({ ok: true, message: forSender });
  });

  router.delete('/messages/:messageId', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const messageId = Number(req.params.messageId);

    const row = await db.get<{ id: number; sender_id: number; recipient_id: number }>(
      `SELECT id, sender_id, recipient_id FROM direct_messages WHERE id = ?`,
      [messageId]
    );
    if (!row) {
      res.status(404).json({ error: 'Повідомлення не знайдено.' });
      return;
    }
    if (Number(row.sender_id) !== userId) {
      res.status(403).json({ error: 'Можна видаляти лише власні повідомлення.' });
      return;
    }

    const peerId = Number(row.recipient_id);
    await db.run(`DELETE FROM direct_messages WHERE id = ?`, [messageId]);

    const unreadRow = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM direct_messages WHERE recipient_id = ? AND is_read = 0`,
      [peerId]
    );

    pushWsEvent(userId, { type: 'message:deleted', peerId, messageId });
    pushWsEvent(peerId, {
      type: 'message:deleted',
      peerId: userId,
      messageId,
      unreadTotal: Number(unreadRow?.cnt || 0),
    });

    res.json({ ok: true });
  });

  router.put('/messages/:messageId/reaction', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const messageId = Number(req.params.messageId);
    const rawEmoji = req.body?.emoji;

    if (rawEmoji !== null && rawEmoji !== undefined && !VALID_REACTION_SET.has(String(rawEmoji))) {
      res.status(400).json({ error: 'Непідтримувана реакція.' });
      return;
    }

    const row = await db.get<{
      id: number;
      sender_id: number;
      recipient_id: number;
      body: string;
    }>(`SELECT id, sender_id, recipient_id, body FROM direct_messages WHERE id = ?`, [messageId]);
    if (!row) {
      res.status(404).json({ error: 'Повідомлення не знайдено.' });
      return;
    }

    const senderId = Number(row.sender_id);
    const recipientId = Number(row.recipient_id);
    if (userId !== senderId && userId !== recipientId) {
      res.status(403).json({ error: 'Доступ до цього діалогу заборонено.' });
      return;
    }
    const peerId = userId === senderId ? recipientId : senderId;

    if (!rawEmoji) {
      await db.run(`DELETE FROM message_reactions WHERE message_id = ? AND user_id = ?`, [
        messageId,
        userId,
      ]);
    } else {
      const emoji = String(rawEmoji) as ReactionKey;
      await db.run(
        `INSERT INTO message_reactions (message_id, user_id, emoji, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(message_id, user_id)
         DO UPDATE SET emoji = excluded.emoji, created_at = excluded.created_at`,
        [messageId, userId, emoji, new Date().toISOString()]
      );

      if (peerId !== userId) {
        await createAndPushNotification(db, {
          recipientId: peerId,
          actor: req.user!,
          type: 'message_reaction',
          metadata: {
            peerId: userId,
            messageId,
            emoji,
            preview: String(row.body || '').slice(0, 70),
          },
          relationship: { iFollow: true, followsMe: true, isFriend: true },
        });
      }
    }

    const reactRows = await db.all<{ emoji: string; user_id: number }>(
      `SELECT emoji, user_id FROM message_reactions WHERE message_id = ?`,
      [messageId]
    );
    const forMe = buildReactionSummaries(reactRows, userId);
    const forPeer = buildReactionSummaries(reactRows, peerId);

    pushWsEvent(userId, { type: 'message:reaction', peerId, messageId, reactions: forMe });
    pushWsEvent(peerId, { type: 'message:reaction', peerId: userId, messageId, reactions: forPeer });

    res.json({ ok: true, reactions: forMe });
  });

  router.post('/conversations/:peerId/read', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const peerId = Number(req.params.peerId);
    if (!Number.isInteger(peerId) || peerId <= 0) {
      res.status(400).json({ error: 'Некоректний співрозмовник.' });
      return;
    }

    const upd = await db.run(
      `UPDATE direct_messages SET is_read = 1 WHERE sender_id = ? AND recipient_id = ? AND is_read = 0`,
      [peerId, userId]
    );

    const unreadRow = await db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM direct_messages WHERE recipient_id = ? AND is_read = 0`,
      [userId]
    );
    const unreadTotal = Number(unreadRow?.cnt || 0);

    if (upd.changes > 0) {
      pushWsEvent(peerId, { type: 'messages:read', byUserId: userId });
    }
    pushWsEvent(userId, { type: 'messages:unread', unreadTotal });

    res.json({ ok: true, unreadTotal });
  });

  return router;
}
