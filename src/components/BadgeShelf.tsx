import { useEffect, useState } from 'react';
import {
  Check,
  Clock,
  Crown,
  Feather,
  Flame,
  Gem,
  Loader2,
  RefreshCw,
  SlidersHorizontal,
  Swords,
  Trophy,
  X,
  Zap,
} from 'lucide-react';
import { api } from '../api';
import { usePreferences } from '../context/PreferencesContext';
import type { MyBadgesResponse, UnlockedBadge } from '../types';
import { Tooltip } from './Tooltip';

function BadgeIcon({ icon, className }: { icon: UnlockedBadge['icon']; className?: string }) {
  switch (icon) {
    case 'crown':
      return <Crown className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'gem':
      return <Gem className={className} />;
    case 'zap':
      return <Zap className={className} />;
    case 'refresh':
      return <RefreshCw className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'swords':
      return <Swords className={className} />;
    case 'feather':
      return <Feather className={className} />;
    case 'trophy':
    default:
      return <Trophy className={className} />;
  }
}

const TIER_STYLES: Record<UnlockedBadge['tier'], string> = {
  bronze: 'bg-[#cd7f32]/15 border-[#cd7f32]/35 text-[#e6a468]',
  silver: 'bg-[#94a3b8]/15 border-[#94a3b8]/35 text-[#cbd5e1]',
  gold: 'bg-[#e09f5a]/15 border-[#e09f5a]/40 text-[#f0be7a]',
  platinum: 'bg-[#5fb38e]/15 border-[#5fb38e]/45 text-[#7cc9a7]',
};

interface PublicBadgeShelfProps {
  badges: UnlockedBadge[];
}

/**
 * Public showcase shelf on UserProfilePage.
 * Strict secrecy: renders nothing when there are 0 showcase badges.
 */
