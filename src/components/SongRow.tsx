import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  Clock,
  Disc3,
  GripVertical,
  Link2,
  Loader2,
  Pause,
  Play,
  SlidersHorizontal,
  Trophy,
  Users,
  Youtube,
} from 'lucide-react';
import { api, formatDuration } from '../api';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';
import { CATEGORY_LABELS } from '../i18n/translations';
import { formatRelativeRatedAt } from '../utils/formatRelativeTime';
import { CATEGORY_META, type RatingCriteria, type Song, type UserTag } from '../types';
import { RatingControl } from './RatingControl';
import { SpotifyEmbed } from './SpotifyEmbed';
import { Tooltip } from './Tooltip';

export type SongDensity = 'compact' | 'detailed';

const DENSITY_STORAGE_KEY = 'dtr_song_density';

export function getSavedSongDensity(): SongDensity {
  try {
    return localStorage.getItem(DENSITY_STORAGE_KEY) === 'detailed' ? 'detailed' : 'compact';
  } catch {
    return 'compact';
  }
}

export function saveSongDensity(density: SongDensity): void {
  try {
    localStorage.setItem(DENSITY_STORAGE_KEY, density);
  } catch {
    // ignore storage errors
  }
}

interface SongRowProps {
  song: Song;
  trackNumber?: number;
  showArtist?: boolean;
  density?: SongDensity;
  onSongUpdated?: (
    songId: number,
    patch: { rating?: number | null; note?: string; criteria?: RatingCriteria | null; tags?: UserTag[] }
  ) => void;
  currentReleaseId?: number;
  isBestTrackOnCurrentRelease?: boolean;
  bestTrackBusy?: boolean;
  onToggleBestTrack?: () => void;
  canMoveUp?: boolean;
  canMoveDown?: boolean;
  onMoveUp?: () => void;
  onMoveDown?: () => void;
  onMoveToTop?: () => void;
  isDragging?: boolean;
  isDragOver?: boolean;
  onDragStartRow?: (e: React.DragEvent) => void;
  onDragOverRow?: (e: React.DragEvent) => void;
  onDropRow?: (e: React.DragEvent) => void;
  onDragEndRow?: () => void;
}

