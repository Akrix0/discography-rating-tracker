import { useCallback, useEffect, useState } from 'react';
import { Check, Loader2, MessageCircle, Pencil, Reply, Send, Trash2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import type { RatingCommentDTO, ReactionKey, ReactionSummary } from '../types';
import { ReactionBar } from './AppleEmoji';

interface RatingInteractionsProps {
  ownerId: number;
  targetType: 'song' | 'release';
  targetId: number;
  initialReactions?: ReactionSummary[];
  initialCommentCount?: number;
  defaultOpen?: boolean;
  inlineCompact?: boolean;
}

export function RatingInteractions({
  ownerId,
  targetType,
  targetId,
  initialReactions = [],
  initialCommentCount = 0,
  defaultOpen = false,
  inlineCompact = false,
}: RatingInteractionsProps) {
  const { user } = useAuth();
  const { t, lang } = usePreferences();

  const [reactions, setReactions] = useState<ReactionSummary[]>(initialReactions);
  const [commentCount, setCommentCount] = useState<number>(initialCommentCount);
  const [open, setOpen] = useState(defaultOpen);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useState(false);
  const [comments, setComments] = useState<RatingCommentDTO[]>([]);

  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<RatingCommentDTO | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [reactingBusy, setReactingBusy] = useState(false);

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [busyCommentId, setBusyCommentId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setReactions(initialReactions);
    setCommentCount(initialCommentCount);
  }, [initialReactions, initialCommentCount, ownerId, targetId]);

  const loadInteractions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getRatingInteractions(ownerId, targetType, targetId);
      setReactions(res.reactions);
      setComments(res.comments);
      setCommentCount(res.comments.length);
      setLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorText);
    } finally {
      setLoading(false);
    }
  }, [ownerId, targetType, targetId, t.errorText]);

  useEffect(() => {
    if (open && !loaded) {
      void loadInteractions();
    }
  }, [open, loaded, loadInteractions]);

  const handleToggleRatingReaction = async (emoji: ReactionKey) => {
    setReactingBusy(true);
    try {
      const currentMine = reactions.find((r) => r.reacted)?.emoji || null;
      const nextEmoji = currentMine === emoji ? null : emoji;
      const res = await api.reactToRating(ownerId, targetType, targetId, nextEmoji);
      setReactions(res.reactions);
    } finally {
      setReactingBusy(false);
    }
  };

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const content = draft.trim();
    if (!content || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.createRatingComment(
        ownerId,
        targetType,
        targetId,
        content,
        replyTo?.id ?? null
      );
      setComments((prev) => [...prev, res.comment]);
      setCommentCount((c) => c + 1);
      setDraft('');
      setReplyTo(null);
      setLoaded(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.errorText);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (commentId: number) => {
    const content = editDraft.trim();
    if (!content) return;
    setBusyCommentId(commentId);
    try {
      const res = await api.updateRatingComment(commentId, content);
      setComments((prev) =>
        prev.map((c) => (c.id === commentId ? res.comment : c))
      );
      setEditingId(null);
      setEditDraft('');
    } finally {
      setBusyCommentId(null);
    }
  };

  const handleDeleteComment = async (commentId: number) => {
    setBusyCommentId(commentId);
    try {
      await api.deleteRatingComment(commentId);
      setComments((prev) =>
        prev
          .filter((c) => c.id !== commentId)
          .map((c) => (c.replyTo?.id === commentId ? { ...c, replyTo: null } : c))
      );
      setCommentCount((c) => Math.max(0, c - 1));
      if (replyTo?.id === commentId) setReplyTo(null);
    } finally {
      setBusyCommentId(null);
    }
  };

  const handleToggleCommentReaction = async (comment: RatingCommentDTO, emoji: ReactionKey) => {
    const currentMine = comment.reactions.find((r) => r.reacted)?.emoji || null;
    const nextEmoji = currentMine === emoji ? null : emoji;
    setBusyCommentId(comment.id);
    try {
      const res = await api.reactToComment(comment.id, nextEmoji);
      setComments((prev) =>
        prev.map((c) => (c.id === comment.id ? { ...c, reactions: res.reactions } : c))
      );
    } finally {
      setBusyCommentId(null);
    }
  };

  const formatTime = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(lang === 'uk' ? 'uk-UA' : 'en-US', {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '';
    }
  };

  return (
    <div className={inlineCompact ? 'pt-1 space-y-2' : 'pt-2 border-t border-white/[0.06] space-y-2.5'}>
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <ReactionBar
          reactions={reactions}
          onReact={(emoji) => {
            if (user) void handleToggleRatingReaction(emoji);
          }}
          disabled={reactingBusy || !user}
          compact
        />

        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`px-2 py-0.5 rounded-full text-[11px] font-medium border inline-flex items-center gap-1 transition-colors cursor-pointer ${
            open
              ? 'bg-[#e09f5a]/15 text-[#e09f5a] border-[#e09f5a]/35'
              : 'bg-white/[0.04] hover:bg-white/[0.09] text-[#9ca3af] hover:text-[#f3efe6] border-white/10'
          }`}
        >
          <MessageCircle className="w-3 h-3" />
          {!inlineCompact && <span>{t.commentsLabel}</span>}
          {(commentCount > 0 || inlineCompact) && (
            <span className="font-mono-num font-bold text-[#f3efe6]">{commentCount}</span>
          )}
        </button>
      </div>

      {open && (
        <div className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.07] p-3 space-y-3">
          {loading && !loaded ? (
            <div className="py-3 flex justify-center">
              <Loader2 className="w-4 h-4 animate-spin text-[#e09f5a]" />
            </div>
          ) : comments.length === 0 ? (
            <p className="text-xs text-[#6b7280] text-center py-1">{t.noCommentsYet}</p>
          ) : (
            <div className="space-y-2.5">
              {comments.map((c) => {
                const isEditing = editingId === c.id;
                const busy = busyCommentId === c.id;
                return (
                  <div
                    key={c.id}
                    className="rounded-xl bg-[#13151c]/80 border border-white/[0.06] p-2.5 space-y-1.5"
                  >
                    {c.replyTo && (
                      <div className="pl-2.5 border-l-2 border-[#e09f5a]/60 text-[11px] text-[#9ca3af] truncate">
                        <span className="font-semibold text-[#e09f5a]">
                          @{c.replyTo.authorSlug}
                        </span>
                        : {c.replyTo.content}
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {c.author.avatarUrl ? (
                          <img
                            src={c.author.avatarUrl}
                            alt={c.author.displayName}
                            className="w-6 h-6 rounded-full object-cover shrink-0 border border-white/10"
                          />
                        ) : (
                          <div className="w-6 h-6 rounded-full bg-[#d95d4e]/25 text-[#e09f5a] text-[10px] font-bold flex items-center justify-center uppercase shrink-0">
                            {c.author.displayName.slice(0, 1)}
                          </div>
                        )}
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          <span className="text-xs font-semibold text-[#f3efe6] truncate">
                            {c.author.displayName}
                          </span>
                          <span className="font-mono-num text-[10px] text-[#6b7280]">
                            @{c.author.slug}
                          </span>
                          <span className="text-[10px] text-[#6b7280]">
                            {formatTime(c.createdAt)}
                          </span>
                          {c.edited && (
                            <span className="text-[10px] text-[#9ca3af] italic">
                              ({t.editedBadge})
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setReplyTo(c)}
                          title={t.replyBtn}
                          className="p-1 rounded-lg text-[#9ca3af] hover:text-[#e09f5a] hover:bg-white/[0.06] transition-colors cursor-pointer"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                        {c.isOwn && !isEditing && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(c.id);
                                setEditDraft(c.content);
                              }}
                              title={t.editBtn}
                              className="p-1 rounded-lg text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/[0.06] transition-colors cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleDeleteComment(c.id)}
                              title={t.deleteBtn}
                              className="p-1 rounded-lg text-[#9ca3af] hover:text-[#e87c6f] hover:bg-[#d95d4e]/15 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="flex items-center gap-2 pt-1">
                        <input
                          type="text"
                          value={editDraft}
                          onChange={(e) => setEditDraft(e.target.value)}
                          maxLength={1000}
                          className="flex-1 h-8 px-2.5 rounded-lg bg-[#0b0c10] border border-[#e09f5a]/50 text-xs text-[#f3efe6] focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busy || !editDraft.trim()}
                          onClick={() => void handleSaveEdit(c.id)}
                          className="h-8 px-2.5 rounded-lg bg-[#5fb38e] text-[#0b0c10] text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>{t.saveBtn}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(null);
                            setEditDraft('');
                          }}
                          className="h-8 px-2 rounded-lg bg-white/[0.05] text-xs text-[#9ca3af] hover:text-[#f3efe6] cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <p className="text-xs sm:text-[13px] text-[#e5e0d5] whitespace-pre-wrap break-words leading-relaxed">
                        {c.content}
                      </p>
                    )}

                    <div className="pt-0.5">
                      <ReactionBar
                        reactions={c.reactions}
                        onReact={(emoji) => {
                          if (user) void handleToggleCommentReaction(c, emoji);
                        }}
                        disabled={busy || !user}
                        compact
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {error && <div className="text-xs text-[#e87c6f]">{error}</div>}

          {user ? (
            <form onSubmit={(e) => void handleSendComment(e)} className="space-y-2">
              {replyTo && (
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#e09f5a]/10 border border-[#e09f5a]/30 text-xs">
                  <div className="min-w-0 truncate text-[#d1d5db]">
                    <span className="text-[#e09f5a] font-semibold">
                      {t.replyingToLabel} @{replyTo.author.slug}:
                    </span>{' '}
                    {replyTo.content}
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTo(null)}
                    className="text-[#9ca3af] hover:text-[#f3efe6] shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={1000}
                  placeholder={t.writeCommentPlaceholder}
                  className="flex-1 h-9 px-3 rounded-xl bg-[#13151c] border border-white/10 focus:border-[#e09f5a]/60 text-xs sm:text-sm text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submitting || !draft.trim()}
                  className="h-9 px-3.5 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors cursor-pointer"
                >
                  {submitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </form>
          ) : (
            <div className="text-[11px] text-[#9ca3af] flex items-center justify-between gap-2 pt-1">
              <span>
                {lang === 'uk'
                  ? 'Увійдіть, щоб залишати коментарі та реакції.'
                  : 'Sign in to leave comments and reactions.'}
              </span>
              <Link to="/login" className="text-[#e09f5a] hover:underline font-semibold shrink-0">
                {t.signIn}
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
