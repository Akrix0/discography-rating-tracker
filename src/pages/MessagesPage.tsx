import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCheck,
  Disc3,
  ExternalLink,
  Flag,
  Loader2,
  MessageSquare,
  Music2,
  Pencil,
  Reply,
  Search,
  Send,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../api';
import { ReactionBar } from '../components/AppleEmoji';
import { ShareRatingModal, type ShareRatingSelection } from '../components/ShareRatingModal';
import { useMessenger, type WsServerEvent } from '../context/MessengerContext';
import { usePreferences } from '../context/PreferencesContext';
import type { ConversationSummaryDTO, DirectMessageDTO, ReactionKey } from '../types';

export function MessagesPage() {
  const { t, lang } = usePreferences();
  const {
    onlineMap,
    lastSeenMap,
    refreshUnreadCount,
    sendTyping,
    subscribeWs,
    seedPeerPresence,
  } = useMessenger();
  const [searchParams, setSearchParams] = useSearchParams();

  const [conversations, setConversations] = useState<ConversationSummaryDTO[]>([]);
  const [loadingConvos, setLoadingConvos] = useState(true);
  const [peerFilter, setPeerFilter] = useState('');

  const initialPeerId = searchParams.get('user') ? Number(searchParams.get('user')) : null;
  const [activePeerId, setActivePeerId] = useState<number | null>(
    initialPeerId && Number.isInteger(initialPeerId) && initialPeerId > 0 ? initialPeerId : null
  );

  const [messages, setMessages] = useState<DirectMessageDTO[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);

  const [draft, setDraft] = useState(() => searchParams.get('draft') || '');
  const appliedDraftRef = useRef<string | null>(searchParams.get('draft'));
  const [replyTo, setReplyTo] = useState<DirectMessageDTO | null>(null);
  const [pendingShare, setPendingShare] = useState<ShareRatingSelection | null>(null);
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [sending, setSending] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [busyMsgId, setBusyMsgId] = useState<number | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);
  const peerTypingTimerRef = useRef<number | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      const res = await api.getConversations();
      setConversations(res.conversations);
      for (const c of res.conversations) {
        seedPeerPresence(c.peer.id, c.peer.online, c.peer.lastSeenAt);
      }
    } finally {
      setLoadingConvos(false);
    }
  }, [seedPeerPresence]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (initialPeerId && Number.isInteger(initialPeerId) && initialPeerId > 0) {
      setActivePeerId(initialPeerId);
    }
    const incomingDraft = searchParams.get('draft');
    if (incomingDraft && incomingDraft !== appliedDraftRef.current) {
      appliedDraftRef.current = incomingDraft;
      setDraft(incomingDraft);
    }
    if (incomingDraft) {
      const next = new URLSearchParams(searchParams);
      next.delete('draft');
      setSearchParams(next, { replace: true });
    }
  }, [initialPeerId, searchParams, setSearchParams]);

  const activeConversation = useMemo(
    () => conversations.find((c) => c.peer.id === activePeerId) || null,
    [conversations, activePeerId]
  );

  const loadMessages = useCallback(
    async (peerId: number) => {
      setLoadingMsgs(true);
      try {
        const res = await api.getConversationMessages(peerId);
        setMessages(res.messages);
        await api.markConversationRead(peerId);
        setConversations((prev) =>
          prev.map((c) => (c.peer.id === peerId ? { ...c, unreadCount: 0 } : c))
        );
        void refreshUnreadCount();
      } finally {
        setLoadingMsgs(false);
        window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
      }
    },
    [refreshUnreadCount]
  );

  useEffect(() => {
    setReplyTo(null);
    setEditingId(null);
    setPeerTyping(false);
    if (activePeerId) {
      setSearchParams({ user: String(activePeerId) }, { replace: true });
      window.scrollTo({ top: 0 });
      void loadMessages(activePeerId);
    }
  }, [activePeerId, loadMessages, setSearchParams]);

  useEffect(() => {
    return subscribeWs((ev: WsServerEvent) => {
      if (ev.type === 'typing' && ev.userId === activePeerId) {
        setPeerTyping(ev.isTyping);
        if (peerTypingTimerRef.current) window.clearTimeout(peerTypingTimerRef.current);
        if (ev.isTyping) {
          peerTypingTimerRef.current = window.setTimeout(() => setPeerTyping(false), 3500);
        }
      } else if (ev.type === 'message:new') {
        if (ev.peerId === activePeerId) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === ev.message.id)) return prev;
            return [...prev, ev.message];
          });
          setPeerTyping(false);
          if (!ev.message.isOwn && activePeerId) {
            void api.markConversationRead(activePeerId).then(() => refreshUnreadCount());
          }
          window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
        }
        void loadConversations();
      } else if (ev.type === 'message:updated') {
        if (ev.peerId === activePeerId) {
          setMessages((prev) => prev.map((m) => (m.id === ev.message.id ? ev.message : m)));
        }
        void loadConversations();
      } else if (ev.type === 'message:deleted') {
        if (ev.peerId === activePeerId) {
          setMessages((prev) =>
            prev
              .filter((m) => m.id !== ev.messageId)
              .map((m) => (m.replyTo?.id === ev.messageId ? { ...m, replyTo: null } : m))
          );
        }
        void loadConversations();
      } else if (ev.type === 'message:reaction') {
        if (ev.peerId === activePeerId) {
          setMessages((prev) =>
            prev.map((m) => (m.id === ev.messageId ? { ...m, reactions: ev.reactions } : m))
          );
        }
      } else if (ev.type === 'messages:read' && ev.byUserId === activePeerId) {
        setMessages((prev) => prev.map((m) => (m.isOwn ? { ...m, isRead: true } : m)));
      }
    });
  }, [activePeerId, loadConversations, refreshUnreadCount, subscribeWs]);

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!activePeerId) return;
    sendTyping(activePeerId, val.trim().length > 0);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      if (activePeerId) sendTyping(activePeerId, false);
    }, 2000);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePeerId || sending) return;
    if (!draft.trim() && !pendingShare) return;

    setSending(true);
    sendTyping(activePeerId, false);
    try {
      const res = await api.sendMessage(activePeerId, {
        body: draft.trim(),
        replyToMessageId: replyTo?.id ?? null,
        sharedRating: pendingShare
          ? {
              targetType: pendingShare.targetType,
              targetId: pendingShare.targetId,
              ownerId: pendingShare.ownerId,
            }
          : null,
      });
      setMessages((prev) =>
        prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]
      );
      setDraft('');
      setReplyTo(null);
      setPendingShare(null);
      void loadConversations();
      window.setTimeout(() => bottomRef.current?.scrollIntoView({ behavior: 'smooth' }), 40);
    } finally {
      setSending(false);
    }
  };

  const handleSaveEdit = async (messageId: number) => {
    const body = editDraft.trim();
    if (!body) return;
    setBusyMsgId(messageId);
    try {
      const res = await api.updateMessage(messageId, body);
      setMessages((prev) => prev.map((m) => (m.id === messageId ? res.message : m)));
      setEditingId(null);
      setEditDraft('');
    } finally {
      setBusyMsgId(null);
    }
  };

  const handleDeleteMessage = async (messageId: number) => {
    setBusyMsgId(messageId);
    try {
      await api.deleteMessage(messageId);
      setMessages((prev) =>
        prev
          .filter((m) => m.id !== messageId)
          .map((m) => (m.replyTo?.id === messageId ? { ...m, replyTo: null } : m))
      );
      if (replyTo?.id === messageId) setReplyTo(null);
      void loadConversations();
    } finally {
      setBusyMsgId(null);
    }
  };

  const handleToggleReaction = async (msg: DirectMessageDTO, emoji: ReactionKey) => {
    const currentMine = msg.reactions.find((r) => r.reacted)?.emoji || null;
    const nextEmoji = currentMine === emoji ? null : emoji;
    setBusyMsgId(msg.id);
    try {
      const res = await api.reactToMessage(msg.id, nextEmoji);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, reactions: res.reactions } : m))
      );
    } finally {
      setBusyMsgId(null);
    }
  };

  const formatLastSeen = (peerId: number, fallbackIso: string | null) => {
    if (onlineMap[peerId]) return t.chatOnline;
    const iso = lastSeenMap[peerId] || fallbackIso;
    if (!iso) return t.neverVisited;
    const diffSec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
    if (diffSec < 60) return `${t.chatLastSeenPrefix} ${t.justNow}`;
    const mins = Math.floor(diffSec / 60);
    if (mins < 60) return `${t.chatLastSeenPrefix} ${t.minAgo(mins)}`;
    const hrs = Math.floor(mins / 60);
    if (hrs < 24) return `${t.chatLastSeenPrefix} ${t.hrAgo(hrs)}`;
    return `${t.chatLastSeenPrefix} ${t.dayAgo(Math.floor(hrs / 24))}`;
  };

  const formatClock = (iso: string) => {
    try {
      return new Date(iso).toLocaleTimeString(lang === 'uk' ? 'uk-UA' : 'en-US', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  const filteredConversations = conversations.filter((c) => {
    const q = peerFilter.trim().toLowerCase().replace(/^@/, '');
    if (!q) return true;
    return (
      c.peer.displayName.toLowerCase().includes(q) ||
      c.peer.slug.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-6xl mx-auto">
      <div className="rounded-3xl bg-[#13151c] border border-white/[0.08] overflow-hidden grid grid-cols-1 md:grid-cols-12 min-h-[72vh] md:h-[76vh]">
        {/* Left Sidebar: Mutual Friends List */}
        <aside
          className={`md:col-span-4 lg:col-span-4 border-r border-white/[0.07] flex flex-col min-h-0 ${
            activePeerId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="p-4 border-b border-white/[0.07] space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h1 className="font-display text-lg font-bold text-[#f3efe6] flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-[#e09f5a]" />
                <span>{t.chatPageTitle}</span>
              </h1>
              <Link to="/friends" className="text-xs text-[#e09f5a] hover:underline">
                {t.navFriends}
              </Link>
            </div>
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={peerFilter}
                onChange={(e) => setPeerFilter(e.target.value)}
                placeholder={t.filterConnectionsPlaceholder}
                className="w-full h-9 pl-8 pr-3 rounded-xl bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-white/[0.05]">
            {loadingConvos ? (
              <div className="py-12 flex justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-[#e09f5a]" />
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#9ca3af] space-y-2">
                <p>{t.chatEmptyList}</p>
                <Link to="/search?type=users" className="text-[#e09f5a] font-semibold hover:underline inline-block">
                  {t.goToFriendsSearchBtn}
                </Link>
              </div>
            ) : (
              filteredConversations.map((c) => {
                const isSelected = c.peer.id === activePeerId;
                const isOnline = Boolean(onlineMap[c.peer.id]);
                const sharedTitle =
                  c.lastMessage && !c.lastMessage.body ? c.lastMessage.sharedRatingTitle : null;
                const previewText = c.lastMessage ? c.lastMessage.body : t.chatNoMessages;

                return (
                  <button
                    key={c.peer.id}
                    type="button"
                    onClick={() => setActivePeerId(c.peer.id)}
                    className={`w-full text-left p-3.5 flex items-center gap-3 transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#e09f5a]/12' : 'hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      {c.peer.avatarUrl ? (
                        <img
                          src={c.peer.avatarUrl}
                          alt={c.peer.displayName}
                          className="w-11 h-11 rounded-full object-cover border border-white/10"
                        />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-[#d95d4e]/25 text-[#e09f5a] font-bold text-sm flex items-center justify-center uppercase">
                          {c.peer.displayName.slice(0, 1)}
                        </div>
                      )}
                      {isOnline && (
                        <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#5fb38e] ring-2 ring-[#13151c]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-sm text-[#f3efe6] truncate">
                          {c.peer.displayName}
                        </span>
                        {c.unreadCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#d95d4e] text-white text-[10px] font-bold font-mono-num shrink-0">
                            {c.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#9ca3af] truncate mt-0.5">
                        {sharedTitle ? (
                          <span className="inline-flex items-center gap-1">
                            <Music2 className="w-3 h-3 shrink-0" />
                            <span className="truncate">{sharedTitle}</span>
                          </span>
                        ) : (
                          previewText
                        )}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Right Panel: Active 1-on-1 Chat */}
        <section
          className={`md:col-span-8 lg:col-span-8 flex flex-col min-h-0 bg-[#0b0c10]/45 ${
            activePeerId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activeConversation ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-2 text-[#9ca3af]">
              <MessageSquare className="w-10 h-10 text-[#4b5563]" />
              <p className="text-sm font-medium">{t.chatSelectFriendPrompt}</p>
            </div>
          ) : (
            <>
              {/* Chat Header */}
              <div className="px-4 py-3 border-b border-white/[0.08] bg-[#13151c] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActivePeerId(null);
                      setSearchParams({}, { replace: true });
                    }}
                    className="md:hidden w-8 h-8 rounded-lg bg-white/[0.05] flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
                  >
                    <ArrowLeft className="w-4 h-4" />
                  </button>
                  <Link to={`/users/${activeConversation.peer.slug}`} className="relative shrink-0">
                    {activeConversation.peer.avatarUrl ? (
                      <img
                        src={activeConversation.peer.avatarUrl}
                        alt={activeConversation.peer.displayName}
                        className="w-10 h-10 rounded-full object-cover border border-white/10"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#d95d4e]/25 text-[#e09f5a] font-bold text-sm flex items-center justify-center uppercase">
                        {activeConversation.peer.displayName.slice(0, 1)}
                      </div>
                    )}
                    {onlineMap[activeConversation.peer.id] && (
                      <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-[#5fb38e] ring-2 ring-[#13151c]" />
                    )}
                  </Link>
                  <div className="min-w-0">
                    <Link
                      to={`/users/${activeConversation.peer.slug}`}
                      className="font-semibold text-sm text-[#f3efe6] hover:text-[#e09f5a] truncate block transition-colors"
                    >
                      {activeConversation.peer.displayName}
                    </Link>
                    <div className="text-[11px] truncate">
                      {peerTyping ? (
                        <span className="text-[#e09f5a] font-medium animate-pulse">{t.chatTyping}</span>
                      ) : onlineMap[activeConversation.peer.id] ? (
                        <span className="text-[#5fb38e] font-medium">{t.chatOnline}</span>
                      ) : (
                        <span className="text-[#9ca3af]">
                          {formatLastSeen(activeConversation.peer.id, activeConversation.peer.lastSeenAt)}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-num text-xs text-[#6b7280] hidden sm:inline">
                    @{activeConversation.peer.slug}
                  </span>
                  <button
                    type="button"
                    title={lang === 'uk' ? 'Поскаржитись на діалог' : 'Report user'}
                    onClick={async () => {
                      const reason = window.prompt(
                        lang === 'uk' ? 'Причина скарги (мін. 3 символи):' : 'Report reason (min 3 chars):'
                      );
                      if (!reason || reason.trim().length < 3) return;
                      await api.createReport({
                        targetUserId: activeConversation.peer.id,
                        targetType: 'message',
                        reason: reason.trim(),
                      });
                    }}
                    className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#e09f5a] hover:bg-white/10 cursor-pointer"
                  >
                    <Flag className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    title={lang === 'uk' ? 'Заблокувати користувача' : 'Block user'}
                    onClick={async () => {
                      await api.blockUser(activeConversation.peer.slug || activeConversation.peer.id);
                      setConversations((prev) =>
                        prev.filter((c) => c.peer.id !== activeConversation.peer.id)
                      );
                      setActivePeerId(null);
                      setSearchParams({}, { replace: true });
                    }}
                    className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#f87171] hover:bg-white/10 cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 overflow-y-auto p-3 sm:p-5 space-y-3">
                {loadingMsgs ? (
                  <div className="py-12 flex justify-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[#e09f5a]" />
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-12 text-center text-xs sm:text-sm text-[#9ca3af]">
                    {t.chatNoMessages}
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isEditing = editingId === msg.id;
                    const busy = busyMsgId === msg.id;
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${msg.isOwn ? 'justify-end' : 'justify-start'}`}
                      >
                        <div
                          className={`group max-w-[85%] sm:max-w-[72%] rounded-2xl p-3 border space-y-2 ${
                            msg.isOwn
                              ? 'bg-[#d95d4e]/15 border-[#d95d4e]/35'
                              : 'bg-[#13151c] border-white/[0.08]'
                          }`}
                        >
                          {msg.replyTo && (
                            <div className="pl-2.5 border-l-2 border-[#e09f5a]/70 text-[11px] text-[#9ca3af] truncate">
                              <span className="font-semibold text-[#e09f5a]">
                                {msg.replyTo.senderName}:
                              </span>{' '}
                              {msg.replyTo.body || msg.replyTo.sharedRatingTitle}
                            </div>
                          )}

                          {msg.sharedRating && (
                            <Link
                              to={
                                msg.sharedRating.releaseSlug
                                  ? `/releases/${msg.sharedRating.releaseSlug}`
                                  : `/users/${msg.sharedRating.ownerSlug}?tab=${
                                      msg.sharedRating.targetType === 'song' ? 'songs' : 'releases'
                                    }&q=${encodeURIComponent(msg.sharedRating.title)}`
                              }
                              className="block rounded-xl bg-[#0b0c10]/75 hover:bg-[#0b0c10] border border-white/10 p-2.5 space-y-1.5 transition-colors"
                            >
                              <div className="flex items-center justify-between gap-2.5">
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#1a1d27] shrink-0 flex items-center justify-center">
                                    {msg.sharedRating.coverUrl ? (
                                      <img
                                        src={msg.sharedRating.coverUrl}
                                        alt={msg.sharedRating.title}
                                        className="w-full h-full object-cover"
                                      />
                                    ) : msg.sharedRating.targetType === 'song' ? (
                                      <Music2 className="w-4 h-4 text-[#6b7280]" />
                                    ) : (
                                      <Disc3 className="w-4 h-4 text-[#6b7280]" />
                                    )}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs font-bold text-[#f3efe6] truncate">
                                      {msg.sharedRating.title}
                                    </div>
                                    <div className="text-[11px] text-[#9ca3af] truncate">
                                      {msg.sharedRating.artistName} • @{msg.sharedRating.ownerSlug}
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1 shrink-0">
                                  <span className="px-2 py-0.5 rounded-lg bg-[#e09f5a]/20 border border-[#e09f5a]/40 text-[#e09f5a] font-mono-num text-xs font-bold">
                                    {msg.sharedRating.rating}/100
                                  </span>
                                  <ExternalLink className="w-3 h-3 text-[#6b7280]" />
                                </div>
                              </div>
                              {msg.sharedRating.note && (
                                <p className="text-[11px] text-[#d1d5db] italic line-clamp-2">
                                  “{msg.sharedRating.note}”
                                </p>
                              )}
                            </Link>
                          )}

                          {isEditing ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value)}
                                maxLength={2000}
                                className="flex-1 h-8 px-2.5 rounded-lg bg-[#0b0c10] border border-[#e09f5a]/50 text-xs text-[#f3efe6] focus:outline-none"
                              />
                              <button
                                type="button"
                                disabled={busy || !editDraft.trim()}
                                onClick={() => void handleSaveEdit(msg.id)}
                                className="h-8 px-2 rounded-lg bg-[#5fb38e] text-[#0b0c10] text-xs font-bold cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingId(null);
                                  setEditDraft('');
                                }}
                                className="h-8 px-2 rounded-lg bg-white/[0.06] text-xs text-[#9ca3af] cursor-pointer"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : msg.body ? (
                            <p className="text-xs sm:text-sm text-[#f3efe6] whitespace-pre-wrap break-words leading-relaxed">
                              {msg.body}
                            </p>
                          ) : null}

                          <div className="flex items-center justify-between gap-2 flex-wrap pt-0.5">
                            <ReactionBar
                              reactions={msg.reactions}
                              onReact={(emoji) => void handleToggleReaction(msg, emoji)}
                              disabled={busy}
                              compact
                              align={msg.isOwn ? 'end' : 'start'}
                            />

                            <div className="flex items-center gap-1.5 text-[10px] text-[#9ca3af]">
                              <button
                                type="button"
                                onClick={() => setReplyTo(msg)}
                                title={t.replyBtn}
                                className="p-1 rounded hover:bg-white/10 text-[#9ca3af] hover:text-[#e09f5a] cursor-pointer"
                              >
                                <Reply className="w-3 h-3" />
                              </button>
                              {msg.isOwn && !isEditing && (
                                <>
                                  {msg.body && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingId(msg.id);
                                        setEditDraft(msg.body);
                                      }}
                                      title={t.editBtn}
                                      className="p-1 rounded hover:bg-white/10 text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
                                    >
                                      <Pencil className="w-3 h-3" />
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() => void handleDeleteMessage(msg.id)}
                                    title={t.deleteBtn}
                                    className="p-1 rounded hover:bg-[#d95d4e]/20 text-[#9ca3af] hover:text-[#e87c6f] cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </>
                              )}
                              {msg.editedAt && <span className="italic">{t.editedBadge}</span>}
                              <span className="font-mono-num">{formatClock(msg.createdAt)}</span>
                              {msg.isOwn &&
                                (msg.isRead ? (
                                  <CheckCheck className="w-3.5 h-3.5 text-[#5fb38e]" />
                                ) : (
                                  <Check className="w-3.5 h-3.5 text-[#9ca3af]" />
                                ))}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => void handleSend(e)}
                className="p-3 sm:p-4 border-t border-white/[0.08] bg-[#13151c] space-y-2"
              >
                {replyTo && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#e09f5a]/10 border border-[#e09f5a]/30 text-xs">
                    <div className="min-w-0 truncate text-[#d1d5db]">
                      <span className="font-semibold text-[#e09f5a]">{t.replyingToLabel}:</span>{' '}
                      {replyTo.body ||
                        (replyTo.sharedRating
                          ? `${replyTo.sharedRating.title} (${replyTo.sharedRating.rating}/100)`
                          : '')}
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {pendingShare && (
                  <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-[#5fb38e]/10 border border-[#5fb38e]/30 text-xs">
                    <div className="min-w-0 truncate text-[#d1d5db]">
                      <span className="font-semibold text-[#5fb38e]">{t.chatSharedScoreLabel}:</span>{' '}
                      {pendingShare.title} — {pendingShare.artistName} ({pendingShare.rating}/100)
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingShare(null)}
                      className="text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShareModalOpen(true)}
                    title={t.chatShareRatingBtn}
                    className="h-10 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#e09f5a] inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                  >
                    <Share2 className="w-4 h-4" />
                    <span className="hidden sm:inline">{t.chatShareRatingBtn}</span>
                  </button>
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    maxLength={2000}
                    placeholder={t.chatMessagePlaceholder}
                    className="flex-1 h-10 px-3.5 rounded-xl bg-[#0b0c10] border border-white/15 focus:border-[#e09f5a]/60 text-xs sm:text-sm text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={sending || (!draft.trim() && !pendingShare)}
                    className="h-10 px-4 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] disabled:opacity-40 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      </div>

      <ShareRatingModal
        open={shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        onSelect={(sel) => setPendingShare(sel)}
      />
    </div>
  );
}
