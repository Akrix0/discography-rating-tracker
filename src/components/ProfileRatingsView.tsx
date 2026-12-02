import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Disc3,
  ExternalLink,
  FolderKanban,
  List,
  MessageSquare,
  Music2,
  Trophy,
  Users,
} from 'lucide-react';
import { usePreferences } from '../context/PreferencesContext';
import { CATEGORY_LABELS } from '../i18n/translations';
import { formatRelativeRatedAt } from '../utils/formatRelativeTime';
import type { Category, PublicRatedRelease, PublicRatedSong } from '../types';
import { RatingInteractions } from './RatingInteractions';

export type ProfileSortMode = 'score_desc' | 'rated_at_desc' | 'title_asc';
export type ProfileViewMode = 'artists' | 'albums' | 'list';

interface ProfileRatingsViewProps {
  ownerId: number;
  songs: PublicRatedSong[];
  releases: PublicRatedRelease[];
  canViewRatings: boolean;
  canViewNotes: boolean;
  showReleasesSummary?: boolean;
  searchQuery?: string;
}

interface AlbumGroup {
  key: string;
  releaseId: number | null;
  releaseSlug: string | null;
  title: string;
  artistName: string;
  year: number | null;
  coverUrl: string | null;
  totalTracks: number;
  albumRating: number | null;
  isStandaloneBucket: boolean;
  songs: PublicRatedSong[];
  avgScore: number | null;
}

