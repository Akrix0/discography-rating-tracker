import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../api';
import { useAuth } from './AuthContext';
import type { PlayerMode, Song, SpotifyOAuthStatus } from '../types';

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string | HTMLElement,
        options: {
          height?: string | number;
          width?: string | number;
          videoId?: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: () => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        PLAYING: number;
        PAUSED: number;
        ENDED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyWebPlayerInstance;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  stopVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy?: () => void;
}

interface SpotifyWebPlayerState {
  paused: boolean;
  position: number;
  duration: number;
}

interface SpotifyWebPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
  togglePlay: () => Promise<void>;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  addListener: (event: string, cb: (payload: unknown) => void) => void;
}

const MODE_STORAGE_KEY = 'dtr_player_mode';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function transferSpotifyPlayback(accessToken: string, deviceId: string): Promise<boolean> {
  const res = await fetch('https://api.spotify.com/v1/me/player', {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      device_ids: [deviceId],
      play: false,
    }),
  });
  return res.ok;
}

async function parseSpotifyErrorMessage(res: Response): Promise<string> {
  try {
    const text = await res.text();
    if (!text) return `Spotify playback error (${res.status})`;
    try {
      const json = JSON.parse(text) as { error?: { message?: string; reason?: string } };
      const detail = json?.error?.message || json?.error?.reason;
      return detail
        ? `Spotify playback error (${res.status}): ${detail}`
        : `Spotify playback error (${res.status})`;
    } catch {
      return `Spotify playback error (${res.status}): ${text.slice(0, 140)}`;
    }
  } catch {
    return `Spotify playback error (${res.status})`;
  }
}

function loadInitialMode(): PlayerMode {
  try {
    const saved = localStorage.getItem(MODE_STORAGE_KEY);
    return saved === 'spotify' ? 'spotify' : 'youtube';
  } catch {
    return 'youtube';
  }
}

interface PlayerContextValue {
  playerMode: PlayerMode;
  setPlayerMode: (mode: PlayerMode) => void;
  currentTrack: Song | null;
  activeSource: 'youtube' | 'spotify_sdk' | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  loadingTrackId: number | null;
  playbackError: string | null;
  spotifyStatus: SpotifyOAuthStatus | null;
  spotifyPremiumReady: boolean;
  manualEditSong: Song | null;
  queue: Song[];
  queueIndex: number;
  hasNext: boolean;
  hasPrev: boolean;
  openManualYoutubeEditor: (song: Song) => void;
  closeManualYoutubeEditor: () => void;
  getEffectiveYoutubeId: (song: Song) => string | null;
  playSong: (song: Song) => Promise<void>;
  playQueue: (songs: Song[], startIndex?: number) => Promise<void>;
  playNext: () => Promise<void>;
  playPrev: () => Promise<void>;
  addToQueue: (song: Song) => void;
  removeFromQueue: (index: number) => void;
  clearQueue: () => void;
  togglePlayPause: () => Promise<void>;
  seekTo: (seconds: number) => Promise<void>;
  setVolume: (vol: number) => void;
  saveManualYoutubeId: (songId: number, urlOrId: string, autoPlaySong?: Song) => Promise<string | null>;
  stopPlayer: () => void;
  refreshSpotifyStatus: () => Promise<void>;
  clearPlaybackError: () => void;
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [playerMode, setPlayerModeState] = useState<PlayerMode>(loadInitialMode);
  const [currentTrack, setCurrentTrack] = useState<Song | null>(null);
  const [activeSource, setActiveSource] = useState<'youtube' | 'spotify_sdk' | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(80);
  const [loadingTrackId, setLoadingTrackId] = useState<number | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [youtubeIds, setYoutubeIds] = useState<Record<number, string | null>>({});
  const [manualEditSong, setManualEditSong] = useState<Song | null>(null);
  const [spotifyStatus, setSpotifyStatus] = useState<SpotifyOAuthStatus | null>(null);
  const [spotifyDeviceId, setSpotifyDeviceId] = useState<string | null>(null);
  const [queue, setQueue] = useState<Song[]>([]);
  const [queueIndex, setQueueIndex] = useState<number>(-1);

  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyPromiseRef = useRef<Promise<void> | null>(null);
  const pendingYtVideoIdRef = useRef<string | null>(null);
  const spotifyPlayerRef = useRef<SpotifyWebPlayerInstance | null>(null);
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const durationRef = useRef(duration);
  durationRef.current = duration;
  const progressSyncRef = useRef<{ positionSec: number; syncedAtMs: number }>({
    positionSec: 0,
    syncedAtMs: Date.now(),
  });
  const prevSpotifyStateRef = useRef<{ paused: boolean; position: number } | null>(null);
  const queueRef = useRef<Song[]>(queue);
  queueRef.current = queue;
  const queueIndexRef = useRef<number>(queueIndex);
  queueIndexRef.current = queueIndex;
  const playNextRef = useRef<() => Promise<void>>(async () => {});

