import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useAuth } from './AuthContext';
import type { DirectMessageDTO, ReactionSummary } from '../types';

export type WsServerEvent =
  | { type: 'connected'; userId: number }
  | { type: 'presence'; userId: number; online: boolean; lastSeenAt: string }
  | { type: 'typing'; userId: number; isTyping: boolean }
  | { type: 'message:new'; peerId: number; message: DirectMessageDTO; unreadTotal?: number }
  | { type: 'message:updated'; peerId: number; message: DirectMessageDTO }
  | { type: 'message:deleted'; peerId: number; messageId: number; unreadTotal?: number }
  | { type: 'message:reaction'; peerId: number; messageId: number; reactions: ReactionSummary[] }
  | { type: 'messages:read'; byUserId: number }
  | { type: 'messages:unread'; unreadTotal: number };

interface MessengerContextValue {
  unreadMessagesCount: number;
  onlineMap: Record<number, boolean>;
  lastSeenMap: Record<number, string>;
  refreshUnreadCount: () => Promise<void>;
  sendTyping: (peerId: number, isTyping: boolean) => void;
  subscribeWs: (listener: (ev: WsServerEvent) => void) => () => void;
  seedPeerPresence: (peerId: number, online: boolean, lastSeenAt: string | null) => void;
}

const MessengerContext = createContext<MessengerContextValue | undefined>(undefined);

export function MessengerProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [unreadMessagesCount, setUnreadMessagesCount] = useState(0);
  const [onlineMap, setOnlineMap] = useState<Record<number, boolean>>({});
  const [lastSeenMap, setLastSeenMap] = useState<Record<number, string>>({});

  const wsRef = useRef<WebSocket | null>(null);
  const listenersRef = useRef<Set<(ev: WsServerEvent) => void>>(new Set());

  const refreshUnreadCount = useCallback(async () => {
    if (!user?.id) return;
    try {
      const res = await api.getMessageUnreadCount();
      setUnreadMessagesCount(Number(res.unreadCount || 0));
    } catch {
      // ignore transient errors
    }
  }, [user?.id]);

  const seedPeerPresence = useCallback(
    (peerId: number, online: boolean, lastSeenAt: string | null) => {
      setOnlineMap((prev) => (prev[peerId] === online ? prev : { ...prev, [peerId]: online }));
      if (lastSeenAt) {
        setLastSeenMap((prev) =>
          prev[peerId] === lastSeenAt ? prev : { ...prev, [peerId]: lastSeenAt }
        );
      }
    },
    []
  );

  useEffect(() => {
    if (!user?.id) {
      setUnreadMessagesCount(0);
      setOnlineMap({});
      setLastSeenMap({});
      return;
    }

    void refreshUnreadCount();

    let closed = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (pingTimer) window.clearInterval(pingTimer);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (raw) => {
        try {
          const ev = JSON.parse(String(raw.data)) as WsServerEvent;
          if (!ev || !ev.type) return;

          if (ev.type === 'presence') {
            setOnlineMap((prev) => ({ ...prev, [ev.userId]: ev.online }));
            setLastSeenMap((prev) => ({ ...prev, [ev.userId]: ev.lastSeenAt }));
          } else if (ev.type === 'message:new' && typeof ev.unreadTotal === 'number') {
            setUnreadMessagesCount(ev.unreadTotal);
          } else if (ev.type === 'message:deleted' && typeof ev.unreadTotal === 'number') {
            setUnreadMessagesCount(ev.unreadTotal);
          } else if (ev.type === 'messages:unread') {
            setUnreadMessagesCount(ev.unreadTotal);
          }

          for (const listener of listenersRef.current) {
            listener(ev);
          }
        } catch {
          // ignore malformed messages
        }
      };

      ws.onclose = () => {
        if (pingTimer) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        wsRef.current = null;
        if (!closed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (pingTimer) window.clearInterval(pingTimer);
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [user?.id, refreshUnreadCount]);

  const sendTyping = useCallback((peerId: number, isTyping: boolean) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'typing', peerId, isTyping }));
    }
  }, []);

  const subscribeWs = useCallback((listener: (ev: WsServerEvent) => void) => {
    listenersRef.current.add(listener);
    return () => {
      listenersRef.current.delete(listener);
    };
  }, []);

  return (
    <MessengerContext.Provider
      value={{
        unreadMessagesCount,
        onlineMap,
        lastSeenMap,
        refreshUnreadCount,
        sendTyping,
        subscribeWs,
        seedPeerPresence,
      }}
    >
      {children}
    </MessengerContext.Provider>
  );
}

export function useMessenger() {
  const ctx = useContext(MessengerContext);
  if (!ctx) throw new Error('useMessenger must be used inside MessengerProvider');
  return ctx;
}
