import { useEffect, useState } from 'react';
import { Search, RotateCcw, SlidersHorizontal, EyeOff, Disc3 } from 'lucide-react';
import { api } from '../api';
import { usePreferences } from '../context/PreferencesContext';
import { CATEGORY_LABELS, RELEASE_TYPE_I18N } from '../i18n/translations';
import {
  CATEGORIES,
  CATEGORY_META,
  type Category,
  type FilterMetaResponse,
  type FilterState,
  type ReleaseType,
  type UserTag,
} from '../types';
import { Tooltip } from './Tooltip';
import { btnSecondary } from './ui/buttonStyles';

interface FilterBarProps {
  filters: FilterState;
  meta: FilterMetaResponse | null;
  onChange: (next: FilterState) => void;
  onReset: () => void;
  totalResults: number;
  mode: 'songs' | 'releases';
  studioOnly?: boolean;
  onToggleStudioOnly?: () => void;
}

export const DEFAULT_FILTERS: FilterState = {
  q: '',
  categories: [],
  releaseTypes: [],
  ratedStatus: 'all',
  minRating: 0,
  maxRating: 100,
  year: '',
  hideSecondary: false,
  tagId: null,
  sortBy: 'release_date',
  sortDir: 'desc',
};

export function FilterBar({
  filters,
  meta,
  onChange,
  onReset,
  totalResults,
  mode,
  studioOnly,
  onToggleStudioOnly,
}: FilterBarProps) {
  const { lang, t } = usePreferences();
  const [userTags, setUserTags] = useState<UserTag[]>([]);

  useEffect(() => {
    api
      .getTags()
      .then((res) => setUserTags(res.tags))
      .catch(() => {});
  }, []);

  const toggleCategory = (cat: Category) => {
    const exists = filters.categories.includes(cat);
    const nextCats = exists
      ? filters.categories.filter((c) => c !== cat)
      : [...filters.categories, cat];
    onChange({ ...filters, categories: nextCats });
  };

  const hasActiveFilters =
    filters.q !== '' ||
    filters.categories.length > 0 ||
    filters.releaseTypes.length > 0 ||
    filters.ratedStatus !== 'all' ||
    filters.minRating > 0 ||
    filters.maxRating < 100 ||
    filters.year !== '' ||
    Boolean(filters.tagId) ||
    filters.hideSecondary;

  const countsMap =
    mode === 'songs' ? meta?.songCategoryCounts : meta?.releaseCategoryCounts;

  return (
    <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-3.5 sm:p-5 space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-5 relative">
          <Search className="w-4 h-4 text-[#6b7280] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={filters.q}
            onChange={(e) => onChange({ ...filters, q: e.target.value })}
            placeholder={mode === 'songs' ? t.searchSongsPlaceholder : t.searchReleasesPlaceholder}
            className="w-full h-10 pl-10 pr-4 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
          />
        </div>

        <div className="md:col-span-3">
          <select
            aria-label="Sort by"
            value={`${filters.sortBy}:${filters.sortDir}`}
            onChange={(e) => {
              const [sortBy, sortDir] = e.target.value.split(':') as [
                FilterState['sortBy'],
                FilterState['sortDir'],
              ];
              onChange({ ...filters, sortBy, sortDir });
            }}
            className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
          >
            <option value="release_date:desc">{t.sortDateDesc}</option>
            <option value="release_date:asc">{t.sortDateAsc}</option>
            <option value="title:asc">{t.sortTitleAsc}</option>
            <option value="title:desc">{t.sortTitleDesc}</option>
            <option value="rating:desc">{t.sortRatingDesc}</option>
            <option value="rating:asc">{t.sortRatingAsc}</option>
            <option value="created_at:desc">{t.sortAddedDesc}</option>
            <option value="created_at:asc">{t.sortAddedAsc}</option>
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            aria-label="Release year"
            value={filters.year}
            onChange={(e) => onChange({ ...filters, year: e.target.value })}
            className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
          >
            <option value="">{t.allYears}</option>
            {(meta?.years || []).map((y) => (
              <option key={y} value={String(y)}>
                {y}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2 flex items-center justify-end gap-2">
          <Tooltip content={t.resetFiltersTooltip} align="end" className="w-full">
            <button
              type="button"
              onClick={onReset}
              disabled={!hasActiveFilters}
              className={`${btnSecondary} w-full h-10 px-3 text-xs sm:text-sm`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t.resetShort}</span>
            </button>
          </Tooltip>
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 overflow-x-auto sm:overflow-visible no-scrollbar pb-1 sm:pb-0 sm:flex-wrap">
        <span className="inline-flex items-center gap-1 text-xs text-[#9ca3af] mr-1 shrink-0">
          <SlidersHorizontal className="w-3.5 h-3.5" />
          {t.categoriesLabel}
        </span>
        {CATEGORIES.map((cat) => {
          const active = filters.categories.includes(cat);
          const count = countsMap?.[cat] ?? 0;
          const metaStyle = CATEGORY_META[cat];
          return (
            <button
              key={cat}
              type="button"
              onClick={() => toggleCategory(cat)}
              className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-all inline-flex items-center gap-1.5 shrink-0 ${
                active
                  ? `${metaStyle.badgeBg} ring-1 ring-white/25`
                  : 'bg-[#0b0c10]/70 text-[#9ca3af] border-white/[0.08] hover:border-white/20 hover:text-[#f3efe6]'
              }`}
            >
              <span>{CATEGORY_LABELS[lang][cat] || cat}</span>
              <span className="font-mono-num text-[10px] opacity-75">{count}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 pt-2 border-t border-white/[0.06]">
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto min-w-0">
          <div className="grid grid-cols-3 w-full sm:w-auto sm:inline-flex rounded-xl bg-[#0b0c10] p-1 border border-white/[0.08]">
            {(
              [
                { key: 'all', label: t.statusAll },
                { key: 'rated', label: t.statusRated },
                { key: 'unrated', label: t.statusUnrated },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => onChange({ ...filters, ratedStatus: opt.key })}
                className={`px-2.5 sm:px-3 py-1 rounded-lg text-xs font-medium transition-colors text-center truncate ${
                  filters.ratedStatus === opt.key
                    ? 'bg-[#d95d4e] text-white'
                    : 'text-[#9ca3af] hover:text-[#f3efe6]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => onChange({ ...filters, hideSecondary: !filters.hideSecondary })}
            aria-pressed={filters.hideSecondary}
            className={`min-h-8 py-1.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center sm:justify-start gap-1.5 transition-all w-full sm:w-auto ${
              filters.hideSecondary
                ? 'bg-[#e09f5a]/20 text-[#e09f5a] border-[#e09f5a]/50'
                : 'bg-[#0b0c10] text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
            }`}
          >
            <EyeOff className="w-3.5 h-3.5 shrink-0" />
            <span className="leading-tight">{t.hideSecondary}</span>
          </button>

          {onToggleStudioOnly && (
            <button
              type="button"
              onClick={onToggleStudioOnly}
              aria-pressed={Boolean(studioOnly)}
              className={`min-h-8 py-1.5 px-3 rounded-lg border text-xs font-medium inline-flex items-center justify-center sm:justify-start gap-1.5 transition-all w-full sm:w-auto cursor-pointer ${
                studioOnly
                  ? 'bg-[#5fb38e]/20 text-[#7cc9a7] border-[#5fb38e]/50'
                  : 'bg-[#0b0c10] text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5 shrink-0" />
              <span className="leading-tight">{t.studioOnlyToggle}</span>
            </button>
          )}

          <select
            aria-label="Release type"
            value={filters.releaseTypes[0] || ''}
            onChange={(e) =>
              onChange({
                ...filters,
                releaseTypes: e.target.value ? [e.target.value as ReleaseType] : [],
              })
            }
            className="h-8 px-2.5 rounded-lg bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] w-full sm:w-auto sm:max-w-[220px]"
          >
            <option value="">{t.allReleaseTypes}</option>
            {(meta?.releaseTypes || []).map((rt) => (
              <option key={rt.release_type} value={rt.release_type}>
                {RELEASE_TYPE_I18N[lang][rt.release_type] || rt.release_type} ({rt.count})
              </option>
            ))}
          </select>

          {userTags.length > 0 && (
            <select
              aria-label="Filter by tag"
              value={filters.tagId ? String(filters.tagId) : ''}
              onChange={(e) =>
                onChange({
                  ...filters,
                  tagId: e.target.value ? Number(e.target.value) : null,
                })
              }
              className="h-8 px-2.5 rounded-lg bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] w-full sm:w-auto sm:max-w-[180px]"
            >
              <option value="">{lang === 'uk' ? 'Усі теги' : 'All tags'}</option>
              {userTags.map((ut) => (
                <option key={ut.id} value={String(ut.id)}>
                  #{ut.name}
                </option>
              ))}
            </select>
          )}

          <div className="w-full sm:w-auto flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs text-[#9ca3af]">
              <span>{t.ratingLabel}</span>
              <input
                type="number"
                min={0}
                max={100}
                aria-label="Min rating"
                value={filters.minRating}
                onChange={(e) => {
                  const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                  onChange({ ...filters, minRating: v });
                }}
                className="no-spinner font-mono-num w-12 h-8 px-1.5 text-center rounded-lg bg-[#0b0c10] border border-white/10 text-[#f3efe6]"
              />
              <span>–</span>
              <input
                type="number"
                min={0}
                max={100}
                aria-label="Max rating"
                value={filters.maxRating}
                onChange={(e) => {
                  const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                  onChange({ ...filters, maxRating: v });
                }}
                className="no-spinner font-mono-num w-12 h-8 px-1.5 text-center rounded-lg bg-[#0b0c10] border border-white/10 text-[#f3efe6]"
              />
            </div>

            <div className="sm:hidden text-xs text-[#9ca3af] shrink-0">
              {t.foundCount}{' '}
              <span className="font-mono-num font-semibold text-[#f3efe6]">{totalResults}</span>
            </div>
          </div>
        </div>

        <div className="hidden sm:block text-xs text-[#9ca3af] shrink-0">
          {t.foundCount}{' '}
          <span className="font-mono-num font-semibold text-[#f3efe6]">{totalResults}</span>
        </div>
      </div>
    </section>
  );
}
