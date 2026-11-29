import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Check,
  Copy,
  Disc3,
  HeartHandshake,
  Loader2,
  Music2,
  Search,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api, formatDuration } from '../api';
import { useArtist } from '../context/ArtistContext';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { CATEGORY_LABELS } from '../i18n/translations';
import type { GlobalSearchResponse, PublicUserCard, SearchFilterTab } from '../types';

const FILTER_TABS: SearchFilterTab[] = ['all', 'users', 'songs', 'releases'];

export function SearchPage() {
  const { openQuickRateModal } = useArtist();
  const { user } = useAuth();
  const { t, lang } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialQ = searchParams.get('q') || '';
  const rawType = searchParams.get('type');
  const initialType: SearchFilterTab =
    rawType === 'users' || rawType === 'songs' || rawType === 'releases' ? rawType : 'all';

  const [query, setQuery] = useState(initialQ);
  const [activeTab, setActiveTab] = useState<SearchFilterTab>(initialType);
  const [data, setData] = useState<GlobalSearchResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyFollowId, setBusyFollowId] = useState<number | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const runSearch = useCallback(async (q: string, tab: SearchFilterTab) => {
    setLoading(true);
    try {
      const res = await api.globalSearch(q, tab);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const sp = new URLSearchParams();
      if (query.trim()) sp.set('q', query.trim());
      if (activeTab !== 'all') sp.set('type', activeTab);
      setSearchParams(sp, { replace: true });
      void runSearch(query, activeTab);
    }, 160);
    return () => window.clearTimeout(timer);
  }, [query, activeTab, runSearch, setSearchParams]);

  useEffect(() => {
    const onSocialUpdated = () => {
      void runSearch(query, activeTab);
    };
    window.addEventListener('dtr:social-updated', onSocialUpdated);
    return () => window.removeEventListener('dtr:social-updated', onSocialUpdated);
  }, [query, activeTab, runSearch]);

  const handleFollowToggle = async (person: PublicUserCard) => {
    setBusyFollowId(person.id);
    try {
      if (person.iFollow) {
        await api.unfollowUser(person.slug || person.id);
      } else {
        await api.followUser(person.slug || person.id);
      }
      await runSearch(query, activeTab);
      window.dispatchEvent(new CustomEvent('dtr:social-updated'));
    } finally {
      setBusyFollowId(null);
    }
  };

  const handleCopyMyLink = async () => {
    if (!user) return;
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/users/${user.slug || user.id}`);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const tabLabel = (tab: SearchFilterTab) => {
    switch (tab) {
      case 'users':
        return t.searchTabUsers;
      case 'songs':
        return t.searchTabSongs;
      case 'releases':
        return t.searchTabReleases;
      default:
        return t.searchTabAll;
    }
  };

  const tabCount = (tab: SearchFilterTab): number | null => {
    if (!data) return null;
    if (tab === 'all') {
      return data.counts.users + data.counts.releases + data.counts.songs;
    }
    if (tab === 'users') return data.counts.users;
    if (tab === 'releases') return data.counts.releases;
    if (tab === 'songs') return data.counts.songs;
    return null;
  };

  const renderUserRow = (person: PublicUserCard) => {
    const busy = busyFollowId === person.id;
    const profilePath = `/users/${person.slug || person.id}`;
    return (
      <div
        key={person.id}
        className="rounded-xl bg-[#13151c] border border-white/[0.07] hover:border-white/[0.15] p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Link to={profilePath} className="shrink-0">
            {person.avatarUrl ? (
              <img
                src={person.avatarUrl}
                alt={person.displayName}
                className="w-11 h-11 rounded-xl object-cover border border-white/10"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-[#d95d4e]/20 border border-[#d95d4e]/30 flex items-center justify-center font-bold text-sm text-[#e09f5a] uppercase">
                {person.displayName.slice(0, 1)}
              </div>
            )}
          </Link>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Link
                to={profilePath}
                className="font-semibold text-sm text-[#f3efe6] hover:text-[#e09f5a] truncate transition-colors"
              >
                {person.displayName}
              </Link>
              <span className="font-mono-num text-[11px] text-[#6b7280] truncate">
                @{person.slug}
              </span>
              {person.isFriend ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#5fb38e]/15 text-[#5fb38e] border border-[#5fb38e]/30 inline-flex items-center gap-1">
                  <HeartHandshake className="w-3 h-3" />
                  {t.friendsBadge}
                </span>
              ) : person.iFollow ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30">
                  {t.followingBadge}
                </span>
              ) : person.followsMe ? (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/10 text-[#d1d5db] border border-white/15">
                  {t.followsYouBadge}
                </span>
              ) : null}
            </div>
            {person.bio && (
              <p className="text-xs text-[#9ca3af] line-clamp-1 mt-0.5">{person.bio}</p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to={profilePath}
            className="h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#f3efe6] inline-flex items-center justify-center transition-colors"
          >
            {t.openProfileBtn}
          </Link>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleFollowToggle(person)}
            className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors cursor-pointer ${
              person.iFollow
                ? 'bg-white/[0.04] hover:bg-[#d95d4e]/20 text-[#9ca3af] hover:text-[#e87c6f] border-white/10'
                : 'bg-[#d95d4e] hover:bg-[#c84d3e] text-white border-transparent'
            }`}
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : person.iFollow ? (
              <UserMinus className="w-3.5 h-3.5" />
            ) : (
              <UserPlus className="w-3.5 h-3.5" />
            )}
            <span>
              {person.iFollow
                ? t.unfollowBtn
                : person.followsMe
                ? t.followBackBtn
                : t.followBtn}
            </span>
          </button>
        </div>
      </div>
    );
  };

  const trimmedQuery = query.trim();
  const hasAnyResults =
    Boolean(data) &&
    (data!.users.length > 0 || data!.releases.length > 0 || data!.songs.length > 0);

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Telegram-style Global Search Header */}
      <section className="rounded-3xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#e09f5a]/15 border border-[#e09f5a]/30 flex items-center justify-center text-[#e09f5a]">
              <Search className="w-4 h-4" />
            </div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#f3efe6]">
              {t.searchPageTitle}
            </h1>
          </div>
          {loading && <Loader2 className="w-4 h-4 animate-spin text-[#e09f5a]" />}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 sm:w-5 sm:h-5 text-[#6b7280] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchPagePlaceholder}
            className="w-full h-12 sm:h-13 pl-11 pr-10 rounded-2xl bg-[#0b0c10] border border-white/15 focus:border-[#e09f5a]/60 text-sm sm:text-base text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none transition-colors"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                inputRef.current?.focus();
              }}
              aria-label={t.resetShort}
              className="absolute right-3 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/10 transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap">
            {FILTER_TABS.map((tab) => {
              const count = tabCount(tab);
              const active = activeTab === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setActiveTab(tab)}
                  className={`px-3.5 py-1.5 rounded-full text-xs sm:text-sm font-semibold border inline-flex items-center gap-1.5 transition-all cursor-pointer ${
                    active
                      ? 'bg-[#d95d4e] text-white border-[#d95d4e] shadow-sm'
                      : 'bg-[#0b0c10] text-[#9ca3af] hover:text-[#f3efe6] border-white/10 hover:border-white/20'
                  }`}
                >
                  <span>{tabLabel(tab)}</span>
                  {trimmedQuery && count !== null && (
                    <span
                      className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono-num ${
                        active ? 'bg-black/25 text-white' : 'bg-white/[0.07] text-[#9ca3af]'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={openQuickRateModal}
            className="px-3.5 py-1.5 rounded-full bg-[#e09f5a]/15 hover:bg-[#e09f5a]/25 border border-[#e09f5a]/40 text-xs font-semibold text-[#e09f5a] inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <Music2 className="w-3.5 h-3.5" />
            <span>{t.onboardingQuickRateCta}</span>
          </button>
        </div>
      </section>

      {/* Empty Search State: Profile Quick-Copy + Recommended Users */}
      {!trimmedQuery && activeTab === 'all' ? (
        <div className="space-y-5">
          {user && (
            <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#e09f5a]">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>@{user.slug}</span>
                </div>
                <p className="text-xs sm:text-sm text-[#9ca3af]">{t.searchEmptyHint}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleCopyMyLink()}
                className="px-3.5 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/15 text-xs font-semibold text-[#f3efe6] inline-flex items-center justify-center gap-1.5 shrink-0 transition-colors cursor-pointer"
              >
                {copiedLink ? (
                  <Check className="w-3.5 h-3.5 text-[#5fb38e]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#e09f5a]" />
                )}
                <span>{copiedLink ? t.linkCopiedText : t.copyMyLinkBtn}</span>
              </button>
            </section>
          )}

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[#e09f5a]" />
                <span>{t.searchSuggestedUsers}</span>
              </h2>
              <Link to="/friends" className="text-xs font-semibold text-[#e09f5a] hover:underline">
                {t.navFriends} →
              </Link>
            </div>
            {data && data.users.length > 0 ? (
              <div className="space-y-2.5">{data.users.map(renderUserRow)}</div>
            ) : !loading ? (
              <div className="rounded-2xl bg-[#13151c] border border-white/[0.06] p-6 text-center text-sm text-[#9ca3af]">
                {t.noUsersFound}
              </div>
            ) : null}
          </section>
        </div>
      ) : !hasAnyResults && !loading ? (
        <div className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-10 text-center space-y-2">
          <Search className="w-8 h-8 text-[#4b5563] mx-auto" />
          <p className="text-sm font-medium text-[#d1d5db]">{t.searchNoResults}</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Users Section (shown in 'all' or 'users') */}
          {(activeTab === 'all' || activeTab === 'users') && data && data.users.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] flex items-center gap-2">
                  <Users className="w-4 h-4 text-[#e09f5a]" />
                  <span>{t.searchTabUsers}</span>
                  <span className="text-xs font-mono-num text-[#6b7280]">({data.counts.users})</span>
                </h2>
                {activeTab === 'all' && data.counts.users > data.users.length && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('users')}
                    className="text-xs font-semibold text-[#e09f5a] hover:underline cursor-pointer"
                  >
                    {t.searchViewAll(data.counts.users)}
                  </button>
                )}
              </div>
              <div className="space-y-2.5">{data.users.map(renderUserRow)}</div>
            </section>
          )}

          {/* 2. Releases Section (shown in 'all' or 'releases') */}
          {(activeTab === 'all' || activeTab === 'releases') && data && data.releases.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] flex items-center gap-2">
                  <Disc3 className="w-4 h-4 text-[#e09f5a]" />
                  <span>{t.searchTabReleases}</span>
                  <span className="text-xs font-mono-num text-[#6b7280]">({data.counts.releases})</span>
                </h2>
                {activeTab === 'all' && data.counts.releases > data.releases.length && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('releases')}
                    className="text-xs font-semibold text-[#e09f5a] hover:underline cursor-pointer"
                  >
                    {t.searchViewAll(data.counts.releases)}
                  </button>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {data.releases.map((rel) => (
                  <Link
                    key={rel.id}
                    to={`/releases/${rel.slug}`}
                    className="group rounded-xl bg-[#13151c] border border-white/[0.07] hover:border-[#e09f5a]/40 p-3 flex items-center gap-3 transition-all"
                  >
                    <div className="w-12 h-12 rounded-xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                      {rel.cover_url ? (
                        <img src={rel.cover_url} alt={rel.title} className="w-full h-full object-cover" />
                      ) : (
                        <Disc3 className="w-6 h-6 text-[#4b5563]" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-sm text-[#f3efe6] group-hover:text-[#e09f5a] truncate transition-colors">
                        {rel.title}
                      </div>
                      <div className="text-xs text-[#9ca3af] truncate">
                        {rel.artist_name}
                        {rel.release_year ? ` • ${rel.release_year}` : ''} •{' '}
                        {CATEGORY_LABELS[lang][rel.category] || rel.category}
                      </div>
                    </div>
                    {rel.rating !== null && (
                      <span className="px-2 py-0.5 rounded-lg bg-[#e09f5a]/15 border border-[#e09f5a]/35 text-[#e09f5a] font-mono-num text-xs font-bold shrink-0">
                        {rel.rating}
                      </span>
                    )}
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 3. Songs Section (shown in 'all' or 'songs') */}
          {(activeTab === 'all' || activeTab === 'songs') && data && data.songs.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6] flex items-center gap-2">
                  <Music2 className="w-4 h-4 text-[#e09f5a]" />
                  <span>{t.searchTabSongs}</span>
                  <span className="text-xs font-mono-num text-[#6b7280]">({data.counts.songs})</span>
                </h2>
                {activeTab === 'all' && data.counts.songs > data.songs.length && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('songs')}
                    className="text-xs font-semibold text-[#e09f5a] hover:underline cursor-pointer"
                  >
                    {t.searchViewAll(data.counts.songs)}
                  </button>
                )}
              </div>
              <div className="space-y-2">
                {data.songs.map((song) => {
                  const targetUrl = song.primary_release_slug
                    ? `/releases/${song.primary_release_slug}`
                    : `/songs?q=${encodeURIComponent(song.title)}`;
                  return (
                    <Link
                      key={song.id}
                      to={targetUrl}
                      className="group rounded-xl bg-[#13151c] border border-white/[0.07] hover:border-[#e09f5a]/40 p-3 flex items-center justify-between gap-3 transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-xl overflow-hidden bg-[#1a1d27] border border-white/10 shrink-0 flex items-center justify-center">
                          {song.cover_url ? (
                            <img
                              src={song.cover_url}
                              alt={song.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Music2 className="w-5 h-5 text-[#4b5563]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-semibold text-sm text-[#f3efe6] group-hover:text-[#e09f5a] truncate transition-colors">
                              {song.title}
                            </span>
                            {song.version_tag && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-[#e09f5a]/15 text-[#e09f5a] border border-[#e09f5a]/30">
                                {song.version_tag}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#9ca3af] truncate">
                            {song.artist_name}
                            {song.primary_release_title ? ` • ${song.primary_release_title}` : ''}
                            {song.duration_ms ? ` • ${formatDuration(song.duration_ms)}` : ''}
                          </div>
                        </div>
                      </div>

                      {song.rating !== null && (
                        <span className="px-2 py-0.5 rounded-lg bg-[#5fb38e]/15 border border-[#5fb38e]/35 text-[#5fb38e] font-mono-num text-xs font-bold shrink-0">
                          {song.rating}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