  const refreshSpotifyStatus = useCallback(async () => {
    if (!user) {
      setSpotifyStatus(null);
      return;
    }
    try {
      const status = await api.getSpotifyOAuthStatus();
      setSpotifyStatus(status);
    } catch {
      setSpotifyStatus(null);
    }
  }, [user]);

  useEffect(() => {
    void refreshSpotifyStatus();
  }, [refreshSpotifyStatus]);

  const setPlayerMode = useCallback((mode: PlayerMode) => {
    setPlayerModeState(mode);
    setPlaybackError(null);
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // Ignore storage failures
    }
  }, []);

  const getEffectiveYoutubeId = useCallback(
    (song: Song): string | null => {
      if (Object.prototype.hasOwnProperty.call(youtubeIds, song.id)) {
        return youtubeIds[song.id];
      }
      return song.youtube_id ?? null;
    },
    [youtubeIds]
  );

  // Initialize Spotify Web Playback SDK when user is in spotify mode and has Premium
  const spotifyPremiumActive = Boolean(spotifyStatus?.connected && spotifyStatus?.isPremium);

  useEffect(() => {
    if (!user || playerMode !== 'spotify' || !spotifyPremiumActive) {
      if (spotifyPlayerRef.current) {
        spotifyPlayerRef.current.disconnect();
        spotifyPlayerRef.current = null;
        setSpotifyDeviceId(null);
      }
      return;
    }

    let cancelled = false;
    const initSdkPlayer = () => {
      if (cancelled || !window.Spotify || spotifyPlayerRef.current) return;
      const player = new window.Spotify.Player({
        name: 'Discography & Rating Tracker',
        volume: volumeRef.current / 100,
        getOAuthToken: (cb) => {
          void api
            .getSpotifyOAuthToken()
            .then((res) => cb(res.accessToken))
            .catch(() => cb(''));
        },
      });

      player.addListener('ready', (payload) => {
        const data = payload as { device_id?: string };
        if (!cancelled && data?.device_id) {
          // Do NOT auto-transfer playback on page load; transfer only when user clicks Play.
          setSpotifyDeviceId(data.device_id);
        }
      });

      player.addListener('not_ready', () => {
        if (!cancelled) setSpotifyDeviceId(null);
      });

      player.addListener('player_state_changed', (payload) => {
        const state = payload as SpotifyWebPlayerState | null;
        if (!state || cancelled) return;
        const posSec = (state.position || 0) / 1000;
        const durSec = Math.floor((state.duration || 0) / 1000);
        const prev = prevSpotifyStateRef.current;
        prevSpotifyStateRef.current = { paused: Boolean(state.paused), position: state.position || 0 };

        progressSyncRef.current = { positionSec: posSec, syncedAtMs: Date.now() };
        setIsPlaying(!state.paused);
        if (durSec > 0) {
          durationRef.current = durSec;
          setDuration(durSec);
        }
        setCurrentTime(durSec > 0 ? Math.min(durSec, Math.floor(posSec)) : Math.floor(posSec));

        // Track ended in Spotify SDK: transitioned from playing (position > 0) to paused at 0
        if (prev && !prev.paused && state.paused && (state.position || 0) === 0 && prev.position > 1000) {
          if (queueIndexRef.current >= 0 && queueIndexRef.current < queueRef.current.length - 1) {
            void playNextRef.current();
          }
        }
      });

      player.addListener('authentication_error', () => {
        if (!cancelled) setPlaybackError('Spotify authentication failed');
      });

      void player.connect();
      spotifyPlayerRef.current = player;
    };

    if (window.Spotify) {
      initSdkPlayer();
    } else {
      window.onSpotifyWebPlaybackSDKReady = initSdkPlayer;
      if (!document.querySelector('script[data-dtr-spotify-sdk="1"]')) {
        const script = document.createElement('script');
        script.src = 'https://sdk.scdn.co/spotify-player.js';
        script.async = true;
        script.dataset.dtrSpotifySdk = '1';
        document.body.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
    };
  }, [user, playerMode, spotifyPremiumActive]);

  const loadYoutubeApi = useCallback((): Promise<void> => {
    if (window.YT?.Player) return Promise.resolve();
    if (ytReadyPromiseRef.current) return ytReadyPromiseRef.current;

    ytReadyPromiseRef.current = new Promise<void>((resolve) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        prev?.();
        resolve();
      };
      if (!document.querySelector('script[data-dtr-yt-api="1"]')) {
        const script = document.createElement('script');
        script.src = 'https://www.youtube.com/iframe_api';
        script.async = true;
        script.dataset.dtrYtApi = '1';
        document.body.appendChild(script);
      }
    });
    return ytReadyPromiseRef.current;
  }, []);

  const playYoutubeVideoId = useCallback(
    async (videoId: string) => {
      try {
        await loadYoutubeApi();
      } catch {
        setPlaybackError('Failed to load YouTube Player API');
        return;
      }

      if (spotifyPlayerRef.current) {
        await spotifyPlayerRef.current.pause().catch(() => {});
      }

      if (ytPlayerRef.current) {
        try {
          ytPlayerRef.current.loadVideoById(videoId);
          ytPlayerRef.current.setVolume(volumeRef.current);
          ytPlayerRef.current.playVideo();
          return;
        } catch {
          ytPlayerRef.current = null;
        }
      }

      pendingYtVideoIdRef.current = videoId;
      // Wait one animation frame for GlobalMiniPlayer container (#yt-player-host) to mount
      requestAnimationFrame(() => {
        const hostEl = document.getElementById('yt-player-host');
        if (!hostEl || !window.YT?.Player) return;
        const vidToPlay = pendingYtVideoIdRef.current || videoId;
        ytPlayerRef.current = new window.YT.Player(hostEl, {
          width: '100%',
          height: '100%',
          videoId: vidToPlay,
          playerVars: {
            autoplay: 1,
            playsinline: 1,
            rel: 0,
            modestbranding: 1,
          },
          events: {
            onReady: (ev) => {
              ev.target.setVolume(volumeRef.current);
              ev.target.playVideo();
              const dur = ev.target.getDuration();
              if (dur > 0) setDuration(Math.floor(dur));
            },
            onStateChange: (ev) => {
              const PS = window.YT?.PlayerState;
              if (ev.data === (PS?.PLAYING ?? 1)) {
                const cur = ev.target.getCurrentTime?.() || 0;
                const dur = ev.target.getDuration?.() || 0;
                progressSyncRef.current = { positionSec: cur, syncedAtMs: Date.now() };
                if (dur > 0) {
                  durationRef.current = Math.floor(dur);
                  setDuration(Math.floor(dur));
                }
                setCurrentTime(dur > 0 ? Math.min(Math.floor(dur), Math.floor(cur)) : Math.floor(cur));
                setIsPlaying(true);
              } else if (ev.data === (PS?.PAUSED ?? 2)) {
                const cur = ev.target.getCurrentTime?.() || 0;
                progressSyncRef.current = { positionSec: cur, syncedAtMs: Date.now() };
                setIsPlaying(false);
              } else if (ev.data === (PS?.ENDED ?? 0)) {
                progressSyncRef.current = { positionSec: 0, syncedAtMs: Date.now() };
                setIsPlaying(false);
                setCurrentTime(0);
                if (queueIndexRef.current >= 0 && queueIndexRef.current < queueRef.current.length - 1) {
                  void playNextRef.current();
                }
              }
            },
            onError: () => {
              setIsPlaying(false);
              setPlaybackError('YouTube video unavailable — try setting another YouTube URL/ID');
            },
          },
        });
      });
    },
    [loadYoutubeApi]
  );

  // Wall-clock progress sync while playing (prevents 2x drift and clamps to duration)
  useEffect(() => {
    if (!isPlaying || !activeSource) return;
    const timer = window.setInterval(() => {
      if (activeSource === 'youtube' && ytPlayerRef.current) {
        const cur = ytPlayerRef.current.getCurrentTime?.() || 0;
        const dur = ytPlayerRef.current.getDuration?.() || 0;
        const durFloor = dur > 0 ? Math.floor(dur) : durationRef.current;
        progressSyncRef.current = { positionSec: cur, syncedAtMs: Date.now() };
        if (dur > 0) {
          durationRef.current = durFloor;
          setDuration(durFloor);
        }
        setCurrentTime(durFloor > 0 ? Math.min(durFloor, Math.floor(cur)) : Math.floor(cur));
      } else if (activeSource === 'spotify_sdk') {
        const elapsedSec = (Date.now() - progressSyncRef.current.syncedAtMs) / 1000;
        const nextSec = Math.max(0, progressSyncRef.current.positionSec + elapsedSec);
        const maxDur = durationRef.current;
        setCurrentTime(maxDur > 0 ? Math.min(maxDur, Math.floor(nextSec)) : Math.floor(nextSec));
      }
    }, 500);
    return () => window.clearInterval(timer);
  }, [isPlaying, activeSource]);

  const stopPlayer = useCallback(() => {
    try {
      ytPlayerRef.current?.stopVideo?.();
    } catch {
      // Ignore
    }
    if (spotifyPlayerRef.current) {
      void spotifyPlayerRef.current.pause().catch(() => {});
    }
    progressSyncRef.current = { positionSec: 0, syncedAtMs: Date.now() };
    prevSpotifyStateRef.current = null;
    durationRef.current = 0;
    setCurrentTrack(null);
    setActiveSource(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setPlaybackError(null);
    setQueue([]);
    setQueueIndex(-1);
  }, []);

  const togglePlayPause = useCallback(async () => {
    if (!currentTrack || !activeSource) return;
    if (activeSource === 'youtube' && ytPlayerRef.current) {
      if (isPlaying) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
      } else {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
      }
    } else if (activeSource === 'spotify_sdk' && spotifyPlayerRef.current) {
      await spotifyPlayerRef.current.activateElement?.().catch(() => {});
      await spotifyPlayerRef.current.togglePlay().catch(() => {});
    }
  }, [currentTrack, activeSource, isPlaying]);

  const playSong = useCallback(
    async (song: Song) => {
      if (currentTrack?.id === song.id && activeSource) {
        await togglePlayPause();
        return;
      }

      setPlaybackError(null);
      progressSyncRef.current = { positionSec: 0, syncedAtMs: Date.now() };
      prevSpotifyStateRef.current = null;
      const initialDur = song.duration_ms ? Math.floor(song.duration_ms / 1000) : 0;
      durationRef.current = initialDur;
      setCurrentTime(0);
      setDuration(initialDur);

      if (playerMode === 'spotify' && spotifyPremiumActive && spotifyDeviceId && song.spotify_id) {
        setCurrentTrack(song);
        setActiveSource('spotify_sdk');
        setLoadingTrackId(song.id);
        try {
          try {
            ytPlayerRef.current?.pauseVideo?.();
          } catch {
            // Ignore
          }
          await spotifyPlayerRef.current?.activateElement?.().catch(() => {});
          const { accessToken } = await api.getSpotifyOAuthToken();
          const playUrl = `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(spotifyDeviceId)}`;
          const requestPlay = () =>
            fetch(playUrl, {
              method: 'PUT',
              headers: {
                Authorization: `Bearer ${accessToken}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                uris: [`spotify:track:${song.spotify_id}`],
              }),
            });

          let res = await requestPlay();
          if (res.status === 404) {
            await transferSpotifyPlayback(accessToken, spotifyDeviceId).catch(() => {});
            await delay(400);
            res = await requestPlay();
          }

          if (!res.ok) {
            throw new Error(await parseSpotifyErrorMessage(res));
          }
          progressSyncRef.current = { positionSec: 0, syncedAtMs: Date.now() };
          setIsPlaying(true);
        } catch (err) {
          setPlaybackError(err instanceof Error ? err.message : 'Spotify SDK playback failed');
          setIsPlaying(false);
        } finally {
          setLoadingTrackId(null);
        }
        return;
      }

      // YouTube playback flow
      setCurrentTrack(song);
      setActiveSource('youtube');
      setLoadingTrackId(song.id);
      try {
        let vid = getEffectiveYoutubeId(song);
        if (!vid) {
          const resolved = await api.resolveYoutube(song.id);
          vid = resolved.youtubeId;
          if (vid) {
            setYoutubeIds((prev) => ({ ...prev, [song.id]: vid }));
          }
        }
        if (!vid) {
          setIsPlaying(false);
          setManualEditSong(song);
          return;
        }
        await playYoutubeVideoId(vid);
      } catch (err) {
        setPlaybackError(err instanceof Error ? err.message : 'YouTube playback failed');
        setIsPlaying(false);
      } finally {
        setLoadingTrackId(null);
      }
    },
    [
      currentTrack?.id,
      activeSource,
      togglePlayPause,
      playerMode,
      spotifyPremiumActive,
      spotifyDeviceId,
      getEffectiveYoutubeId,
      playYoutubeVideoId,
    ]
  );

  const seekTo = useCallback(
    async (seconds: number) => {
      const clamped = Math.max(0, Math.min(seconds, duration || seconds));
      progressSyncRef.current = { positionSec: clamped, syncedAtMs: Date.now() };
      setCurrentTime(clamped);
      if (activeSource === 'youtube' && ytPlayerRef.current) {
        ytPlayerRef.current.seekTo(clamped, true);
      } else if (activeSource === 'spotify_sdk' && spotifyPlayerRef.current) {
        await spotifyPlayerRef.current.seek(Math.floor(clamped * 1000)).catch(() => {});
      }
    },
    [activeSource, duration]
  );

  const playQueue = useCallback(
    async (songs: Song[], startIndex = 0) => {
      if (!songs.length) return;
      const idx = Math.max(0, Math.min(startIndex, songs.length - 1));
      setQueue(songs);
      setQueueIndex(idx);
      queueRef.current = songs;
      queueIndexRef.current = idx;
      await playSong(songs[idx]);
    },
    [playSong]
  );

  const playNext = useCallback(async () => {
    const list = queueRef.current;
    const nextIdx = queueIndexRef.current + 1;
    if (nextIdx >= 0 && nextIdx < list.length) {
      setQueueIndex(nextIdx);
      queueIndexRef.current = nextIdx;
      await playSong(list[nextIdx]);
    }
  }, [playSong]);

  const playPrev = useCallback(async () => {
    const list = queueRef.current;
    const prevIdx = queueIndexRef.current - 1;
    if (prevIdx >= 0 && prevIdx < list.length) {
      setQueueIndex(prevIdx);
      queueIndexRef.current = prevIdx;
      await playSong(list[prevIdx]);
    } else if (currentTrack) {
      await seekTo(0);
    }
  }, [playSong, currentTrack, seekTo]);

  playNextRef.current = playNext;

  const addToQueue = useCallback(
    (song: Song) => {
      setQueue((prev) => {
        if (prev.length === 0 && currentTrack) {
          setQueueIndex(0);
          return [currentTrack, song];
        }
        return [...prev, song];
      });
    },
    [currentTrack]
  );

  const removeFromQueue = useCallback((index: number) => {
    setQueue((prev) => {
      if (index < 0 || index >= prev.length) return prev;
      const next = prev.filter((_, i) => i !== index);
      setQueueIndex((curIdx) => {
        if (next.length === 0) return -1;
        if (index < curIdx) return curIdx - 1;
        if (index === curIdx) return Math.min(curIdx, next.length - 1);
        return curIdx;
      });
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    if (currentTrack) {
      setQueue([currentTrack]);
      setQueueIndex(0);
    } else {
      setQueue([]);
      setQueueIndex(-1);
    }
  }, [currentTrack]);

  const setVolume = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(vol)));
      setVolumeState(clamped);
      if (activeSource === 'youtube' && ytPlayerRef.current) {
        ytPlayerRef.current.setVolume(clamped);
      } else if (activeSource === 'spotify_sdk' && spotifyPlayerRef.current) {
        void spotifyPlayerRef.current.setVolume(clamped / 100).catch(() => {});
      }
    },
    [activeSource]
  );

  const saveManualYoutubeId = useCallback(
    async (songId: number, urlOrId: string, autoPlaySong?: Song) => {
      const res = await api.setManualYoutube(songId, urlOrId);
      setYoutubeIds((prev) => ({ ...prev, [songId]: res.youtubeId }));
      setPlaybackError(null);
      if (res.youtubeId && autoPlaySong) {
        setCurrentTrack(autoPlaySong);
        setActiveSource('youtube');
        setManualEditSong(null);
        await playYoutubeVideoId(res.youtubeId);
      } else if (res.youtubeId && currentTrack?.id === songId && playerMode === 'youtube') {
        await playYoutubeVideoId(res.youtubeId);
      }
      return res.youtubeId;
    },
    [currentTrack?.id, playerMode, playYoutubeVideoId]
  );

  const openManualYoutubeEditor = useCallback((song: Song) => {
    setManualEditSong(song);
  }, []);

  const closeManualYoutubeEditor = useCallback(() => {
    setManualEditSong(null);
  }, []);

  const clearPlaybackError = useCallback(() => {
    setPlaybackError(null);
  }, []);

  return (
    <PlayerContext.Provider
      value={{
        playerMode,
        setPlayerMode,
        currentTrack,
        activeSource,
        isPlaying,
        currentTime,
        duration,
        volume,
        loadingTrackId,
        playbackError,
        spotifyStatus,
        spotifyPremiumReady: Boolean(spotifyPremiumActive && spotifyDeviceId),
        manualEditSong,
        queue,
        queueIndex,
        hasNext: queueIndex >= 0 && queueIndex < queue.length - 1,
        hasPrev: queueIndex > 0,
        openManualYoutubeEditor,
        closeManualYoutubeEditor,
        getEffectiveYoutubeId,
        playSong,
        playQueue,
        playNext,
        playPrev,
        addToQueue,
        removeFromQueue,
        clearQueue,
        togglePlayPause,
        seekTo,
        setVolume,
        saveManualYoutubeId,
        stopPlayer,
        refreshSpotifyStatus,
        clearPlaybackError,
      }}
    >
      {children}
    </PlayerContext.Provider>
  );
}

export function usePlayer(): PlayerContextValue {
  const ctx = useContext(PlayerContext);
  if (!ctx) throw new Error('usePlayer must be used within PlayerProvider');
  return ctx;
}
