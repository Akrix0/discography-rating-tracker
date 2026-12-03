import { Loader2 } from 'lucide-react';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { ArtistProvider } from './context/ArtistContext';
import { AuthProvider, useAuth } from './context/AuthContext';
import { MessengerProvider } from './context/MessengerContext';
import { PlayerProvider } from './context/PlayerContext';
import { PreferencesProvider, usePreferences } from './context/PreferencesContext';
import { GlobalMiniPlayer } from './components/GlobalMiniPlayer';
import { Navbar } from './components/Navbar';
import { AddArtistModal } from './components/AddArtistModal';
import { PreferencesToggle } from './components/PreferencesToggle';
import { QuickRateTrackModal } from './components/QuickRateTrackModal';
import { PresenceTracker } from './components/PresenceTracker';
import { RecoveryCodesModal } from './components/RecoveryCodesModal';
import { VinylStackEmblem } from './components/VinylStackEmblem';
import { ArtistsHubPage } from './pages/ArtistsHubPage';
import { ArtistDashboardPage } from './pages/ArtistDashboardPage';
import { SongsPage } from './pages/SongsPage';
import { ReleasesPage } from './pages/ReleasesPage';
import { ReleaseDetailPage } from './pages/ReleaseDetailPage';
import { SettingsDataPage } from './pages/SettingsDataPage';
import { AuthPage } from './pages/AuthPage';
import { LandingPage } from './pages/LandingPage';
import { AdminAnalyticsPage } from './pages/AdminAnalyticsPage';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { ProfilePage } from './pages/ProfilePage';
import { UserProfilePage } from './pages/UserProfilePage';
import { FriendsPage } from './pages/FriendsPage';
import { SearchPage } from './pages/SearchPage';
import { MessagesPage } from './pages/MessagesPage';

function AppRoutes() {
  const { user, loadingAuth, pendingRecoveryCodes, dismissRecoveryCodes } = useAuth();
  const { t, lang } = usePreferences();

  if (loadingAuth) {
    return (
      <div className="min-h-screen flex items-center justify-center text-[#9ca3af] gap-2.5 text-sm">
        <Loader2 className="w-5 h-5 animate-spin text-[#e09f5a]" />
        <span>{t.checkingSession}</span>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <PresenceTracker />
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<AuthPage />} />
          <Route
            path="/users/:idOrSlug"
            element={
              <div className="min-h-screen flex flex-col">
                <header className="border-b border-white/[0.07] bg-[#0b0c10]/85 backdrop-blur-xl sticky top-0 z-30">
                  <div className="max-w-6xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2">
                    <Link to="/" className="flex items-center gap-2 min-w-0">
                      <VinylStackEmblem size="sm" />
                      <span className="font-display font-bold text-xs sm:text-sm text-[#f3efe6] truncate">
                        {t.appTitle}
                      </span>
                    </Link>
                    <div className="flex items-center gap-2 shrink-0">
                      <PreferencesToggle />
                      <Link
                        to="/login"
                        className="h-8 sm:h-9 px-3 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-xs font-semibold inline-flex items-center"
                      >
                        {lang === 'uk' ? 'Увійти' : 'Sign in'}
                      </Link>
                    </div>
                  </div>
                </header>
                <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8">
                  <UserProfilePage />
                </main>
              </div>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </>
    );
  }

  return (
    <MessengerProvider>
      <PlayerProvider>
        <ArtistProvider>
          <PresenceTracker />
          <div className="min-h-screen flex flex-col">
            <Navbar />
            <AddArtistModal />
            <QuickRateTrackModal />

            <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-8">
              <Routes>
                <Route path="/" element={<ArtistDashboardPage />} />
                <Route path="/artists" element={<ArtistsHubPage />} />
                <Route path="/songs" element={<SongsPage />} />
                <Route path="/releases" element={<ReleasesPage />} />
                <Route path="/releases/:idOrSlug" element={<ReleaseDetailPage />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
                <Route path="/settings" element={<SettingsDataPage />} />
                <Route path="/friends" element={<FriendsPage />} />
                <Route path="/messages" element={<MessagesPage />} />
                <Route path="/search" element={<SearchPage />} />
                <Route path="/profile" element={<ProfilePage />} />
                <Route path="/users/:idOrSlug" element={<UserProfilePage />} />
                <Route
                  path="/admin"
                  element={user.isAdmin ? <AdminAnalyticsPage /> : <Navigate to="/" replace />}
                />
                <Route path="/login" element={<Navigate to="/" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </main>

            <footer className="border-t border-white/[0.06] py-5 pb-24 sm:pb-20 text-center text-xs text-[#6b7280]">
              Discography &amp; Rating Tracker
            </footer>

            <GlobalMiniPlayer />
            {pendingRecoveryCodes && pendingRecoveryCodes.length > 0 && (
              <RecoveryCodesModal codes={pendingRecoveryCodes} onClose={dismissRecoveryCodes} />
            )}
          </div>
        </ArtistProvider>
      </PlayerProvider>
    </MessengerProvider>
  );
}

export function App() {
  return (
    <PreferencesProvider>
      <AuthProvider>
        <AppRoutes />
      </AuthProvider>
    </PreferencesProvider>
  );
}

export default App;
