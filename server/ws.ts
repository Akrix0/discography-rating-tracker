import type http from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { Db } from './db.ts';
import { SESSION_COOKIE_NAME } from './routes/auth.ts';
import { sha256Hex } from './services/security.ts';
import { getRelationship } from './services/socialHelpers.ts';

const onlineUsers = new Map<number, Set<WebSocket>>();

export function isUserOnline(userId: number): boolean {
  const set = onlineUsers.get(userId);
  if (!set || set.size === 0) return false;
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

export function pushWsEvent(userId: number, payload: unknown): void {
  const set = onlineUsers.get(userId);
  if (!set || set.size === 0) return;
  const serialized = JSON.stringify(payload);
  for (const ws of set) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(serialized);
      } catch {
        // Ignore broken sockets; close handler cleans them up
      }
    }
  }
}

function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

async function broadcastPresenceToFriends(
  db: Db,
  userId: number,
  online: boolean,
  lastSeenAt: string
): Promise<void> {
  const friendRows = await db.all<{ id: number }>(
    `SELECT f1.following_id AS id
     FROM user_follows f1
     JOIN user_follows f2 ON f2.follower_id = f1.following_id AND f2.following_id = f1.follower_id
     WHERE f1.follower_id = ?`,
    [userId]
  );
  const frame = { type: 'presence', userId, online, lastSeenAt };
  for (const row of friendRows) {
    const fid = Number(row.id);
    if (isUserOnline(fid)) {
      pushWsEvent(fid, frame);
    }
  }
}

export function createWsServer(server: http.Server, getDbFn: () => Promise<Db>): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', async (ws, req) => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const rawToken = cookies[SESSION_COOKIE_NAME];
    if (!rawToken) {
      ws.close(4001, 'Unauthorized');
      return;
    }

    let userId = 0;
    let db: Db;
    try {
      db = await getDbFn();
      const tokenHash = sha256Hex(rawToken);
      const sessionRow = await db.get<{ user_id: number }>(
        `SELECT s.user_id
         FROM sessions s
         WHERE s.id = ? AND s.expires_at > ?`,
        [tokenHash, new Date().toISOString()]
      );
      if (!sessionRow) {
        ws.close(4001, 'Session expired');
        return;
      }
      userId = Number(sessionRow.user_id);
    } catch {
      ws.close(1011, 'Internal server error');
      return;
    }

    let set = onlineUsers.get(userId);
    const wasOffline = !set || set.size === 0;
    if (!set) {
      set = new Set();
      onlineUsers.set(userId, set);
    }
    set.add(ws);

    const nowIso = new Date().toISOString();
    await db.run(`UPDATE users SET last_seen_at = ? WHERE id = ?`, [nowIso, userId]).catch(() => {});

    try {
      ws.send(JSON.stringify({ type: 'connected', userId }));
    } catch {
      // ignore
    }

    if (wasOffline) {
      void broadcastPresenceToFriends(db, userId, true, nowIso);
    }

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(String(rawData)) as {
          type?: string;
          peerId?: number;
          isTyping?: boolean;
        };
        if (msg.type === 'ping') {
          ws.send(JSON.stringify({ type: 'pong' }));
          return;
        }
        if (msg.type === 'typing' && Number.isInteger(Number(msg.peerId))) {
          const peerId = Number(msg.peerId);
          if (peerId === userId) return;
          const rel = await getRelationship(db, userId, peerId);
          if (!rel.isFriend) return;
          pushWsEvent(peerId, {
            type: 'typing',
            userId,
            isTyping: Boolean(msg.isTyping),
          });
        }
      } catch {
        // Ignore malformed WS payloads
      }
    });

    ws.on('close', async () => {
      const current = onlineUsers.get(userId);
      if (current) {
        current.delete(ws);
        if (current.size === 0) {
          onlineUsers.delete(userId);
          const offIso = new Date().toISOString();
          await db
            .run(`UPDATE users SET last_seen_at = ? WHERE id = ?`, [offIso, userId])
            .catch(() => {});
          void broadcastPresenceToFriends(db, userId, false, offIso);
        }
      }
    });
  });

  return wss;
}
