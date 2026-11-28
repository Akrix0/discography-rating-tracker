import { useEffect, useState } from 'react';
import { Disc3, Link2, Loader2, Pause, Play, Volume2, X, Youtube } from 'lucide-react';
import { usePlayer } from '../context/PlayerContext';
import { usePreferences } from '../context/PreferencesContext';

function formatSeconds(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function GlobalMiniPlayer() {
  const { t } = usePreferences();
  const {
    currentTrack,
    activeSource,
    isPlaying,
    currentTime,
    duration,
    volume,
    loadingTrackId,
    playbackError,
    manualEditSong,
    openManualYoutubeEditor,
    closeManualYoutubeEditor,
    getEffectiveYoutubeId,
    togglePlayPause,
    seekTo,
    setVolume,
    saveManualYoutubeId,
    stopPlayer,
    clearPlaybackError,
  } = usePlayer();

  const [manualInput, setManualInput] = useState('');
  const [manualSaving, setManualSaving] = useState(false);
  const [manualErr, setManualErr] = useState<string | null>(null);

  useEffect(() => {
    if (manualEditSong) {
      const curId = getEffectiveYoutubeId(manualEditSong) || '';
      setManualInput(curId);
      setManualErr(null);
    }
  }, [manualEditSong, getEffectiveYoutubeId]);

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualEditSong) return;
    setManualSaving(true);
    setManualErr(null);
    try {
      await saveManualYoutubeId(manualEditSong.id, manualInput.trim(), manualEditSong);
      closeManualYoutubeEditor();
    } catch (err) {
      setManualErr(err instanceof Error ? err.message : t.playerInvalidYt);
    } finally {
      setManualSaving(false);
    }
  };

  const handleClearManual = async () => {
    if (!manualEditSong) return;
    setManualSaving(true);
    setManualErr(null);
    try {
      await saveManualYoutubeId(manualEditSong.id, '');
      setManualInput('');
      closeManualYoutubeEditor();
    } catch (err) {
      setManualErr(err instanceof Error ? err.message : t.playerInvalidYt);
    } finally {
      setManualSaving(false);
    }
  };

  return (
    <>
      {/* Fixed Bottom Mini-Player Bar */}
      {currentTrack && (
        <aside
          aria-label="Global mini player"
          className="fixed bottom-0 inset-x-0 z-40 border-t border-white/15 bg-[#0f1117]/95 backdrop-blur-xl shadow-2xl px-3 sm:px-6 py-2"
        >
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
            {/* Track + YouTube compact preview frame + controls */}
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              {/* YouTube IFrame Host (compact thumbnail-sized container when active in YouTube mode) */}
              <div
                className={
                  activeSource === 'youtube'
                    ? 'w-14 h-9 sm:w-16 sm:h-10 rounded-lg overflow-hidden bg-black border border-white/10 shrink-0'
                    : 'w-0 h-0 overflow-hidden opacity-0 pointer-events-none shrink-0'
                }
              >
                <div id="yt-player-host" className="w-full h-full" />
              </div>

              {activeSource !== 'youtube' && (
                currentTrack.cover_url ? (
                  <img
                    src={currentTrack.cover_url}
                    alt={currentTrack.title}
                    className="w-10 h-10 rounded-lg object-cover border border-white/10 shrink-0"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-lg bg-[#1DB954]/20 border border-[#1DB954]/35 flex items-center justify-center shrink-0">
                    <Disc3 className="w-5 h-5 text-[#1DB954]" />
                  </div>
                )
              )}

              <button
                type="button"
                onClick={() => void togglePlayPause()}
                disabled={loadingTrackId === currentTrack.id}
                aria-label={isPlaying ? t.playerPauseBtn : t.playerPlayBtn}
                className="w-9 h-9 rounded-full bg-[#e09f5a] hover:bg-[#d18f49] text-[#0b0c10] flex items-center justify-center shrink-0 transition-transform active:scale-95 disabled:opacity-50"
              >
                {loadingTrackId === currentTrack.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : isPlaying ? (
                  <Pause className="w-4 h-4 fill-current" />
                ) : (
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                )}
              </button>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-xs sm:text-sm font-semibold text-[#f3efe6] truncate">
                    {currentTrack.title}
                  </span>
                  <span
                    className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wide ${
                      activeSource === 'spotify_sdk'
                        ? 'bg-[#1DB954]/20 text-[#1DB954]'
                        : 'bg-[#ef4444]/15 text-[#f87171]'
                    }`}
                  >
                    {activeSource === 'spotify_sdk' ? t.playerSourceSpotifySdk : t.playerSourceYoutube}
                  </span>
                </div>
                <div className="text-[11px] text-[#9ca3af] truncate">
                  {currentTrack.artist_name || currentTrack.primary_release_title || ''}
                </div>
                {playbackError && (
                  <div className="text-[11px] text-[#f87171] truncate flex items-center gap-1.5">
                    <span>{playbackError}</span>
                    <button
                      type="button"
                      onClick={clearPlaybackError}
                      className="underline text-[#9ca3af] hover:text-white"
                    >
                      ×
                    </button>
                  </div>
                )}
              </div>

              {/* Mobile quick actions */}
              <div className="flex sm:hidden items-center gap-1 shrink-0">
                {activeSource === 'youtube' && (
                  <button
                    type="button"
                    onClick={() => openManualYoutubeEditor(currentTrack)}
                    aria-label={t.playerEditYtLink}
                    className="p-2 rounded-lg text-[#9ca3af] hover:text-[#e09f5a] hover:bg-white/10"
                  >
                    <Link2 className="w-4 h-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={stopPlayer}
                  aria-label={t.playerCloseMini}
                  className="p-2 rounded-lg text-[#9ca3af] hover:text-[#f87171] hover:bg-white/10"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Seek slider & time */}
            <div className="flex items-center gap-2 sm:w-64 lg:w-80">
              <span className="text-[11px] font-mono-num text-[#9ca3af] w-9 text-right shrink-0">
                {formatSeconds(currentTime)}
              </span>
              <input
                type="range"
                min={0}
                max={Math.max(duration, 1)}
                value={Math.min(currentTime, Math.max(duration, 1))}
                onChange={(e) => void seekTo(Number(e.target.value))}
                aria-label="Seek track"
                className="flex-1 h-1.5 accent-[#e09f5a] cursor-pointer"
              />
              <span className="text-[11px] font-mono-num text-[#9ca3af] w-9 shrink-0">
                {formatSeconds(duration)}
              </span>
            </div>

            {/* Desktop volume + manual YouTube edit + close */}
            <div className="hidden sm:flex items-center gap-2 shrink-0">
              <Volume2 className="w-4 h-4 text-[#9ca3af]" />
              <input
                type="range"
                min={0}
                max={100}
                value={volume}
                onChange={(e) => setVolume(Number(e.target.value))}
                aria-label="Volume"
                className="w-20 h-1.5 accent-[#e09f5a] cursor-pointer"
              />
              {activeSource === 'youtube' && (
                <button
                  type="button"
                  onClick={() => openManualYoutubeEditor(currentTrack)}
                  title={t.playerEditYtLink}
                  aria-label={t.playerEditYtLink}
                  className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#e09f5a] hover:bg-white/10 transition-colors"
                >
                  <Link2 className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={stopPlayer}
                title={t.playerCloseMini}
                aria-label={t.playerCloseMini}
                className="p-1.5 rounded-lg text-[#9ca3af] hover:text-[#f87171] hover:bg-white/10 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        </aside>
      )}

      {/* Manual YouTube Link / Video ID Editor Modal */}
      {manualEditSong && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#13151c] border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Youtube className="w-5 h-5 text-[#ef4444] shrink-0" />
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-bold text-[#f3efe6] truncate">
                    {manualEditSong.title}
                  </h3>
                  <p className="text-xs text-[#9ca3af] truncate">{t.playerEditYtLink}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeManualYoutubeEditor}
                className="p-1 rounded-lg text-[#9ca3af] hover:text-white hover:bg-white/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!getEffectiveYoutubeId(manualEditSong) && (
              <p className="text-xs text-[#e09f5a] bg-[#e09f5a]/10 border border-[#e09f5a]/25 rounded-xl px-3 py-2">
                {t.playerYtNotFound}
              </p>
            )}

            <form onSubmit={handleSaveManual} className="space-y-3">
              <input
                type="text"
                autoFocus
                value={manualInput}
                onChange={(e) => setManualInput(e.target.value)}
                placeholder={t.playerYtPlaceholder}
                className="w-full h-10 px-3 rounded-xl bg-[#0b0c10] border border-white/15 text-sm text-[#f3efe6] focus:outline-none focus:border-[#e09f5a]"
              />

              {manualErr && <p className="text-xs text-[#f87171]">{manualErr}</p>}

              <div className="flex items-center justify-end gap-2">
                {getEffectiveYoutubeId(manualEditSong) && (
                  <button
                    type="button"
                    disabled={manualSaving}
                    onClick={() => void handleClearManual()}
                    className="px-3 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#d1d5db]"
                  >
                    {t.playerClearYt}
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeManualYoutubeEditor}
                  className="px-3 py-1.5 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-xs text-[#9ca3af]"
                >
                  ×
                </button>
                <button
                  type="submit"
                  disabled={manualSaving || !manualInput.trim()}
                  className="px-4 py-1.5 rounded-xl bg-[#e09f5a] hover:bg-[#d18f49] disabled:opacity-40 text-[#0b0c10] text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {manualSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{t.playerSaveYt}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
