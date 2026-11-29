import { Music2, Plus } from 'lucide-react';
import { useArtist } from '../context/ArtistContext';
import { usePreferences } from '../context/PreferencesContext';
import { VinylStackEmblem } from './VinylStackEmblem';

export function EmptyLibraryOnboarding() {
  const { openAddModal, openQuickRateModal } = useArtist();
  const { t } = usePreferences();

  return (
    <section
      data-testid="empty-library-onboarding"
      className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#171923] via-[#13151c] to-[#1a1418] border border-white/[0.08] p-6 sm:p-10 lg:p-12"
    >
      <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-8">
        <div className="space-y-4 max-w-2xl text-center md:text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#e09f5a]/15 border border-[#e09f5a]/30 text-xs font-semibold text-[#e09f5a]">
            <span>{t.onboardingBadge}</span>
          </div>
          <h1 className="font-display text-2xl sm:text-3xl lg:text-4xl font-bold text-[#f3efe6] leading-tight">
            {t.onboardingTitle}
          </h1>
          <p className="text-sm sm:text-base text-[#9ca3af] leading-relaxed">
            {t.onboardingSubtitle}
          </p>

          <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center justify-center md:justify-start gap-3">
            <button
              type="button"
              onClick={openAddModal}
              className="px-5 py-3 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-lg shadow-[#d95d4e]/25 transition-all cursor-pointer active:scale-[0.98]"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>{t.onboardingAddArtistCta}</span>
            </button>
            <button
              type="button"
              onClick={openQuickRateModal}
              className="px-5 py-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-[#f3efe6] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-[0.98]"
            >
              <Music2 className="w-4 h-4 text-[#e09f5a] shrink-0" />
              <span>{t.onboardingQuickRateCta}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center justify-center shrink-0">
          <VinylStackEmblem size="lg" />
        </div>
      </div>
    </section>
  );
}
