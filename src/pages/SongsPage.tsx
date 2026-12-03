import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ChevronDown, ChevronLeft, ChevronRight, Layers, List, Loader2, Music2, Swords } from 'lucide-react';
import { api } from '../api';
import { TrackDuelModal } from '../components/TrackDuelModal';
import { Tooltip } from '../components/Tooltip';
import { useArtist } from '../context/ArtistContext';
import { usePreferences } from '../context/PreferencesContext';
import { MIN_DUEL_SONGS } from '../utils/duelSort';
import {
  CATEGORIES,
  type Category,
  type FilterMetaResponse,
  type FilterState,
  type ReleaseType,
  type Song,
} from '../types';
import { DEFAULT_FILTERS, FilterBar } from '../components/FilterBar';
import { EmptyLibraryOnboarding } from '../components/EmptyLibraryOnboarding';
import {
  SongRow,
  getSavedSongDensity,
  saveSongDensity,
  type SongDensity,
} from '../components/SongRow';
import {
  getEmbedLoadMode,
  setEmbedLoadMode,
  type EmbedLoadMode,
} from '../components/SpotifyEmbed';
import {
  canMoveWithinSameRating,
  hasAnyTiedRating,
  reorderWithinSameRating,
  stepMoveWithinSameRating,
} from '../utils/reorderSameScore';

