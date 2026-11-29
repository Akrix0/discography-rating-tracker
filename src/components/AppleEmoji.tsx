import { useEffect, useRef, useState } from 'react';
import { Plus, SmilePlus } from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';

export const QUICK_REACTION_KEYS = [
  'heart',
  'thumbs_up',
  'thumbs_down',
  'fire',
  'laugh',
  'mind_blown',
  'broken_heart',
] as const;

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

export interface ReactionSummary {
  emoji: ReactionKey;
  count: number;
  reacted: boolean;
}

const EMOJI_DEFS: ReadonlyArray<readonly [ReactionKey, string, string, string]> = [
  ['heart', '❤️', 'Серце', 'Love'],
  ['thumbs_up', '👍', 'Клас', 'Like'],
  ['thumbs_down', '👎', 'Не подобається', 'Dislike'],
  ['fire', '🔥', 'Вогонь', 'Fire'],
  ['laugh', '😂', 'Смішно', 'Funny'],
  ['mind_blown', '🤯', 'Шок / Топ', 'Mind blown'],
  ['broken_heart', '💔', 'Розбите серце', 'Heartbreak'],
  ['smiling_hearts', '🥰', 'Закоханість', 'Smiling Hearts'],
  ['clap', '👏', 'Оплески', 'Clap'],
  ['grin', '😁', 'Посмішка', 'Grin'],
  ['thinking', '🤔', 'Замислився', 'Thinking'],
  ['scream', '😱', 'Жах / Шок', 'Scream'],
  ['cursing', '🤬', 'Лють', 'Cursing'],
  ['cry', '😢', 'Сум', 'Cry'],
  ['party', '🎉', 'Свято', 'Party'],
  ['star_struck', '🤩', 'У захваті', 'Star Struck'],
  ['vomit', '🤮', 'Нудить', 'Vomit'],
  ['poop', '💩', 'Какашка', 'Poop'],
  ['pray', '🙏', 'Дякую / Благаю', 'Pray'],
  ['ok_hand', '👌', 'Окей', 'OK'],
  ['dove', '🕊', 'Мир / Голуб', 'Dove'],
  ['clown', '🤡', 'Клоун', 'Clown'],
  ['yawn', '🥱', 'Нудно', 'Yawn'],
  ['woozy', '🥴', 'П’яний / Дивно', 'Woozy'],
  ['heart_eyes', '😍', 'Закоханий погляд', 'Heart Eyes'],
  ['whale', '🐳', 'Кит', 'Whale'],
  ['heart_on_fire', '❤️‍🔥', 'Палаюче серце', 'Heart on Fire'],
  ['new_moon_face', '🌚', 'Темний місяць', 'New Moon Face'],
  ['hotdog', '🌭', 'Хот-дог', 'Hot Dog'],
  ['hundred', '💯', '100%', '100%'],
  ['rofl', '🤣', 'Регочу', 'ROFL'],
  ['zap', '⚡', 'Блискавка', 'Lightning'],
  ['banana', '🍌', 'Банан', 'Banana'],
  ['trophy', '🏆', 'Трофей', 'Trophy'],
  ['raised_eyebrow', '🤨', 'Скепсис', 'Raised Eyebrow'],
  ['neutral', '😐', 'Нейтрально', 'Neutral'],
  ['strawberry', '🍓', 'Полуниця', 'Strawberry'],
  ['champagne', '🍾', 'Шампанське', 'Champagne'],
  ['kiss', '💋', 'Поцілунок', 'Kiss'],
  ['middle_finger', '🖕', 'Середній палець', 'Middle Finger'],
  ['smiling_imp', '😈', 'Чортеня', 'Smiling Imp'],
  ['sleeping', '😴', 'Сплю', 'Sleeping'],
  ['sob', '😭', 'Ридаю', 'Sob'],
  ['nerd', '🤓', 'Ботан', 'Nerd'],
  ['ghost', '👻', 'Привид', 'Ghost'],
  ['technologist', '👨‍💻', 'Розробник', 'Technologist'],
  ['eyes', '👀', 'Очі', 'Eyes'],
  ['jack_o_lantern', '🎃', 'Гарбуз', 'Pumpkin'],
  ['see_no_evil', '🙈', 'Не бачу зла', 'See No Evil'],
  ['innocent', '😇', 'Ангел', 'Innocent'],
  ['fearful', '😨', 'Страх', 'Fearful'],
  ['handshake', '🤝', 'Рукостискання', 'Handshake'],
  ['writing_hand', '✍️', 'Пишу', 'Writing'],
  ['hugging', '🤗', 'Обійми', 'Hugging'],
  ['saluting', '🫡', 'Честь / Салют', 'Salute'],
  ['santa', '🎅', 'Санта', 'Santa'],
  ['christmas_tree', '🎄', 'Ялинка', 'Christmas Tree'],
  ['snowman', '☃️', 'Сніговик', 'Snowman'],
  ['nail_care', '💅', 'Нігті / Вайб', 'Nail Care'],
  ['zany', '🤪', 'Божевільний', 'Zany'],
  ['moai', '🗿', 'Моаї', 'Moai'],
  ['cool', '🆒', 'Круто', 'Cool'],
  ['cupid', '💘', 'Стріла Амура', 'Cupid'],
  ['hear_no_evil', '🙉', 'Не чую зла', 'Hear No Evil'],
  ['unicorn', '🦄', 'Єдиноріг', 'Unicorn'],
  ['kissing_heart', '😘', 'Повітряний поцілунок', 'Kissing Heart'],
  ['pill', '💊', 'Пігулка', 'Pill'],
  ['speak_no_evil', '🙊', 'Мовчу', 'Speak No Evil'],
  ['sunglasses', '😎', 'Крутий', 'Sunglasses'],
  ['alien_monster', '👾', 'Монстр / Аркада', 'Alien Monster'],
  ['man_shrugging', '🤷‍♂️', 'Знизує плечима (ч)', 'Man Shrugging'],
  ['shrug', '🤷', 'Знизує плечима', 'Shrug'],
  ['woman_shrugging', '🤷‍♀️', 'Знизує плечима (ж)', 'Woman Shrugging'],
  ['rage', '😡', 'Злість', 'Rage'],
];

