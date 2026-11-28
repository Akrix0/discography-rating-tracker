import { useEffect, useRef, useState } from 'react';
import { SmilePlus } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

export const REACTION_KEYS = [
  'heart',
  'fire',
  'thumbs_up',
  'laugh',
  'mind_blown',
  'broken_heart',
] as const;

export type ReactionKey = (typeof REACTION_KEYS)[number];

export interface ReactionSummary {
  emoji: ReactionKey;
  count: number;
  reacted: boolean;
}

export const REACTION_META: Record<
  ReactionKey,
  { src: string; fallback: string; labelUk: string; labelEn: string }
> = {
  heart: {
    src: '/emojis/heart.png',
    fallback: '❤️',
    labelUk: 'Серце',
    labelEn: 'Love',
  },
  fire: {
    src: '/emojis/fire.png',
    fallback: '🔥',
    labelUk: 'Вогонь',
    labelEn: 'Fire',
  },
  thumbs_up: {
    src: '/emojis/thumbs_up.png',
    fallback: '👍',
    labelUk: 'Клас',
    labelEn: 'Like',
  },
  laugh: {
    src: '/emojis/laugh.png',
    fallback: '😂',
    labelUk: 'Смішно',
    labelEn: 'Funny',
  },
  mind_blown: {
    src: '/emojis/mind_blown.png',
    fallback: '🤯',
    labelUk: 'Шок / Топ',
    labelEn: 'Mind blown',
  },
  broken_heart: {
    src: '/emojis/broken_heart.png',
    fallback: '💔',
    labelUk: 'Розбите серце',
    labelEn: 'Heartbreak',
  },
};

export function isReactionKey(val: unknown): val is ReactionKey {
  return typeof val === 'string' && (REACTION_KEYS as readonly string[]).includes(val);
}

export function AppleEmoji({
  emoji,
  size = 18,
  className = '',
}: {
  emoji: ReactionKey;
  size?: number;
  className?: string;
}) {
  const { lang } = usePreferences();
  const meta = REACTION_META[emoji] || REACTION_META.heart;
  const [imgError, setImgError] = useState(false);

  if (imgError) {
    return (
      <span
        style={{ fontSize: `${Math.max(12, size - 2)}px`, lineHeight: 1 }}
        className={`inline-flex items-center justify-center select-none ${className}`}
        aria-label={lang === 'uk' ? meta.labelUk : meta.labelEn}
      >
        {meta.fallback}
      </span>
    );
  }

  return (
    <img
      src={meta.src}
      alt={lang === 'uk' ? meta.labelUk : meta.labelEn}
      width={size}
      height={size}
      loading="lazy"
      draggable={false}
      onError={() => setImgError(true)}
      style={{ width: size, height: size }}
      className={`inline-block shrink-0 select-none object-contain ${className}`}
    />
  );
}

interface ReactionBarProps {
  reactions: ReactionSummary[];
  onReact: (emoji: ReactionKey) => void;
  disabled?: boolean;
  compact?: boolean;
  align?: 'start' | 'end';
}

export function ReactionBar({
  reactions,
  onReact,
  disabled = false,
  compact = false,
  align = 'start',
}: ReactionBarProps) {
  const { lang } = usePreferences();
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [pickerOpen]);

  const activeReactions = reactions.filter((r) => r.count > 0);
  const myReaction = activeReactions.find((r) => r.reacted)?.emoji || null;

  return (
    <div ref={pickerRef} className="relative inline-flex items-center gap-1 flex-wrap">
      {activeReactions.map((r) => {
        const meta = REACTION_META[r.emoji];
        if (!meta) return null;
        return (
          <button
            key={r.emoji}
            type="button"
            disabled={disabled}
            onClick={() => onReact(r.emoji)}
            title={lang === 'uk' ? meta.labelUk : meta.labelEn}
            className={`inline-flex items-center gap-1 rounded-full border font-mono-num transition-all active:scale-95 cursor-pointer disabled:opacity-50 ${
              compact ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[11px]'
            } ${
              r.reacted
                ? 'bg-[#e09f5a]/20 border-[#e09f5a]/55 text-[#f3efe6] shadow-sm'
                : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-[#9ca3af] hover:text-[#f3efe6]'
            }`}
          >
            <AppleEmoji emoji={r.emoji} size={compact ? 14 : 15} />
            <span className="font-semibold">{r.count}</span>
          </button>
        );
      })}

      <button
        type="button"
        disabled={disabled}
        onClick={() => setPickerOpen((v) => !v)}
        aria-label={lang === 'uk' ? 'Додати реакцію' : 'Add reaction'}
        className={`inline-flex items-center justify-center rounded-full border border-white/10 bg-white/[0.04] hover:bg-white/[0.1] text-[#9ca3af] hover:text-[#e09f5a] transition-colors cursor-pointer disabled:opacity-50 ${
          compact ? 'w-6 h-5' : 'w-6 h-6'
        }`}
      >
        <SmilePlus className={compact ? 'w-3 h-3' : 'w-3.5 h-3.5'} />
      </button>

      {pickerOpen && (
        <div
          className={`absolute bottom-full mb-1.5 z-40 flex items-center gap-1 p-1.5 rounded-2xl bg-[#1a1d27] border border-white/15 shadow-2xl ${
            align === 'end' ? 'right-0' : 'left-0'
          }`}
        >
          {REACTION_KEYS.map((key) => {
            const selected = myReaction === key;
            const meta = REACTION_META[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  onReact(key);
                  setPickerOpen(false);
                }}
                title={lang === 'uk' ? meta.labelUk : meta.labelEn}
                className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all hover:scale-115 active:scale-95 cursor-pointer ${
                  selected
                    ? 'bg-[#e09f5a]/25 ring-1 ring-[#e09f5a]/60'
                    : 'hover:bg-white/10'
                }`}
              >
                <AppleEmoji emoji={key} size={20} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
