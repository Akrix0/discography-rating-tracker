import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Download,
  Upload,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  FileSpreadsheet,
  Loader2,
  Shield,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { api } from '../api';
import { RecoveryCodesModal } from '../components/RecoveryCodesModal';
import { useArtist } from '../context/ArtistContext';
import { useAuth } from '../context/AuthContext';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';
import type { BlockedUserItem } from '../types';

const SAMPLE_CSV = `release_title,release_category,release_type,release_date,release_spotify_url,song_title,version_tag,duration_ms,song_spotify_url
Demo Single,Singles,single,2026-01-01,,New Bonus Song,,195000,`;

const SAMPLE_JSON = JSON.stringify(
  {
    releases: [
      {
        title: 'Custom Rare EP',
        category: 'Other',
        release_type: 'ep',
        release_date: '2026-01-01',
        tracks: [
          {
            title: 'Unreleased Track Example',
            duration_ms: 210000,
          },
        ],
      },
    ],
  },
  null,
  2
);

export function SettingsDataPage() {
  const { artists, selectedArtistId, refreshArtists } = useArtist();
  const { user, refreshMe } = useAuth();
  const { spotifyStatus, refreshSpotifyStatus } = usePlayer();
  const { t, lang } = usePreferences();
  const [disconnectingOauth, setDisconnectingOauth] = useState(false);
  const [targetArtistId, setTargetArtistId] = useState<number>(
    selectedArtistId || artists[0]?.id || 1
  );

  // Account & Security state
  const [displayName, setDisplayName] = useState(user?.displayName || '');
  const [accountEmail, setAccountEmail] = useState(user?.email || '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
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

  // Import & Backup state
  const [format, setFormat] = useState<'json' | 'csv'>('json');
  const [rawInput, setRawInput] = useState('');
  const [importResult, setImportResult] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  useEffect(() => {
    if (selectedArtistId) setTargetArtistId(selectedArtistId);
    else if (artists[0]?.id) setTargetArtistId(artists[0].id);
  }, [selectedArtistId, artists]);

  useEffect(() => {
    api
      .getSettings()
      .then((s) => {
        setHasSpotifyApi(s.hasSpotifyApi);
        setMaskedCid(s.spotifyClientIdMasked);
      })
      .catch(() => {});
  }, []);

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
          ? 'Ключі Spotify Web API перевірено та збережено! Тепер усі нові виконавці та синхронізація матимуть 100% покриття Spotify.'
          : 'Ключі Spotify Web API очищено. Працює автономний режим без ключів.',
      });
    } catch (err) {
      setSpotifyMsg({
        type: 'err',
        text: err instanceof Error ? err.message : 'Помилка перевірки ключів',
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
      setSpotifyMsg({ type: 'ok', text: 'Ключі Spotify Web API видалено.' });
    } finally {
      setSavingSpotify(false);
    }
  };

  const handleImportCatalog = async () => {
    setImportResult(null);
    setImportError(null);
    try {
      const res = await api.importCatalog(targetArtistId, format, rawInput);
      setImportResult(
        `Успішно імпортовано! Додано релізів: ${res.addedReleases}, нових пісень: ${res.addedSongs}, зв’язків: ${res.linkedTracks}.`
      );
      setRawInput('');
      await refreshArtists();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Помилка імпорту');
    }
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    setFormat(file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json');
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setRawInput(reader.result);
    };
    reader.readAsText(file);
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
    setBackupMsg(
      lang === 'uk'
        ? 'Резервну копію оцінок і нотаток усіх виконавців збережено у файл.'
        : 'Ratings and notes backup downloaded as JSON.'
    );
  };

  const handleRestoreBackup = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const res = await api.importUserData(parsed);
        setBackupMsg(
          lang === 'uk'
            ? `Відновлено оцінок: ${res.restoredRatings}, нотаток: ${res.restoredNotes}.`
            : `Restored ratings: ${res.restoredRatings}, notes: ${res.restoredNotes}.`
        );
        await refreshArtists();
      } catch (err) {
        setBackupMsg(
          err instanceof Error
            ? err.message
            : lang === 'uk'
              ? 'Не вдалося прочитати файл'
              : 'Failed to read backup file'
        );
      }
    };
    reader.readAsText(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMsg(null);
    const emailChanged =
      accountEmail.trim().toLowerCase() !== (user?.email || '').trim().toLowerCase();
    try {
      await api.updateProfile({
        displayName,
        email: accountEmail,
        ...(newPassword || emailChanged ? { currentPassword } : {}),
        ...(newPassword ? { newPassword } : {}),
      });
      await refreshMe();
      setCurrentPassword('');
      setNewPassword('');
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

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-xl sm:text-2xl lg:text-3xl font-bold text-[#f3efe6] break-words">
          {t.settingsTitle}
        </h1>
        <p className="text-xs sm:text-sm text-[#9ca3af] mt-1">{t.settingsSub}</p>
      </div>

      {/* Account & Security */}
      <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="w-5 h-5 text-[#e09f5a] shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">{t.accountSectionTitle}</h2>
          </div>
          <Link
            to="/profile"
            className="text-xs font-semibold text-[#e09f5a] hover:underline"
          >
            {t.manageProfileFromSettings}
          </Link>
        </div>

        <form onSubmit={handleSaveProfile} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs text-[#9ca3af] mb-1">{t.displayNameField}</label>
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

          <div>
            <label className="block text-xs text-[#9ca3af] mb-1">{t.currentPassField}</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
            />
          </div>

          <div>
            <label className="block text-xs text-[#9ca3af] mb-1">{t.newPassField}</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t.newPassPlaceholder}
              className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/10 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
            />
          </div>

          <div className="sm:col-span-2 flex items-center gap-3">
            <button
              type="submit"
              disabled={savingProfile}
              className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] disabled:opacity-50 text-[#0b0c10] text-sm font-bold inline-flex items-center gap-2 transition-colors"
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

      {/* Optional Spotify Web API Keys */}
      <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#1DB954] shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
              {t.spotifySectionTitle}
            </h2>
          </div>
          <span
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
              hasSpotifyApi
                ? 'bg-[#5fb38e]/15 text-[#7cc9a7] border-[#5fb38e]/35'
                : 'bg-white/5 text-[#9ca3af] border-white/10'
            }`}
          >
            {hasSpotifyApi ? t.spotifyConnected(maskedCid || '') : t.spotifyOfflineMode}
          </span>
        </div>

        <p className="text-sm text-[#9ca3af] leading-relaxed">{t.spotifyApiDesc}</p>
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

        <form onSubmit={handleSaveSpotify} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
              className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#1DB954] hover:bg-[#1aa34a] disabled:opacity-40 text-[#0b0c10] text-sm font-bold inline-flex items-center gap-2 transition-colors"
            >
              {savingSpotify && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{t.verifySaveKeys}</span>
            </button>
            {hasSpotifyApi && (
              <button
                type="button"
                onClick={handleClearSpotify}
                className="px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-[#d1d5db]"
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
      </section>

      {/* Spotify Web Playback SDK (OAuth User Login) */}
      <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-5 h-5 text-[#1DB954] shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">
              {t.spotifyOauthTitle}
            </h2>
          </div>

          {spotifyStatus?.connected && (
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-semibold border ${
                spotifyStatus.isPremium
                  ? 'bg-[#1DB954]/15 text-[#1DB954] border-[#1DB954]/35'
                  : 'bg-[#e09f5a]/15 text-[#e09f5a] border-[#e09f5a]/35'
              }`}
            >
              {spotifyStatus.isPremium ? t.spotifyOauthPremiumBadge : t.spotifyOauthFreeBadge}
            </span>
          )}
        </div>

        <p className="text-sm text-[#9ca3af] leading-relaxed">{t.spotifyOauthDesc}</p>

        <div className="rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-3 space-y-1">
          <div className="text-xs text-[#9ca3af]">{t.spotifyOauthRedirectLabel}</div>
          <code className="block text-xs text-[#e09f5a] break-all select-all">
            {spotifyStatus?.redirectUri || `${window.location.origin}/api/player/spotify/callback`}
          </code>
        </div>

        {!spotifyStatus?.configured && !hasSpotifyApi ? (
          <p className="text-xs text-[#e09f5a]">{t.spotifyOauthNeedKeys}</p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {spotifyStatus?.connected ? (
              <>
                <span className="text-xs text-[#d1d5db]">
                  {t.spotifyOauthConnectedBadge}: <strong>{spotifyStatus.displayName || 'Spotify'}</strong>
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
                  className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#f3efe6] inline-flex items-center gap-2"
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
      </section>

      {/* Multi-Artist Backup */}
      <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Download className="w-5 h-5 text-[#5fb38e] shrink-0" />
          <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">{t.backupTitle}</h2>
        </div>
        <p className="text-sm text-[#9ca3af]">{t.backupDesc}</p>
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={handleExportBackup}
            className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-[#5fb38e]/15 hover:bg-[#5fb38e]/25 border border-[#5fb38e]/40 text-sm font-medium text-[#7cc9a7] inline-flex items-center gap-2"
          >
            <Download className="w-4 h-4" />
            {t.exportJson}
          </button>

          <label className="w-full sm:w-auto justify-center px-4 py-2 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-sm font-medium text-[#f3efe6] inline-flex items-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>{t.restoreJson}</span>
            <input
              type="file"
              accept=".json"
              className="hidden"
              onChange={(e) => handleRestoreBackup(e.target.files?.[0])}
            />
          </label>
        </div>
        {backupMsg && <p className="text-xs text-[#5fb38e]">{backupMsg}</p>}
      </section>

      {/* Manual JSON/CSV Import into selected artist */}
      <section className="rounded-2xl bg-[#13151c] border border-white/[0.08] p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-5 h-5 text-[#e09f5a] shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold text-[#f3efe6]">{t.manualImportTitle}</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <select
              aria-label={t.artistLabel}
              value={targetArtistId}
              onChange={(e) => setTargetArtistId(Number(e.target.value))}
              className="h-8 px-2.5 rounded-lg bg-[#0b0c10] border border-white/10 text-xs text-[#f3efe6] max-w-[165px] sm:max-w-[240px] truncate"
            >
              {artists.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl bg-[#0b0c10] p-1 border border-white/[0.08]">
              {(['json', 'csv'] as const).map((fmt) => (
                <button
                  key={fmt}
                  type="button"
                  onClick={() => setFormat(fmt)}
                  className={`px-3 py-1 rounded-lg text-xs font-semibold uppercase ${
                    format === fmt ? 'bg-[#d95d4e] text-white' : 'text-[#9ca3af]'
                  }`}
                >
                  {fmt}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="px-3 py-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-[#f3efe6] cursor-pointer inline-flex items-center gap-1.5">
            <Upload className="w-3.5 h-3.5" />
            <span>{t.uploadFile}</span>
            <input
              type="file"
              accept=".json,.csv"
              className="hidden"
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
          </label>
          <button
            type="button"
            onClick={() => setRawInput(format === 'csv' ? SAMPLE_CSV : SAMPLE_JSON)}
            className="text-[#e09f5a] hover:underline"
          >
            {t.insertSample(format.toUpperCase())}
          </button>
        </div>

        <textarea
          rows={7}
          value={rawInput}
          onChange={(e) => setRawInput(e.target.value)}
          placeholder={
            format === 'csv'
              ? 'release_title,release_category,release_type,release_date,release_spotify_url,song_title,version_tag,duration_ms,song_spotify_url'
              : '{ "releases": [ ... ] }'
          }
          className="w-full rounded-xl bg-[#0b0c10] border border-white/10 p-3 font-mono-num text-xs text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
        />

        <button
          type="button"
          onClick={handleImportCatalog}
          disabled={!rawInput.trim()}
          className="w-full sm:w-auto justify-center px-5 py-2.5 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] disabled:opacity-40 text-sm font-semibold text-white transition-colors"
        >
          {t.importToArtistBtn}
        </button>

        {importResult && (
          <div className="flex items-center gap-2 text-sm text-[#5fb38e]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{importResult}</span>
          </div>
        )}
        {importError && (
          <div className="flex items-center gap-2 text-sm text-[#e87c6f]">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{importError}</span>
          </div>
        )}
      </section>

      <AccountSecuritySection />
    </div>
  );
}

function AccountSecuritySection() {
  const { logout } = useAuth();
  const { lang } = usePreferences();

  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pwBusy, setPwBusy] = useState(false);

  const [regenPw, setRegenPw] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);
  const [regenErr, setRegenErr] = useState<string | null>(null);
  const [newCodes, setNewCodes] = useState<string[] | null>(null);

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

      {/* Change Password */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setPwBusy(true);
          setPwMsg(null);
          try {
            await api.changePassword(curPw, newPw);
            setCurPw('');
            setNewPw('');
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
          {lang === 'uk' ? 'Змінити пароль' : 'Change Password'}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <input
            type="password"
            required
            value={curPw}
            onChange={(e) => setCurPw(e.target.value)}
            placeholder={lang === 'uk' ? 'Поточний пароль' : 'Current password'}
            className="h-9 px-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6]"
          />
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
            className="h-9 px-4 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] text-xs font-semibold cursor-pointer"
          >
            {lang === 'uk' ? 'Оновити пароль' : 'Update password'}
          </button>
          {pwMsg && (
            <span className={`text-xs ${pwMsg.ok ? 'text-[#5fb38e]' : 'text-[#e87c6f]'}`}>
              {pwMsg.text}
            </span>
          )}
        </div>
      </form>

      {/* Regenerate Recovery Codes */}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setRegenBusy(true);
          setRegenErr(null);
          try {
            const res = await api.regenerateRecoveryCodes(regenPw);
            setNewCodes(res.recoveryCodes);
            setRegenPw('');
          } catch (err) {
            setRegenErr(err instanceof Error ? err.message : 'Error');
          } finally {
            setRegenBusy(false);
          }
        }}
        className="space-y-3 rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-4"
      >
        <div className="text-xs font-semibold text-[#f3efe6]">
          {lang === 'uk' ? 'Перегенерувати 8 кодів відновлення' : 'Regenerate 8 Recovery Codes'}
        </div>
        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="password"
            required
            value={regenPw}
            onChange={(e) => setRegenPw(e.target.value)}
            placeholder={lang === 'uk' ? 'Підтвердьте поточний пароль' : 'Confirm current password'}
            className="flex-1 h-9 px-3 rounded-xl bg-[#13151c] border border-white/10 text-xs text-[#f3efe6]"
          />
          <button
            type="submit"
            disabled={regenBusy}
            className="h-9 px-4 rounded-xl bg-white/[0.08] hover:bg-white/15 text-xs font-semibold text-[#f3efe6] cursor-pointer"
          >
            {lang === 'uk' ? 'Згенерувати нові коди' : 'Generate new codes'}
          </button>
        </div>
        {regenErr && <p className="text-xs text-[#e87c6f]">{regenErr}</p>}
      </form>

      {/* Blocked Users */}
      {blockedUsers.length > 0 && (
        <div className="space-y-2.5 rounded-xl bg-[#0b0c10]/60 border border-white/[0.06] p-4">
          <div className="text-xs font-semibold text-[#f3efe6]">
            {lang === 'uk' ? `Заблоковані користувачі (${blockedUsers.length})` : `Blocked Users (${blockedUsers.length})`}
          </div>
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
        </div>
      )}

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
            placeholder={lang === 'uk' ? 'Введіть пароль для підтвердження' : 'Enter password to confirm'}
            className="flex-1 h-9 px-3 rounded-xl bg-[#0b0c10] border border-[#d95d4e]/35 text-xs text-[#f3efe6]"
          />
          <button
            type="submit"
            disabled={delBusy}
            className="h-9 px-4 rounded-xl bg-[#d95d4e] hover:bg-[#c84d3e] text-white text-xs font-semibold cursor-pointer"
          >
            {lang === 'uk' ? 'Видалити акаунт' : 'Delete account'}
          </button>
        </div>
        {delErr && <p className="text-xs text-[#e87c6f]">{delErr}</p>}
      </form>

      {newCodes && <RecoveryCodesModal codes={newCodes} onClose={() => setNewCodes(null)} />}
    </section>
  );
}
