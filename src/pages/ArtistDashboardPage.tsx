import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Disc3,
  Music2,
  Percent,
  Award,
  TrendingUp,
  ArrowRight,
  Sparkles,
  Play,
  RefreshCw,
  ExternalLink,
  Loader2,
  Trophy,
  GripVertical,
  ChevronUp,
  ChevronDown,
  FileText,
  Check,
  Pencil,
  Wand2,
  Compass,
} from 'lucide-react';
import { api } from '../api';
import { useArtist } from '../context/ArtistContext';
import { usePreferences } from '../context/PreferencesContext';
import { CATEGORY_LABELS } from '../i18n/translations';
import { type NextUpResponse, type StatsResponse } from '../types';
import { SongRow } from '../components/SongRow';
import { EmptyLibraryOnboarding } from '../components/EmptyLibraryOnboarding';
import { VinylStackEmblem } from '../components/VinylStackEmblem';
import {
  canMoveWithinSameRating,
  hasAnyTiedRating,
  reorderWithinSameRating,
  stepMoveWithinSameRating,
} from '../utils/reorderSameScore';

export function ArtistDashboardPage() {
  const { artists, loadingArtists, selectedArtist, selectedArtistId, refreshArtists } = useArtist();
  const { lang, t } = usePreferences();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [syncStage, setSyncStage] = useState<string | null>(null);
  const [syncRunning, setSyncRunning] = useState(false);
  const [syncErrorCode, setSyncErrorCode] = useState<string | null>(null);
  const [dragSongId, setDragSongId] = useState<number | null>(null);
  const [dragOverSongId, setDragOverSongId] = useState<number | null>(null);
  const [artistNote, setArtistNote] = useState('');
  const [artistNoteDraft, setArtistNoteDraft] = useState('');
  const [artistNoteEditing, setArtistNoteEditing] = useState(false);
  const [artistNoteSaving, setArtistNoteSaving] = useState(false);
  const [artistNoteSaved, setArtistNoteSaved] = useState(false);
  const [studioOnly, setStudioOnly] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('dt_studio_only') === '1';
    } catch {
      return false;
    }
  });
  const [nextUp, setNextUp] = useState<NextUpResponse | null>(null);

  const toggleStudioOnly = () => {
    setStudioOnly((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('dt_studio_only', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const loadStats = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const data = await api.getStats(selectedArtistId);
        if (silent) {
          setStats((prev) =>
            prev
              ? {
                  ...data,
                  nextUnratedSongs: prev.nextUnratedSongs,
                }
              : data
          );
        } else {
          setStats(data);
        }
        setError(null);
      } catch (err) {
        if (!silent) {
          setError(err instanceof Error ? err.message : t.authFallbackError);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [selectedArtistId, t.authFallbackError]
  );

  useEffect(() => {
    void loadStats(false);
  }, [loadStats]);

  const loadNextUp = useCallback(async () => {
    try {
      const data = await api.getNextUp(selectedArtistId, studioOnly);
      setNextUp(data);
    } catch {
      setNextUp(null);
    }
  }, [selectedArtistId, studioOnly]);

  useEffect(() => {
    void loadNextUp();
  }, [loadNextUp]);

  useEffect(() => {
    let cancelled = false;
    setArtistNoteEditing(false);
    setArtistNoteSaved(false);
    if (!selectedArtistId) {
      setArtistNote('');
      setArtistNoteDraft('');
      return;
    }
    api
      .getArtistNote(selectedArtistId)
      .then((res) => {
        if (cancelled) return;
        setArtistNote(res.note || '');
        setArtistNoteDraft(res.note || '');
      })
      .catch(() => {
        if (cancelled) return;
        setArtistNote('');
        setArtistNoteDraft('');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedArtistId]);

  const handleSaveArtistNote = async () => {
    if (!selectedArtistId) return;
    setArtistNoteSaving(true);
    try {
      const res = await api.saveArtistNote(selectedArtistId, artistNoteDraft);
      setArtistNote(res.note);
      setArtistNoteDraft(res.note);
      setArtistNoteEditing(false);
      setArtistNoteSaved(true);
      window.setTimeout(() => setArtistNoteSaved(false), 2500);
    } finally {
      setArtistNoteSaving(false);
    }
  };

  const handleSongUpdated = (
    songId: number,
    patch: { rating?: number | null; note?: string }
  ) => {
    setStats((prev) =>
      prev
        ? {
            ...prev,
            nextUnratedSongs: prev.nextUnratedSongs.map((s) =>
              s.id === songId
                ? {
                    ...s,
                    ...(patch.rating !== undefined ? { rating: patch.rating } : {}),
                    ...(patch.note !== undefined ? { note: patch.note } : {}),
                  }
                : s
            ),
          }
        : prev
    );
    void loadStats(true);
    void loadNextUp();
    void refreshArtists();
  };

  const handleStepTopSong = (index: number, dir: -1 | 1) => {
    if (!stats) return;
    const res = stepMoveWithinSameRating(stats.topSongs, index, dir);
    if (!res) return;
    setStats((prev) => (prev ? { ...prev, topSongs: res.nextList } : prev));
    void api.reorderSongsByRating(res.rating, res.orderedIdsForRating);
  };

  const handleDropTopSong = (targetId: number) => {
    if (!stats || dragSongId === null) {
      setDragSongId(null);
      setDragOverSongId(null);
      return;
    }
    const res = reorderWithinSameRating(stats.topSongs, dragSongId, targetId);
    setDragSongId(null);
    setDragOverSongId(null);
    if (!res) return;
    setStats((prev) => (prev ? { ...prev, topSongs: res.nextList } : prev));
    void api.reorderSongsByRating(res.rating, res.orderedIdsForRating);
  };

  const handleSync = async (skipSpotifyApi = false) => {
    if (!selectedArtist) return;
    setSyncRunning(true);
    setSyncErrorCode(null);
    setSyncStage('…');
    try {
      const { jobId } = await api.syncArtist(selectedArtist.id, { skipSpotifyApi });
      const timer = window.setInterval(async () => {
        try {
          const st = await api.getJobStatus(jobId);
          setSyncStage(`${st.stage} (${st.percent}%)`);
          if (st.status === 'completed' || st.status === 'error') {
            window.clearInterval(timer);
            setSyncRunning(false);
            if (st.status === 'completed') {
              setSyncErrorCode(null);
              setSyncStage(`+${st.addedReleases} / +${st.addedSongs}`);
              await refreshArtists();
              await loadStats(true);
              window.setTimeout(() => setSyncStage(null), 4000);
            } else {
              const code = st.errorCode ?? null;
              setSyncErrorCode(code);
              setSyncStage(`${t.errorText}: ${st.error}`);
              if (code !== 'SPOTIFY_API_FAILED') {
                window.setTimeout(() => setSyncStage(null), 5000);
              }
            }
          }
        } catch {
          // retry
        }
      }, 600);
    } catch (err) {
      setSyncRunning(false);
      setSyncErrorCode(null);
      setSyncStage(err instanceof Error ? err.message : t.errorText);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-44 rounded-3xl bg-[#13151c] border border-white/5" />
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 rounded-2xl bg-[#13151c] border border-white/5" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="rounded-2xl bg-[#13151c] border border-[#d95d4e]/40 p-6 text-center">
        <p className="text-[#e87c6f] font-medium">{error || t.errorText}</p>
      </div>
    );
  }

  if (!loadingArtists && artists.length === 0) {
    return <EmptyLibraryOnboarding />;
  }

  const cards = [
    {
      label: t.totalSongsCard,
      value: stats.totalSongs,
      sub: t.uniqueTracksSub,
      icon: Music2,
      accent: 'text-[#f3efe6]',
    },
    {
      label: t.ratedSongsLabel,
      value: stats.ratedSongs,
      sub: t.leftToRateSub(Math.max(0, stats.totalSongs - stats.ratedSongs)),
      icon: Sparkles,
      accent: 'text-[#e09f5a]',
    },
    {
      label: t.ratingProgressCard,
      value: `${stats.completionPercent}%`,
      sub: t.catalogCompletionSub,
      icon: Percent,
      accent: 'text-[#5fb38e]',
    },
    {
      label: t.ratedReleasesLabel,
      value: `${stats.ratedReleases}/${stats.totalReleases}`,
      sub: t.separateSubjectiveSub,
      icon: Disc3,
      accent: 'text-[#d98c5f]',
    },
    {
      label: t.avgSongScoreCard,
      value: stats.averageSongRating !== null ? stats.averageSongRating : '—',
      sub: stats.averageSongRating !== null ? t.outOf100Sub : t.noRatingsYetSub,
      icon: TrendingUp,
      accent: 'text-[#d95d4e]',
    },
  ];

  const showTiedHint = hasAnyTiedRating(stats.topSongs);

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#171923] via-[#13151c] to-[#1a1418] border border-white/[0.08] p-4 sm:p-6 lg:p-8">
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5 sm:gap-6">
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5 max-w-2xl min-w-0">
            {selectedArtist?.image_url && (
              <img
                src={selectedArtist.image_url}
                alt={selectedArtist.name}
                className="w-20 h-20 sm:w-28 sm:h-28 rounded-2xl object-cover border border-white/15 shadow-2xl shrink-0"
              />
            )}
            <div className="space-y-3 min-w-0">
              <h1 className="font-display text-xl sm:text-3xl lg:text-4xl font-bold text-[#f3efe6] leading-tight break-words">
                {selectedArtist ? (
                  <>
                    {lang === 'uk' ? 'Дискографія ' : ''}
                    <span className="text-[#e09f5a]">{selectedArtist.name}</span>
                    {lang === 'en' ? ' Discography' : ''}
                  </>
                ) : (
                  t.overviewAllArtists
                )}
              </h1>
              <div className="pt-1 flex flex-wrap items-center gap-2">
                <Link
                  to="/songs"
                  className="px-4 py-2 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition-colors shadow-lg shadow-[#d95d4e]/25"
                >
                  <Play className="w-4 h-4 fill-current" />
                  <span>{t.rateSongsBtn}</span>
                </Link>
                <Link
                  to={studioOnly ? '/releases?studioOnly=1' : '/releases'}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-[#f3efe6] text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors"
                >
                  <Disc3 className="w-4 h-4" />
                  <span>{t.releasesBtn(stats.totalReleases)}</span>
                </Link>
                <button
                  type="button"
                  onClick={toggleStudioOnly}
                  aria-pressed={studioOnly}
                  className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                    studioOnly
                      ? 'bg-[#5fb38e]/20 border-[#5fb38e]/50 text-[#7cc9a7]'
                      : 'bg-white/[0.04] hover:bg-white/[0.09] border-white/10 text-[#d1d5db]'
                  }`}
                >
                  <Disc3 className="w-3.5 h-3.5" />
                  <span>{t.studioOnlyToggle}</span>
                </button>
                {selectedArtist && (
                  <button
                    type="button"
                    disabled={syncRunning}
                    onClick={() => void handleSync(false)}
                    className="px-3.5 py-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-xs font-medium text-[#d1d5db] inline-flex items-center gap-1.5 disabled:opacity-60"
                  >
                    {syncRunning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#e09f5a]" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    <span>{t.checkNewReleases}</span>
                  </button>
                )}
                {selectedArtist?.spotify_url && (
                  <a
                    href={selectedArtist.spotify_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-2 rounded-xl bg-[#1DB954]/10 border border-[#1DB954]/30 text-xs font-medium text-[#1DB954] inline-flex items-center gap-1"
                  >
                    <span>Spotify</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
              {syncStage && (
                <div className="space-y-2">
                  <div
                    className={`text-xs ${
                      syncErrorCode ? 'text-[#e87c6f]' : 'text-[#e09f5a]'
                    }`}
                  >
                    {syncStage}
                  </div>
                  {syncErrorCode === 'SPOTIFY_API_FAILED' && (
                    <div className="rounded-xl bg-[#d95d4e]/10 border border-[#d95d4e]/30 p-3 space-y-2 max-w-xl">
                      <p className="text-xs text-[#d1d5db] leading-snug">
                        {t.spotifyApiFailedHint}
                      </p>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={syncRunning}
                          onClick={() => void handleSync(true)}
                          className="px-3 py-1.5 rounded-lg bg-[#e09f5a] hover:bg-[#d18f49] text-xs font-semibold text-[#0b0c10] transition-colors cursor-pointer"
                        >
                          {t.syncOtherSources}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSyncStage(null);
                            setSyncErrorCode(null);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-[#f3efe6] transition-colors cursor-pointer"
                        >
                          {t.close}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-5 w-full lg:w-auto min-w-0 shrink-0">
            <div className="hidden md:flex items-center justify-center shrink-0">
              <VinylStackEmblem size="lg" />
            </div>

            <div className="flex-1 min-w-0 lg:flex-none lg:w-64 rounded-2xl bg-[#0b0c10]/70 border border-white/[0.08] p-4 sm:p-5 space-y-3">
            {studioOnly && nextUp?.studioSummary ? (
              <>
                <div className="flex items-center justify-between text-xs text-[#7cc9a7] font-medium">
                  <span>{t.studioOnlyToggle}</span>
                  <span className="font-mono-num font-bold">
                    {nextUp.studioSummary.completionPercent}%
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#5fb38e] to-[#7cc9a7] transition-all duration-700"
                    style={{
                      width: `${Math.min(100, nextUp.studioSummary.completionPercent)}%`,
                    }}
                  />
                </div>
                <div className="text-[11px] text-[#d1d5db] font-mono-num leading-snug">
                  {t.studioDiscographyProgress(
                    nextUp.studioSummary.ratedTracks,
                    nextUp.studioSummary.totalTracks,
                    nextUp.studioSummary.completionPercent
                  )}
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center justify-between text-xs text-[#9ca3af]">
                  <span>{t.overallProgress}</span>
                  <span className="font-mono-num text-[#e09f5a] font-bold">
                    {stats.completionPercent}%
                  </span>
                </div>
                <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#d95d4e] via-[#e09f5a] to-[#5fb38e] transition-all duration-700"
                    style={{ width: `${Math.min(100, stats.completionPercent)}%` }}
                  />
                </div>
                <div className="text-xs text-[#9ca3af] flex justify-between font-mono-num">
                  <span>
                    {stats.ratedSongs} {t.ratedWord.toLowerCase()}
                  </span>
                  <span>{t.totalOf(stats.totalSongs)}</span>
                </div>
              </>
            )}
          </div>
          </div>
        </div>
      </section>

      {selectedArtist && (
        <section className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <FileText className="w-4 h-4 text-[#e09f5a] shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                {t.artistNoteTitle}
              </h2>
              {artistNoteSaved && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#5fb38e]/15 border border-[#5fb38e]/30 text-[11px] font-medium text-[#7cc9a7]">
                  <Check className="w-3 h-3" />
                  {t.artistNoteSaved}
                </span>
              )}
            </div>
            {!artistNoteEditing && (
              <button
                type="button"
                onClick={() => {
                  setArtistNoteDraft(artistNote);
                  setArtistNoteEditing(true);
                }}
                className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#f3efe6] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5 text-[#e09f5a]" />
                <span>{artistNote ? t.artistNoteEdit : t.artistNoteAdd}</span>
              </button>
            )}
          </div>

          {artistNoteEditing ? (
            <div className="space-y-2.5">
              <textarea
                value={artistNoteDraft}
                onChange={(e) => setArtistNoteDraft(e.target.value)}
                rows={3}
                placeholder={t.artistNotePlaceholder}
                className="w-full rounded-xl bg-[#0b0c10] border border-white/15 focus:border-[#e09f5a] px-3.5 py-2.5 text-sm text-[#f3efe6] placeholder-[#6b7280] focus:outline-none resize-y"
              />
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={artistNoteSaving}
                  onClick={() => {
                    setArtistNoteDraft(artistNote);
                    setArtistNoteEditing(false);
                  }}
                  className="px-3 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#d1d5db] transition-colors cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="button"
                  disabled={artistNoteSaving}
                  onClick={() => void handleSaveArtistNote()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#e09f5a] hover:bg-[#d18f49] text-xs font-semibold text-[#0b0c10] inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {artistNoteSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{t.artistNoteSave}</span>
                </button>
              </div>
            </div>
          ) : artistNote ? (
            <p className="text-sm text-[#d1d5db] whitespace-pre-wrap leading-relaxed break-words">
              {artistNote}
            </p>
          ) : (
            <p className="text-xs text-[#6b7280]">{t.artistNoteEmpty}</p>
          )}
        </section>
      )}

      {nextUp && nextUp.items.length > 0 && (
        <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <Compass className="w-4 h-4 text-[#e09f5a] shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                {t.nextUpTitle}
              </h2>
            </div>
            {studioOnly && nextUp.studioSummary && (
              <span className="text-[11px] font-mono-num text-[#7cc9a7]">
                {t.studioDiscographyProgress(
                  nextUp.studioSummary.ratedTracks,
                  nextUp.studioSummary.totalTracks,
                  nextUp.studioSummary.completionPercent
                )}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {nextUp.items.map((item) => (
              <div
                key={item.id}
                className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.07] p-3.5 flex flex-col justify-between gap-3 min-w-0"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                    {item.coverUrl ? (
                      <img
                        src={item.coverUrl}
                        alt={item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Disc3 className="w-6 h-6 text-[#4b5563]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <Link
                      to={`/releases/${item.slug}`}
                      className="text-sm font-semibold text-[#f3efe6] hover:text-[#e09f5a] transition-colors line-clamp-1 block"
                    >
                      {item.title}
                    </Link>
                    <div className="text-[11px] text-[#9ca3af] truncate">
                      {!selectedArtist && <span>{item.artistName} · </span>}
                      {item.releaseYear && <span>{item.releaseYear}</span>}
                    </div>
                    {item.reason === 'needs_album_rating' ? (
                      <div className="text-[11px] text-[#e09f5a] font-medium leading-snug">
                        {t.nextUpNeedsAlbumRating}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-[#9ca3af] font-mono-num">
                          <span>
                            {item.ratedTracks > 0
                              ? t.nextUpTracksProgress(item.ratedTracks, item.totalTracks)
                              : t.nextUpUnstarted}
                          </span>
                          <span className="text-[#5fb38e]">{item.completionPercent}%</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#d95d4e] to-[#5fb38e]"
                            style={{ width: `${Math.min(100, item.completionPercent)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <Link
                    to={`/releases/${item.slug}?wizard=1`}
                    className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#e09f5a]/15 hover:bg-[#e09f5a]/25 border border-[#e09f5a]/35 text-[#e09f5a] text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors truncate"
                  >
                    <Wand2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t.nextUpRateWizard}</span>
                  </Link>
                  <Link
                    to={`/releases/${item.slug}`}
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[#f3efe6] text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors shrink-0"
                  >
                    <span>{t.nextUpOpenRelease}</span>
                    <ArrowRight className="w-3 h-3" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 sm:gap-4">
        {cards.map((c, idx) => {
          const Icon = c.icon;
          const isLastOdd = idx === cards.length - 1;
          return (
            <div
              key={c.label}
              className={`rounded-2xl bg-[#13151c] border border-white/[0.07] p-3.5 sm:p-5 flex flex-col justify-between gap-2.5 sm:gap-3 min-w-0 ${
                isLastOdd ? 'col-span-2 sm:col-span-1' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2 min-w-0">
                <span className="text-[11px] sm:text-xs text-[#9ca3af] font-medium leading-tight">
                  {c.label}
                </span>
                <Icon className={`w-4 h-4 ${c.accent} opacity-80 shrink-0`} />
              </div>
              <div>
                <div className={`font-mono-num text-xl sm:text-2xl xl:text-3xl font-bold ${c.accent}`}>
                  {c.value}
                </div>
                <div className="text-[11px] text-[#6b7280] mt-1 leading-tight">{c.sub}</div>
              </div>
            </div>
          );
        })}
      </section>

      <section className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] min-w-0">
            {t.categoriesTitle}
          </h2>
          <Link
            to="/songs"
            className="text-xs text-[#e09f5a] hover:underline inline-flex items-center gap-1 shrink-0 whitespace-nowrap"
          >
            {t.allSongsLink} <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {stats.categoryBreakdown.map((item) => {
            const pct = item.total > 0 ? Math.round((item.rated / item.total) * 100) : 0;
            return (
              <Link
                key={item.category}
                to={`/songs?category=${encodeURIComponent(item.category)}`}
                className="group rounded-xl bg-[#0b0c10]/60 hover:bg-[#1a1d27] border border-white/[0.06] hover:border-white/15 p-3.5 transition-all"
              >
                <div className="flex items-center justify-between gap-2 min-w-0">
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-[#f3efe6] group-hover:text-[#e09f5a] transition-colors truncate">
                      {item.category}
                    </div>
                    <div className="text-[11px] text-[#6b7280] truncate">
                      {CATEGORY_LABELS[lang][item.category]}
                    </div>
                  </div>
                  <div className="text-right font-mono-num shrink-0">
                    <div className="text-xs text-[#f3efe6]">
                      {item.rated}/{item.total}
                    </div>
                    {item.avgRating !== null && (
                      <div className="text-[11px] text-[#5fb38e]">
                        {t.avgShort} {item.avgRating}
                      </div>
                    )}
                  </div>
                </div>
                <div className="mt-2.5 w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className="h-full bg-[#e09f5a] transition-all duration-500"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <Award className="w-5 h-5 text-[#e09f5a] shrink-0" />
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] min-w-0">
                  {t.topSongsTitle}
                </h2>
              </div>
              {showTiedHint && (
                <p className="text-[11px] text-[#9ca3af] mt-0.5">{t.reorderSameScoreHint}</p>
              )}
            </div>
            <Link
              to="/songs?sortBy=rating&sortDir=desc&ratedStatus=rated"
              className="text-xs text-[#e09f5a] hover:underline shrink-0 whitespace-nowrap"
            >
              {t.viewAll}
            </Link>
          </div>

          {stats.topSongs.length === 0 ? (
            <div className="rounded-xl bg-[#0b0c10]/60 border border-dashed border-white/10 p-6 text-center text-sm text-[#9ca3af]">
              {t.noArtistRatedSongs}
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.topSongs.map((song, idx) => {
                const { canUp, canDown } = canMoveWithinSameRating(stats.topSongs, idx);
                const canDrag = canUp || canDown;
                const dragged = stats.topSongs.find((s) => s.id === dragSongId);
                const acceptsDrop = Boolean(dragged && dragged.rating === song.rating && dragged.id !== song.id);
                return (
                  <div
                    key={song.id}
                    draggable={canDrag}
                    onDragStart={(e) => {
                      const target = e.target as HTMLElement | null;
                      if (target?.closest('button, a')) {
                        e.preventDefault();
                        return;
                      }
                      setDragSongId(song.id);
                    }}
                    onDragOver={(e) => {
                      if (!acceptsDrop) return;
                      e.preventDefault();
                      setDragOverSongId(song.id);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDropTopSong(song.id);
                    }}
                    onDragEnd={() => {
                      setDragSongId(null);
                      setDragOverSongId(null);
                    }}
                    className={`flex items-center gap-2 sm:gap-3 rounded-xl bg-[#0b0c10]/60 border p-2.5 transition-all ${
                      dragOverSongId === song.id && acceptsDrop
                        ? 'border-[#e09f5a] ring-1 ring-[#e09f5a]/50'
                        : 'border-white/[0.05]'
                    } ${dragSongId === song.id ? 'opacity-50' : ''}`}
                  >
                    {canDrag && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        <span
                          title={t.reorderSameScoreHint}
                          className="text-[#6b7280] cursor-grab active:cursor-grabbing hidden sm:inline-flex"
                        >
                          <GripVertical className="w-3.5 h-3.5" />
                        </span>
                        <div className="flex flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={!canUp}
                            onClick={() => handleStepTopSong(idx, -1)}
                            title={t.moveUpTitle}
                            aria-label={t.moveUpTitle}
                            className="w-5 h-4 rounded bg-white/[0.04] hover:bg-[#e09f5a]/20 text-[#9ca3af] hover:text-[#e09f5a] disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center border border-white/[0.08]"
                          >
                            <ChevronUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={!canDown}
                            onClick={() => handleStepTopSong(idx, 1)}
                            title={t.moveDownTitle}
                            aria-label={t.moveDownTitle}
                            className="w-5 h-4 rounded bg-white/[0.04] hover:bg-[#e09f5a]/20 text-[#9ca3af] hover:text-[#e09f5a] disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center border border-white/[0.08]"
                          >
                            <ChevronDown className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    )}
                    <span className="font-mono-num text-xs text-[#6b7280] w-5 text-center shrink-0">
                      {idx + 1}
                    </span>
                    {song.cover_url ? (
                      <img
                        src={song.cover_url}
                        alt={song.title}
                        className="w-10 h-10 rounded-lg object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-[#1a1d27] shrink-0" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-medium text-[#f3efe6] truncate flex items-center gap-1.5">
                        {(song.best_of_releases?.length ?? 0) > 0 && (
                          <Trophy className="w-3.5 h-3.5 text-[#f3c969] shrink-0" />
                        )}
                        <span className="truncate">
                          {song.title}
                          {song.version_tag && (
                            <span className="ml-1.5 text-xs text-[#e09f5a]">({song.version_tag})</span>
                          )}
                        </span>
                      </div>
                      <div className="text-xs text-[#9ca3af] truncate">
                        {song.primary_release_title || song.category}
                      </div>
                    </div>
                    <span className="font-mono-num text-sm font-bold text-[#5fb38e] px-2.5 py-1 rounded-lg bg-[#5fb38e]/10 border border-[#5fb38e]/25 shrink-0">
                      {song.rating}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-4 sm:p-6 space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <Disc3 className="w-5 h-5 text-[#d95d4e] shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] min-w-0">
                {t.topAlbumsTitle}
              </h2>
            </div>
            <Link
              to="/releases?sortBy=rating&sortDir=desc&ratedStatus=rated"
              className="text-xs text-[#e09f5a] hover:underline shrink-0 whitespace-nowrap"
            >
              {t.viewAll}
            </Link>
          </div>

          {stats.topAlbums.length === 0 ? (
            <div className="rounded-xl bg-[#0b0c10]/60 border border-dashed border-white/10 p-6 text-center text-sm text-[#9ca3af]">
              {t.noArtistRatedAlbums}
            </div>
          ) : (
            <div className="space-y-2.5">
              {stats.topAlbums.map((rel, idx) => (
                <Link
                  key={rel.id}
                  to={`/releases/${rel.slug}`}
                  className="flex items-center gap-3 rounded-xl bg-[#0b0c10]/60 hover:bg-[#1a1d27] border border-white/[0.05] p-2.5 transition-colors"
                >
                  <span className="font-mono-num text-xs text-[#6b7280] w-5 text-center">
                    {idx + 1}
                  </span>
                  {rel.cover_url ? (
                    <img
                      src={rel.cover_url}
                      alt={rel.title}
                      className="w-10 h-10 rounded-lg object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-[#1a1d27] shrink-0" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium text-[#f3efe6] truncate">{rel.title}</div>
                    <div className="text-xs text-[#9ca3af] truncate flex items-center gap-1.5">
                      <span>
                        {rel.category} • {rel.release_year || '—'}
                      </span>
                      {rel.best_song_title && (
                        <span className="inline-flex items-center gap-1 text-[#f3c969] truncate">
                          • <Trophy className="w-3 h-3 shrink-0" /> {rel.best_song_title}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="font-mono-num text-sm font-bold text-[#e09f5a] px-2.5 py-1 rounded-lg bg-[#e09f5a]/10 border border-[#e09f5a]/25">
                    {rel.rating}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {stats.nextUnratedSongs.length > 0 && (
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="min-w-0">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                {t.quickRatingTitle}
              </h2>
              <p className="text-xs text-[#9ca3af]">{t.quickRatingSub}</p>
            </div>
            <Link
              to="/songs?ratedStatus=unrated"
              className="text-xs text-[#e09f5a] hover:underline shrink-0 whitespace-nowrap"
            >
              {t.allUnratedLink}
            </Link>
          </div>
          <div className="space-y-3">
            {stats.nextUnratedSongs.map((song) => (
              <SongRow
                key={song.id}
                song={song}
                showArtist={!selectedArtist}
                onSongUpdated={handleSongUpdated}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
