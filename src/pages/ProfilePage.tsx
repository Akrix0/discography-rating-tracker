import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Disc3,
  Eye,
  HeartHandshake,
  Loader2,
  Lock,
  Menu,
  Music2,
  Pencil,
  Search,
  Trash2,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import { usePreferences } from '../context/PreferencesContext';
import { CATEGORY_LABELS } from '../i18n/translations';
import type {
  Category,
  MyBadgesResponse,
  PublicUserCard,
  PublicUserProfileResponse,
  SocialOverviewResponse,
} from '../types';
import { AvatarCropModal } from '../components/AvatarCropModal';
import { OwnerBadgeShelf, PublicBadgeShelf } from '../components/BadgeShelf';
import { ProfileRatingsView } from '../components/ProfileRatingsView';
import { RatingInteractions } from '../components/RatingInteractions';

type ProfileTab = 'songs' | 'releases' | 'friends' | 'followers' | 'following' | 'search';

export function ProfilePage() {
  const { user, refreshMe } = useAuth();
  const { t, lang } = usePreferences();
  const navigate = useNavigate();

  const [profileData, setProfileData] = useState<PublicUserProfileResponse | null>(null);
  const [social, setSocial] = useState<SocialOverviewResponse | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(true);
  const [myBadges, setMyBadges] = useState<MyBadgesResponse | null>(null);
  const [badgeConfigOpen, setBadgeConfigOpen] = useState(false);

  // Menu, Guest Preview & Edit Modal
  const [menuOpen, setMenuOpen] = useState(false);
  const [guestPreview, setGuestPreview] = useState(false);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Edit Profile form state
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [avatarUrl, setAvatarUrl] = useState(user?.avatarUrl || '');
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [deletingAvatar, setDeletingAvatar] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const bioRef = useRef<HTMLTextAreaElement | null>(null);

  // Tabs & Filters
  const [tab, setTab] = useState<ProfileTab>('songs');
  const [artistFilter, setArtistFilter] = useState<number | 'all'>('all');
  const [q, setQ] = useState('');
  const [connFilter, setConnFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUserCard[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);
  const [copiedMySlug, setCopiedMySlug] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio || '');
      setAvatarUrl(user.avatarUrl || '');
    }
  }, [user]);

  useLayoutEffect(() => {
    const el = bioRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(76, el.scrollHeight + 2)}px`;
  }, [bio, editModalOpen]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoadingProfile(true);
    try {
      const [profRes, socRes] = await Promise.all([
        api.getUserProfile(user.slug || user.id),
        api.getSocialOverview(),
      ]);
      setProfileData(profRes);
      setSocial(socRes);
    } finally {
      setLoadingProfile(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
    api
      .getMyBadges()
      .then(setMyBadges)
      .catch(() => {});
    const onSocialUpdated = () => {
      void loadAll();
    };
    window.addEventListener('dtr:social-updated', onSocialUpdated);
    return () => window.removeEventListener('dtr:social-updated', onSocialUpdated);
  }, [loadAll]);

  const runSearch = useCallback(async (queryStr: string) => {
    setSearching(true);
    try {
      const res = await api.searchUsers(queryStr);
      setSearchResults(res.users);
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    if (tab !== 'search') return;
    const timer = window.setTimeout(() => {
      void runSearch(searchQuery);
    }, 220);
    return () => window.clearTimeout(timer);
  }, [tab, searchQuery, runSearch]);

  const handleAvatarFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setProfileMsg({ type: 'err', text: t.avatarTooBigErr });
      return;
    }
    setProfileMsg(null);
    setCropFile(file);
  };

  const handleConfirmAvatarCrop = async (blob: Blob) => {
    const res = await api.uploadAvatar(blob);
    setAvatarUrl(res.avatarUrl);
    await refreshMe();
    await loadAll();
    setProfileMsg({ type: 'ok', text: t.avatarUploadedMsg });
  };

  const handleDeleteAvatar = async () => {
    if (!avatarUrl) return;
    setDeletingAvatar(true);
    setProfileMsg(null);
    try {
      await api.deleteAvatar();
      setAvatarUrl('');
      await refreshMe();
      await loadAll();
      setProfileMsg({ type: 'ok', text: t.avatarDeletedMsg });
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.errorText,
      });
    } finally {
      setDeletingAvatar(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      await api.updateProfile({
        displayName,
        bio,
        avatarUrl: avatarUrl.trim() ? avatarUrl.trim() : null,
      });
      await refreshMe();
      await loadAll();
      setProfileMsg({ type: 'ok', text: t.profileSavedMsg });
      window.setTimeout(() => {
        setEditModalOpen(false);
        setProfileMsg(null);
      }, 650);
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text: err instanceof Error ? err.message : t.errorText,
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleFollowToggle = async (target: PublicUserCard) => {
    setBusyUserId(target.id);
    try {
      if (target.iFollow) {
        await api.unfollowUser(target.id);
      } else {
        await api.followUser(target.id);
      }
      await loadAll();
      if (tab === 'search') {
        await runSearch(searchQuery);
      }
      window.dispatchEvent(new CustomEvent('dtr:social-updated'));
    } finally {
      setBusyUserId(null);
    }
  };

  if (loadingProfile || !user || !profileData) {
    return (
      <div className="space-y-6 animate-pulse max-w-5xl">
        <div className="h-40 rounded-3xl bg-[#13151c]" />
        <div className="h-64 rounded-2xl bg-[#13151c]" />
      </div>
    );
  }

  const { profile, counts, artists, ratedSongs, ratedReleases } = profileData;
  const friends = social?.friends || [];
  const followers = social?.followers || [];
  const following = social?.following || [];

  const qLower = q.trim().toLowerCase();
  const filteredSongs = ratedSongs.filter((s) => {
    if (artistFilter !== 'all' && s.artist_id !== artistFilter) return false;
    if (qLower && !`${s.title} ${s.artist_name} ${s.note || ''}`.toLowerCase().includes(qLower)) {
      return false;
    }
    return true;
  });

  const filteredReleases = ratedReleases.filter((r) => {
    if (artistFilter !== 'all' && r.artist_id !== artistFilter) return false;
    if (qLower && !`${r.title} ${r.artist_name} ${r.note || ''}`.toLowerCase().includes(qLower)) {
      return false;
    }
    return true;
  });

  const connLower = connFilter.trim().toLowerCase();
  const filterPeople = (list: PublicUserCard[]) =>
    connLower
      ? list.filter((p) =>
          `${p.displayName} ${p.slug} ${p.bio}`.toLowerCase().includes(connLower)
        )
      : list;

  const renderUserCard = (person: PublicUserCard) => {
    const busy = busyUserId === person.id;
    const profilePath = `/users/${person.slug || person.id}`;
    return (
      <div
        key={person.id}
        className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.07] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="flex items-start gap-3 min-w-0">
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
            {person.bio && <p className="text-xs text-[#9ca3af] line-clamp-2 mt-0.5">{person.bio}</p>}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Link
            to={profilePath}
            className="h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#f3efe6] inline-flex items-center justify-center transition-colors"
          >
            {t.openProfileBtn}
          </Link>
          {!guestPreview && (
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
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl">
      {guestPreview && (
        <div className="rounded-2xl bg-[#e09f5a]/15 border border-[#e09f5a]/40 px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#f3efe6]">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4 text-[#e09f5a] shrink-0" />
            <span>{t.profileGuestBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setGuestPreview(false);
              if (tab === 'search') setTab('songs');
            }}
            className="px-3 py-1 rounded-lg bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] font-semibold cursor-pointer"
          >
            {t.profileGuestExit}
          </button>
        </div>
      )}

      {/* Profile Header matching UserProfilePage */}
      <section className="relative rounded-3xl bg-gradient-to-br from-[#171923] via-[#13151c] to-[#1a1418] border border-white/[0.08] p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-start sm:items-center gap-4 sm:gap-5 min-w-0">
          <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden bg-[#1a1d27] border border-white/15 shrink-0 flex items-center justify-center shadow-xl">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={profile.displayName}
                className="w-full h-full object-cover"
              />
            ) : (
              <span className="font-display text-2xl sm:text-3xl font-bold text-[#e09f5a] uppercase">
                {profile.displayName.slice(0, 1)}
              </span>
            )}
          </div>

          <div className="min-w-0 space-y-2">
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="font-display text-xl sm:text-3xl font-bold text-[#f3efe6] break-words">
                {profile.displayName}
              </h1>
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(
                      `${window.location.origin}/users/${profile.slug || profile.id}`
                    );
                    setCopiedMySlug(true);
                    window.setTimeout(() => setCopiedMySlug(false), 2000);
                  } catch {}
                }}
                className="px-2 py-0.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 font-mono-num text-[11px] text-[#9ca3af] hover:text-[#e09f5a] inline-flex items-center gap-1 transition-colors cursor-pointer"
                title={t.copyMyLinkBtn}
              >
                {copiedMySlug ? (
                  <Check className="w-3 h-3 text-[#5fb38e]" />
                ) : (
                  <Copy className="w-3 h-3" />
                )}
                <span>{copiedMySlug ? t.linkCopiedText : `@${profile.slug || profile.id}`}</span>
              </button>
            </div>

            {profile.bio && (
              <p className="text-xs sm:text-sm text-[#d1d5db] whitespace-pre-wrap break-words max-w-2xl">
                {profile.bio}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-1.5 text-xs font-mono-num">
              {(
                [
                  { key: 'friends', label: `${counts.friends} ${t.tabFriends.toLowerCase()}` },
                  { key: 'followers', label: `${counts.followers} ${t.tabFollowers.toLowerCase()}` },
                  { key: 'following', label: `${counts.following} ${t.tabFollowing.toLowerCase()}` },
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`px-2 py-0.5 rounded-lg border transition-colors cursor-pointer ${
                    tab === item.key
                      ? 'bg-[#e09f5a]/15 text-[#e09f5a] border-[#e09f5a]/40'
                      : 'bg-white/[0.04] text-[#9ca3af] border-white/[0.08] hover:text-[#f3efe6]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Owner Menu (three bars) */}
        {!guestPreview && (
          <div ref={menuRef} className="relative self-end sm:self-start shrink-0">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Profile menu"
              aria-expanded={menuOpen}
              className="w-10 h-10 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/12 text-[#f3efe6] flex items-center justify-center transition-colors cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>

            {menuOpen && (
              <div className="absolute right-0 mt-2 w-60 rounded-2xl bg-[#13151c] border border-white/15 shadow-2xl shadow-black/50 p-1.5 z-30 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setProfileMsg(null);
                    setEditModalOpen(true);
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-[#f3efe6] hover:bg-white/[0.07] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Pencil className="w-4 h-4 text-[#e09f5a] shrink-0" />
                  <span>{t.profileMenuEdit}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    navigate('/settings#privacy');
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-[#f3efe6] hover:bg-white/[0.07] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Lock className="w-4 h-4 text-[#5fb38e] shrink-0" />
                  <span>{t.profileMenuPrivacy}</span>
                </button>
                {myBadges?.hasAny && (
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setBadgeConfigOpen(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-[#f3efe6] hover:bg-white/[0.07] flex items-center gap-2.5 transition-colors cursor-pointer"
                  >
                    <Trophy className="w-4 h-4 text-[#e09f5a] shrink-0" />
                    <span>{t.profileMenuBadges}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setBadgeConfigOpen(false);
                    setGuestPreview(true);
                    if (tab === 'search') setTab('songs');
                  }}
                  className="w-full px-3 py-2 rounded-xl text-left text-xs font-medium text-[#f3efe6] hover:bg-white/[0.07] flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Eye className="w-4 h-4 text-[#7fa8d9] shrink-0" />
                  <span>{t.profileMenuGuestView}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Badge Showcase */}
      {guestPreview ? (
        <PublicBadgeShelf badges={profileData.badges || []} />
      ) : (
        <OwnerBadgeShelf
          data={myBadges}
          onUpdated={async (next) => {
            setMyBadges(next);
            await loadAll();
          }}
          externalConfigOpen={badgeConfigOpen}
          onExternalConfigChange={setBadgeConfigOpen}
          hideHeaderButton
        />
      )}

      {/* Unified Profile Tabs */}
      <div className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1 rounded-xl bg-[#13151c] p-1 border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setTab('songs')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'songs' ? 'bg-[#d95d4e] text-white' : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Music2 className="w-3.5 h-3.5" />
              <span>
                {t.songsRatedTab} ({ratedSongs.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('releases')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'releases'
                  ? 'bg-[#d95d4e] text-white'
                  : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Disc3 className="w-3.5 h-3.5" />
              <span>
                {t.releasesRatedTab} ({ratedReleases.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('friends')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'friends' ? 'bg-[#d95d4e] text-white' : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <HeartHandshake className="w-3.5 h-3.5" />
              <span>
                {t.tabFriends} ({counts.friends})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('followers')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'followers'
                  ? 'bg-[#d95d4e] text-white'
                  : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {t.tabFollowers} ({counts.followers})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setTab('following')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'following'
                  ? 'bg-[#d95d4e] text-white'
                  : 'text-[#9ca3af] hover:text-[#f3efe6]'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>
                {t.tabFollowing} ({counts.following})
              </span>
            </button>
            {!guestPreview && (
              <button
                type="button"
                onClick={() => setTab('search')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  tab === 'search' ? 'bg-[#d95d4e] text-white' : 'text-[#9ca3af] hover:text-[#f3efe6]'
                }`}
              >
                <Search className="w-3.5 h-3.5" />
                <span>{t.tabFindPeople}</span>
              </button>
            )}
          </div>

          {(tab === 'songs' || tab === 'releases') && (
            <div className="flex flex-wrap items-center gap-2">
              {artists.length > 1 && (
                <select
                  value={artistFilter === 'all' ? 'all' : String(artistFilter)}
                  onChange={(e) =>
                    setArtistFilter(e.target.value === 'all' ? 'all' : Number(e.target.value))
                  }
                  className="h-9 px-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6]"
                >
                  <option value="all">{t.allArtists}</option>
                  {artists.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder={t.searchSongsPlaceholder}
                  className="h-9 pl-8 pr-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6] w-48"
                />
              </div>
            </div>
          )}

          {(tab === 'friends' || tab === 'followers' || tab === 'following') && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={connFilter}
                onChange={(e) => setConnFilter(e.target.value)}
                placeholder={t.filterConnectionsPlaceholder}
                className="h-9 pl-8 pr-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6] w-56"
              />
            </div>
          )}

          {tab === 'search' && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6b7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t.searchPeopleBySlugPlaceholder}
                className="h-9 pl-8 pr-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6] w-56"
              />
            </div>
          )}
        </div>

        {tab === 'songs' ? (
          filteredSongs.length === 0 ? (
            <div className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-8 text-center text-sm text-[#9ca3af]">
              {t.noSharedItems}
            </div>
          ) : (
            <ProfileRatingsView
              ownerId={profile.id}
              songs={filteredSongs}
              releases={ratedReleases}
              canViewRatings
              canViewNotes
            />
          )
        ) : tab === 'releases' ? (
          filteredReleases.length === 0 ? (
            <div className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-8 text-center text-sm text-[#9ca3af]">
              {t.noSharedItems}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredReleases.map((r) => (
                <div
                  key={r.id}
                  className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start gap-3.5">
                    {r.cover_url ? (
                      <img
                        src={r.cover_url}
                        alt={r.title}
                        className="w-16 h-16 rounded-xl object-cover shrink-0 border border-white/10"
                      />
                    ) : (
                      <div className="w-16 h-16 rounded-xl bg-[#1a1d27] flex items-center justify-center shrink-0">
                        <Disc3 className="w-7 h-7 text-[#4b5563]" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#e09f5a] font-semibold">
                          {r.artist_name}
                        </span>
                        {r.rating !== null && (
                          <span className="px-2 py-0.5 rounded-lg bg-[#e09f5a]/15 border border-[#e09f5a]/30 font-mono-num text-xs font-bold text-[#e09f5a]">
                            {r.rating}
                          </span>
                        )}
                      </div>
                      <Link
                        to={`/releases/${r.slug}`}
                        className="font-semibold text-sm text-[#f3efe6] hover:text-[#e09f5a] truncate block"
                      >
                        {r.title}
                      </Link>
                      <div className="text-[11px] text-[#9ca3af]">
                        {CATEGORY_LABELS[lang][r.category as Category] || r.category}
                        {r.release_year ? ` · ${r.release_year}` : ''}
                      </div>
                      {r.best_song_title && (
                        <div className="text-[11px] text-[#5fb38e] inline-flex items-center gap-1 pt-0.5">
                          <Trophy className="w-3 h-3 shrink-0" />
                          <span>{r.best_song_title}</span>
                        </div>
                      )}
                      {r.note && (
                        <p className="text-xs text-[#d1d5db] bg-[#0b0c10]/60 border border-white/[0.06] rounded-lg p-2 whitespace-pre-wrap mt-1">
                          {r.note}
                        </p>
                      )}
                    </div>
                  </div>
                  {r.rating !== null && (
                    <RatingInteractions
                      ownerId={profile.id}
                      targetType="release"
                      targetId={r.id}
                      initialReactions={r.reactions || []}
                      initialCommentCount={r.commentCount || 0}
                      inlineCompact
                    />
                  )}
                </div>
              ))}
            </div>
          )
        ) : tab === 'search' ? (
          searching ? (
            <div className="py-8 flex justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-[#e09f5a]" />
            </div>
          ) : searchResults.length === 0 ? (
            <div className="rounded-xl bg-[#13151c] border border-white/[0.07] p-8 text-center text-sm text-[#9ca3af]">
              {t.noUsersFound}
            </div>
          ) : (
            <div className="space-y-2.5">{searchResults.map(renderUserCard)}</div>
          )
        ) : (
          (() => {
            const rawList =
              tab === 'friends' ? friends : tab === 'followers' ? followers : following;
            const list = filterPeople(rawList);
            if (list.length === 0) {
              return (
                <div className="rounded-2xl bg-[#13151c] border border-white/[0.07] p-8 text-center text-sm text-[#9ca3af]">
                  {tab === 'friends'
                    ? t.noFriendsYet
                    : tab === 'followers'
                      ? t.noFollowersYet
                      : t.noFollowingYet}
                </div>
              );
            }
            return <div className="space-y-2.5">{list.map(renderUserCard)}</div>;
          })()
        )}
      </div>

      {/* Edit Profile Modal */}
      {editModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm">
          <div className="w-full max-w-lg rounded-3xl bg-[#13151c] border border-white/15 shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-[#e09f5a]" />
                <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6]">
                  {t.profileMenuEdit}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setEditModalOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="p-5 space-y-4 max-h-[82vh] overflow-y-auto">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl overflow-hidden bg-[#1a1d27] border border-white/15 shrink-0 flex items-center justify-center">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={displayName || user.displayName}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="font-display text-xl font-bold text-[#e09f5a] uppercase">
                      {(displayName || user.displayName || '?').slice(0, 1)}
                    </span>
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="h-8 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-[#f3efe6] inline-flex items-center gap-1.5 cursor-pointer">
                      <Camera className="w-3.5 h-3.5 text-[#e09f5a]" />
                      <span>{t.uploadAvatarBtn}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => void handleAvatarFile(e.target.files?.[0])}
                      />
                    </label>
                    {avatarUrl && (
                      <button
                        type="button"
                        disabled={deletingAvatar}
                        onClick={() => void handleDeleteAvatar()}
                        className="h-8 px-3 rounded-xl bg-white/[0.04] hover:bg-[#d95d4e]/20 border border-white/10 text-xs text-[#9ca3af] hover:text-[#e87c6f] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {deletingAvatar ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Trash2 className="w-3.5 h-3.5" />
                        )}
                        <span>{t.removeAvatarBtn}</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={avatarUrl.startsWith('data:') ? '' : avatarUrl}
                    onChange={(e) => setAvatarUrl(e.target.value)}
                    placeholder={t.avatarUrlPlaceholder}
                    className="w-full h-9 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
                  />
                </div>
              </div>

              {cropFile && (
                <AvatarCropModal
                  file={cropFile}
                  onClose={() => setCropFile(null)}
                  onConfirm={handleConfirmAvatarCrop}
                />
              )}

              <div>
                <label className="block text-xs text-[#9ca3af] mb-1.5">{t.displayNameField}</label>
                <input
                  type="text"
                  required
                  maxLength={60}
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs text-[#9ca3af] mb-1.5">
                  <label>{t.bioLabel}</label>
                  <span className="font-mono-num text-[11px] text-[#6b7280]">{bio.length}/500</span>
                </div>
                <textarea
                  ref={bioRef}
                  rows={2}
                  maxLength={500}
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder={t.bioPlaceholder}
                  className="w-full resize-y overflow-hidden rounded-xl bg-[#0b0c10] border border-white/10 p-3 text-sm text-[#f3efe6] placeholder:text-[#6b7280] focus:outline-none focus:border-[#e09f5a]"
                />
              </div>

              {profileMsg && (
                <div
                  className={`text-xs flex items-center gap-1.5 ${
                    profileMsg.type === 'ok' ? 'text-[#5fb38e]' : 'text-[#e87c6f]'
                  }`}
                >
                  {profileMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{profileMsg.text}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setEditModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#d1d5db] cursor-pointer"
                >
                  {t.cancel}
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="px-5 py-2 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] disabled:opacity-50 text-[#0b0c10] text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{t.saveProfileBtn}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
