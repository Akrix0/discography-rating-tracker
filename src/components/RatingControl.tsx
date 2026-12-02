import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  History,
  Loader2,
  MessageSquare,
  Plus,
  RotateCcw,
  Save,
  Sliders,
  Tag,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useAutoSave, type SaveStatus } from '../hooks/useAutoSave';
import { usePreferences } from '../context/PreferencesContext';
import { formatRelativeRatedAt } from '../utils/formatRelativeTime';
import type { RatingCriteria, RatingHistoryItem, UserTag } from '../types';
import { Tooltip } from './Tooltip';

interface RatingControlProps {
  rating: number | null;
  note: string;
  onSaveRating: (
    rating: number | null,
    options?: { criteria?: RatingCriteria | null; reason?: string }
  ) => Promise<unknown>;
  onSaveNote: (note: string) => Promise<unknown>;
  onUpdated?: (next: {
    rating?: number | null;
    note?: string;
    criteria?: RatingCriteria | null;
    tags?: UserTag[];
  }) => void;
  compact?: boolean;
  notePlaceholder?: string;
  historyTarget?: { type: 'song' | 'release'; id: number };
  initialCriteria?: RatingCriteria | null;
  initialTags?: UserTag[];
}

const PRESET_TAGS = {
  uk: ['нічний', 'енергійний', 'текст', 'продакшн', 'ностальгія', 'гітарний', 'вокал'],
  en: ['night', 'energetic', 'lyrics', 'production', 'nostalgia', 'guitar', 'vocals'],
};

const SONG_CRITERIA_META = [
  { key: 'vocals', uk: 'Вокал', en: 'Vocals' },
  { key: 'instrumental', uk: 'Музика', en: 'Instrumental' },
  { key: 'lyrics', uk: 'Текст', en: 'Lyrics' },
  { key: 'atmosphere', uk: 'Атмосфера', en: 'Atmosphere' },
] as const;

const RELEASE_CRITERIA_META = [
  { key: 'cohesion', uk: 'Цілісність', en: 'Cohesion' },
  { key: 'production', uk: 'Продакшн', en: 'Production' },
  { key: 'lyrics', uk: 'Тексти', en: 'Lyrics' },
  { key: 'replayability', uk: 'Переслух.', en: 'Replayability' },
] as const;

function combineStatus(a: SaveStatus, b: SaveStatus): SaveStatus {
  if (a === 'error' || b === 'error') return 'error';
  if (a === 'saving' || b === 'saving') return 'saving';
  if (a === 'saved' || b === 'saved') return 'saved';
  return 'idle';
}

function ratingColor(val: number | null): string {
  if (val === null) return '#4b5563';
  if (val >= 85) return '#5fb38e';
  if (val >= 65) return '#e09f5a';
  if (val >= 40) return '#d97757';
  return '#d95d4e';
}