export function SongsPage() {
  const {
    artists,
    loadingArtists,
    selectedArtistId,
    selectedArtist,
    refreshArtists,
    openQuickRateModal,
  } = useArtist();
  const { t, lang } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const [meta, setMeta] = useState<FilterMetaResponse | null>(null);
  const [songs, setSongs] = useState<Song[]>([]);
  const [loading, setLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const hasLoadedOnce = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [density, setDensity] = useState<SongDensity>(getSavedSongDensity);
  const [songViewMode, setSongViewMode] = useState<'list' | 'grouped'>('list');
  const [collapsedBuckets, setCollapsedBuckets] = useState<Set<string>>(() => new Set());
  const [standaloneOnly, setStandaloneOnly] = useState(
    () => searchParams.get('standaloneOnly') === '1'
  );
  const [embedMode, setEmbedModeState] = useState<EmbedLoadMode>(getEmbedLoadMode);
  const [dragSongId, setDragSongId] = useState<number | null>(null);
  const [dragOverSongId, setDragOverSongId] = useState<number | null>(null);
  const [duelConfig, setDuelConfig] = useState<{
    title: string;
    songs: Song[];
    mode: 'rate' | 'reorder';
    lockedRating?: number;
  } | null>(null);

  const [filters, setFilters] = useState<FilterState>(() => {
    const catParam = searchParams.get('category');
    const cats = catParam
      ? (catParam.split(',').filter((c) => (CATEGORIES as readonly string[]).includes(c)) as Category[])
      : [];
    const ratedParam = searchParams.get('ratedStatus');
    const ratedStatus =
      ratedParam === 'rated' || ratedParam === 'unrated' ? ratedParam : 'all';
    const sortBy = (searchParams.get('sortBy') as FilterState['sortBy']) || 'release_date';
    const sortDir = (searchParams.get('sortDir') as FilterState['sortDir']) || 'desc';
    const rtParam = searchParams.get('releaseType');
    return {
      ...DEFAULT_FILTERS,
      q: searchParams.get('q') || '',
      categories: cats,
      releaseTypes: rtParam ? [rtParam as ReleaseType] : [],
      ratedStatus,
      year: searchParams.get('year') || '',
      hideSecondary: searchParams.get('hideSecondary') === '1',
      sortBy,
      sortDir,
    };
  });

  useEffect(() => {
    api
      .getFilterMeta(selectedArtistId, filters.hideSecondary)
      .then(setMeta)
      .catch(() => {});
  }, [selectedArtistId, filters.hideSecondary]);

  const fetchSongs = useCallback(
    async (currentFilters: FilterState, artistId: number | null, standOnly: boolean) => {
      if (hasLoadedOnce.current) {
        setIsRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const data = await api.getSongs(currentFilters, artistId, !artistId && standOnly);
        setSongs(data.songs);
        hasLoadedOnce.current = true;
        setError(null);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Не вдалося завантажити композиції');
      } finally {
        setLoading(false);
        setIsRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    setPage(1);
    const timer = window.setTimeout(() => {
      void fetchSongs(filters, selectedArtistId, standaloneOnly);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [filters, selectedArtistId, standaloneOnly, fetchSongs]);

  useEffect(() => {
    const onLibUpdated = () => {
      void fetchSongs(filters, selectedArtistId, standaloneOnly);
    };
    window.addEventListener('dtr:library-updated', onLibUpdated);
    return () => window.removeEventListener('dtr:library-updated', onLibUpdated);
  }, [filters, selectedArtistId, standaloneOnly, fetchSongs]);

  const handleFilterChange = (next: FilterState) => {
    setFilters(next);
    setPage(1);
    const params = new URLSearchParams();
    if (next.q) params.set('q', next.q);
    if (next.categories.length) params.set('category', next.categories.join(','));
    if (next.ratedStatus !== 'all') params.set('ratedStatus', next.ratedStatus);
    if (next.year) params.set('year', next.year);
    if (next.hideSecondary) params.set('hideSecondary', '1');
    if (next.sortBy !== 'release_date') params.set('sortBy', next.sortBy);
    if (next.sortDir !== 'desc') params.set('sortDir', next.sortDir);
    setSearchParams(params, { replace: true });
  };

  const handleReset = () => {
    handleFilterChange(DEFAULT_FILTERS);
  };

  const handleSongUpdated = (
    songId: number,
    patch: { rating?: number | null; note?: string; criteria?: import('../types').RatingCriteria | null; tags?: import('../types').UserTag[] }
  ) => {
    setSongs((prev) =>
      prev.map((s) =>
        s.id === songId
          ? {
              ...s,
              ...(patch.rating !== undefined ? { rating: patch.rating } : {}),
              ...(patch.note !== undefined ? { note: patch.note } : {}),
              ...(patch.criteria !== undefined ? { criteria: patch.criteria } : {}),
              ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
            }
          : s
      )
    );
    void refreshArtists();
  };

  const totalPages = Math.max(1, Math.ceil(songs.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;
  const visibleSongs = songs.slice(startIdx, startIdx + pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold text-[#f3efe6] break-words">
            {selectedArtist ? t.songsOf(selectedArtist.name) : t.allLibrarySongs}
          </h1>
          <p className="text-xs sm:text-sm text-[#9ca3af] mt-1">{t.songsPageSub}</p>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 w-full sm:w-auto text-xs text-[#9ca3af] shrink-0">
          {isRefreshing && (
            <span className="inline-flex items-center gap-1.5 text-[#e09f5a]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>{t.updating}</span>
            </span>
          )}

          <button
            type="button"
            onClick={openQuickRateModal}
            className="h-8 px-2.5 rounded-lg bg-[#e09f5a]/15 hover:bg-[#e09f5a]/25 border border-[#e09f5a]/40 text-[#e09f5a] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Music2 className="w-3.5 h-3.5 shrink-0" />
            <span>{t.onboardingQuickRateCta}</span>
          </button>

          {songs.length >= MIN_DUEL_SONGS && (
            <button
              type="button"
              onClick={() =>
                setDuelConfig({
                  title: selectedArtist ? selectedArtist.name : t.allLibrarySongs,
                  songs,
                  mode: 'rate',
                })
              }
              className="h-8 px-2.5 rounded-lg bg-[#d95d4e]/15 hover:bg-[#d95d4e]/25 border border-[#d95d4e]/40 text-[#f3efe6] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Swords className="w-3.5 h-3.5 shrink-0 text-[#e09f5a]" />
              <span>{t.duelBtn}</span>
            </button>
          )}

          {!selectedArtist && (
            <button
              type="button"
              onClick={() => setStandaloneOnly((v) => !v)}
              className={`h-8 px-2.5 rounded-lg border font-medium transition-colors cursor-pointer ${
                standaloneOnly
                  ? 'bg-[#d95d4e]/20 border-[#d95d4e]/50 text-[#f3efe6]'
                  : 'bg-[#13151c] border-white/10 text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              {t.standaloneFilterBtn}
            </button>
          )}

          <div
            role="group"
            aria-label={lang === 'uk' ? 'Режим списку' : 'View mode'}
            className="inline-flex rounded-lg bg-[#13151c] p-0.5 border border-white/10"
          >
            <button
              type="button"
              onClick={() => setSongViewMode('list')}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                songViewMode === 'list'
                  ? 'bg-[#e09f5a] text-[#0b0c10]'
                  : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <List className="w-3 h-3" />
              <span>{lang === 'uk' ? 'Список' : 'List'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSongViewMode('grouped')}
              className={`px-2 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                songViewMode === 'grouped'
                  ? 'bg-[#e09f5a] text-[#0b0c10]'
                  : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>{lang === 'uk' ? 'За оцінками' : 'By score'}</span>
            </button>
          </div>

          <div
            role="group"
            aria-label={t.densityLabel}
            className="inline-flex rounded-lg bg-[#13151c] p-0.5 border border-white/10"
          >
            {(['compact', 'detailed'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setDensity(mode);
                  saveSongDensity(mode);
                }}
                className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
                  density === mode
                    ? 'bg-[#e09f5a] text-[#0b0c10]'
                    : 'text-[#9ca3af] hover:text-[#f3efe6]'
                }`}
              >
                {mode === 'compact' ? t.densityCompact : t.densityDetailed}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0">{t.playersMode}</span>
            <select
              aria-label={t.playersMode}
              value={embedMode}
              onChange={(e) => {
                const next = e.target.value as EmbedLoadMode;
                setEmbedModeState(next);
                setEmbedLoadMode(next);
              }}
              className="h-8 px-2 rounded-lg bg-[#13151c] border border-white/10 text-[#f3efe6] min-w-0 max-w-full"
            >
              <option value="auto">{t.modeAuto}</option>
              <option value="click">{t.modeClick}</option>
            </select>
          </div>

          <div className="flex items-center gap-1.5 min-w-0">
            <span className="shrink-0">{t.perPage}</span>
            <select
              aria-label={t.perPage}
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-8 px-2 rounded-lg bg-[#13151c] border border-white/10 text-[#f3efe6] min-w-0 max-w-full"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>
        </div>
      </div>

      <FilterBar
        filters={filters}
        meta={meta}
        onChange={handleFilterChange}
        onReset={handleReset}
        totalResults={songs.length}
        mode="songs"
      />

      {error && (
        <div className="rounded-xl bg-[#d95d4e]/15 border border-[#d95d4e]/40 p-4 text-sm text-[#e87c6f]">
          {error}
        </div>
      )}

      {loading && !hasLoadedOnce.current ? (
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-32 rounded-2xl bg-[#13151c] border border-white/5 animate-pulse" />
          ))}
        </div>
      ) : visibleSongs.length === 0 ? (
        !loadingArtists && artists.length === 0 ? (
          <EmptyLibraryOnboarding />
        ) : (
          <div className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-12 text-center space-y-3">
            <Music2 className="w-10 h-10 text-[#4b5563] mx-auto" />
            <div className="text-base font-medium text-[#f3efe6]">{t.nothingFound}</div>
            <p className="text-sm text-[#9ca3af]">{t.nothingFoundSub}</p>
            <button
              type="button"
              onClick={handleReset}
              className="px-4 py-2 rounded-xl bg-[#d95d4e] text-white text-sm font-medium hover:bg-[#c84d3e] transition-colors"
            >
              {t.resetAllFilters}
            </button>
          </div>
        )
      ) : (() => {
        const canReorderMode = filters.sortBy === 'rating' && filters.sortDir === 'desc';

        const renderRow = (song: Song, globalIdx: number) => {
          const { canUp, canDown } = canReorderMode
            ? canMoveWithinSameRating(songs, globalIdx)
            : { canUp: false, canDown: false };
          const dragged = songs.find((s) => s.id === dragSongId);
          const acceptsDrop = Boolean(
            canReorderMode && dragged && dragged.rating === song.rating && dragged.id !== song.id
          );

          return (
            <SongRow
              key={song.id}
              song={song}
              density={density}
              showArtist={!selectedArtist}
              canMoveUp={canUp}
              canMoveDown={canDown}
              onMoveUp={() => {
                const res = stepMoveWithinSameRating(songs, globalIdx, -1);
                if (!res) return;
                setSongs(res.nextList);
                void api.reorderSongsByRating(res.rating, res.orderedIdsForRating);
              }}
              onMoveDown={() => {
                const res = stepMoveWithinSameRating(songs, globalIdx, 1);
                if (!res) return;
                setSongs(res.nextList);
                void api.reorderSongsByRating(res.rating, res.orderedIdsForRating);
              }}
              onMoveToTop={() => {
                const firstSame = songs.find((s) => s.rating === song.rating);
                if (!firstSame || firstSame.id === song.id) return;
                const res = reorderWithinSameRating(songs, song.id, firstSame.id);
                if (!res) return;
                setSongs(res.nextList);
                void api.reorderSongsByRating(res.rating, res.orderedIdsForRating);
              }}
              isDragging={dragSongId === song.id}
              isDragOver={dragOverSongId === song.id && acceptsDrop}
              onDragStartRow={() => setDragSongId(song.id)}
              onDragOverRow={(e) => {
                if (!acceptsDrop) return;
                e.preventDefault();
                setDragOverSongId(song.id);
              }}
              onDropRow={(e) => {
                e.preventDefault();
                if (!canReorderMode || dragSongId === null) return;
                const res = reorderWithinSameRating(songs, dragSongId, song.id);
                setDragSongId(null);
                setDragOverSongId(null);
                if (!res) return;
                setSongs(res.nextList);
                void api.reorderSongsByRating(res.rating, res.orderedIdsForRating);
              }}
              onDragEndRow={() => {
                setDragSongId(null);
                setDragOverSongId(null);
              }}
              onSongUpdated={handleSongUpdated}
            />
          );
        };

        if (songViewMode === 'grouped') {
          const buckets: { key: string; label: string; items: { song: Song; globalIdx: number }[] }[] = [
            { key: 'b100', label: '100', items: [] },
            { key: 'b90', label: '90–99', items: [] },
            { key: 'b80', label: '80–89', items: [] },
            { key: 'b70', label: '70–79', items: [] },
            { key: 'b60', label: '60–69', items: [] },
            { key: 'b0', label: '< 60', items: [] },
            { key: 'unrated', label: lang === 'uk' ? 'Неоцінені' : 'Unrated', items: [] },
          ];
          songs.forEach((song, idx) => {
            if (song.rating === null || song.rating === undefined) {
              buckets[6].items.push({ song, globalIdx: idx });
            } else if (song.rating === 100) {
              buckets[0].items.push({ song, globalIdx: idx });
            } else if (song.rating >= 90) {
              buckets[1].items.push({ song, globalIdx: idx });
            } else if (song.rating >= 80) {
              buckets[2].items.push({ song, globalIdx: idx });
            } else if (song.rating >= 70) {
              buckets[3].items.push({ song, globalIdx: idx });
            } else if (song.rating >= 60) {
              buckets[4].items.push({ song, globalIdx: idx });
            } else {
              buckets[5].items.push({ song, globalIdx: idx });
            }
          });
          const activeBuckets = buckets.filter((b) => b.items.length > 0);
          const allCollapsed = activeBuckets.length > 0 && activeBuckets.every((b) => collapsedBuckets.has(b.key));

          return (
            <div className={`space-y-4 transition-opacity duration-200 ${isRefreshing ? 'opacity-75' : 'opacity-100'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {activeBuckets.map((b) => (
                    <button
                      key={b.key}
                      type="button"
                      onClick={() => {
                        setCollapsedBuckets((prev) => {
                          const next = new Set(prev);
                          next.delete(b.key);
                          return next;
                        });
                        document.getElementById(`score-bucket-${b.key}`)?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        });
                      }}
                      className="px-2.5 py-1 rounded-lg bg-[#13151c] hover:bg-white/10 border border-white/10 text-xs font-mono-num text-[#d1d5db] cursor-pointer"
                    >
                      {b.label} <span className="text-[#e09f5a]">({b.items.length})</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (allCollapsed) {
                      setCollapsedBuckets(new Set());
                    } else {
                      setCollapsedBuckets(new Set(activeBuckets.map((b) => b.key)));
                    }
                  }}
                  className="text-xs text-[#9ca3af] hover:text-[#f3efe6] px-2.5 py-1 rounded-lg bg-[#13151c] border border-white/10 cursor-pointer"
                >
                  {allCollapsed
                    ? lang === 'uk' ? 'Розгорнути всі' : 'Expand all'
                    : lang === 'uk' ? 'Згорнути всі' : 'Collapse all'}
                </button>
              </div>

              {activeBuckets.map((bucket) => {
                const isCollapsed = collapsedBuckets.has(bucket.key);
                const byExactRating = new Map<number, Song[]>();
                for (const { song } of bucket.items) {
                  if (song.rating === null || song.rating === undefined) continue;
                  const list = byExactRating.get(song.rating);
                  if (list) list.push(song);
                  else byExactRating.set(song.rating, [song]);
                }
                const duelableGroups = Array.from(byExactRating.entries())
                  .filter(([, groupSongs]) => groupSongs.length >= MIN_DUEL_SONGS)
                  .sort((a, b) => b[0] - a[0])
                  .map(([rating, groupSongs]) => ({ rating, songs: groupSongs }));
                const isSingleExactBucket =
                  duelableGroups.length === 1 &&
                  duelableGroups[0].songs.length === bucket.items.length;

                return (
                  <section
                    key={bucket.key}
                    id={`score-bucket-${bucket.key}`}
                    className="rounded-2xl bg-[#13151c]/60 border border-white/[0.07] overflow-hidden scroll-mt-24"
                  >
                    <div className="w-full px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-[#13151c]">
                      <button
                        type="button"
                        onClick={() => {
                          setCollapsedBuckets((prev) => {
                            const next = new Set(prev);
                            if (next.has(bucket.key)) next.delete(bucket.key);
                            else next.add(bucket.key);
                            return next;
                          });
                        }}
                        className="flex items-center gap-2 hover:opacity-90 transition-opacity cursor-pointer"
                      >
                        {isCollapsed ? (
                          <ChevronRight className="w-4 h-4 text-[#9ca3af]" />
                        ) : (
                          <ChevronDown className="w-4 h-4 text-[#e09f5a]" />
                        )}
                        <span className="font-mono-num text-sm font-bold text-[#f3efe6]">
                          {bucket.label}
                        </span>
                        <span className="text-xs font-mono-num px-2 py-0.5 rounded-full bg-white/[0.06] text-[#9ca3af]">
                          {bucket.items.length}
                        </span>
                      </button>

                      {duelableGroups.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {duelableGroups.map((group) => (
                            <Tooltip
                              key={group.rating}
                              content={t.duelBucketTooltip}
                              position="top"
                              align="end"
                            >
                              <button
                                type="button"
                                onClick={() =>
                                  setDuelConfig({
                                    title: `${group.rating}`,
                                    songs: group.songs,
                                    mode: 'reorder',
                                    lockedRating: group.rating,
                                  })
                                }
                                className="h-7 px-2.5 rounded-lg bg-[#d95d4e]/15 hover:bg-[#d95d4e]/25 border border-[#d95d4e]/35 text-[#f3efe6] text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <Swords className="w-3.5 h-3.5 text-[#e09f5a] shrink-0" />
                                <span>
                                  {isSingleExactBucket
                                    ? t.duelShortBtn
                                    : `${t.duelShortBtn} ${group.rating}`}
                                </span>
                              </button>
                            </Tooltip>
                          ))}
                        </div>
                      )}
                    </div>
                    {!isCollapsed && (
                      <div className={`p-2 sm:p-3 ${density === 'compact' ? 'space-y-1.5' : 'space-y-3'}`}>
                        {bucket.items.map(({ song, globalIdx }) => renderRow(song, globalIdx))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          );
        }

        return (
          <div
            className={`${
              density === 'compact' ? 'space-y-1.5' : 'space-y-3'
            } transition-opacity duration-200 ${isRefreshing ? 'opacity-75' : 'opacity-100'}`}
          >
            {canReorderMode && hasAnyTiedRating(visibleSongs) && (
              <p className="text-xs text-[#9ca3af] px-1">{t.reorderSameScoreHint}</p>
            )}
            {visibleSongs.map((song, idx) => renderRow(song, startIdx + idx))}
          </div>
        );
      })()}

      {songViewMode === 'list' && totalPages > 1 && (
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
          <div className="text-xs text-[#9ca3af] font-mono-num">
            {t.shownRange(startIdx + 1, Math.min(startIdx + pageSize, songs.length), songs.length)}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => {
                setPage((p) => Math.max(1, p - 1));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="h-9 px-3 rounded-lg bg-[#13151c] border border-white/10 text-sm text-[#f3efe6] disabled:opacity-40 inline-flex items-center gap-1 hover:bg-white/5"
            >
              <ChevronLeft className="w-4 h-4" /> {t.prev}
            </button>
            <span className="font-mono-num text-xs text-[#9ca3af] px-2">
              {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => {
                setPage((p) => Math.min(totalPages, p + 1));
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="h-9 px-3 rounded-lg bg-[#13151c] border border-white/10 text-sm text-[#f3efe6] disabled:opacity-40 inline-flex items-center gap-1 hover:bg-white/5"
            >
              {t.next} <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {duelConfig && duelConfig.songs.length >= MIN_DUEL_SONGS && (
        <TrackDuelModal
          title={duelConfig.title}
          songs={duelConfig.songs}
          mode={duelConfig.mode}
          lockedRating={duelConfig.lockedRating}
          onClose={() => setDuelConfig(null)}
          onApplied={() => {
            void fetchSongs(filters, selectedArtistId, standaloneOnly);
            void refreshArtists();
          }}
        />
      )}
    </div>
  );
}
