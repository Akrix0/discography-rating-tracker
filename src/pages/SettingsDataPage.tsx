import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  Award,
  Bell,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Plug,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Unlink,
  Upload,
  UserCheck,
  Users,
} from 'lucide-react';
import { api } from '../api';
import { AvatarCropModal } from '../components/AvatarCropModal';
import { useArtist } from '../context/ArtistContext';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';
import type {
  BlockedUserItem,
  PrivacySettings,
  PublicUserCard,
  TelegramNotifPrefs,
  VisibilityMode,
} from '../types';

type SettingsTab = 'profile' | 'privacy' | 'integrations' | 'security' | 'backup';

const VALID_TABS: SettingsTab[] = ['profile', 'privacy', 'integrations', 'security', 'backup'];

function resolveTabFromLocation(search: string, hash: string): SettingsTab {
  const fromQuery = new URLSearchParams(search).get('tab')?.toLowerCase();
  if (fromQuery && (VALID_TABS as string[]).includes(fromQuery)) {
    return fromQuery as SettingsTab;
  }
  const fromHash = hash.replace(/^#/, '').toLowerCase();
  if (fromHash && (VALID_TABS as string[]).includes(fromHash)) {
    return fromHash as SettingsTab;
  }
  return 'profile';
}

export function SettingsDataPage() {
  const { refreshArtists } = useArtist();
  const { user, refreshMe } = useAuth();
  const { spotifyStatus, refreshSpotifyStatus } = usePlayer();
  const { t, lang } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    resolveTabFromLocation(location.search, location.hash)
  );

  useEffect(() => {
    setActiveTab(resolveTabFromLocation(location.search, location.hash));
  }, [location.search, location.hash]);

  const handleSelectTab = (tab: SettingsTab) => {
    setActiveTab(tab);
    navigate({ pathname: '/settings', hash: `#${tab}` }, { replace: true });
  };

  // Profile state
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [accountEmail, setAccountEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);
  const [deletingAvatar, setDeletingAvatar] = useState(false);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setBio(user.bio || '');
      setAccountEmail(user.email);
    }
  }, [user]);

  // Spotify Web API credentials state
  const [hasSpotifyApi, setHasSpotifyApi] = useState(false);
  const [maskedCid, setMaskedCid] = useState<string | null>(null);
  const [clientId, setClientId] = useState('');
  const [clientSecret, setClientSecret] = useState('');
  const [savingSpotify, setSavingSpotify] = useState(false);
  const [spotifyMsg, setSpotifyMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [disconnectingOauth, setDisconnectingOauth] = useState(false);

  // Collapsible states for Integrations cards
  const [tgOpen, setTgOpen] = useState(true);
  const [spotifyApiOpen, setSpotifyApiOpen] = useState(true);
  const [spotifyOauthOpen, setSpotifyOauthOpen] = useState(true);

  // Backup state
  const [backupMsg, setBackupMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setHasSpotifyApi(s.hasSpotifyApi);
        setMaskedCid(s.spotifyClientIdMasked);
      })
      .catch(() => {});
  }, []);

  const emailChanged =
    accountEmail.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase();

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
    await api.uploadAvatar(blob);
    await refreshMe();
    setProfileMsg({ type: 'ok', text: t.avatarUploadedMsg });
  };

  const handleDeleteAvatar = async () => {
    if (!user?.avatarUrl) return;
    setDeletingAvatar(true);
    setProfileMsg(null);
    try {
      await api.deleteAvatar();
      await refreshMe();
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
        email: accountEmail,
        ...(emailChanged ? { currentPassword } : {}),
      });
      await refreshMe();
      setCurrentPassword('');
      setProfileMsg({ type: 'ok', text: t.profileUpdated });
    } catch (err) {
      setProfileMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'uk'
              ? 'Не вдалося оновити профіль'
              : 'Failed to update profile',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSaveSpotify = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSpotify(true);
    setSpotifyMsg(null);
    try {
      const res = await api.saveSpotifySettings(clientId, clientSecret);
      setHasSpotifyApi(res.hasSpotifyApi);
      setMaskedCid(res.spotifyClientIdMasked || null);
      setClientId('');
      setClientSecret('');
      setSpotifyMsg({
        type: 'ok',
        text: res.hasSpotifyApi
          ? lang === 'uk'
            ? 'Ключі Spotify Web API перевірено та збережено!'
            : 'Spotify Web API keys verified and saved!'
          : lang === 'uk'
            ? 'Ключі Spotify Web API очищено.'
            : 'Spotify Web API keys cleared.',
      });
    } catch (err) {
      setSpotifyMsg({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : lang === 'uk'
              ? 'Помилка перевірки ключів'
              : 'Key verification error',
      });
    } finally {
      setSavingSpotify(false);
    }
  };

  const handleClearSpotify = async () => {
    setSavingSpotify(true);
    setSpotifyMsg(null);
    try {
      await api.saveSpotifySettings('', '');
      setHasSpotifyApi(false);
      setMaskedCid(null);
      setSpotifyMsg({
        type: 'ok',
        text: lang === 'uk' ? 'Ключі Spotify Web API видалено.' : 'Spotify Web API keys removed.',
      });
    } finally {
      setSavingSpotify(false);
    }
  };

  const handleExportBackup = async () => {
    const data = await api.exportUserData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `discography-tracker-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg({
      type: 'ok',
      text:
        lang === 'uk'
          ? 'Резервну копію оцінок і нотаток усіх виконавців збережено у файл.'
          : 'Ratings and notes backup downloaded as JSON.',
    });
  };

  const handleRestoreBackup = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const res = await api.importUserData(parsed);
        setBackupMsg({
          type: 'ok',
          text:
            lang === 'uk'
              ? `Відновлено оцінок: ${res.restoredRatings}, нотаток: ${res.restoredNotes}.`
              : `Restored ratings: ${res.restoredRatings}, notes: ${res.restoredNotes}.`,
        });
        await refreshArtists();
      } catch (err) {
        setBackupMsg({
          type: 'err',
          text:
            err instanceof Error
              ? err.message
              : lang === 'uk'
                ? 'Не вдалося прочитати файл'
                : 'Failed to read backup file',
        });
      }
    };
    reader.readAsText(file);
  };

  const tabItems: { key: SettingsTab; label: string; Icon: typeof UserCheck }[] = [
    { key: 'profile', label: lang === 'uk' ? 'Профіль' : 'Profile', Icon: UserCheck },
    { key: 'privacy', label: lang === 'uk' ? 'Конфіденційність' : 'Privacy', Icon: Lock },
    { key: 'integrations', label: lang === 'uk' ? 'Інтеграції' : 'Integrations', Icon: Plug },
    { key: 'security', label: lang === 'uk' ? 'Безпека' : 'Security', Icon: Shield },
    { key: 'backup', label: lang === 'uk' ? 'Резервна копія' : 'Backup', Icon: Download },
  ];

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div>
        <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold text-[#f3efe6] break-words">
          {t.settingsTitle}
        </h1>
        <p className="text-xs sm:text-sm text-[#9ca3af] mt-1">{t.settingsSub}</p>
      </div>

      {/* Mobile & Tablet Horizontal Scrollable Tabs (< lg) */}
      <div className="lg:hidden -mx-1 px-1 overflow-x-auto pb-1">
        <div role="tablist" aria-label={t.settingsTitle} className="flex items-center gap-1.5 min-w-max">
          {tabItems.map((item) => {
            const Icon = item.Icon;
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => handleSelectTab(item.key)}
                className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-all cursor-pointer shrink-0 ${
                  isActive
                    ? 'bg-[#e09f5a]/15 text-[#f3efe6] border-[#e09f5a]/50 shadow-sm'
                    : 'bg-[#13151c] text-[#9ca3af] border-white/[0.08] hover:text-[#f3efe6] hover:border-white/20'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-[#e09f5a]' : ''}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-start gap-6">
        {/* Desktop Left Sidebar Tabs (lg+) */}
        <aside className="hidden lg:block w-56 shrink-0 sticky top-16">
          <nav
            role="tablist"
            aria-label={t.settingsTitle}
            className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-2 space-y-1"
          >
            {tabItems.map((item) => {
              const Icon = item.Icon;
              const isActive = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => handleSelectTab(item.key)}
                  className={`w-full px-3 py-2.5 rounded-xl text-xs sm:text-[13px] font-semibold flex items-center gap-2.5 border text-left transition-all cursor-pointer ${
                    isActive
                      ? 'bg-[#e09f5a]/15 text-[#f3efe6] border-[#e09f5a]/45'
                      : 'text-[#9ca3af] border-transparent hover:text-[#f3efe6] hover:bg-white/[0.05]'
                  }`}
                >
                  <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#e09f5a]' : ''}`} />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </nav>
        </aside>

        {/* Active Tab Panel */}
        <div role="tabpanel" className="flex-1 min-w-0 space-y-5">
          {activeTab === 'profile' && (
            <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-5">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck className="w-5 h-5 text-[#e09f5a] shrink-0" />
                  <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                    {t.accountSectionTitle}
                  </h2>
                </div>
                <Link
                  to="/profile"
                  className="text-xs font-semibold text-[#e09f5a] hover:underline"
                >
                  {lang === 'uk' ? 'Відкрити профіль →' : 'Open profile →'}
                </Link>
              </div>

              {/* Avatar Controls */}
              <div className="flex flex-wrap items-center gap-4 rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-3.5">
                {user?.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.displayName}
                    className="w-14 h-14 rounded-2xl object-cover border border-white/15 shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-2xl bg-[#d95d4e]/20 text-[#d95d4e] text-lg font-bold flex items-center justify-center uppercase border border-[#d95d4e]/35 shrink-0">
                    {(user?.displayName || displayName || 'U').slice(0, 1)}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <label className="h-8 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-[#f3efe6] inline-flex items-center gap-1.5 cursor-pointer">
                    <Camera className="w-3.5 h-3.5 text-[#e09f5a]" />
                    <span>{t.uploadAvatarBtn}</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) => {
                        void handleAvatarFile(e.target.files?.[0]);
                        e.target.value = '';
                      }}
                    />
                  </label>

                  {user?.avatarUrl && (
                    <button
                      type="button"
                      disabled={deletingAvatar}
                      onClick={() => void handleDeleteAvatar()}
                      className="h-8 px-3 rounded-xl bg-white/[0.04] hover:bg-[#d95d4e]/20 border border-white/10 text-xs text-[#9ca3af] hover:text-[#e87c6f] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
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
              </div>

              {cropFile && (
                <AvatarCropModal
                  file={cropFile}
                  onClose={() => setCropFile(null)}
                  onConfirm={handleConfirmAvatarCrop}
                />
              )}

              <form onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[#9ca3af] mb-1">
                      {t.displayNameField}
                    </label>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#9ca3af] mb-1">{t.emailField}</label>
                    <input
                      type="email"
                      value={accountEmail}
                      onChange={(e) => setAccountEmail(e.target.value)}
                      className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-[#9ca3af] mb-1">{t.bioLabel}</label>
                  <textarea
                    rows={3}
                    maxLength={280}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    placeholder={t.bioPlaceholder}
                    className="w-full rounded-xl bg-[#0b0c10] border border-white/10 px-3 py-2 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a] resize-y"
                  />
                </div>

                {emailChanged && (
                  <div>
                    <label className="block text-xs text-[#9ca3af] mb-1">
                      {t.currentPassField}
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full sm:max-w-xs h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
                    />
                  </div>
                )}

                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={savingProfile}
                    className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] disabled:opacity-50 text-[#0b0c10] text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    {savingProfile && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{t.saveProfileBtn}</span>
                  </button>
                </div>
              </form>

              {profileMsg && (
                <div
                  className={`text-xs flex items-center gap-2 ${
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
            </section>
          )}

          {activeTab === 'privacy' && <PrivacySettingsSection />}

          {activeTab === 'integrations' && (
            <div className="space-y-4">
              {/* Telegram Bot Integration */}
              <TelegramIntegrationCard
                isOpen={tgOpen}
                onToggle={() => setTgOpen((v) => !v)}
              />

              {/* Spotify Web API Keys */}
              <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSpotifyApiOpen((v) => !v)}
                  aria-expanded={spotifyApiOpen}
                  className="w-full p-4 sm:p-5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <KeyRound className="w-5 h-5 text-[#1DB954] shrink-0" />
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                      {t.spotifySectionTitle}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                        hasSpotifyApi
                          ? 'bg-[#5fb38e]/15 text-[#7cc9a7] border-[#5fb38e]/35'
                          : 'bg-white/5 text-[#9ca3af] border-white/10'
                      }`}
                    >
                      {hasSpotifyApi ? t.spotifyConnected(maskedCid || '') : t.spotifyOfflineMode}
                    </span>
                    {spotifyApiOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#9ca3af]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#9ca3af]" />
                    )}
                  </div>
                </button>

                {spotifyApiOpen && (
                  <div className="px-4 sm:px-5 pb-5 pt-1 border-t border-white/[0.06] space-y-4">
                    <p className="text-xs sm:text-sm text-[#9ca3af] leading-relaxed">
                      {t.spotifyApiDesc}
                    </p>
                    <ol className="text-xs text-[#9ca3af] list-decimal list-inside space-y-1 bg-[#0b0c10]/60 rounded-xl p-3.5 border border-white/[0.06]">
                      <li>
                        <a
                          href="https://developer.spotify.com/dashboard"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[#1DB954] hover:underline mr-1 break-all sm:break-normal"
                        >
                          developer.spotify.com/dashboard
                        </a>
                        — {t.spotifyStep1}
                      </li>
                      <li>{t.spotifyStep2}</li>
                      <li>{t.spotifyStep3}</li>
                    </ol>

                    <form
                      onSubmit={handleSaveSpotify}
                      className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                    >
                      <input
                        type="text"
                        value={clientId}
                        onChange={(e) => setClientId(e.target.value)}
                        placeholder="Spotify Client ID"
                        className="h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#1DB954]"
                      />
                      <input
                        type="password"
                        value={clientSecret}
                        onChange={(e) => setClientSecret(e.target.value)}
                        placeholder="Spotify Client Secret"
                        className="h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#1DB954]"
                      />
                      <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
                        <button
                          type="submit"
                          disabled={savingSpotify || !clientId.trim() || !clientSecret.trim()}
                          className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#1DB954] hover:bg-[#1aa34a] disabled:opacity-40 text-[#0b0c10] text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                        >
                          {savingSpotify && <Loader2 className="w-4 h-4 animate-spin" />}
                          <span>{t.verifySaveKeys}</span>
                        </button>
                        {hasSpotifyApi && (
                          <button
                            type="button"
                            onClick={handleClearSpotify}
                            className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-[#d1d5db] cursor-pointer"
                          >
                            {t.clearKeys}
                          </button>
                        )}
                      </div>
                    </form>

                    {spotifyMsg && (
                      <div
                        className={`text-xs flex items-center gap-2 ${
                          spotifyMsg.type === 'ok' ? 'text-[#5fb38e]' : 'text-[#e87c6f]'
                        }`}
                      >
                        {spotifyMsg.type === 'ok' ? (
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                        ) : (
                          <AlertCircle className="w-4 h-4 shrink-0" />
                        )}
                        <span>{spotifyMsg.text}</span>
                      </div>
                    )}
                  </div>
                )}
              </section>

              {/* Spotify Web Playback SDK (OAuth User Login) */}
              <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSpotifyOauthOpen((v) => !v)}
                  aria-expanded={spotifyOauthOpen}
                  className="w-full p-4 sm:p-5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <KeyRound className="w-5 h-5 text-[#1DB954] shrink-0" />
                    <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
                      {t.spotifyOauthTitle}
                    </h2>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {spotifyStatus?.connected ? (
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                          spotifyStatus.isPremium
                            ? 'bg-[#1DB954]/15 text-[#1DB954] border-[#1DB954]/35'
                            : 'bg-[#e09f5a]/15 text-[#e09f5a] border-[#e09f5a]/35'
                        }`}
                      >
                        {spotifyStatus.isPremium
                          ? t.spotifyOauthPremiumBadge
                          : t.spotifyOauthFreeBadge}
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-white/5 text-[#9ca3af] border border-white/10">
                        {lang === 'uk' ? 'Не підключено' : 'Not connected'}
                      </span>
                    )}
                    {spotifyOauthOpen ? (
                      <ChevronUp className="w-4 h-4 text-[#9ca3af]" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#9ca3af]" />
                    )}
                  </div>
                </button>

                {spotifyOauthOpen && (
                  <div className="px-4 sm:px-5 pb-5 pt-1 border-t border-white/[0.06] space-y-4">
                    <p className="text-xs sm:text-sm text-[#9ca3af] leading-relaxed">
                      {t.spotifyOauthDesc}
                    </p>

                    <div className="rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-3 space-y-1">
                      <div className="text-xs text-[#9ca3af]">{t.spotifyOauthRedirectLabel}</div>
                      <code className="block text-xs text-[#e09f5a] break-all select-all">
                        {spotifyStatus?.redirectUri ||
                          `${window.location.origin}/api/player/spotify/callback`}
                      </code>
                    </div>

                    {!spotifyStatus?.configured && !hasSpotifyApi ? (
                      <p className="text-xs text-[#e09f5a]">{t.spotifyOauthNeedKeys}</p>
                    ) : (
                      <div className="flex flex-wrap items-center gap-3">
                        {spotifyStatus?.connected ? (
                          <>
                            <span className="text-xs text-[#d1d5db]">
                              {t.spotifyOauthConnectedBadge}:{' '}
                              <strong>{spotifyStatus.displayName || 'Spotify'}</strong>
                            </span>
                            <button
                              type="button"
                              disabled={disconnectingOauth}
                              onClick={async () => {
                                setDisconnectingOauth(true);
                                try {
                                  await api.disconnectSpotifyOAuth();
                                  await refreshSpotifyStatus();
                                } finally {
                                  setDisconnectingOauth(false);
                                }
                              }}
                              className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#f3efe6] inline-flex items-center gap-2 cursor-pointer"
                            >
                              {disconnectingOauth && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              <span>{t.spotifyOauthDisconnectBtn}</span>
                            </button>
                          </>
                        ) : (
                          <a
                            href="/api/player/spotify/connect"
                            className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#1DB954] hover:bg-[#1aa34a] text-[#0b0c10] text-sm font-bold inline-flex items-center gap-2 transition-colors"
                          >
                            <span>{t.spotifyOauthConnectBtn}</span>
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          )}

          {activeTab === 'security' && <SecuritySettingsSection />}

          {activeTab === 'backup' && (
            <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Download className="w-5 h-5 text-[#5fb38e] shrink-0" />
                <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
                  {t.backupTitle}
                </h2>
              </div>
              <p className="text-xs sm:text-sm text-[#9ca3af]">{t.backupDesc}</p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#5fb38e]/15 hover:bg-[#5fb38e]/25 border border-[#5fb38e]/40 text-sm font-medium text-[#7cc9a7] inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>{t.exportJson}</span>
                </button>

                <label className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-sm font-medium text-[#f3efe6] inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>{t.restoreJson}</span>
                  <input
                    type="file"
                    accept=".json"
                    className="hidden"
                    onChange={(e) => {
                      handleRestoreBackup(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
              {backupMsg && (
                <div
                  className={`text-xs flex items-center gap-2 ${
                    backupMsg.type === 'ok' ? 'text-[#5fb38e]' : 'text-[#e87c6f]'
                  }`}
                >
                  {backupMsg.type === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{backupMsg.text}</span>
                </div>
              )}
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function PrivacySettingsSection() {
  const { refreshMe } = useAuth();
  const { t, lang } = usePreferences();

  const [privacy, setPrivacy] = useState<PrivacySettings>({
    ratingsVisibility: 'everyone',
    notesVisibility: 'nobody',
    connectionsVisibility: 'everyone',
    selectedRatingsFriendIds: [],
    selectedNotesFriendIds: [],
    selectedConnectionsFriendIds: [],
  });
  const [friends, setFriends] = useState<PublicUserCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [fineTuneOpen, setFineTuneOpen] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .getSocialOverview()
      .then((res) => {
        if (!active) return;
        setPrivacy(res.privacy);
        setFriends(res.friends || []);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const persistPrivacy = async (next: PrivacySettings) => {
    setPrivacy(next);
    setSaving(true);
    try {
      const res = await api.updatePrivacy(next);
      setPrivacy(res.privacy);
      await refreshMe();
      setSavedNotice(true);
      window.setTimeout(() => setSavedNotice(false), 2200);
    } finally {
      setSaving(false);
    }
  };

  const applyPreset = (preset: 'open' | 'friends' | 'private') => {
    const next: PrivacySettings =
      preset === 'open'
        ? {
            ...privacy,
            ratingsVisibility: 'everyone',
            notesVisibility: 'nobody',
            connectionsVisibility: 'everyone',
          }
        : preset === 'friends'
          ? {
              ...privacy,
              ratingsVisibility: 'friends',
              notesVisibility: 'nobody',
              connectionsVisibility: 'friends',
            }
          : {
              ...privacy,
              ratingsVisibility: 'nobody',
              notesVisibility: 'nobody',
              connectionsVisibility: 'nobody',
            };
    void persistPrivacy(next);
  };

  const activePreset =
    privacy.ratingsVisibility === 'everyone' &&
    privacy.notesVisibility === 'nobody' &&
    privacy.connectionsVisibility === 'everyone'
      ? 'open'
      : privacy.ratingsVisibility === 'friends' &&
          privacy.notesVisibility === 'nobody' &&
          privacy.connectionsVisibility === 'friends'
        ? 'friends'
        : privacy.ratingsVisibility === 'nobody' &&
            privacy.notesVisibility === 'nobody' &&
            privacy.connectionsVisibility === 'nobody'
          ? 'private'
          : null;

  const modeLabel = (m: VisibilityMode) =>
    m === 'everyone'
      ? t.visEveryone
      : m === 'friends'
        ? t.visFriends
        : m === 'selected'
          ? t.visSelected
          : t.visNobody;

  const visibilityOptions: { key: VisibilityMode; label: string }[] = [
    { key: 'everyone', label: t.visEveryone },
    { key: 'friends', label: t.visFriends },
    { key: 'selected', label: t.visSelected },
    { key: 'nobody', label: t.visNobody },
  ];

  const toggleFriendSelection = (
    scope: 'ratings' | 'notes' | 'connections',
    friendId: number
  ) => {
    const key =
      scope === 'ratings'
        ? 'selectedRatingsFriendIds'
        : scope === 'notes'
          ? 'selectedNotesFriendIds'
          : 'selectedConnectionsFriendIds';
    const exists = privacy[key].includes(friendId);
    const next: PrivacySettings = {
      ...privacy,
      [key]: exists ? privacy[key].filter((id) => id !== friendId) : [...privacy[key], friendId],
    };
    void persistPrivacy(next);
  };

  return (
    <section
      id="privacy"
      className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4 scroll-mt-24"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Lock className="w-5 h-5 text-[#5fb38e] shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
            {t.privacyTitle}
          </h2>
        </div>
        {(saving || savedNotice) && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#5fb38e]/15 border border-[#5fb38e]/30 text-[11px] font-medium text-[#7cc9a7]">
            {saving ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
            <span>{t.privacyAutoSaved}</span>
          </span>
        )}
      </div>

      {loading ? (
        <div className="h-24 rounded-xl bg-[#0b0c10]/60 animate-pulse" />
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {(
              [
                {
                  key: 'open' as const,
                  title: t.privacyPresetOpen,
                  desc: t.privacyPresetOpenDesc,
                  Icon: Globe,
                  accent: 'text-[#5fb38e]',
                },
                {
                  key: 'friends' as const,
                  title: t.privacyPresetFriends,
                  desc: t.privacyPresetFriendsDesc,
                  Icon: Users,
                  accent: 'text-[#e09f5a]',
                },
                {
                  key: 'private' as const,
                  title: t.privacyPresetPrivate,
                  desc: t.privacyPresetPrivateDesc,
                  Icon: Lock,
                  accent: 'text-[#e87c6f]',
                },
              ] as const
            ).map((p) => {
              const Icon = p.Icon;
              const isActive = activePreset === p.key;
              return (
                <button
                  key={p.key}
                  type="button"
                  onClick={() => applyPreset(p.key)}
                  className={`text-left rounded-xl p-3.5 border transition-all space-y-1.5 cursor-pointer ${
                    isActive
                      ? 'bg-[#e09f5a]/10 border-[#e09f5a]/55 ring-1 ring-[#e09f5a]/25'
                      : 'bg-[#0b0c10]/70 border-white/[0.07] hover:border-white/20'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className={`w-4 h-4 ${p.accent} shrink-0`} />
                      <span className="text-xs sm:text-sm font-semibold text-[#f3efe6] truncate">
                        {p.title}
                      </span>
                    </div>
                    {isActive && <Check className="w-3.5 h-3.5 text-[#e09f5a] shrink-0" />}
                  </div>
                  <p className="text-[11px] text-[#9ca3af] leading-snug">{p.desc}</p>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl bg-[#0b0c10]/55 border border-white/[0.06] px-3.5 py-2.5 text-xs text-[#9ca3af] flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium text-[#d1d5db]">
              {lang === 'uk' ? 'Зараз бачать інші:' : 'Visible to others:'}
            </span>
            <span>
              {t.songsRatedTab}: <strong className="text-[#f3efe6]">{modeLabel(privacy.ratingsVisibility)}</strong>
            </span>
            <span>·</span>
            <span>
              {lang === 'uk' ? 'Нотатки' : 'Notes'}:{' '}
              <strong className="text-[#f3efe6]">{modeLabel(privacy.notesVisibility)}</strong>
            </span>
            <span>·</span>
            <span>
              {t.tabFriends}:{' '}
              <strong className="text-[#f3efe6]">{modeLabel(privacy.connectionsVisibility)}</strong>
            </span>
          </div>

          <button
            type="button"
            onClick={() => setFineTuneOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#e09f5a] hover:underline cursor-pointer"
          >
            {fineTuneOpen ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            <span>{t.privacyFineTune}</span>
          </button>

          {fineTuneOpen && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-1">
              {(
                [
                  {
                    scope: 'ratings' as const,
                    title: t.whoCanSeeRatings,
                    icon: <Eye className="w-4 h-4 text-[#e09f5a] shrink-0" />,
                    mode: privacy.ratingsVisibility,
                    selectedIds: privacy.selectedRatingsFriendIds,
                    activeClass: 'bg-[#e09f5a]/20 text-[#e09f5a] border-[#e09f5a]/50',
                    onSelect: (mode: VisibilityMode) =>
                      void persistPrivacy({ ...privacy, ratingsVisibility: mode }),
                  },
                  {
                    scope: 'notes' as const,
                    title: t.whoCanSeeNotes,
                    icon: <MessageSquare className="w-4 h-4 text-[#d95d4e] shrink-0" />,
                    mode: privacy.notesVisibility,
                    selectedIds: privacy.selectedNotesFriendIds,
                    activeClass: 'bg-[#d95d4e]/20 text-[#e87c6f] border-[#d95d4e]/50',
                    onSelect: (mode: VisibilityMode) =>
                      void persistPrivacy({ ...privacy, notesVisibility: mode }),
                  },
                  {
                    scope: 'connections' as const,
                    title: t.whoCanSeeConnections,
                    icon: <Users className="w-4 h-4 text-[#7fa8d9] shrink-0" />,
                    mode: privacy.connectionsVisibility,
                    selectedIds: privacy.selectedConnectionsFriendIds,
                    activeClass: 'bg-[#7fa8d9]/20 text-[#9ec0e8] border-[#7fa8d9]/50',
                    onSelect: (mode: VisibilityMode) =>
                      void persistPrivacy({ ...privacy, connectionsVisibility: mode }),
                  },
                ] as const
              ).map((card) => (
                <div
                  key={card.scope}
                  className="rounded-xl bg-[#0b0c10]/70 border border-white/[0.07] p-3.5 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-semibold text-[#f3efe6]">
                    {card.icon}
                    <span>{card.title}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {visibilityOptions.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => card.onSelect(opt.key)}
                        className={`px-2.5 py-1.5 rounded-lg text-xs font-medium border text-left transition-colors cursor-pointer ${
                          card.mode === opt.key
                            ? card.activeClass
                            : 'bg-white/[0.03] text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {card.mode === 'selected' && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-2">
                      <div className="text-[11px] text-[#9ca3af]">{t.selectFriendsLabel}</div>
                      {friends.length === 0 ? (
                        <p className="text-xs text-[#6b7280]">{t.noMutualFriendsForSelect}</p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto">
                          {friends.map((fr) => {
                            const checked = card.selectedIds.includes(fr.id);
                            return (
                              <button
                                key={fr.id}
                                type="button"
                                onClick={() => toggleFriendSelection(card.scope, fr.id)}
                                className={`px-2.5 py-1 rounded-full text-xs border inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                                  checked
                                    ? 'bg-[#5fb38e]/20 text-[#5fb38e] border-[#5fb38e]/45'
                                    : 'bg-white/[0.03] text-[#9ca3af] border-white/10 hover:text-[#f3efe6]'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                                <span>{fr.displayName}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function TelegramIntegrationCard({
  isOpen,
  onToggle,
}: {
  isOpen: boolean;
  onToggle: () => void;
}) {
  const { user, refreshMe } = useAuth();
  const { t, lang } = usePreferences();

  const [tgBotUsername, setTgBotUsername] = useState<string | null>(null);
  const [tgDeepLink, setTgDeepLink] = useState<string | null>(null);
  const [tgBusy, setTgBusy] = useState(false);
  const [tgSettingsBusy, setTgSettingsBusy] = useState(false);
  const [tgSavedAt, setTgSavedAt] = useState(false);
  const [tgErr, setTgErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .getAuthProviders()
      .then((res) => setTgBotUsername(res.telegramBotUsername))
      .catch(() => {});
  }, []);

  const handleStartTelegramLink = async () => {
    setTgBusy(true);
    setTgErr(null);
    try {
      const res = await api.startTelegramLink(lang);
      setTgDeepLink(res.deepLink);
      window.open(res.deepLink, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setTgErr(err instanceof Error ? err.message : t.errorText);
    } finally {
      setTgBusy(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    setTgBusy(true);
    setTgErr(null);
    try {
      await api.unlinkTelegram();
      setTgDeepLink(null);
      await refreshMe();
    } catch (err) {
      setTgErr(err instanceof Error ? err.message : t.errorText);
    } finally {
      setTgBusy(false);
    }
  };

  const tgLang: 'uk' | 'en' = user?.telegramLang === 'en' ? 'en' : 'uk';
  const tgNotifsEnabled = user?.telegramNotificationsEnabled !== false;
  const tgPrefs: TelegramNotifPrefs = {
    dm: user?.telegramNotifPrefs?.dm ?? true,
    social: user?.telegramNotifPrefs?.social ?? true,
    comments: user?.telegramNotifPrefs?.comments ?? true,
    badges: user?.telegramNotifPrefs?.badges ?? true,
    weeklyDigest: user?.telegramNotifPrefs?.weeklyDigest ?? true,
  };

  const handleUpdateTelegramSettings = async (patch: {
    telegramLang?: 'uk' | 'en';
    telegramNotificationsEnabled?: boolean;
    telegramNotifPrefs?: Partial<TelegramNotifPrefs>;
  }) => {
    setTgSettingsBusy(true);
    setTgErr(null);
    try {
      await api.updateTelegramSettings(patch);
      await refreshMe();
      setTgSavedAt(true);
      window.setTimeout(() => setTgSavedAt(false), 1800);
    } catch (err) {
      setTgErr(err instanceof Error ? err.message : t.errorText);
    } finally {
      setTgSettingsBusy(false);
    }
  };

  return (
    <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] overflow-hidden">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="w-full p-4 sm:p-5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.02] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Send className="w-4 h-4 text-[#38bdf8] shrink-0" />
          <h2 className="font-display text-sm sm:text-base font-bold text-[#f3efe6] truncate">
            {t.tgLinkTitle}
          </h2>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {user?.telegramLinked ? (
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#5fb38e]/15 border border-[#5fb38e]/30 text-[11px] font-medium text-[#7cc9a7]">
              <CheckCircle2 className="w-3 h-3" />
              <span>{t.tgLinkedStatus}</span>
            </span>
          ) : (
            <span className="px-2.5 py-0.5 rounded-full text-[11px] bg-white/5 text-[#9ca3af] border border-white/10">
              {t.tgNotLinkedStatus}
            </span>
          )}
          {isOpen ? (
            <ChevronUp className="w-4 h-4 text-[#9ca3af]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#9ca3af]" />
          )}
        </div>
      </button>

      {isOpen && (
        <div className="px-4 sm:px-5 pb-5 pt-3 border-t border-white/[0.06] space-y-4">
          {user?.telegramLinked ? (
            <div className="space-y-4">
              {/* Bot Language Selector */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-[#d1d5db]">
                  <Globe className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                  <span>
                    {lang === 'uk' ? 'Мова бота в Telegram' : 'Telegram Bot Language'}
                  </span>
                </div>
                <div className="inline-flex rounded-xl bg-[#0b0c10] border border-white/10 p-0.5">
                  {(['uk', 'en'] as const).map((code) => (
                    <button
                      key={code}
                      type="button"
                      disabled={tgSettingsBusy}
                      onClick={() => void handleUpdateTelegramSettings({ telegramLang: code })}
                      className={`px-3 py-1 rounded-lg text-[11px] font-semibold transition-colors cursor-pointer ${
                        tgLang === code
                          ? 'bg-[#38bdf8]/20 text-[#7dd3fc] border border-[#38bdf8]/35'
                          : 'text-[#9ca3af] hover:text-[#f3efe6] border border-transparent'
                      }`}
                    >
                      {code === 'uk' ? 'UA' : 'EN'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Master Push Notifications Toggle */}
              <div className="flex items-center justify-between gap-3 rounded-xl bg-[#0b0c10]/70 border border-white/[0.06] px-3 py-2.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Bell className="w-4 h-4 text-[#e09f5a] shrink-0" />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-[#f3efe6]">
                      {lang === 'uk' ? 'Сповіщення в Telegram' : 'Telegram Notifications'}
                    </div>
                    <div className="text-[11px] text-[#9ca3af]">
                      {lang === 'uk'
                        ? 'Отримувати сповіщення та дайджест у чат бота'
                        : 'Receive alerts and weekly digest in bot chat'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={tgNotifsEnabled}
                  disabled={tgSettingsBusy}
                  onClick={() =>
                    void handleUpdateTelegramSettings({
                      telegramNotificationsEnabled: !tgNotifsEnabled,
                    })
                  }
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                    tgNotifsEnabled
                      ? 'bg-[#5fb38e]/30 border-[#5fb38e]/60'
                      : 'bg-white/10 border-white/15'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 rounded-full transition-transform ${
                      tgNotifsEnabled
                        ? 'translate-x-4 bg-[#7cc9a7]'
                        : 'translate-x-0.5 bg-[#9ca3af]'
                    }`}
                  />
                </button>
              </div>

              {/* Category Sub-Toggles */}
              <div
                className={`grid grid-cols-1 sm:grid-cols-2 gap-2 transition-opacity ${
                  tgNotifsEnabled ? 'opacity-100' : 'opacity-45 pointer-events-none'
                }`}
              >
                {(
                  [
                    {
                      key: 'dm',
                      icon: MessageSquare,
                      labelUk: 'Особисті повідомлення',
                      labelEn: 'Direct messages',
                    },
                    {
                      key: 'social',
                      icon: Users,
                      labelUk: 'Підписники та друзі',
                      labelEn: 'Followers & friends',
                    },
                    {
                      key: 'comments',
                      icon: Bell,
                      labelUk: 'Коментарі та реакції',
                      labelEn: 'Comments & reactions',
                    },
                    {
                      key: 'badges',
                      icon: Award,
                      labelUk: 'Секретні бейджі',
                      labelEn: 'Secret badges',
                    },
                    {
                      key: 'weeklyDigest',
                      icon: Calendar,
                      labelUk: 'Тижневий дайджест',
                      labelEn: 'Weekly digest',
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const enabled = tgPrefs[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      disabled={tgSettingsBusy || !tgNotifsEnabled}
                      onClick={() =>
                        void handleUpdateTelegramSettings({
                          telegramNotifPrefs: { [item.key]: !enabled },
                        })
                      }
                      className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-xs transition-colors cursor-pointer ${
                        enabled
                          ? 'bg-[#e09f5a]/10 border-[#e09f5a]/30 text-[#f3efe6]'
                          : 'bg-[#0b0c10]/60 border-white/[0.06] text-[#9ca3af]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 truncate">
                        <Icon className="w-3.5 h-3.5 shrink-0 text-[#e09f5a]" />
                        <span className="truncate">
                          {lang === 'uk' ? item.labelUk : item.labelEn}
                        </span>
                      </span>
                      <span
                        className={`w-4 h-4 rounded flex items-center justify-center border shrink-0 ${
                          enabled
                            ? 'bg-[#e09f5a] border-[#e09f5a] text-[#0b0c10]'
                            : 'border-white/20 bg-transparent'
                        }`}
                      >
                        {enabled && <Check className="w-3 h-3 stroke-[3]" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={() => void handleUnlinkTelegram()}
                  className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-[#d95d4e]/20 border border-white/10 text-xs font-medium text-[#f3efe6] hover:text-[#e87c6f] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {tgBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Unlink className="w-3.5 h-3.5" />
                  )}
                  <span>{t.tgUnlinkBtn}</span>
                </button>
                {tgSavedAt && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#7cc9a7]">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t.privacyAutoSaved}</span>
                  </span>
                )}
              </div>
            </div>
          ) : !tgBotUsername ? (
            <p className="text-xs text-[#9ca3af]">{t.tgBotNotConfigured}</p>
          ) : (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={() => void handleStartTelegramLink()}
                  className="h-9 px-4 rounded-xl bg-[#38bdf8]/15 hover:bg-[#38bdf8]/25 border border-[#38bdf8]/35 text-xs font-semibold text-[#7dd3fc] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {tgBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>{t.tgLinkBtn}</span>
                </button>
                {tgDeepLink && (
                  <button
                    type="button"
                    onClick={() => void refreshMe()}
                    className="h-9 px-3.5 rounded-xl bg-white/[0.06] hover:bg-white/15 text-xs font-medium text-[#f3efe6] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>{t.tgRefreshStatusBtn}</span>
                  </button>
                )}
              </div>
              {tgDeepLink && (
                <p className="text-[11px] text-[#9ca3af]">
                  {t.tgOpenBotHint}{' '}
                  <a
                    href={tgDeepLink}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#7dd3fc] underline break-all"
                  >
                    {tgDeepLink}
                  </a>
                </p>
              )}
            </div>
          )}
          {tgErr && <p className="text-xs text-[#e87c6f]">{tgErr}</p>}
        </div>
      )}
    </section>
  );
}

function SecuritySettingsSection() {
  const { user, logout, refreshMe } = useAuth();
  const { lang } = usePreferences();

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [blockedUsers, setBlockedUsers] = useState<BlockedUserItem[]>([]);
  const [delPw, setDelPw] = useState('');
  const [delErr, setDelErr] = useState<string | null>(null);
  const [delBusy, setDelBusy] = useState(false);

  useEffect(() => {
    api
      .getBlockedUsers()
      .then((res) => setBlockedUsers(res.blocks))
      .catch(() => {});
  }, []);

  return (
    <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-5">
      <div className="flex items-center gap-2">
        <Shield className="w-5 h-5 text-[#e09f5a] shrink-0" />
        <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
          {lang === 'uk' ? 'Безпека акаунта та модерація' : 'Account Security & Moderation'}
        </h2>
      </div>

      {/* Change / Set Password */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setPwBusy(true);
          setPwMsg(null);
          try {
            await api.changePassword(curPw, newPw);
            setCurPw('');
            setNewPw('');
            await refreshMe();
            setPwMsg({
              ok: true,
              text: lang === 'uk' ? 'Пароль змінено.' : 'Password changed.',
            });
          } catch (err) {
            setPwMsg({ ok: false, text: err instanceof Error ? err.message : 'Error' });
          } finally {
            setPwBusy(false);
          }
        }}
        className="space-y-3 rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-4"
      >
        <div className="text-xs font-semibold text-[#f3efe6]">
          {user?.hasPassword === false
            ? lang === 'uk'
              ? 'Встановити локальний пароль'
              : 'Set Local Password'
            : lang === 'uk'
              ? 'Змінити пароль'
              : 'Change Password'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {user?.hasPassword !== false && (
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder={lang === 'uk' ? 'Поточний пароль' : 'Current password'}
              className="h-9 px-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6]"
            />
          )}
          <input
            type="password"
            required
            minLength={8}
            value={newPw}
            onChange={(e) => setNewPw(e.target.value)}
            placeholder={lang === 'uk' ? 'Новий пароль (8+ симв.)' : 'New password (8+ chars)'}
            className="h-9 px-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6]"
          />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={pwBusy}
            className="h-9 px-4 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
          >
            {pwBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{lang === 'uk' ? 'Оновити пароль' : 'Update password'}</span>
          </button>
          {pwMsg && (
            <span className={`text-xs ${pwMsg.ok ? 'text-[#5fb38e]' : 'text-[#e87c6f]'}`}>
              {pwMsg.text}
            </span>
          )}
        </div>
      </form>

      {/* Blocked Users */}
      <div className="space-y-2.5 rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-4">
        <div className="text-xs font-semibold text-[#f3efe6]">
          {lang === 'uk'
            ? `Заблоковані користувачі (${blockedUsers.length})`
            : `Blocked Users (${blockedUsers.length})`}
        </div>
        {blockedUsers.length === 0 ? (
          <p className="text-xs text-[#9ca3af]">
            {lang === 'uk'
              ? 'Список заблокованих користувачів порожній.'
              : 'Your blocked users list is empty.'}
          </p>
        ) : (
          <div className="space-y-2">
            {blockedUsers.map((b) => (
              <div key={b.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[#d1d5db]">
                  {b.displayName} <span className="text-[#6b7280] font-mono-num">@{b.slug}</span>
                </span>
                <button
                  type="button"
                  onClick={async () => {
                    await api.unblockUser(b.slug || b.id);
                    setBlockedUsers((prev) => prev.filter((x) => x.id !== b.id));
                  }}
                  className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/15 text-[#e09f5a] cursor-pointer"
                >
                  {lang === 'uk' ? 'Розблокувати' : 'Unblock'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Delete Account */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setDelBusy(true);
          setDelErr(null);
          try {
            await api.deleteAccount(delPw);
            await logout().catch(() => {});
            window.location.href = '/';
          } catch (err) {
            setDelErr(err instanceof Error ? err.message : 'Error');
          } finally {
            setDelBusy(false);
          }
        }}
        className="space-y-3 rounded-xl bg-[#d95d4e]/10 border border-[#d95d4e]/30 p-4"
      >
        <div className="text-xs font-semibold text-[#e87c6f] flex items-center gap-1.5">
          <Trash2 className="w-3.5 h-3.5" />
          <span>{lang === 'uk' ? 'Видалити акаунт назавжди' : 'Delete Account Permanently'}</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="password"
            required
            value={delPw}
            onChange={(e) => setDelPw(e.target.value)}
            placeholder={
              lang === 'uk' ? 'Введіть пароль для підтвердження' : 'Enter password to confirm'
            }
            className="flex-1 h-9 px-3 rounded-xl bg-[#0b0c10] border border-[#d95d4e]/35 text-xs text-[#f3efe6]"
          />
          <button
            type="submit"
            disabled={delBusy}
            className="h-9 px-4 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] text-white text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-2"
          >
            {delBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{lang === 'uk' ? 'Видалити акаунт' : 'Delete account'}</span>
          </button>
        </div>
        {delErr && <p className="text-xs text-[#e87c6f]">{delErr}</p>}
      </form>
    </section>
  );
}