export function ProfileRatingsView({
  ownerId,
  songs,
  releases,
  canViewRatings,
  canViewNotes,
  searchQuery = '',
}: ProfileRatingsViewProps) {
  const { t, lang } = usePreferences();
  const [sortBy, setSortBy] = useState<ProfileSortMode>('score_desc');
  const [viewMode, setViewMode] = useState<ProfileViewMode>(() => {
    const uniqArtists = new Set(songs.map((s) => s.artist_name).filter(Boolean));
    return uniqArtists.size > 1 ? 'artists' : 'albums';
  });
  const [standaloneOnly, setStandaloneOnly] = useState(false);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [expandedArtists, setExpandedArtists] = useState<Set<string>>(() => new Set());

  const releaseById = useMemo(() => {
    const map = new Map<number, PublicRatedRelease>();
    for (const r of releases) map.set(r.id, r);
    return map;
  }, [releases]);

  const filteredSongs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = songs.filter((s) => {
      if (standaloneOnly && !s.isStandalone) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.artist_name.toLowerCase().includes(q) ||
        (s.release_title || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'rated_at_desc') {
        const ta = Date.parse(a.ratedAt || a.updatedAt || '') || 0;
        const tb = Date.parse(b.ratedAt || b.updatedAt || '') || 0;
        if (tb !== ta) return tb - ta;
        return (b.rating ?? -1) - (a.rating ?? -1);
      }
      if (sortBy === 'title_asc') {
        return a.title.localeCompare(b.title);
      }
      const ra = a.rating ?? -1;
      const rb = b.rating ?? -1;
      if (rb !== ra) return rb - ra;
      return a.title.localeCompare(b.title);
    });
    return sorted;
  }, [songs, searchQuery, standaloneOnly, sortBy]);

  const albumGroups = useMemo<AlbumGroup[]>(() => {
    const groups = new Map<string, AlbumGroup>();
    for (const song of filteredSongs) {
      const isStand = Boolean(song.isStandalone || !song.release_id);
      const key = isStand ? 'standalone' : `rel:${song.release_id}`;
      let grp = groups.get(key);
      if (!grp) {
        const matchedRel = song.release_id ? releaseById.get(song.release_id) : undefined;
        grp = {
          key,
          releaseId: isStand ? null : song.release_id ?? null,
          releaseSlug: isStand ? null : song.release_slug ?? null,
          title: isStand ? t.standaloneSongsSection : song.release_title || t.standaloneSongsSection,
          artistName: isStand ? '' : song.artist_name,
          year: isStand ? null : song.release_year ?? matchedRel?.release_year ?? null,
          coverUrl: isStand ? null : song.release_cover_url || song.cover_url || matchedRel?.cover_url || null,
          totalTracks: isStand ? 0 : song.release_total_tracks || 0,
          albumRating: isStand ? null : matchedRel?.rating ?? null,
          isStandaloneBucket: isStand,
          songs: [],
          avgScore: null,
        };
        groups.set(key, grp);
      }
      grp.songs.push(song);
    }

    const result = Array.from(groups.values()).map((g) => {
      const ratedScores = g.songs.map((s) => s.rating).filter((n): n is number => n !== null);
      const avgScore =
        ratedScores.length > 0
          ? Math.round((ratedScores.reduce((a, b) => a + b, 0) / ratedScores.length) * 10) / 10
          : null;
      return { ...g, avgScore };
    });

    result.sort((a, b) => {
      if (a.isStandaloneBucket !== b.isStandaloneBucket) {
        return a.isStandaloneBucket ? 1 : -1;
      }
      if (sortBy === 'rated_at_desc') {
        const maxA = Math.max(...a.songs.map((s) => Date.parse(s.ratedAt || s.updatedAt || '') || 0));
        const maxB = Math.max(...b.songs.map((s) => Date.parse(s.ratedAt || s.updatedAt || '') || 0));
        return maxB - maxA;
      }
      if (sortBy === 'title_asc') {
        return a.title.localeCompare(b.title);
      }
      return (b.avgScore ?? -1) - (a.avgScore ?? -1);
    });

    return result;
  }, [filteredSongs, releaseById, sortBy, t.standaloneSongsSection]);

  const artistGroups = useMemo(() => {
    const byArtist = new Map<
      string,
      {
        key: string;
        name: string;
        coverUrl: string | null;
        albums: AlbumGroup[];
        totalSongs: number;
        avgScore: number | null;
      }
    >();

    for (const song of filteredSongs) {
      const aName = song.artist_name || (lang === 'uk' ? 'Невідомий виконавець' : 'Unknown Artist');
      const aKey = `artist:${aName.toLowerCase()}`;
      let artistEntry = byArtist.get(aKey);
      if (!artistEntry) {
        artistEntry = {
          key: aKey,
          name: aName,
          coverUrl: song.cover_url || song.release_cover_url || null,
          albums: [],
          totalSongs: 0,
          avgScore: null,
        };
        byArtist.set(aKey, artistEntry);
      }
      if (!artistEntry.coverUrl && (song.cover_url || song.release_cover_url)) {
        artistEntry.coverUrl = song.cover_url || song.release_cover_url || null;
      }
      const isStand = Boolean(song.isStandalone || !song.release_id);
      const albKey = isStand ? `${aKey}::standalone` : `${aKey}::rel:${song.release_id}`;
      let alb = artistEntry.albums.find((g) => g.key === albKey);
      if (!alb) {
        const matchedRel = song.release_id ? releaseById.get(song.release_id) : undefined;
        alb = {
          key: albKey,
          releaseId: isStand ? null : song.release_id ?? null,
          releaseSlug: isStand ? null : song.release_slug ?? null,
          title: isStand ? t.standaloneSongsSection : song.release_title || t.standaloneSongsSection,
          artistName: aName,
          year: isStand ? null : song.release_year ?? matchedRel?.release_year ?? null,
          coverUrl: isStand ? null : song.release_cover_url || song.cover_url || matchedRel?.cover_url || null,
          totalTracks: isStand ? 0 : song.release_total_tracks || 0,
          albumRating: isStand ? null : matchedRel?.rating ?? null,
          isStandaloneBucket: isStand,
          songs: [],
          avgScore: null,
        };
        artistEntry.albums.push(alb);
      }
      alb.songs.push(song);
      artistEntry.totalSongs++;
    }

    const list = Array.from(byArtist.values()).map((a) => {
      const allScores: number[] = [];
      a.albums = a.albums.map((g) => {
        const scores = g.songs.map((s) => s.rating).filter((n): n is number => n !== null);
        allScores.push(...scores);
        const avgScore =
          scores.length > 0
            ? Math.round((scores.reduce((x, y) => x + y, 0) / scores.length) * 10) / 10
            : null;
        return { ...g, avgScore };
      });
      a.albums.sort((x, y) => {
        if (x.isStandaloneBucket !== y.isStandaloneBucket) return x.isStandaloneBucket ? 1 : -1;
        return (y.avgScore ?? -1) - (x.avgScore ?? -1);
      });
      const avgScore =
        allScores.length > 0
          ? Math.round((allScores.reduce((x, y) => x + y, 0) / allScores.length) * 10) / 10
          : null;
      return { ...a, avgScore };
    });

    list.sort((a, b) => {
      if (sortBy === 'title_asc') return a.name.localeCompare(b.name);
      return (b.avgScore ?? -1) - (a.avgScore ?? -1);
    });
    return list;
  }, [filteredSongs, releaseById, sortBy, t.standaloneSongsSection, lang]);

  const toggleGroup = (key: string) => {
    setExpandedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleArtist = (key: string) => {
    setExpandedArtists((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const hasStandalone = songs.some((s) => s.isStandalone);

  const renderCompactTrack = (song: PublicRatedSong) => {
    const timeInfo = canViewRatings ? formatRelativeRatedAt(song.ratedAt, lang) : null;
    return (
      <div
        key={`prof-song-${song.id}`}
        className="rounded-xl bg-[#0b0c10]/65 border border-white/[0.06] px-3 py-2 space-y-1.5"
      >
        <div className="flex items-center justify-between gap-2.5 min-w-0">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div className="w-9 h-9 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
              {song.cover_url ? (
                <img src={song.cover_url} alt={song.title} loading="lazy" className="w-full h-full object-cover" />
              ) : (
                <Music2 className="w-4 h-4 text-[#4b5563]" />
              )}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="text-xs sm:text-sm font-semibold text-[#f3efe6] truncate">
                  {song.title}
                </span>
                {song.version_tag && (
                  <span className="text-[10px] text-[#e09f5a] shrink-0">({song.version_tag})</span>
                )}
                {song.isStandalone && (
                  <span className="px-1.5 py-0.5 rounded text-[9px] font-semibold bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30 shrink-0">
                    {t.standaloneBadge}
                  </span>
                )}
                {canViewRatings &&
                  (song.best_of_releases?.length ?? 0) > 0 && (
                    <span
                      title={song.best_of_releases.map((b) => b.title).join(', ')}
                      className="text-[#f3c969] shrink-0 inline-flex items-center"
                    >
                      <Trophy className="w-3 h-3" />
                    </span>
                  )}
              </div>

              <div className="text-[11px] text-[#9ca3af] flex items-center gap-1.5 flex-wrap truncate">
                <span className="text-[#e09f5a] font-medium truncate">{song.artist_name}</span>
                {song.release_title && (
                  <span className="truncate">· {song.release_title}</span>
                )}
                {!song.release_title && (
                  <span>· {CATEGORY_LABELS[lang][song.category as Category] || song.category}</span>
                )}
                {timeInfo && (
                  <span
                    title={timeInfo.exact}
                    className="text-[10px] text-[#6b7280] font-mono-num"
                  >
                    · {timeInfo.short}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {canViewRatings && song.rating !== null && (
              <span className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-lg bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30">
                {song.rating}/100
              </span>
            )}
            {song.spotify_url && (
              <a
                href={song.spotify_url}
                target="_blank"
                rel="noopener noreferrer"
                className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-[#1DB954]/15 border border-white/10 text-[#1DB954] flex items-center justify-center"
              >
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>

        {canViewNotes && song.note && (
          <div className="text-[11px] text-[#d1d5db] pl-2 border-l-2 border-[#e09f5a]/50 flex items-start gap-1.5">
            <MessageSquare className="w-3 h-3 text-[#e09f5a] mt-0.5 shrink-0" />
            <span className="whitespace-pre-wrap break-words">{song.note}</span>
          </div>
        )}

        {canViewRatings && song.rating !== null && (
          <RatingInteractions
            ownerId={ownerId}
            targetType="song"
            targetId={song.id}
            initialReactions={song.reactions || []}
            initialCommentCount={song.commentCount || 0}
            inlineCompact
          />
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3.5">
      {/* Toolbar: Sort, View Mode (By Albums | List), Standalone filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-[#0b0c10] p-1 border border-white/10">
          <button
            type="button"
            onClick={() => setViewMode('artists')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              viewMode === 'artists'
                ? 'bg-[#e09f5a] text-[#0b0c10]'
                : 'text-[#9ca3af] hover:text-[#f3efe6]'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>{lang === 'uk' ? 'Виконавці' : 'Artists'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('albums')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              viewMode === 'albums'
                ? 'bg-[#e09f5a] text-[#0b0c10]'
                : 'text-[#9ca3af] hover:text-[#f3efe6]'
            }`}
          >
            <FolderKanban className="w-3.5 h-3.5" />
            <span>{t.profileViewByAlbums}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('list')}
            className={`px-2.5 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              viewMode === 'list'
                ? 'bg-[#e09f5a] text-[#0b0c10]'
                : 'text-[#9ca3af] hover:text-[#f3efe6]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
            <span>{t.profileViewFlatList}</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasStandalone && (
            <button
              type="button"
              onClick={() => setStandaloneOnly((v) => !v)}
              className={`h-8 px-2.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                standaloneOnly
                  ? 'bg-[#d95d4e]/20 border-[#d95d4e]/50 text-[#f3efe6]'
                  : 'bg-[#0b0c10] border-white/10 text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              {t.standaloneFilterBtn}
            </button>
          )}

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as ProfileSortMode)}
            aria-label="Sort ratings"
            className="h-8 px-2.5 rounded-xl bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6]"
          >
            <option value="score_desc">{t.profileSortScore}</option>
            <option value="rated_at_desc">{t.profileSortRatedAt}</option>
            <option value="title_asc">{t.profileSortTitle}</option>
          </select>
        </div>
      </div>

      {filteredSongs.length === 0 ? (
        <div className="rounded-xl bg-[#0b0c10]/50 border border-dashed border-white/10 p-6 text-center text-xs sm:text-sm text-[#9ca3af]">
          {t.noSharedItems}
        </div>
      ) : viewMode === 'list' ? (
        <div className="space-y-2">{filteredSongs.map(renderCompactTrack)}</div>
      ) : viewMode === 'artists' ? (
        <div className="space-y-2.5">
          {artistGroups.map((artist) => {
            const isArtistExpanded = expandedArtists.has(artist.key);
            const albumCount = artist.albums.filter((a) => !a.isStandaloneBucket).length;
            return (
              <div
                key={artist.key}
                className="rounded-2xl bg-[#13151c] border border-white/[0.08] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleArtist(artist.key)}
                  aria-expanded={isArtistExpanded}
                  className="w-full px-3.5 py-3 flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {isArtistExpanded ? (
                      <ChevronDown className="w-4 h-4 text-[#e09f5a] shrink-0" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#6b7280] shrink-0" />
                    )}
                    <div className="w-10 h-10 rounded-xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                      {artist.coverUrl ? (
                        <img src={artist.coverUrl} alt={artist.name} loading="lazy" className="w-full h-full object-cover" />
                      ) : (
                        <Users className="w-4 h-4 text-[#e09f5a]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#f3efe6] truncate">{artist.name}</div>
                      <div className="text-[11px] text-[#9ca3af] font-mono-num">
                        {albumCount > 0
                          ? lang === 'uk'
                            ? `${albumCount} реліз. · ${artist.totalSongs} трек.`
                            : `${albumCount} releases · ${artist.totalSongs} tracks`
                          : lang === 'uk'
                            ? `${artist.totalSongs} трек.`
                            : `${artist.totalSongs} tracks`}
                      </div>
                    </div>
                  </div>
                  {canViewRatings && artist.avgScore !== null && (
                    <span className="font-mono-num text-xs font-bold px-2.5 py-1 rounded-lg bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30 shrink-0">
                      Ø {artist.avgScore}
                    </span>
                  )}
                </button>

                {isArtistExpanded && (
                  <div className="px-3 pb-3 pt-1 space-y-2 border-t border-white/[0.06] bg-[#0b0c10]/35">
                    {artist.albums.map((group) => {
                      const isAlbExpanded = expandedKeys.has(group.key);
                      const denom = group.totalTracks > 0 ? group.totalTracks : group.songs.length;
                      return (
                        <div
                          key={group.key}
                          className="rounded-xl bg-[#13151c] border border-white/[0.07] overflow-hidden"
                        >
                          <button
                            type="button"
                            onClick={() => toggleGroup(group.key)}
                            aria-expanded={isAlbExpanded}
                            className="w-full px-3 py-2 flex items-center justify-between gap-2.5 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
                          >
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              {isAlbExpanded ? (
                                <ChevronDown className="w-3.5 h-3.5 text-[#e09f5a] shrink-0" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5 text-[#6b7280] shrink-0" />
                              )}
                              <div className="w-8 h-8 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                                {group.coverUrl ? (
                                  <img src={group.coverUrl} alt={group.title} loading="lazy" className="w-full h-full object-cover" />
                                ) : (
                                  <Disc3 className="w-3.5 h-3.5 text-[#e09f5a]" />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs sm:text-sm font-semibold text-[#f3efe6] truncate">
                                  {group.title}
                                </div>
                                <div className="text-[10px] text-[#9ca3af] font-mono-num">
                                  {group.year ? `${group.year} · ` : ''}
                                  {group.songs.length}/{denom}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {canViewRatings && group.albumRating !== null && (
                                <span className="font-mono-num text-[11px] font-bold px-2 py-0.5 rounded-lg bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30">
                                  {group.albumRating}/100
                                </span>
                              )}
                              {canViewRatings && group.avgScore !== null && (
                                <span className="font-mono-num text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-white/[0.05] text-[#d1d5db]">
                                  Ø {group.avgScore}
                                </span>
                              )}
                            </div>
                          </button>
                          {isAlbExpanded && (
                            <div className="px-2.5 pb-2.5 pt-1 space-y-1.5 border-t border-white/[0.06]">
                              {group.songs.map(renderCompactTrack)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2.5">
          {albumGroups.map((group) => {
            const isExpanded = expandedKeys.has(group.key);
            const denom = group.totalTracks > 0 ? group.totalTracks : group.songs.length;
            return (
              <div
                key={group.key}
                className="rounded-2xl bg-[#13151c] border border-white/[0.08] overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup(group.key)}
                  aria-expanded={isExpanded}
                  className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.04] transition-colors text-left cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-lg overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                      {group.coverUrl ? (
                        <img
                          src={group.coverUrl}
                          alt={group.title}
                          loading="lazy"
                          className="w-full h-full object-cover"
                        />
                      ) : group.isStandaloneBucket ? (
                        <Music2 className="w-4 h-4 text-[#e09f5a]" />
                      ) : (
                        <Disc3 className="w-4 h-4 text-[#6b7280]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs sm:text-sm font-bold text-[#f3efe6] truncate">
                        {group.title}
                      </div>
                      <div className="text-[11px] text-[#9ca3af] truncate">
                        {group.isStandaloneBucket
                          ? `${group.songs.length} ${t.songsWord}`
                          : [group.artistName, group.year].filter(Boolean).join(' · ')}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="hidden sm:inline font-mono-num text-[11px] px-2 py-0.5 rounded-lg bg-white/[0.04] border border-white/10 text-[#9ca3af]">
                      {group.isStandaloneBucket
                        ? `${group.songs.length}`
                        : t.ratedXofY(group.songs.length, denom)}
                    </span>
                    {canViewRatings && group.avgScore !== null && (
                      <span
                        title={t.avgScoreLabel}
                        className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-lg bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30"
                      >
                        Ø {group.avgScore}
                      </span>
                    )}
                    {canViewRatings && group.albumRating !== null && (
                      <span
                        title={t.albumScoreLabel}
                        className="font-mono-num text-xs font-bold px-2 py-0.5 rounded-lg bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30"
                      >
                        {group.albumRating}/100
                      </span>
                    )}
                    {isExpanded ? (
                      <ChevronDown className="w-4 h-4 text-[#9ca3af]" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-[#9ca3af]" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-3 pb-3 pt-1 space-y-1.5 border-t border-white/[0.06] bg-[#0b0c10]/30">
                    {group.songs.map(renderCompactTrack)}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