export function SongRow({
  song,
  trackNumber,
  showArtist = false,
  density = 'compact',
  onSongUpdated,
  currentReleaseId,
  isBestTrackOnCurrentRelease = false,
  bestTrackBusy = false,
  onToggleBestTrack,
  canMoveUp = false,
  canMoveDown = false,
  onMoveUp,
  onMoveDown,
  onMoveToTop,
  isDragging = false,
  isDragOver = false,
  onDragStartRow,
  onDragOverRow,
  onDropRow,
  onDragEndRow,
}: SongRowProps) {
  const { lang, t } = usePreferences();
  const {
    playerMode,
    currentTrack,
    activeSource,
    isPlaying,
    loadingTrackId,
    spotifyPremiumReady,
    getEffectiveYoutubeId,
    playSong,
    openManualYoutubeEditor,
  } = usePlayer();

  const [drawerOpen, setDrawerOpen] = useState(false);

  const catMeta = CATEGORY_META[song.category] || CATEGORY_META.Other;
  const showReorderControls = Boolean(canMoveUp || canMoveDown);
  const otherBestBadges = (song.best_of_releases || []).filter(
    (b) => currentReleaseId === undefined || b.id !== currentReleaseId
  );
  const ratedTime = song.rating !== null ? formatRelativeRatedAt(song.rated_at || song.rating_updated_at, lang) : null;

  const isCurrent = currentTrack?.id === song.id;
  const isThisPlaying = isCurrent && isPlaying;
  const isThisLoading = loadingTrackId === song.id;
  const ytId = getEffectiveYoutubeId(song);
  const isSpotifySdkMode = playerMode === 'spotify' && spotifyPremiumReady;
  const useInstantPlayBtn = playerMode === 'youtube' || spotifyPremiumReady;

  const friendChips = (maxVisible: number) =>
    song.friend_ratings && song.friend_ratings.length > 0 ? (
      <div className="flex items-center gap-1 flex-wrap">
        {song.friend_ratings.slice(0, maxVisible).map((fr) => (
          <Link
            key={fr.userId}
            to={`/users/${fr.slug}?tab=songs&q=${encodeURIComponent(song.title)}`}
            title={t.friendRatedTitle(fr.displayName, fr.rating)}
            className="inline-flex items-center gap-1 pl-0.5 pr-1.5 py-0.5 rounded-full bg-white/[0.04] hover:bg-[#e09f5a]/15 border border-white/10 hover:border-[#e09f5a]/40 text-[10px] transition-colors max-w-[120px]"
          >
            {fr.avatarUrl ? (
              <img
                src={fr.avatarUrl}
                alt={fr.displayName}
                className="w-3.5 h-3.5 rounded-full object-cover shrink-0"
              />
            ) : (
              <span className="w-3.5 h-3.5 rounded-full bg-[#d95d4e]/25 text-[#e09f5a] text-[8px] font-bold flex items-center justify-center uppercase shrink-0">
                {fr.displayName.slice(0, 1)}
              </span>
            )}
            <span className="text-[#d1d5db] truncate">@{fr.slug || fr.displayName}</span>
            <span className="font-mono-num font-bold text-[#e09f5a] shrink-0">{fr.rating}</span>
          </Link>
        ))}
        {song.friend_ratings.length > maxVisible && (
          <span className="px-1.5 py-0.5 rounded-full bg-white/[0.04] border border-white/10 text-[10px] font-mono-num text-[#9ca3af]">
            {t.friendsMoreCount(song.friend_ratings.length - maxVisible)}
          </span>
        )}
      </div>
    ) : null;

  // Compact single-row density (~48-52px)
  if (density === 'compact') {
    return (
      <article
        draggable={showReorderControls}
        onDragStart={(e) => {
          const target = e.target as HTMLElement | null;
          if (target?.closest('input, textarea, select, button, a, iframe')) {
            e.preventDefault();
            return;
          }
          onDragStartRow?.(e);
        }}
        onDragOver={onDragOverRow}
        onDrop={onDropRow}
        onDragEnd={onDragEndRow}
        data-density="compact"
        className={`group rounded-xl border transition-all duration-150 ${
          isBestTrackOnCurrentRelease
            ? 'bg-gradient-to-r from-[#e09f5a]/[0.08] via-[#13151c] to-[#13151c] border-[#e09f5a]/45'
            : 'bg-[#13151c] border-white/[0.07] hover:border-white/[0.15]'
        } ${isDragOver ? 'ring-2 ring-[#e09f5a]/70' : ''} ${isDragging ? 'opacity-55' : ''}`}
      >
        <div className="min-h-[48px] px-2.5 sm:px-3 py-1.5 flex items-center gap-2 sm:gap-2.5">
          {/* Drag / Reorder arrows or Track Number */}
          {showReorderControls && (
            <div className="flex items-center gap-0.5 shrink-0">
              <span title={t.reorderSameScoreHint} className="text-[#6b7280] cursor-grab active:cursor-grabbing">
                <GripVertical className="w-3.5 h-3.5" />
              </span>
              <div className="flex flex-col">
                <button
                  type="button"
                  disabled={!canMoveUp}
                  onClick={onMoveUp}
                  aria-label={t.moveUpTitle}
                  className="w-4 h-3.5 flex items-center justify-center text-[#9ca3af] hover:text-[#e09f5a] disabled:opacity-20 cursor-pointer"
                >
                  <ChevronUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  disabled={!canMoveDown}
                  onClick={onMoveDown}
                  aria-label={t.moveDownTitle}
                  className="w-4 h-3.5 flex items-center justify-center text-[#9ca3af] hover:text-[#e09f5a] disabled:opacity-20 cursor-pointer"
                >
                  <ChevronDown className="w-3 h-3" />
                </button>
              </div>
              {onMoveToTop && canMoveUp && (
                <button
                  type="button"
                  onClick={onMoveToTop}
                  title={lang === 'uk' ? 'На початок групи' : 'Move to top of score group'}
                  aria-label={lang === 'uk' ? 'На початок групи' : 'Move to top of score group'}
                  className="w-4 h-5 flex items-center justify-center text-[#9ca3af] hover:text-[#e09f5a] cursor-pointer"
                >
                  <ChevronsUp className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )}

          {trackNumber !== undefined && (
            <span className="font-mono-num text-[11px] text-[#6b7280] w-5 text-right shrink-0">
              {trackNumber}.
            </span>
          )}

          {/* 36x36 mini cover */}
          <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
            {song.cover_url ? (
              <img
                src={song.cover_url}
                alt={song.title}
                loading="lazy"
                className="w-full h-full object-cover"
              />
            ) : (
              <Disc3 className="w-4 h-4 text-[#4b5563]" />
            )}
          </div>

          {/* Instant Play/Pause button (or drawer trigger in Spotify non-Premium) */}
          <button
            type="button"
            onClick={() => {
              if (useInstantPlayBtn) {
                void playSong(song);
              } else {
                setDrawerOpen((v) => !v);
              }
            }}
            disabled={isThisLoading}
            aria-label={`${isThisPlaying ? t.playerPauseBtn : t.playerPlayBtn} ${song.title}`}
            className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
              isSpotifySdkMode
                ? 'bg-[#1DB954] hover:bg-[#1aa34a] text-[#0b0c10]'
                : isThisPlaying
                  ? 'bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10]'
                  : playerMode === 'spotify'
                    ? 'bg-[#1DB954]/15 hover:bg-[#1DB954]/25 text-[#1DB954] border border-[#1DB954]/35'
                    : 'bg-[#ef4444]/15 hover:bg-[#ef4444]/30 text-[#f87171] border border-[#ef4444]/35'
            }`}
          >
            {isThisLoading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : isThisPlaying ? (
              <Pause className="w-3.5 h-3.5 fill-current" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
            )}
          </button>

          {/* Title + Artist/Release · subtle rated_at */}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-semibold text-xs sm:text-sm text-[#f3efe6] truncate">
                {song.title}
              </span>
              {song.version_tag && (
                <span className="hidden sm:inline px-1.5 py-0.2 rounded text-[10px] font-medium bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30 shrink-0">
                  {song.version_tag}
                </span>
              )}
              {isBestTrackOnCurrentRelease && (
                <Trophy className="w-3.5 h-3.5 text-[#f3c969] shrink-0" />
              )}
              {song.is_standalone && (
                <span className="hidden sm:inline px-1.5 py-0.2 rounded text-[9px] font-semibold bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30 shrink-0">
                  {t.standaloneBadge}
                </span>
              )}
              {(song.tags || []).slice(0, 2).map((tg) => (
                <span
                  key={tg.id}
                  className="hidden sm:inline px-1.5 py-0.2 rounded text-[9px] font-medium bg-white/[0.06] text-[#d1d5db] border border-white/10 shrink-0"
                >
                  #{tg.name}
                </span>
              ))}
            </div>

            <div className="text-[11px] text-[#9ca3af] flex items-center gap-1.5 truncate">
              {(showArtist || song.is_standalone) && song.artist_name && (
                <span className="text-[#e09f5a] font-medium truncate">{song.artist_name}</span>
              )}
              {song.primary_release_title && (
                <span className="truncate hidden sm:inline">
                  {(showArtist || song.is_standalone) && song.artist_name ? '· ' : ''}
                  {song.primary_release_title}
                </span>
              )}
              {ratedTime && (
                <span
                  title={ratedTime.exact}
                  className="text-[10px] text-[#6b7280] font-mono-num shrink-0"
                >
                  · {ratedTime.short}
                </span>
              )}
            </div>
          </div>

          {/* Friend rating chips (hidden on xs, compact on md+) */}
          <div className="hidden md:flex items-center shrink-0">
            {friendChips(2)}
          </div>

          {/* Score Badge / Drawer Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            {onToggleBestTrack && (
              <button
                type="button"
                disabled={bestTrackBusy}
                onClick={onToggleBestTrack}
                title={
                  isBestTrackOnCurrentRelease ? t.removeBestTrackTooltip : t.bestTrackTooltip
                }
                className={`hidden sm:inline-flex w-7 h-7 rounded-lg items-center justify-center border transition-colors cursor-pointer ${
                  isBestTrackOnCurrentRelease
                    ? 'bg-[#e09f5a]/25 text-[#f3c969] border-[#e09f5a]/60'
                    : 'bg-white/[0.03] hover:bg-[#e09f5a]/15 text-[#9ca3af] hover:text-[#e09f5a] border-white/10'
                }`}
              >
                {bestTrackBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trophy className="w-3.5 h-3.5" />
                )}
              </button>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen((v) => !v)}
              aria-expanded={drawerOpen}
              aria-label={`${t.rateSongsBtn}: ${song.title}`}
              className={`h-8 min-w-[54px] px-2.5 rounded-lg font-mono-num text-xs font-bold border inline-flex items-center justify-center gap-1 transition-all cursor-pointer ${
                song.rating !== null
                  ? 'bg-[#5fb38e]/15 hover:bg-[#5fb38e]/25 text-[#5fb38e] border-[#5fb38e]/35'
                  : 'bg-white/[0.04] hover:bg-[#e09f5a]/15 text-[#9ca3af] hover:text-[#e09f5a] border-white/10'
              }`}
            >
              <span>{song.rating !== null ? song.rating : '—'}</span>
              <SlidersHorizontal className="w-3 h-3 opacity-75" />
            </button>
          </div>
        </div>

        {/* Expandable Compact Drawer (RatingControl + YouTube URL / Spotify Embed + Friends on mobile) */}
        {drawerOpen && (
          <div className="px-3 pb-3 pt-2 border-t border-white/[0.06] bg-[#0b0c10]/45 space-y-2.5">
            {song.friend_ratings && song.friend_ratings.length > 0 && (
              <div className="md:hidden flex items-center gap-1.5 flex-wrap">
                <Users className="w-3 h-3 text-[#6b7280] shrink-0" />
                {friendChips(3)}
              </div>
            )}

            <div className="flex flex-col lg:flex-row lg:items-center gap-3">
              <div className="flex-1 min-w-0">
                <RatingControl
                  compact
                  rating={song.rating}
                  note={song.note}
                  historyTarget={{ type: 'song', id: song.id }}
                  initialCriteria={song.criteria}
                  initialTags={song.tags}
                  onSaveRating={(r, opts) => api.saveSongRating(song.id, r, opts)}
                  onSaveNote={(n) => api.saveSongNote(song.id, n)}
                  onUpdated={(patch) => onSongUpdated?.(song.id, patch)}
                  notePlaceholder={t.songNotePlaceholder}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {playerMode === 'youtube' ? (
                  <button
                    type="button"
                    onClick={() => openManualYoutubeEditor(song)}
                    className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-[#e09f5a]/15 border border-white/10 text-xs text-[#d1d5db] hover:text-[#e09f5a] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>{ytId ? `YouTube (${ytId})` : t.playerEditYtLink}</span>
                  </button>
                ) : !spotifyPremiumReady ? (
                  <div className="w-full sm:w-80">
                    <SpotifyEmbed
                      spotifyId={song.spotify_id}
                      spotifyUrl={song.spotify_url}
                      type="track"
                      title={song.title}
                      verificationNote={song.verification_note}
                      height={80}
                    />
                  </div>
                ) : null}

                {onToggleBestTrack && (
                  <button
                    type="button"
                    disabled={bestTrackBusy}
                    onClick={onToggleBestTrack}
                    className={`sm:hidden h-8 px-2.5 rounded-lg text-xs font-semibold border inline-flex items-center gap-1 ${
                      isBestTrackOnCurrentRelease
                        ? 'bg-[#e09f5a]/25 text-[#f3c969] border-[#e09f5a]/60'
                        : 'bg-white/[0.04] text-[#9ca3af] border-white/10'
                    }`}
                  >
                    <Trophy className="w-3.5 h-3.5" />
                    <span>
                      {isBestTrackOnCurrentRelease ? t.bestTrackInReleaseBadge : t.pickBestTrackBtn}
                    </span>
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </article>
    );
  }

  // Detailed 3-column mode
  return (
    <article
      draggable={showReorderControls}
      onDragStart={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('input, textarea, select, button, a, iframe')) {
          e.preventDefault();
          return;
        }
        onDragStartRow?.(e);
      }}
      onDragOver={onDragOverRow}
      onDrop={onDropRow}
      onDragEnd={onDragEndRow}
      data-density="detailed"
      className={`group rounded-2xl border p-3 sm:p-4 transition-all duration-200 shadow-sm hover:shadow-lg hover:shadow-black/15 ${
        isBestTrackOnCurrentRelease
          ? 'bg-gradient-to-r from-[#e09f5a]/[0.08] via-[#13151c] to-[#13151c] border-[#e09f5a]/45'
          : 'bg-[#13151c] border-white/[0.07] hover:border-white/[0.15]'
      } ${isDragOver ? 'ring-2 ring-[#e09f5a]/70' : ''} ${isDragging ? 'opacity-55' : ''}`}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-4 items-center">
        <div className="lg:col-span-4 flex items-start gap-2.5 sm:gap-3.5 min-w-0">
          {showReorderControls && (
            <div className="flex flex-col items-center gap-0.5 pt-0.5 shrink-0">
              <Tooltip content={canMoveUp ? t.moveUpTitle : null} align="start">
                <button
                  type="button"
                  disabled={!canMoveUp}
                  onClick={onMoveUp}
                  aria-label={t.moveUpTitle}
                  className="w-6 h-5 rounded bg-white/[0.04] hover:bg-[#e09f5a]/20 text-[#9ca3af] hover:text-[#e09f5a] disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <ChevronUp className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
              <span
                title={t.reorderSameScoreHint}
                className="text-[#6b7280] cursor-grab active:cursor-grabbing py-0.5"
              >
                <GripVertical className="w-3.5 h-3.5" />
              </span>
              <Tooltip content={canMoveDown ? t.moveDownTitle : null} position="bottom" align="start">
                <button
                  type="button"
                  disabled={!canMoveDown}
                  onClick={onMoveDown}
                  aria-label={t.moveDownTitle}
                  className="w-6 h-5 rounded bg-white/[0.04] hover:bg-[#e09f5a]/20 text-[#9ca3af] hover:text-[#e09f5a] disabled:opacity-25 disabled:pointer-events-none flex items-center justify-center border border-white/[0.08] transition-colors cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </Tooltip>
            </div>
          )}

          {trackNumber !== undefined && (
            <span className="font-mono-num text-xs text-[#6b7280] w-5 pt-2 text-right shrink-0">
              {trackNumber}.
            </span>
          )}
          <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
            {song.cover_url ? (
              <img
                src={song.cover_url}
                alt={song.title}
                loading="lazy"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            ) : (
              <Disc3 className="w-6 h-6 sm:w-7 sm:h-7 text-[#4b5563]" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            {(showArtist || song.is_standalone) && song.artist_name && (
              <div className="text-[11px] font-semibold text-[#e09f5a] mb-0.5 truncate">
                {song.artist_name}
              </div>
            )}
            <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
              <h3 className="font-semibold text-[#f3efe6] text-sm sm:text-base leading-snug break-words line-clamp-2 sm:truncate max-w-full">
                {song.title}
              </h3>
              {song.version_tag && (
                <span className="px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-medium bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30">
                  {song.version_tag}
                </span>
              )}
              {song.is_standalone && (
                <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30">
                  {t.standaloneBadge}
                </span>
              )}
              {song.is_explicit && (
                <span className="px-1.5 py-0.5 rounded text-[10px] font-mono-num bg-white/10 text-[#9ca3af]">
                  E
                </span>
              )}
            </div>

            <div className="mt-1 flex items-center gap-2 flex-wrap text-xs text-[#9ca3af]">
              <span className={`px-2 py-0.5 rounded-full border text-[10px] sm:text-[11px] ${catMeta.badgeBg}`}>
                {CATEGORY_LABELS[lang][song.category] || song.category}
              </span>
              {song.duration_ms && (
                <span className="inline-flex items-center gap-1 font-mono-num text-[11px] text-[#9ca3af]">
                  <Clock className="w-3 h-3" />
                  {formatDuration(song.duration_ms)}
                </span>
              )}
              {song.primary_release_year && (
                <span className="font-mono-num text-[11px] text-[#6b7280]">
                  {song.primary_release_year}
                </span>
              )}
              {ratedTime && (
                <span
                  title={ratedTime.exact}
                  className="text-[11px] text-[#6b7280] font-mono-num"
                >
                  · {ratedTime.short}
                </span>
              )}
            </div>

            {(onToggleBestTrack || otherBestBadges.length > 0) && (
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                {onToggleBestTrack && (
                  <button
                    type="button"
                    disabled={bestTrackBusy}
                    onClick={onToggleBestTrack}
                    title={
                      isBestTrackOnCurrentRelease
                        ? t.removeBestTrackTooltip
                        : t.bestTrackTooltip
                    }
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border inline-flex items-center gap-1 transition-colors ${
                      isBestTrackOnCurrentRelease
                        ? 'bg-[#e09f5a]/25 text-[#f3c969] border-[#e09f5a]/60 shadow-sm'
                        : 'bg-white/[0.04] hover:bg-[#e09f5a]/15 text-[#9ca3af] hover:text-[#e09f5a] border-white/10 hover:border-[#e09f5a]/40'
                    }`}
                  >
                    {bestTrackBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trophy className="w-3 h-3 shrink-0" />
                    )}
                    <span>
                      {isBestTrackOnCurrentRelease
                        ? t.bestTrackInReleaseBadge
                        : t.pickBestTrackBtn}
                    </span>
                  </button>
                )}

                {otherBestBadges.map((b) => (
                  <Link
                    key={b.id}
                    to={`/releases/${b.slug}`}
                    className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#e09f5a]/15 text-[#f3c969] border border-[#e09f5a]/35 hover:bg-[#e09f5a]/25 inline-flex items-center gap-1 max-w-[200px] transition-colors"
                    title={b.title}
                  >
                    <Trophy className="w-3 h-3 shrink-0" />
                    <span className="truncate">{t.bestOnReleaseBadge(b.title)}</span>
                  </Link>
                ))}
              </div>
            )}

            {song.releases.length > 0 && (
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                {song.releases.slice(0, 3).map((rel) => (
                  <Link
                    key={`${rel.id}-${rel.track_number}`}
                    to={`/releases/${rel.slug}`}
                    className="text-[11px] text-[#9ca3af] hover:text-[#f3efe6] bg-white/[0.04] hover:bg-white/[0.09] px-2 py-0.5 rounded-md border border-white/[0.06] truncate max-w-[140px] sm:max-w-[200px] transition-colors"
                    title={`${rel.title} (${rel.category})`}
                  >
                    {rel.title}
                  </Link>
                ))}
                {song.releases.length > 3 && (
                  <span className="text-[11px] text-[#6b7280]">
                    {t.moreReleases(song.releases.length - 3)}
                  </span>
                )}
              </div>
            )}

            {song.friend_ratings && song.friend_ratings.length > 0 && (
              <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                <Users className="w-3 h-3 text-[#6b7280] shrink-0" />
                {friendChips(3)}
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-4 min-w-0">
          {useInstantPlayBtn ? (
            <div className="h-[64px] px-3 rounded-xl bg-[#0b0c10]/85 border border-white/[0.08] flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => void playSong(song)}
                  disabled={isThisLoading}
                  aria-label={`${isThisPlaying ? t.playerPauseBtn : t.playerPlayBtn} ${song.title}`}
                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all cursor-pointer active:scale-95 disabled:opacity-50 ${
                    isSpotifySdkMode
                      ? 'bg-[#1DB954] hover:bg-[#1aa34a] text-[#0b0c10]'
                      : isThisPlaying
                        ? 'bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10]'
                        : 'bg-[#ef4444]/20 hover:bg-[#ef4444]/30 text-[#f87171] border border-[#ef4444]/40'
                  }`}
                >
                  {isThisLoading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : isThisPlaying ? (
                    <Pause className="w-4 h-4 fill-current" />
                  ) : (
                    <Play className="w-4 h-4 fill-current ml-0.5" />
                  )}
                </button>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#f3efe6] truncate">
                    {isSpotifySdkMode ? (
                      <Disc3 className="w-3.5 h-3.5 text-[#1DB954] shrink-0" />
                    ) : (
                      <Youtube className="w-3.5 h-3.5 text-[#f87171] shrink-0" />
                    )}
                    <span className="truncate">
                      {isThisLoading
                        ? t.playerSearchingYt
                        : isSpotifySdkMode
                          ? t.playerSourceSpotifySdk
                          : ytId
                            ? `${t.playerModeYoutube} (${ytId})`
                            : t.playerPlayBtn}
                    </span>
                  </div>
                  <div className="text-[11px] text-[#9ca3af] truncate">
                    {isSpotifySdkMode
                      ? t.spotifyOauthPremiumBadge
                      : isCurrent && activeSource === 'youtube'
                        ? t.playerSourceYoutube
                        : song.title}
                  </div>
                </div>
              </div>

              {playerMode === 'youtube' && (
                <Tooltip content={t.playerEditYtLink}>
                  <button
                    type="button"
                    onClick={() => openManualYoutubeEditor(song)}
                    aria-label={`${t.playerEditYtLink} ${song.title}`}
                    className={`p-2 rounded-lg border transition-colors shrink-0 cursor-pointer ${
                      ytId
                        ? 'bg-white/[0.04] hover:bg-white/[0.1] border-white/10 text-[#9ca3af] hover:text-[#e09f5a]'
                        : 'bg-[#e09f5a]/10 hover:bg-[#e09f5a]/20 border-[#e09f5a]/30 text-[#e09f5a]'
                    }`}
                  >
                    <Link2 className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              )}
            </div>
          ) : (
            <SpotifyEmbed
              spotifyId={song.spotify_id}
              spotifyUrl={song.spotify_url}
              type="track"
              title={song.title}
              verificationNote={song.verification_note}
              height={80}
            />
          )}
        </div>

        <div className="lg:col-span-4 min-w-0">
          <RatingControl
            compact
            rating={song.rating}
            note={song.note}
            historyTarget={{ type: 'song', id: song.id }}
            initialCriteria={song.criteria}
            initialTags={song.tags}
            onSaveRating={(r, opts) => api.saveSongRating(song.id, r, opts)}
            onSaveNote={(n) => api.saveSongNote(song.id, n)}
            onUpdated={(patch) => onSongUpdated?.(song.id, patch)}
            notePlaceholder={t.songNotePlaceholder}
          />
        </div>
      </div>
    </article>
  );
}
