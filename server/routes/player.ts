import crypto from 'node:crypto';
import { Router, type Request, type Response } from 'express';
import { getUserSetting, setUserSetting, type Db } from '../db.ts';
import { getSpotifyCredentials } from '../services/spotifyApi.ts';
import { attachUserMiddleware, requireAuth } from './auth.ts';

const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const SPOTIFY_OAUTH_STATE_COOKIE = 'dtr_spotify_oauth_state';
const SPOTIFY_OAUTH_SCOPES = [
  'streaming',
  'user-read-email',
  'user-read-private',
  'user-read-playback-state',
  'user-modify-playback-state',
].join(' ');

export function extractYoutubeVideoId(input: string): string | null {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (YT_ID_RE.test(raw)) return raw;

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'youtu.be' || host.endsWith('.youtu.be')) {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] || '';
    return YT_ID_RE.test(seg) ? seg : null;
  }

  if (
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtube-nocookie.com' ||
    host.endsWith('.youtube-nocookie.com')
  ) {
    const vParam = parsed.searchParams.get('v') || '';
    if (YT_ID_RE.test(vParam)) return vParam;
    const match = parsed.pathname.match(/^\/(?:embed|shorts|live|v)\/([a-zA-Z0-9_-]{11})(?:[/?#]|$)/);
    if (match?.[1] && YT_ID_RE.test(match[1])) return match[1];
  }

  return null;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function getRequestOrigin(req: Request): string {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const proto = forwardedProto || req.protocol || 'http';
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  const host = forwardedHost || req.get('host') || 'localhost:3001';
  return `${proto}://${host}`;
}

async function resolveYoutubeVideoIdOnline(artistName: string, songTitle: string): Promise<string | null> {
  const queryText = `${artistName} ${songTitle} official audio`.trim();
  const ytApiKey = (process.env.YOUTUBE_API_KEY || '').trim();

  if (ytApiKey) {
    try {
      const apiUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      apiUrl.searchParams.set('part', 'id');
      apiUrl.searchParams.set('type', 'video');
      apiUrl.searchParams.set('maxResults', '1');
      apiUrl.searchParams.set('q', queryText);
      apiUrl.searchParams.set('key', ytApiKey);
      const res = await fetch(apiUrl.toString(), {
        signal: AbortSignal.timeout(5500),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          items?: Array<{ id?: { videoId?: string } }>;
        };
        const vid = data.items?.[0]?.id?.videoId || '';
        if (YT_ID_RE.test(vid)) return vid;
      }
    } catch {
      // Fall back to public HTML search below
    }
  }

  try {
    const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(queryText)}`;
    const res = await fetch(searchUrl, {
      signal: AbortSignal.timeout(5500),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    if (match?.[1] && YT_ID_RE.test(match[1])) {
      return match[1];
    }
  } catch {
    return null;
  }

  return null;
}

export async function clearSpotifyOAuthSettings(db: Db, userId: number): Promise<void> {
  const keys = [
    'spotify_oauth_access_token',
    'spotify_oauth_refresh_token',
    'spotify_oauth_expires_at',
    'spotify_oauth_product',
    'spotify_oauth_display_name',
  ];
  for (const key of keys) {
    await db.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [userId, key]);
  }
}

export function createPlayerRouter(getDbFn: () => Promise<Db>): Router {
  const router = Router();

  // Resolve (or return cached) YouTube video ID for a song
  router.post('/youtube/resolve/:songId', attachUserMiddleware(getDbFn), requireAuth, async (req: Request, res: Response) => {
    try {
      const songId = Number(req.params.songId);
      if (!Number.isInteger(songId) || songId <= 0) {
        return res.status(400).json({ error: 'Invalid songId' });
      }
      const db = await getDbFn();
      const row = (await db.get(
        `SELECT s.id, s.title, s.youtube_id, a.name AS artist_name
         FROM songs s
         JOIN artists a ON a.id = s.artist_id
         WHERE s.id = ?`,
        [songId]
      )) as { id: number; title: string; youtube_id: string | null; artist_name: string } | undefined;

      if (!row) {
        return res.status(404).json({ error: 'Song not found' });
      }
      if (row.youtube_id && YT_ID_RE.test(row.youtube_id)) {
        return res.json({ youtubeId: row.youtube_id, cached: true });
      }

      const resolved = await resolveYoutubeVideoIdOnline(row.artist_name, row.title);
      if (resolved) {
        await db.run('UPDATE songs SET youtube_id = ? WHERE id = ?', [resolved, songId]);
        return res.json({ youtubeId: resolved, cached: false });
      }

      return res.json({ youtubeId: null, cached: false });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to resolve YouTube video',
      });
    }
  });

  // Manually set or clear YouTube URL / Video ID for a song
  router.put('/youtube/:songId', attachUserMiddleware(getDbFn), requireAuth, async (req: Request, res: Response) => {
    try {
      const songId = Number(req.params.songId);
      if (!Number.isInteger(songId) || songId <= 0) {
        return res.status(400).json({ error: 'Invalid songId' });
      }
      const db = await getDbFn();
      const exists = await db.get('SELECT id FROM songs WHERE id = ?', [songId]);
      if (!exists) {
        return res.status(404).json({ error: 'Song not found' });
      }

      const raw = String(req.body?.urlOrId ?? '').trim();
      if (!raw) {
        await db.run('UPDATE songs SET youtube_id = NULL WHERE id = ?', [songId]);
        return res.json({ ok: true, youtubeId: null });
      }

      const parsed = extractYoutubeVideoId(raw);
      if (!parsed) {
        return res.status(400).json({
          error: 'Invalid YouTube URL or 11-character video ID',
        });
      }

      await db.run('UPDATE songs SET youtube_id = ? WHERE id = ?', [parsed, songId]);
      return res.json({ ok: true, youtubeId: parsed });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to save YouTube ID',
      });
    }
  });

  // Spotify User OAuth status
  router.get('/spotify/status', attachUserMiddleware(getDbFn), requireAuth, async (req: Request, res: Response) => {
    try {
      const db = await getDbFn();
      const userId = req.user!.id;
      const creds = await getSpotifyCredentials(db, userId);
      const accessToken = await getUserSetting(db, userId, 'spotify_oauth_access_token');
      const refreshToken = await getUserSetting(db, userId, 'spotify_oauth_refresh_token');
      const product = (await getUserSetting(db, userId, 'spotify_oauth_product')) || null;
      const displayName = (await getUserSetting(db, userId, 'spotify_oauth_display_name')) || null;
      const connected = Boolean(accessToken || refreshToken);
      const redirectUri = `${getRequestOrigin(req)}/api/player/spotify/callback`;

      return res.json({
        configured: creds !== null,
        connected,
        isPremium: connected && product === 'premium',
        product,
        displayName,
        redirectUri,
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to load Spotify OAuth status',
      });
    }
  });

  // Begin Spotify User OAuth flow
  router.get('/spotify/connect', attachUserMiddleware(getDbFn), requireAuth, async (req: Request, res: Response) => {
    try {
      const db = await getDbFn();
      const userId = req.user!.id;
      const creds = await getSpotifyCredentials(db, userId);
      if (!creds) {
        return res.redirect('/settings?spotify_oauth=missing_credentials');
      }

      const state = crypto.randomBytes(24).toString('hex');
      const redirectUri = `${getRequestOrigin(req)}/api/player/spotify/callback`;
      const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';

      res.cookie(SPOTIFY_OAUTH_STATE_COOKIE, `${userId}:${state}`, {
        httpOnly: true,
        sameSite: 'lax',
        secure: isSecure,
        maxAge: 10 * 60 * 1000,
        path: '/api/player/spotify',
      });

      const authUrl = new URL('https://accounts.spotify.com/authorize');
      authUrl.searchParams.set('response_type', 'code');
      authUrl.searchParams.set('client_id', creds.clientId);
      authUrl.searchParams.set('scope', SPOTIFY_OAUTH_SCOPES);
      authUrl.searchParams.set('redirect_uri', redirectUri);
      authUrl.searchParams.set('state', state);
      authUrl.searchParams.set('show_dialog', 'true');

      return res.redirect(authUrl.toString());
    } catch {
      return res.redirect('/settings?spotify_oauth=error');
    }
  });

  // Spotify User OAuth callback
  router.get('/spotify/callback', attachUserMiddleware(getDbFn), async (req: Request, res: Response) => {
    try {
      if (req.query.error) {
        return res.redirect(`/settings?spotify_oauth=${encodeURIComponent(String(req.query.error))}`);
      }
      const code = String(req.query.code || '').trim();
      const state = String(req.query.state || '').trim();
      const cookies = parseCookies(req.headers.cookie);
      const cookieVal = cookies[SPOTIFY_OAUTH_STATE_COOKIE] || '';
      const [cookieUidStr, cookieState] = cookieVal.split(':');
      const userId = req.user?.id || Number(cookieUidStr || 0);

      res.clearCookie(SPOTIFY_OAUTH_STATE_COOKIE, { path: '/api/player/spotify' });

      if (!code || !state || !cookieState || state !== cookieState || !userId) {
        return res.redirect('/settings?spotify_oauth=invalid_state');
      }

      const db = await getDbFn();
      const creds = await getSpotifyCredentials(db, userId);
      if (!creds) {
        return res.redirect('/settings?spotify_oauth=missing_credentials');
      }

      const redirectUri = `${getRequestOrigin(req)}/api/player/spotify/callback`;
      const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
      const tokenRes = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: {
          Authorization: `Basic ${basic}`,
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
        }),
      });

      if (!tokenRes.ok) {
        return res.redirect('/settings?spotify_oauth=token_error');
      }

      const tokenData = (await tokenRes.json()) as {
        access_token: string;
        refresh_token?: string;
        expires_in?: number;
      };
      const expiresAt = Date.now() + Number(tokenData.expires_in || 3600) * 1000;

      let product = 'free';
      let displayName = '';
      try {
        const meRes = await fetch('https://api.spotify.com/v1/me', {
          headers: { Authorization: `Bearer ${tokenData.access_token}` },
        });
        if (meRes.ok) {
          const meData = (await meRes.json()) as {
            product?: string;
            display_name?: string;
            email?: string;
          };
          product = String(meData.product || 'free').toLowerCase();
          displayName = meData.display_name || meData.email || '';
        }
      } catch {
        // Non-fatal; user still connected
      }

      await setUserSetting(db, userId, 'spotify_oauth_access_token', tokenData.access_token);
      if (tokenData.refresh_token) {
        await setUserSetting(db, userId, 'spotify_oauth_refresh_token', tokenData.refresh_token);
      }
      await setUserSetting(db, userId, 'spotify_oauth_expires_at', String(expiresAt));
      await setUserSetting(db, userId, 'spotify_oauth_product', product);
      await setUserSetting(db, userId, 'spotify_oauth_display_name', displayName);

      return res.redirect('/settings?spotify_oauth=ok');
    } catch {
      return res.redirect('/settings?spotify_oauth=error');
    }
  });

  // Get valid (refreshed if needed) Spotify user access token for Web Playback SDK
  router.get('/spotify/token', attachUserMiddleware(getDbFn), requireAuth, async (req: Request, res: Response) => {
    try {
      const db = await getDbFn();
      const userId = req.user!.id;
      let accessToken = await getUserSetting(db, userId, 'spotify_oauth_access_token');
      const refreshToken = await getUserSetting(db, userId, 'spotify_oauth_refresh_token');
      const expiresAtStr = await getUserSetting(db, userId, 'spotify_oauth_expires_at');
      const product = (await getUserSetting(db, userId, 'spotify_oauth_product')) || 'free';
      const expiresAt = Number(expiresAtStr || 0);

      if (!accessToken && !refreshToken) {
        return res.status(401).json({ error: 'Spotify account not connected' });
      }

      if (!accessToken || Date.now() >= expiresAt - 60_000) {
        if (!refreshToken) {
          return res.status(401).json({ error: 'Spotify token expired' });
        }
        const creds = await getSpotifyCredentials(db, userId);
        if (!creds) {
          return res.status(400).json({ error: 'Missing Spotify client credentials' });
        }
        const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
        const refreshRes = await fetch('https://accounts.spotify.com/api/token', {
          method: 'POST',
          headers: {
            Authorization: `Basic ${basic}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: new URLSearchParams({
            grant_type: 'refresh_token',
            refresh_token: refreshToken,
          }),
        });
        if (!refreshRes.ok) {
          return res.status(401).json({ error: 'Failed to refresh Spotify token' });
        }
        const refreshData = (await refreshRes.json()) as {
          access_token: string;
          refresh_token?: string;
          expires_in?: number;
        };
        accessToken = refreshData.access_token;
        const newExpiresAt = Date.now() + Number(refreshData.expires_in || 3600) * 1000;
        await setUserSetting(db, userId, 'spotify_oauth_access_token', accessToken);
        if (refreshData.refresh_token) {
          await setUserSetting(db, userId, 'spotify_oauth_refresh_token', refreshData.refresh_token);
        }
        await setUserSetting(db, userId, 'spotify_oauth_expires_at', String(newExpiresAt));
      }

      return res.json({
        accessToken,
        isPremium: product === 'premium',
      });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to retrieve Spotify token',
      });
    }
  });

  // Disconnect Spotify User OAuth
  router.delete('/spotify/disconnect', attachUserMiddleware(getDbFn), requireAuth, async (req: Request, res: Response) => {
    try {
      const db = await getDbFn();
      await clearSpotifyOAuthSettings(db, req.user!.id);
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to disconnect Spotify OAuth',
      });
    }
  });

  return router;
}
