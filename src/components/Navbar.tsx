import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  ChevronDown,
  ChevronUp,
  Disc3,
  HeartHandshake,
  LogOut,
  Menu,
  MessageCircle,
  Music2,
  PieChart,
  Search,
  Settings,
  User as UserIcon,
  Users,
  X,
  Youtube,
} from 'lucide-react';
import { ArtistDropdown } from './ArtistDropdown';
import { NotificationBell } from './NotificationBell';
import { PreferencesToggle } from './PreferencesToggle';
import { Tooltip } from './Tooltip';
import { btnIcon } from './ui/buttonStyles';
import { useAuth } from '../context/AuthContext';
import { useMessenger } from '../context/MessengerContext';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';

const NAVBAR_COLLAPSED_KEY = 'dtr_navbar_collapsed';

function readInitialCollapsed(): boolean {
  try {
    return window.localStorage.getItem(NAVBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function Navbar() {
  const { user, logout } = useAuth();
  const { unreadMessagesCount } = useMessenger();
  const { playerMode, setPlayerMode } = usePlayer();
  const { t, lang } = usePreferences();
  const location = useLocation();

  const [manualCollapsed, setManualCollapsed] = useState<boolean>(readInitialCollapsed);
  const [scrollHidden, setScrollHidden] = useState(false);
  const [hoverRevealed, setHoverRevealed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);

  const lastScrollYRef = useRef<number>(typeof window !== 'undefined' ? window.scrollY : 0);
  const mobileMenuOpenRef = useRef(mobileMenuOpen);

  useEffect(() => {
    mobileMenuOpenRef.current = mobileMenuOpen;
  }, [mobileMenuOpen]);

  const setCollapsed = (next: boolean) => {
    setManualCollapsed(next);
    try {
      window.localStorage.setItem(NAVBAR_COLLAPSED_KEY, next ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen]);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      const delta = y - lastScrollYRef.current;
      if (y < 48) {
        setScrollHidden(false);
      } else if (delta > 12 && !mobileMenuOpenRef.current) {
        setScrollHidden(true);
      } else if (delta < -10) {
        setScrollHidden(false);
      }
      lastScrollYRef.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const totalUnread = unreadMessagesCount + unreadNotifCount;
  const isHidden = (manualCollapsed || scrollHidden) && !hoverRevealed && !mobileMenuOpen;

  const desktopLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-all shrink-0 ${
      isActive
        ? 'bg-[#d95d4e]/15 text-[#f3efe6] border border-[#d95d4e]/40 shadow-[0_0_16px_rgba(217,93,78,0.12)]'
        : 'text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/5 border border-transparent'
    }`;

  const drawerLinkClass = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-medium transition-all min-w-0 ${
      isActive
        ? 'bg-[#d95d4e]/15 text-[#f3efe6] border border-[#d95d4e]/40'
        : 'bg-[#13151c]/70 text-[#9ca3af] hover:text-[#f3efe6] hover:bg-white/5 border border-white/[0.06]'
    }`;

  const collapseLabel = lang === 'uk' ? 'Згорнути панель' : 'Collapse navbar';
  const expandLabel = lang === 'uk' ? 'Показати меню' : 'Show navigation';

  const handleRevealClick = () => {
    setCollapsed(false);
    setScrollHidden(false);
    setHoverRevealed(false);
  };

  const handleCollapseClick = () => {
    setCollapsed(true);
    setHoverRevealed(false);
    setMobileMenuOpen(false);
  };

  return (
    <>
      <div
        aria-hidden="true"
        className={
          manualCollapsed
            ? 'h-0 shrink-0 transition-[height] duration-200'
            : 'h-12 sm:h-[52px] shrink-0 transition-[height] duration-200'
        }
      />

      {isHidden && (
        <>
          <div
            aria-hidden="true"
            onMouseEnter={() => setHoverRevealed(true)}
            className="hidden sm:block fixed top-0 inset-x-0 h-2.5 z-40"
          />
          <div className="fixed top-1.5 left-1/2 -translate-x-1/2 z-40">
            <button
              type="button"
              onClick={handleRevealClick}
              aria-label={expandLabel}
              className="bg-[#13151c]/90 backdrop-blur-md border border-white/15 shadow-lg rounded-full px-3 py-1 inline-flex items-center gap-1.5 text-xs font-medium text-[#e5e0d5] hover:bg-[#1a1d27] hover:border-[#e09f5a]/45 transition-all cursor-pointer"
            >
              <ChevronDown className="w-3.5 h-3.5 text-[#e09f5a] shrink-0" />
              <span className="hidden sm:inline">{lang === 'uk' ? 'Меню' : 'Menu'}</span>
              {totalUnread > 0 && (
                <span className="px-1.5 py-0.2 rounded-full bg-[#d95d4e] text-white text-[10px] font-bold font-mono-num">
                  {totalUnread > 99 ? '99+' : totalUnread}
                </span>
              )}
            </button>
          </div>
        </>
      )}

      <header
        onMouseLeave={() => setHoverRevealed(false)}
        className={`fixed top-0 inset-x-0 z-40 backdrop-blur-xl border-b border-white/[0.07] transition-transform duration-200 ease-out ${
          isHidden ? '-translate-y-full pointer-events-none' : 'translate-y-0'
        }`}
        style={{ backgroundColor: 'var(--bg-header)' }}
      >
        <div className="max-w-7xl mx-auto px-2.5 sm:px-5 h-12 sm:h-[52px] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1 sm:flex-initial shrink-0">
            <NavLink to="/artists" className="hidden sm:flex items-center group shrink-0">
              <img
                src="/favicon.svg"
                alt={t.appTitle}
                className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg shadow-md shadow-black/30 border border-white/10 group-hover:scale-105 transition-transform"
              />
            </NavLink>

            <ArtistDropdown />
          </div>

          <nav
            aria-label="Primary navigation"
            className="hidden xl:flex items-center gap-0.5 shrink-0"
          >
            <NavLink to="/artists" title={t.navArtists} className={desktopLinkClass}>
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>{t.navArtistsShort}</span>
            </NavLink>
            <NavLink to="/" end className={desktopLinkClass}>
              <BarChart3 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.navOverview}</span>
            </NavLink>
            <NavLink to="/songs" title={t.navSongs} className={desktopLinkClass}>
              <Music2 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.navSongsShort}</span>
            </NavLink>
            <NavLink to="/releases" className={desktopLinkClass}>
              <Disc3 className="w-3.5 h-3.5 shrink-0" />
              <span>{t.navReleases}</span>
            </NavLink>
            <NavLink to="/analytics" className={desktopLinkClass}>
              <PieChart className="w-3.5 h-3.5 shrink-0" />
              <span>{t.navAnalytics}</span>
            </NavLink>
            <NavLink to="/friends" className={desktopLinkClass}>
              <HeartHandshake className="w-3.5 h-3.5 shrink-0" />
              <span>{t.navFriends}</span>
            </NavLink>
            <NavLink to="/messages" className={desktopLinkClass}>
              <span className="relative inline-flex items-center">
                <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                {unreadMessagesCount > 0 && (
                  <span
                    data-testid="chat-unread-badge"
                    className="ml-1 px-1.5 py-0.2 rounded-full bg-[#d95d4e] text-white text-[10px] font-bold font-mono-num"
                  >
                    {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                  </span>
                )}
              </span>
              <span>{t.navChat}</span>
            </NavLink>
          </nav>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <div className="hidden xl:inline-flex">
              <Tooltip content={t.navSearch} position="bottom">
                <NavLink
                  to="/search"
                  aria-label={t.navSearch}
                  className={({ isActive }) =>
                    `${btnIcon} ${
                      isActive ? 'bg-[#d95d4e]/20 text-[#f3efe6] border-[#d95d4e]/45' : ''
                    }`
                  }
                >
                  <Search className="w-3.5 h-3.5 shrink-0" />
                </NavLink>
              </Tooltip>
            </div>

            <div
              role="group"
              aria-label={t.playerSwitchTitle}
              className="hidden sm:inline-flex items-center p-0.5 rounded-xl bg-[#13151c] border border-white/[0.08] shrink-0"
            >
              <Tooltip content={t.playerModeYoutube} position="bottom">
                <button
                  type="button"
                  onClick={() => setPlayerMode('youtube')}
                  aria-label={t.playerModeYoutube}
                  aria-pressed={playerMode === 'youtube'}
                  className={`w-6 h-6 rounded-lg inline-flex items-center justify-center transition-all cursor-pointer ${
                    playerMode === 'youtube'
                      ? 'bg-[#ef4444]/20 text-[#f87171] border border-[#ef4444]/40'
                      : 'text-[#9ca3af] hover:text-[#f3efe6] border border-transparent'
                  }`}
                >
                  <Youtube className="w-3.5 h-3.5 shrink-0" />
                </button>
              </Tooltip>
              <Tooltip content={t.playerModeSpotify} position="bottom">
                <button
                  type="button"
                  onClick={() => setPlayerMode('spotify')}
                  aria-label={t.playerModeSpotify}
                  aria-pressed={playerMode === 'spotify'}
                  className={`w-6 h-6 rounded-lg inline-flex items-center justify-center transition-all cursor-pointer ${
                    playerMode === 'spotify'
                      ? 'bg-[#1DB954]/20 text-[#1DB954] border border-[#1DB954]/40'
                      : 'text-[#9ca3af] hover:text-[#f3efe6] border border-transparent'
                  }`}
                >
                  <Disc3 className="w-3.5 h-3.5 shrink-0" />
                </button>
              </Tooltip>
            </div>

            <div className="hidden md:inline-flex">
              <PreferencesToggle />
            </div>

            {user && <NotificationBell onUnreadCountChange={setUnreadNotifCount} />}

            <div className="hidden xl:inline-flex">
              <Tooltip content={t.navSettings} position="bottom" align="end">
                <NavLink
                  to="/settings"
                  aria-label={t.navSettings}
                  className={({ isActive }) =>
                    `${btnIcon} ${
                      isActive ? 'bg-[#d95d4e]/20 text-[#f3efe6] border-[#d95d4e]/45' : ''
                    }`
                  }
                >
                  <Settings className="w-3.5 h-3.5 shrink-0" />
                </NavLink>
              </Tooltip>
            </div>

            {user?.isAdmin && (
              <div className="hidden xl:inline-flex">
                <Tooltip content={t.navAdmin} position="bottom" align="end">
                  <NavLink
                    to="/admin"
                    aria-label={t.navAdmin}
                    className={({ isActive }) =>
                      `${btnIcon} ${
                        isActive ? 'bg-[#5fb38e]/20 text-[#5fb38e] border-[#5fb38e]/45' : ''
                      }`
                    }
                  >
                    <span className="relative flex items-center justify-center">
                      <Activity className="w-3.5 h-3.5 shrink-0 text-[#5fb38e]" />
                      <span className="absolute -top-0.5 -right-0.5 w-1.5 h-1.5 rounded-full bg-[#5fb38e]" />
                    </span>
                  </NavLink>
                </Tooltip>
              </div>
            )}

            {user && (
              <div className="hidden sm:flex items-center gap-1 pl-1 pr-0.5 py-0.5 rounded-xl bg-[#13151c] border border-white/[0.08] min-w-0 shrink-0">
                <Tooltip content={t.navProfile} position="bottom" align="end">
                  <NavLink
                    to="/profile"
                    aria-label={t.navProfile}
                    className={({ isActive }) =>
                      `flex items-center gap-1.5 px-1 py-0.5 rounded-lg transition-colors min-w-0 ${
                        isActive ? 'bg-white/10 text-[#e09f5a]' : 'hover:bg-white/10 text-[#e5e0d5]'
                      }`
                    }
                  >
                    {user.avatarUrl ? (
                      <img
                        src={user.avatarUrl}
                        alt={user.displayName}
                        className="w-6 h-6 rounded-full object-cover shrink-0 border border-white/15"
                      />
                    ) : (
                      <div className="w-6 h-6 rounded-full bg-[#d95d4e]/25 text-[#d95d4e] text-[11px] font-bold flex items-center justify-center uppercase shrink-0">
                        {user.displayName.slice(0, 1)}
                      </div>
                    )}
                    <span className="hidden 2xl:inline text-xs font-medium max-w-[84px] truncate">
                      {user.displayName}
                    </span>
                  </NavLink>
                </Tooltip>
                <Tooltip content={t.logoutTitle} position="bottom" align="end">
                  <button
                    type="button"
                    onClick={() => void logout()}
                    aria-label={t.logoutTitle}
                    className="w-6 h-6 rounded-lg flex items-center justify-center text-[#9ca3af] hover:text-[#d95d4e] hover:bg-white/10 transition-all active:scale-[0.96] shrink-0 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </Tooltip>
              </div>
            )}

            <div className="hidden sm:inline-flex">
              <Tooltip content={collapseLabel} position="bottom" align="end">
                <button
                  type="button"
                  onClick={handleCollapseClick}
                  aria-label={collapseLabel}
                  className={btnIcon}
                >
                  <ChevronUp className="w-4 h-4 shrink-0" />
                </button>
              </Tooltip>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-expanded={mobileMenuOpen}
              aria-label={
                mobileMenuOpen
                  ? lang === 'uk'
                    ? 'Закрити меню'
                    : 'Close menu'
                  : lang === 'uk'
                    ? 'Відкрити меню'
                    : 'Open menu'
              }
              className={`${btnIcon} xl:hidden relative`}
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
              {!mobileMenuOpen && unreadMessagesCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-[#d95d4e]" />
              )}
            </button>
          </div>
        </div>

        {/* Compact Collapsible Drawer (< xl) */}
        {mobileMenuOpen && (
          <nav
            aria-label="Compact navigation"
            className="xl:hidden border-t border-white/[0.07] bg-[#0b0c10]/95 backdrop-blur-xl px-3 py-3 max-h-[80vh] overflow-y-auto"
          >
            <div className="max-w-7xl mx-auto space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-1.5">
                <NavLink to="/artists" className={drawerLinkClass}>
                  <Users className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navArtists}</span>
                </NavLink>
                <NavLink to="/" end className={drawerLinkClass}>
                  <BarChart3 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navOverview}</span>
                </NavLink>
                <NavLink to="/songs" className={drawerLinkClass}>
                  <Music2 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navSongs}</span>
                </NavLink>
                <NavLink to="/releases" className={drawerLinkClass}>
                  <Disc3 className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navReleases}</span>
                </NavLink>
                <NavLink to="/analytics" className={drawerLinkClass}>
                  <PieChart className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navAnalytics}</span>
                </NavLink>
                <NavLink to="/friends" className={drawerLinkClass}>
                  <HeartHandshake className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navFriends}</span>
                </NavLink>
                <NavLink to="/messages" className={drawerLinkClass}>
                  <MessageCircle className="w-4 h-4 shrink-0" />
                  <span className="truncate flex-1">{t.navChat}</span>
                  {unreadMessagesCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-[#d95d4e] text-white text-[10px] font-bold font-mono-num shrink-0">
                      {unreadMessagesCount > 99 ? '99+' : unreadMessagesCount}
                    </span>
                  )}
                </NavLink>
                <NavLink to="/search" className={drawerLinkClass}>
                  <Search className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navSearch}</span>
                </NavLink>
                <NavLink to="/settings" className={drawerLinkClass}>
                  <Settings className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navSettings}</span>
                </NavLink>
                <NavLink to="/profile" className={drawerLinkClass}>
                  <UserIcon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{t.navProfile}</span>
                </NavLink>
                {user?.isAdmin && (
                  <NavLink to="/admin" className={drawerLinkClass}>
                    <Activity className="w-4 h-4 shrink-0 text-[#5fb38e]" />
                    <span className="truncate">{t.navAdmin}</span>
                  </NavLink>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
                <div className="flex flex-wrap items-center gap-2">
                  <div
                    role="group"
                    aria-label={t.playerSwitchTitle}
                    className="sm:hidden inline-flex items-center p-0.5 rounded-xl bg-[#13151c] border border-white/[0.08]"
                  >
                    <button
                      type="button"
                      onClick={() => setPlayerMode('youtube')}
                      aria-label={t.playerModeYoutube}
                      aria-pressed={playerMode === 'youtube'}
                      className={`px-2 py-1 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                        playerMode === 'youtube'
                          ? 'bg-[#ef4444]/20 text-[#f87171] border border-[#ef4444]/40'
                          : 'text-[#9ca3af] border border-transparent'
                      }`}
                    >
                      <Youtube className="w-3.5 h-3.5" />
                      <span>YT</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPlayerMode('spotify')}
                      aria-label={t.playerModeSpotify}
                      aria-pressed={playerMode === 'spotify'}
                      className={`px-2 py-1 rounded-lg inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer ${
                        playerMode === 'spotify'
                          ? 'bg-[#1DB954]/20 text-[#1DB954] border border-[#1DB954]/40'
                          : 'text-[#9ca3af] border border-transparent'
                      }`}
                    >
                      <Disc3 className="w-3.5 h-3.5" />
                      <span>Spotify</span>
                    </button>
                  </div>

                  <div className="md:hidden">
                    <PreferencesToggle />
                  </div>
                </div>

                <div className="flex items-center gap-1.5 ml-auto">
                  <button
                    type="button"
                    onClick={handleCollapseClick}
                    className="h-8 px-2.5 rounded-lg bg-[#13151c] hover:bg-white/[0.08] border border-white/10 text-xs text-[#9ca3af] hover:text-[#f3efe6] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                    <span>{lang === 'uk' ? 'Згорнути' : 'Collapse'}</span>
                  </button>

                  {user && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void logout();
                      }}
                      className="sm:hidden h-8 px-2.5 rounded-lg bg-[#13151c] hover:bg-[#d95d4e]/20 border border-white/10 text-xs text-[#9ca3af] hover:text-[#e87c6f] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{t.logoutTitle}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </nav>
        )}
      </header>
    </>
  );
}