export function PublicBadgeShelf({ badges }: PublicBadgeShelfProps) {
  const { lang, t } = usePreferences();

  if (!badges || badges.length === 0) return null;

  return (
    <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-5 space-y-3">
      <div className="flex items-center gap-2">
        <Trophy className="w-4 h-4 text-[#e09f5a] shrink-0" />
        <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6]">
          {t.badgesShelfTitle}
        </h2>
      </div>
      <div className="flex flex-wrap gap-2">
        {badges.map((badge) => {
          const title = lang === 'uk' ? badge.titleUk : badge.titleEn;
          const reason = lang === 'uk' ? badge.reasonUk : badge.reasonEn;
          return (
            <Tooltip key={badge.key} content={reason}>
              <div
                className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 select-none ${TIER_STYLES[badge.tier]}`}
              >
                <BadgeIcon icon={badge.icon} className="w-3.5 h-3.5 shrink-0" />
                <span>{title}</span>
              </div>
            </Tooltip>
          );
        })}
      </div>
    </section>
  );
}

interface OwnerBadgeShelfProps {
  data: MyBadgesResponse | null;
  onUpdated: (next: MyBadgesResponse) => void;
  externalConfigOpen?: boolean;
  onExternalConfigChange?: (open: boolean) => void;
  hideHeaderButton?: boolean;
}

/**
 * Own profile shelf + showcase/inventory configurator.
 * Strict secrecy: if 0 unlocked badges, renders nothing at all.
 */
export function OwnerBadgeShelf({
  data,
  onUpdated,
  externalConfigOpen,
  onExternalConfigChange,
  hideHeaderButton = false,
}: OwnerBadgeShelfProps) {
  const { lang, t } = usePreferences();
  const [internalConfig, setInternalConfig] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [showBadgesDraft, setShowBadgesDraft] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  const configuring = externalConfigOpen !== undefined ? externalConfigOpen : internalConfig;
  const setConfiguring = (next: boolean) => {
    if (onExternalConfigChange) {
      onExternalConfigChange(next);
    } else {
      setInternalConfig(next);
    }
  };

  useEffect(() => {
    if (externalConfigOpen && data) {
      setSelectedKeys(data.showcaseKeys);
      setShowBadgesDraft(data.showBadges);
    }
  }, [externalConfigOpen, data]);

  if (!data || !data.hasAny || data.unlocked.length === 0) return null;

  const openConfig = () => {
    setSelectedKeys(data.showcaseKeys);
    setShowBadgesDraft(data.showBadges);
    setConfiguring(true);
  };

  const toggleBadge = (key: string) => {
    setSelectedKeys((prev) => {
      if (prev.includes(key)) return prev.filter((k) => k !== key);
      if (prev.length >= data.maxShowcase) return prev;
      return [...prev, key];
    });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await api.updateBadgeShowcase(selectedKeys, showBadgesDraft);
      onUpdated(updated);
      setConfiguring(false);
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Trophy className="w-4 h-4 text-[#e09f5a] shrink-0" />
          <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
            {t.badgesShelfTitle}
          </h2>
          {savedToast && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#5fb38e]/15 border border-[#5fb38e]/30 text-[11px] font-medium text-[#7cc9a7]">
              <Check className="w-3 h-3" />
              {t.badgesSavedMsg}
            </span>
          )}
        </div>
        {!hideHeaderButton && (
          <button
            type="button"
            onClick={() => (configuring ? setConfiguring(false) : openConfig())}
            className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#f3efe6] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {configuring ? (
              <>
                <X className="w-3.5 h-3.5" />
                <span>{t.close}</span>
              </>
            ) : (
              <>
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#e09f5a]" />
                <span>{t.badgesConfigureBtn}</span>
              </>
            )}
          </button>
        )}
      </div>

      {!configuring ? (
        <div className="flex flex-wrap gap-2">
          {data.showcase.map((badge) => {
            const title = lang === 'uk' ? badge.titleUk : badge.titleEn;
            const reason = lang === 'uk' ? badge.reasonUk : badge.reasonEn;
            return (
              <Tooltip key={badge.key} content={reason}>
                <div
                  className={`px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 select-none ${
                    data.showBadges ? TIER_STYLES[badge.tier] : 'bg-white/[0.04] border-white/10 text-[#9ca3af] opacity-70'
                  }`}
                >
                  <BadgeIcon icon={badge.icon} className="w-3.5 h-3.5 shrink-0" />
                  <span>{title}</span>
                </div>
              </Tooltip>
            );
          })}
        </div>
      ) : (
        <div className="space-y-4 pt-1 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="inline-flex items-center gap-2 text-xs sm:text-sm text-[#f3efe6] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={showBadgesDraft}
                onChange={(e) => setShowBadgesDraft(e.target.checked)}
                className="w-4 h-4 accent-[#e09f5a] rounded"
              />
              <span>{t.badgesShowOnProfileToggle}</span>
            </label>
            <span className="text-xs font-mono-num text-[#9ca3af]">
              {t.badgesSelectedCount(selectedKeys.length, data.maxShowcase)}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {data.unlocked.map((badge) => {
              const title = lang === 'uk' ? badge.titleUk : badge.titleEn;
              const reason = lang === 'uk' ? badge.reasonUk : badge.reasonEn;
              const selected = selectedKeys.includes(badge.key);
              const disabled = !selected && selectedKeys.length >= data.maxShowcase;
              return (
                <button
                  key={badge.key}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggleBadge(badge.key)}
                  className={`text-left rounded-xl p-3 border transition-all flex items-start gap-2.5 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                    selected
                      ? `${TIER_STYLES[badge.tier]} ring-1 ring-white/25`
                      : 'bg-[#0b0c10]/70 border-white/[0.08] text-[#d1d5db] hover:border-white/20'
                  }`}
                >
                  <div className="mt-0.5 shrink-0">
                    <BadgeIcon icon={badge.icon} className="w-4 h-4" />
                  </div>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="text-xs font-bold leading-snug break-words">{title}</div>
                    <div className="text-[11px] opacity-80 leading-snug">{reason}</div>
                  </div>
                  {selected && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => setConfiguring(false)}
              className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#d1d5db] cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="px-4 py-1.5 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-xs font-semibold text-[#0b0c10] inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{t.badgesSaveBtn}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