export function RatingControl({
  rating: initialRating,
  note: initialNote,
  onSaveRating,
  onSaveNote,
  onUpdated,
  compact = false,
  notePlaceholder,
  historyTarget,
  initialCriteria = null,
  initialTags = [],
}: RatingControlProps) {
  const { t, lang, theme } = usePreferences();
  const [rating, setRating] = useState<number | null>(initialRating);
  const [inputValue, setInputValue] = useState<string>(
    initialRating !== null ? String(initialRating) : ''
  );
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyItems, setHistoryItems] = useState<RatingHistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [criteriaOpen, setCriteriaOpen] = useState(false);
  const [criteria, setCriteria] = useState<RatingCriteria>(initialCriteria || {});
  const [tagsOpen, setTagsOpen] = useState(false);
  const [tags, setTags] = useState<UserTag[]>(initialTags);
  const [allUserTags, setAllUserTags] = useState<UserTag[]>([]);
  const [newTagName, setNewTagName] = useState('');
  const [tagBusy, setTagBusy] = useState(false);

  // Smart note state (never overwritten mid-typing)
  const [note, setNote] = useState<string>(initialNote);
  const [noteStatus, setNoteStatus] = useState<SaveStatus>('idle');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [isNoteFocused, setIsNoteFocused] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lastSavedNoteRef = useRef<string>(initialNote);
  const latestNoteRef = useRef<string>(initialNote);
  const isFocusedRef = useRef<boolean>(false);
  const hasTypedSinceFocusRef = useRef<boolean>(false);
  const lastKeystrokeAtRef = useRef<number>(0);
  const mouseAnchorRef = useRef<{ x: number; y: number } | null>(null);
  const savingNoteInFlightRef = useRef<boolean>(false);
  const noteFadeTimerRef = useRef<number | null>(null);
  const onSaveNoteRef = useRef(onSaveNote);
  onSaveNoteRef.current = onSaveNote;
  const onUpdatedRef = useRef(onUpdated);
  onUpdatedRef.current = onUpdated;

  useEffect(() => {
    setRating(initialRating);
    setInputValue(initialRating !== null ? String(initialRating) : '');
  }, [initialRating]);

  useEffect(() => {
    setCriteria(initialCriteria || {});
  }, [initialCriteria]);

  useEffect(() => {
    setTags(initialTags || []);
  }, [initialTags]);

  const loadHistory = useCallback(async () => {
    if (!historyTarget) return;
    setHistoryLoading(true);
    try {
      const res = await api.getRatingHistory(historyTarget.type, historyTarget.id);
      setHistoryItems(res.history);
    } catch {
      // ignore
    } finally {
      setHistoryLoading(false);
    }
  }, [historyTarget]);

  const loadAllTags = useCallback(async () => {
    try {
      const res = await api.getTags();
      setAllUserTags(res.tags);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!isFocusedRef.current && latestNoteRef.current === lastSavedNoteRef.current) {
      setNote(initialNote);
      lastSavedNoteRef.current = initialNote;
      latestNoteRef.current = initialNote;
    }
  }, [initialNote]);

  useEffect(() => {
    return () => {
      if (noteFadeTimerRef.current !== null) {
        window.clearTimeout(noteFadeTimerRef.current);
      }
    };
  }, []);

  // Auto-resize textarea cleanly to full content height and keep it permanently
  const syncTextareaHeight = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    const minH = compact ? 48 : 74;
    el.style.height = 'auto';
    el.style.height = `${Math.max(minH, el.scrollHeight + 2)}px`;
  }, [compact]);

  useLayoutEffect(() => {
    syncTextareaHeight();
  }, [note, syncTextareaHeight]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      syncTextareaHeight();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [syncTextareaHeight]);

  const ratingSaver = useAutoSave<number | null>(async (val) => {
    const hasCrit = Object.keys(criteria).length > 0;
    await onSaveRating(val, hasCrit ? { criteria } : undefined);
    onUpdatedRef.current?.({ rating: val });
    if (historyOpen) void loadHistory();
  }, 320);

  const handleCriteriaSave = async (nextCrit: RatingCriteria, nextRatingVal?: number | null) => {
    const clean: RatingCriteria = {};
    for (const [k, v] of Object.entries(nextCrit)) {
      if (Number.isInteger(v) && v >= 0 && v <= 100) clean[k] = v;
    }
    const targetRating = nextRatingVal !== undefined ? nextRatingVal : rating;
    await onSaveRating(targetRating, { criteria: Object.keys(clean).length > 0 ? clean : null });
    onUpdatedRef.current?.({
      ...(nextRatingVal !== undefined ? { rating: nextRatingVal } : {}),
      criteria: Object.keys(clean).length > 0 ? clean : null,
    });
    if (historyOpen) void loadHistory();
  };

  const handleToggleTagById = async (tag: UserTag) => {
    if (!historyTarget || tagBusy) return;
    setTagBusy(true);
    try {
      const exists = tags.some((x) => x.id === tag.id);
      const nextIds = exists
        ? tags.filter((x) => x.id !== tag.id).map((x) => x.id)
        : [...tags.map((x) => x.id), tag.id].slice(0, 5);
      const res = await api.setRatingTags(historyTarget.type, historyTarget.id, nextIds);
      setTags(res.tags);
      onUpdatedRef.current?.({ tags: res.tags });
    } finally {
      setTagBusy(false);
    }
  };

  const handleAddTagByName = async (rawName: string) => {
    if (!historyTarget || tagBusy) return;
    const clean = rawName.trim().slice(0, 24);
    if (!clean) return;
    setTagBusy(true);
    try {
      const { tag } = await api.createTag(clean);
      setAllUserTags((prev) => (prev.some((t0) => t0.id === tag.id) ? prev : [...prev, tag]));
      if (!tags.some((x) => x.id === tag.id)) {
        const nextIds = [...tags.map((x) => x.id), tag.id].slice(0, 5);
        const res = await api.setRatingTags(historyTarget.type, historyTarget.id, nextIds);
        setTags(res.tags);
        onUpdatedRef.current?.({ tags: res.tags });
      }
      setNewTagName('');
    } finally {
      setTagBusy(false);
    }
  };

  const commitNoteSave = useCallback(async () => {
    const valToSave = latestNoteRef.current;
    if (savingNoteInFlightRef.current) return;
    if (valToSave === lastSavedNoteRef.current) {
      hasTypedSinceFocusRef.current = false;
      return;
    }

    savingNoteInFlightRef.current = true;
    hasTypedSinceFocusRef.current = false;
    mouseAnchorRef.current = null;
    setNoteStatus('saving');
    setNoteError(null);

    try {
      await onSaveNoteRef.current(valToSave);
      lastSavedNoteRef.current = valToSave;
      onUpdatedRef.current?.({ note: valToSave });
      setNoteStatus('saved');
      if (noteFadeTimerRef.current !== null) window.clearTimeout(noteFadeTimerRef.current);
      noteFadeTimerRef.current = window.setTimeout(() => {
        setNoteStatus((prev) => (prev === 'saved' ? 'idle' : prev));
      }, 2400);
    } catch (err) {
      setNoteStatus('error');
      setNoteError(err instanceof Error ? err.message : t.errorText);
    } finally {
      savingNoteInFlightRef.current = false;
    }
  }, [t.errorText]);

  // Save on pointer movement after user stops typing on laptop/desktop
  useEffect(() => {
    if (!isNoteFocused) {
      mouseAnchorRef.current = null;
      return;
    }

    const onWindowMouseMove = (e: MouseEvent) => {
      if (!hasTypedSinceFocusRef.current) return;
      if (latestNoteRef.current === lastSavedNoteRef.current) return;
      if (Date.now() - lastKeystrokeAtRef.current < 350) {
        mouseAnchorRef.current = null;
        return;
      }
      if (!mouseAnchorRef.current) {
        mouseAnchorRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
      const dist = Math.hypot(
        e.clientX - mouseAnchorRef.current.x,
        e.clientY - mouseAnchorRef.current.y
      );
      if (dist >= 8) {
        mouseAnchorRef.current = null;
        void commitNoteSave();
      }
    };

    window.addEventListener('mousemove', onWindowMouseMove, { passive: true });
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
    };
  }, [isNoteFocused, commitNoteSave]);

  const combinedStatus = combineStatus(ratingSaver.status, noteStatus);
  const isNoteDirty = note !== lastSavedNoteRef.current;

  const handleSliderChange = (rawVal: string) => {
    const num = Math.max(0, Math.min(100, Math.round(Number(rawVal))));
    setRating(num);
    setInputValue(String(num));
    ratingSaver.scheduleSave(num);
  };

  const handleNumberChange = (rawVal: string) => {
    setInputValue(rawVal);
    const trimmed = rawVal.trim();
    if (trimmed === '') {
      setRating(null);
      ratingSaver.scheduleSave(null);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isNaN(parsed)) return;
    const clamped = Math.max(0, Math.min(100, Math.round(parsed)));
    setRating(clamped);
    if (String(clamped) !== trimmed) {
      setInputValue(String(clamped));
    }
    ratingSaver.scheduleSave(clamped);
  };

  const handleClearRating = () => {
    setRating(null);
    setInputValue('');
    ratingSaver.flushSave(null);
  };

  const handleNoteChange = (val: string) => {
    setNote(val);
    latestNoteRef.current = val;
    hasTypedSinceFocusRef.current = true;
    lastKeystrokeAtRef.current = Date.now();
    mouseAnchorRef.current = null;
    if (noteStatus === 'saved' || noteStatus === 'error') {
      setNoteStatus('idle');
    }
  };

  const fillPercent = rating !== null ? rating : 0;
  const activeColor = ratingColor(rating);
  const neutralTrack = theme === 'light' ? 'rgba(24,24,27,0.14)' : 'rgba(255,255,255,0.12)';

  return (
    <div className="flex flex-col gap-2 w-full min-w-0">
      <div className="flex items-center justify-between gap-2 text-[11px] leading-none min-w-0">
        <span className="text-[#9ca3af] font-medium truncate">{t.ratingLabel}</span>
        <div className="flex items-center justify-end shrink-0">
          {combinedStatus === 'saving' && (
            <span className="inline-flex items-center gap-1 text-[#e09f5a]">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>{t.savingText}</span>
            </span>
          )}
          {combinedStatus === 'saved' && (
            <span className="inline-flex items-center gap-1 text-[#5fb38e]">
              <Check className="w-3 h-3" />
              <span>{t.savedText}</span>
            </span>
          )}
          {combinedStatus === 'error' && (
            <button
              type="button"
              onClick={() => {
                if (ratingSaver.status === 'error') ratingSaver.retry();
                if (noteStatus === 'error') void commitNoteSave();
              }}
              className="inline-flex items-center gap-1 text-[#d95d4e] hover:underline"
              title={ratingSaver.errorMessage || noteError || t.errorText}
            >
              <AlertCircle className="w-3 h-3" />
              <span>{t.errorText}</span>
            </button>
          )}
          {combinedStatus === 'idle' && (
            <span className={isNoteDirty ? 'text-[#e09f5a]' : 'text-[#6b7280]'}>
              {isNoteDirty
                ? t.unsavedNoteText
                : rating === null
                ? t.unratedText
                : t.autoSaveText}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 sm:gap-2.5 w-full min-w-0">
        <div className="flex-1 min-w-[80px] flex items-center">
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            aria-label="Rating 0-100"
            value={rating !== null ? rating : 50}
            onChange={(e) => handleSliderChange(e.target.value)}
            onMouseUp={() => ratingSaver.flushSave()}
            onTouchEnd={() => ratingSaver.flushSave()}
            className="rating-slider w-full"
            style={{
              background:
                rating !== null
                  ? `linear-gradient(to right, ${activeColor} 0%, ${activeColor} ${fillPercent}%, ${neutralTrack} ${fillPercent}%, ${neutralTrack} 100%)`
                  : neutralTrack,
            }}
          />
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <div className="relative flex items-center">
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              aria-label="Numeric rating"
              placeholder="—"
              value={inputValue}
              onChange={(e) => handleNumberChange(e.target.value)}
              onBlur={() => ratingSaver.flushSave()}
              className="no-spinner font-mono-num w-12 sm:w-16 h-8 sm:h-9 px-1.5 sm:px-2 text-center text-xs sm:text-sm font-semibold rounded-lg bg-[#0b0c10] border border-white/15 text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a] transition-colors"
              style={
                rating !== null
                  ? { borderColor: `${activeColor}66`, color: activeColor }
                  : undefined
              }
            />
            <span className="ml-1 text-[11px] font-mono-num text-[#6b7280]">/100</span>
          </div>

          {rating !== null && (
            <Tooltip content={t.clearRatingTitle} align="end">
              <button
                type="button"
                onClick={handleClearRating}
                aria-label={t.clearRatingTitle}
                className="w-7 h-7 rounded-md flex items-center justify-center text-[#6b7280] hover:text-[#f3efe6] hover:bg-white/10 transition-all active:scale-[0.96] shrink-0 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </Tooltip>
          )}
        </div>
      </div>

      <div className="space-y-1.5 min-w-0">
        <div className="relative flex items-start gap-2 min-w-0">
          <MessageSquare className="w-3.5 h-3.5 text-[#6b7280] mt-2.5 shrink-0" />
          <textarea
            ref={textareaRef}
            rows={1}
            value={note}
            placeholder={notePlaceholder || t.songNotePlaceholder}
            onFocus={() => {
              isFocusedRef.current = true;
              setIsNoteFocused(true);
              mouseAnchorRef.current = null;
            }}
            onChange={(e) => handleNoteChange(e.target.value)}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                e.preventDefault();
                void commitNoteSave();
              }
            }}
            onBlur={() => {
              isFocusedRef.current = false;
              setIsNoteFocused(false);
              mouseAnchorRef.current = null;
              void commitNoteSave();
            }}
            className="w-full min-w-0 resize-y overflow-hidden rounded-lg bg-[#0b0c10]/70 border border-white/[0.08] px-3 py-2 text-xs sm:text-sm leading-relaxed text-[#e5e0d5] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]/50 transition-colors"
          />
        </div>

        {(isNoteDirty || isNoteFocused || noteStatus === 'saving' || noteStatus === 'error') && (
          <div className="flex items-center justify-end pl-5">
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => void commitNoteSave()}
              disabled={!isNoteDirty || noteStatus === 'saving'}
              className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                isNoteDirty
                  ? 'bg-[#e09f5a]/20 hover:bg-[#e09f5a]/30 text-[#e09f5a] border-[#e09f5a]/45'
                  : 'bg-white/[0.03] text-[#6b7280] border-white/[0.08] opacity-60 cursor-default'
              }`}
            >
              {noteStatus === 'saving' ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Save className="w-3 h-3" />
              )}
              <span>{t.saveNoteBtn}</span>
            </button>
          </div>
        )}
      </div>

      {historyTarget && (
        <div className="space-y-2 pt-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = !historyOpen;
                setHistoryOpen(next);
                if (next) void loadHistory();
              }}
              className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                historyOpen
                  ? 'bg-[#e09f5a]/15 border-[#e09f5a]/40 text-[#e09f5a]'
                  : 'bg-[#0b0c10]/60 border-white/10 text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <History className="w-3 h-3" />
              <span>{lang === 'uk' ? 'Історія' : 'History'}</span>
            </button>

            <button
              type="button"
              onClick={() => setCriteriaOpen((v) => !v)}
              className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                criteriaOpen || Object.keys(criteria).length > 0
                  ? 'bg-[#e09f5a]/15 border-[#e09f5a]/40 text-[#e09f5a]'
                  : 'bg-[#0b0c10]/60 border-white/10 text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Sliders className="w-3 h-3" />
              <span>{lang === 'uk' ? 'Критерії' : 'Criteria'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !tagsOpen;
                setTagsOpen(next);
                if (next && allUserTags.length === 0) void loadAllTags();
              }}
              className={`h-7 px-2 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer transition-colors ${
                tagsOpen || tags.length > 0
                  ? 'bg-[#e09f5a]/15 border-[#e09f5a]/40 text-[#e09f5a]'
                  : 'bg-[#0b0c10]/60 border-white/10 text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Tag className="w-3 h-3" />
              <span>
                {lang === 'uk' ? 'Теги' : 'Tags'}
                {tags.length > 0 ? ` (${tags.length})` : ''}
              </span>
            </button>

            {tags.map((tg) => (
              <span
                key={tg.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30"
              >
                <span>#{tg.name}</span>
                <button
                  type="button"
                  onClick={() => void handleToggleTagById(tg)}
                  className="hover:text-white cursor-pointer"
                  aria-label={`Remove ${tg.name}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>

          {historyOpen && (
            <div className="rounded-xl bg-[#0b0c10]/80 border border-white/[0.08] p-2.5 space-y-1.5">
              {historyLoading ? (
                <div className="flex items-center gap-1.5 text-xs text-[#9ca3af]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e09f5a]" />
                  <span>{lang === 'uk' ? 'Завантаження історії…' : 'Loading history…'}</span>
                </div>
              ) : historyItems.length === 0 ? (
                <p className="text-[11px] text-[#6b7280]">
                  {lang === 'uk' ? 'Історія змін поки порожня.' : 'No rating changes yet.'}
                </p>
              ) : (
                <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                  {historyItems.map((h, idx) => {
                    const relTime = formatRelativeRatedAt(h.changedAt, lang);
                    const canRevert = idx === 0 && h.oldRating !== rating;
                    return (
                      <div
                        key={h.id}
                        className="flex items-center justify-between gap-2 text-[11px] py-1 border-b border-white/[0.05] last:border-b-0"
                      >
                        <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono-num text-[#f3efe6] font-semibold">
                            {h.oldRating ?? '—'} → {h.newRating ?? '—'}
                          </span>
                          {relTime && (
                            <span title={relTime.exact} className="text-[#6b7280] font-mono-num">
                              · {relTime.short}
                            </span>
                          )}
                          {h.note && <span className="text-[#9ca3af] truncate">· {h.note}</span>}
                        </div>
                        {canRevert && (
                          <button
                            type="button"
                            onClick={async () => {
                              setRating(h.oldRating);
                              setInputValue(h.oldRating !== null ? String(h.oldRating) : '');
                              await onSaveRating(h.oldRating, {
                                reason: lang === 'uk' ? 'Повернення попередньої' : 'Reverted change',
                              });
                              onUpdatedRef.current?.({ rating: h.oldRating });
                              void loadHistory();
                            }}
                            className="shrink-0 px-2 py-0.5 rounded-md bg-white/10 hover:bg-[#e09f5a]/20 text-[10px] font-semibold text-[#e09f5a] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            <span>{lang === 'uk' ? 'Повернути' : 'Revert'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {criteriaOpen && (() => {
            const defs = historyTarget.type === 'release' ? RELEASE_CRITERIA_META : SONG_CRITERIA_META;
            const vals = defs.map((d) => criteria[d.key]).filter((v): v is number => typeof v === 'number');
            const avg = vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
            return (
              <div className="rounded-xl bg-[#0b0c10]/80 border border-white/[0.08] p-3 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {defs.map((d) => {
                    const curVal = criteria[d.key] ?? 50;
                    const hasVal = typeof criteria[d.key] === 'number';
                    return (
                      <div key={d.key} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[#9ca3af]">{lang === 'uk' ? d.uk : d.en}</span>
                          <span className="font-mono-num font-semibold text-[#f3efe6]">
                            {hasVal ? criteria[d.key] : '—'}
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          value={curVal}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setCriteria((prev) => ({ ...prev, [d.key]: v }));
                          }}
                          onMouseUp={() => void handleCriteriaSave(criteria)}
                          onTouchEnd={() => void handleCriteriaSave(criteria)}
                          className="w-full h-1.5 accent-[#e09f5a] cursor-pointer"
                        />
                      </div>
                    );
                  })}
                </div>
                {avg !== null && (
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[11px]">
                    <span className="text-[#9ca3af] font-mono-num">
                      {lang === 'uk' ? `Середнє: ${avg}/100` : `Average: ${avg}/100`}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setRating(avg);
                        setInputValue(String(avg));
                        void handleCriteriaSave(criteria, avg);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] font-semibold cursor-pointer"
                    >
                      {lang === 'uk' ? 'Застосувати як оцінку' : 'Apply as rating'}
                    </button>
                  </div>
                )}
              </div>
            );
          })()}

          {tagsOpen && (
            <div className="rounded-xl bg-[#0b0c10]/80 border border-white/[0.08] p-2.5 space-y-2">
              <div className="flex flex-wrap gap-1">
                {PRESET_TAGS[lang].map((preset) => {
                  const active = tags.some((tg) => tg.name.toLowerCase() === preset.toLowerCase());
                  return (
                    <button
                      key={preset}
                      type="button"
                      disabled={tagBusy}
                      onClick={() => {
                        const matched = tags.find((tg) => tg.name.toLowerCase() === preset.toLowerCase());
                        if (matched) void handleToggleTagById(matched);
                        else void handleAddTagByName(preset);
                      }}
                      className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#e09f5a] text-[#0b0c10] border-[#e09f5a] font-semibold'
                          : 'bg-white/[0.04] text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
                      }`}
                    >
                      #{preset}
                    </button>
                  );
                })}
                {allUserTags
                  .filter(
                    (ut) =>
                      !PRESET_TAGS[lang].some((p) => p.toLowerCase() === ut.name.toLowerCase())
                  )
                  .map((ut) => {
                    const active = tags.some((tg) => tg.id === ut.id);
                    return (
                      <button
                        key={ut.id}
                        type="button"
                        disabled={tagBusy}
                        onClick={() => void handleToggleTagById(ut)}
                        className={`px-2 py-0.5 rounded-full text-[10px] border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#e09f5a] text-[#0b0c10] border-[#e09f5a] font-semibold'
                            : 'bg-white/[0.04] text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
                        }`}
                      >
                        #{ut.name}
                      </button>
                    );
                  })}
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  maxLength={24}
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleAddTagByName(newTagName);
                    }
                  }}
                  placeholder={lang === 'uk' ? 'Свій тег (до 24 симв.)…' : 'Custom tag (max 24 chars)…'}
                  className="flex-1 h-7 px-2.5 rounded-lg bg-[#13151c] border border-white/10 text-xs text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
                />
                <button
                  type="button"
                  disabled={tagBusy || !newTagName.trim()}
                  onClick={() => void handleAddTagByName(newTagName)}
                  className="h-7 px-2.5 rounded-lg bg-[#e09f5a] hover:bg-[#d18f49] disabled:opacity-40 text-[#0b0c10] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  <span>{lang === 'uk' ? 'Додати' : 'Add'}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