export const REACTION_META: Record<
  ReactionKey,
  { src: string; fallback: string; labelUk: string; labelEn: string }
> = Object.fromEntries(
  EMOJI_DEFS.map(([key, fallback, labelUk, labelEn]) => [
    key,
    { src: `/emojis/${key}.png`, fallback, labelUk, labelEn },
  ])
) as Record<ReactionKey, { src: string; fallback: string; labelUk: string; labelEn: string }>;

export function isReactionKey(val: unknown): val is ReactionKey {
  return typeof val === 'string' && (REACTION_KEYS as readonly string[]).includes(val);
}

const RECENT_STORAGE_KEY = 'dtr_recent_reactions';

function loadRecentReactions(): ReactionKey[] {
  try {
    const raw = localStorage.getItem(RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isReactionKey).slice(0, 7);
  } catch {
    return [];
  }
}

function recordRecentReaction(key: ReactionKey): ReactionKey[] {
  const prev = loadRecentReactions().filter((k) => k !== key);
  const next = [key, ...prev].slice(0, 7);
  try {
    localStorage.setItem(RECENT_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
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
  const [showFullGrid, setShowFullGrid] = useState(false);
  const [recentKeys, setRecentKeys] = useState<ReactionKey[]>(() => loadRecentReactions());
  const pickerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!pickerOpen) {
      setShowFullGrid(false);
      return;
    }
    setRecentKeys(loadRecentReactions());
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

  const handleSelect = (key: ReactionKey) => {
    setRecentKeys(recordRecentReaction(key));
    onReact(key);
    setPickerOpen(false);
  };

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
            onClick={() => handleSelect(r.emoji)}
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
          className={`absolute bottom-full mb-1.5 z-50 rounded-2xl bg-[#1a1d27] border border-white/15 shadow-2xl ${
            align === 'end' ? 'right-0' : 'left-0'
          } ${showFullGrid ? 'w-[272px] sm:w-[292px] p-2.5 space-y-2' : 'p-1.5'}`}
        >
          {!showFullGrid ? (
            <div className="flex items-center gap-1">
              {QUICK_REACTION_KEYS.map((key) => {
                const selected = myReaction === key;
                const meta = REACTION_META[key];
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelect(key)}
                    title={lang === 'uk' ? meta.labelUk : meta.labelEn}
                    className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer ${
                      selected
                        ? 'bg-[#e09f5a]/25 ring-1 ring-[#e09f5a]/60'
                        : 'hover:bg-white/10'
                    }`}
                  >
                    <AppleEmoji emoji={key} size={20} />
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setShowFullGrid(true)}
                aria-label={lang === 'uk' ? 'Усі реакції' : 'All reactions'}
                title={lang === 'uk' ? 'Усі реакції' : 'All reactions'}
                className="w-8 h-8 rounded-xl flex items-center justify-center bg-white/[0.06] hover:bg-white/[0.14] text-[#d1d5db] hover:text-[#e09f5a] transition-colors cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <>
              {recentKeys.length > 0 && (
                <div className="space-y-1 pb-2 border-b border-white/[0.08]">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9ca3af] px-1">
                    {lang === 'uk' ? 'Нещодавні' : 'Recent'}
                  </div>
                  <div className="grid grid-cols-7 gap-1">
                    {recentKeys.map((key) => {
                      const selected = myReaction === key;
                      const meta = REACTION_META[key];
                      return (
                        <button
                          key={`recent-${key}`}
                          type="button"
                          onClick={() => handleSelect(key)}
                          title={lang === 'uk' ? meta.labelUk : meta.labelEn}
                          className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer ${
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
                </div>
              )}

              <div className="max-h-52 overflow-y-auto pr-0.5 grid grid-cols-7 gap-1">
                {REACTION_KEYS.map((key) => {
                  const selected = myReaction === key;
                  const meta = REACTION_META[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleSelect(key)}
                      title={lang === 'uk' ? meta.labelUk : meta.labelEn}
                      className={`w-8 h-8 rounded-xl flex items-center justify-center transition-all hover:scale-110 active:scale-95 cursor-pointer ${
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
            </>
          )}
        </div>
      )}
    </div>
  );
}
