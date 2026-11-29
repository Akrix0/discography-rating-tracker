import { Router, type Request, type Response } from 'express';
import type { Db } from '../db.ts';
import { encryptText, slugifyNickname } from '../services/security.ts';
import { getSpotifyCredentials } from '../services/spotifyApi.ts';
import { attachUserMiddleware, requireAuth } from './auth.ts';

export interface ExternalTrackCandidate {
  title: string;
  artistName: string;
  artistImageUrl: string | null;
  artistSpotifyId: string | null;
  artistSpotifyUrl: string | null;
  albumTitle: string | null;
  albumYear: number | null;
  coverUrl: string | null;
  durationMs: number | null;
  spotifyId: string | null;
  spotifyUrl: string | null;
  isExplicit: boolean;
  source: string;
}

export function normalizeTrackCanonicalKey(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\u0400-\u04ff]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'track'
  );
}

async function allocateArtistSlug(db: Db, name: string): Promise<string> {
  const base = slugifyNickname(name) || 'artist';
  let candidate = base;
  let i = 2;
  while (true) {
    const row = await db.get<{ id: number }>(
      'SELECT id FROM artists WHERE lower(slug) = lower(?)',
      [candidate]
    );
    if (!row) return candidate;
    candidate = `${base}-${i++}`;
  }
}

async function searchSpotifyTracks(
  db: Db,
  userId: number,
  q: string
): Promise<ExternalTrackCandidate[]> {
  const creds = await getSpotifyCredentials(db, userId);
  if (!creds) return [];
  try {
    const basic = Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString('base64');
    const tokRes = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
      signal: AbortSignal.timeout(5000),
    });
    if (!tokRes.ok) return [];
    const tokData = (await tokRes.json()) as { access_token?: string };
    if (!tokData.access_token) return [];

    const searchUrl = new URL('https://api.spotify.com/v1/search');
    searchUrl.searchParams.set('type', 'track');
    searchUrl.searchParams.set('limit', '12');
    searchUrl.searchParams.set('q', q);

    const res = await fetch(searchUrl.toString(), {
      headers: { Authorization: `Bearer ${tokData.access_token}` },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      tracks?: {
        items?: Array<{
          id?: string;
          name?: string;
          duration_ms?: number;
          explicit?: boolean;
          external_urls?: { spotify?: string };
          artists?: Array<{ id?: string; name?: string; external_urls?: { spotify?: string } }>;
          album?: {
            name?: string;
            release_date?: string;
            images?: Array<{ url?: string }>;
          };
        }>;
      };
    };

    const items = data.tracks?.items || [];
    return items
      .filter((it) => it.name && it.artists?.[0]?.name)
      .map((it) => {
        const mainArtist = it.artists![0];
        const yrMatch = String(it.album?.release_date || '').match(/^(\d{4})/);
        return {
          title: String(it.name),
          artistName: String(mainArtist.name),
          artistImageUrl: null,
          artistSpotifyId: mainArtist.id ? String(mainArtist.id) : null,
          artistSpotifyUrl: mainArtist.external_urls?.spotify
            ? String(mainArtist.external_urls.spotify)
            : null,
          albumTitle: it.album?.name ? String(it.album.name) : null,
          albumYear: yrMatch ? Number(yrMatch[1]) : null,
          coverUrl: it.album?.images?.[0]?.url ? String(it.album.images[0].url) : null,
          durationMs: it.duration_ms ? Number(it.duration_ms) : null,
          spotifyId: it.id ? String(it.id) : null,
          spotifyUrl: it.external_urls?.spotify ? String(it.external_urls.spotify) : null,
          isExplicit: Boolean(it.explicit),
          source: 'spotify',
        };
      });
  } catch {
    return [];
  }
}

async function searchItunesTracks(q: string): Promise<ExternalTrackCandidate[]> {
  try {
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(q)}&entity=song&limit=12`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      results?: Array<{
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        releaseDate?: string;
        artworkUrl100?: string;
        trackTimeMillis?: number;
        trackExplicitness?: string;
      }>;
    };
    return (data.results || [])
      .filter((r) => r.trackName && r.artistName)
      .map((r) => {
        const yrMatch = String(r.releaseDate || '').match(/^(\d{4})/);
        const cover = r.artworkUrl100
          ? String(r.artworkUrl100).replace('100x100bb', '300x300bb')
          : null;
        return {
          title: String(r.trackName),
          artistName: String(r.artistName),
          artistImageUrl: null,
          artistSpotifyId: null,
          artistSpotifyUrl: null,
          albumTitle: r.collectionName ? String(r.collectionName) : null,
          albumYear: yrMatch ? Number(yrMatch[1]) : null,
          coverUrl: cover,
          durationMs: r.trackTimeMillis ? Number(r.trackTimeMillis) : null,
          spotifyId: null,
          spotifyUrl: null,
          isExplicit: r.trackExplicitness === 'explicit',
          source: 'itunes',
        };
      });
  } catch {
    return [];
  }
}

async function searchDeezerTracks(q: string): Promise<ExternalTrackCandidate[]> {
  try {
    const url = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=12`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5500) });
    if (!res.ok) return [];
    const data = (await res.json()) as {
      data?: Array<{
        title?: string;
        duration?: number;
        explicit_lyrics?: boolean;
        artist?: { name?: string; picture_medium?: string };
        album?: { title?: string; cover_medium?: string; cover_big?: string };
      }>;
    };
    return (data.data || [])
      .filter((r) => r.title && r.artist?.name)
      .map((r) => ({
        title: String(r.title),
        artistName: String(r.artist!.name),
        artistImageUrl: r.artist?.picture_medium ? String(r.artist.picture_medium) : null,
        artistSpotifyId: null,
        artistSpotifyUrl: null,
        albumTitle: r.album?.title ? String(r.album.title) : null,
        albumYear: null,
        coverUrl: r.album?.cover_big || r.album?.cover_medium || null,
        durationMs: r.duration ? Number(r.duration) * 1000 : null,
        spotifyId: null,
        spotifyUrl: null,
        isExplicit: Boolean(r.explicit_lyrics),
        source: 'deezer',
      }));
  } catch {
    return [];
  }
}

export async function quickRateTrackRecord(
  db: Db,
  userId: number,
  payload: {
    title: string;
    artistName: string;
    artistImageUrl?: string | null;
    artistSpotifyId?: string | null;
    artistSpotifyUrl?: string | null;
    albumTitle?: string | null;
    coverUrl?: string | null;
    durationMs?: number | null;
    spotifyId?: string | null;
    spotifyUrl?: string | null;
    isExplicit?: boolean;
    rating: number;
    note?: string;
  }
): Promise<{ songId: number; artistId: number; rating: number; ratedAt: string }> {
  const title = String(payload.title || '').trim();
  const artistName = String(payload.artistName || '').trim();

  // 1. Deduplicate or create artist WITHOUT adding to user_artists
  let artistRow = payload.artistSpotifyId
    ? await db.get<{ id: number }>('SELECT id FROM artists WHERE spotify_id = ?', [
        payload.artistSpotifyId,
      ])
    : undefined;
  if (!artistRow) {
    artistRow = await db.get<{ id: number }>(
      'SELECT id FROM artists WHERE lower(name) = lower(?) LIMIT 1',
      [artistName]
    );
  }

  let artistId: number;
  if (artistRow) {
    artistId = Number(artistRow.id);
  } else {
    const slug = await allocateArtistSlug(db, artistName);
    const insArtist = await db.run(
      `INSERT INTO artists (slug, name, image_url, spotify_id, spotify_url)
       VALUES (?, ?, ?, ?, ?)`,
      [
        slug,
        artistName.slice(0, 120),
        payload.artistImageUrl || null,
        payload.artistSpotifyId || null,
        payload.artistSpotifyUrl || null,
      ]
    );
    artistId = Number(insArtist.lastInsertRowid);
  }

  // 2. Deduplicate or create song
  let songRow = payload.spotifyId
    ? await db.get<{ id: number }>('SELECT id FROM songs WHERE spotify_id = ?', [payload.spotifyId])
    : undefined;

  const canonicalKey = `${artistId}::${normalizeTrackCanonicalKey(title)}`;
  if (!songRow) {
    songRow = await db.get<{ id: number }>(
      'SELECT id FROM songs WHERE canonical_key = ? OR (artist_id = ? AND lower(title) = lower(?)) LIMIT 1',
      [canonicalKey, artistId, title]
    );
  }

  let songId: number;
  if (songRow) {
    songId = Number(songRow.id);
  } else {
    const insSong = await db.run(
      `INSERT INTO songs (
        artist_id, canonical_key, title, category, is_alt_or_secondary,
        duration_ms, cover_url, spotify_id, spotify_url, is_explicit,
        is_verified, verification_note
      ) VALUES (?, ?, ?, 'Singles', 0, ?, ?, ?, ?, ?, 1, ?)`,
      [
        artistId,
        canonicalKey,
        title.slice(0, 200),
        payload.durationMs ?? null,
        payload.coverUrl ?? null,
        payload.spotifyId ?? null,
        payload.spotifyUrl ?? null,
        payload.isExplicit ? 1 : 0,
        payload.albumTitle ? `Quick-rated (${payload.albumTitle})` : 'Quick-rated standalone track',
      ]
    );
    songId = Number(insSong.lastInsertRowid);
  }

  // 3. Upsert rating with rated_at + optional encrypted note
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO song_ratings (user_id, song_id, rating, rank_order, rated_at, updated_at)
     VALUES (?, ?, ?, NULL, ?, ?)
     ON CONFLICT(user_id, song_id) DO UPDATE SET
       rank_order = CASE WHEN song_ratings.rating = excluded.rating THEN song_ratings.rank_order ELSE NULL END,
       rating = excluded.rating,
       rated_at = excluded.rated_at,
       updated_at = excluded.updated_at`,
    [userId, songId, payload.rating, now, now]
  );

  const cleanNote = typeof payload.note === 'string' ? payload.note.trim() : '';
  if (cleanNote) {
    await db.run(
      `INSERT INTO notes (user_id, target_type, target_id, content_enc, updated_at)
       VALUES (?, 'song', ?, ?, ?)
       ON CONFLICT(user_id, target_type, target_id) DO UPDATE SET
         content_enc = excluded.content_enc,
         updated_at = excluded.updated_at`,
      [userId, songId, encryptText(cleanNote), now]
    );
  }

  return { songId, artistId, rating: payload.rating, ratedAt: now };
}

export function createTracksRouter(getDbFn: () => Promise<Db>): Router {
  const router = Router();

  router.get(
    '/search',
    attachUserMiddleware(getDbFn),
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        const q = String(req.query.q || '').trim();
        if (!q || q.length < 2) {
          return res.json({ tracks: [] });
        }
        const db = await getDbFn();
        let tracks = await searchSpotifyTracks(db, req.user!.id, q);
        if (tracks.length === 0) {
          tracks = await searchItunesTracks(q);
        }
        if (tracks.length === 0) {
          tracks = await searchDeezerTracks(q);
        }
        return res.json({ tracks });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to search tracks',
        });
      }
    }
  );

  router.post(
    '/quick-rate',
    attachUserMiddleware(getDbFn),
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        const title = String(req.body?.title || '').trim();
        const artistName = String(req.body?.artistName || '').trim();
        const rating = Number(req.body?.rating);

        if (!title || !artistName) {
          return res.status(400).json({ error: 'Вкажіть назву треку та виконавця.' });
        }
        if (!Number.isInteger(rating) || rating < 0 || rating > 100) {
          return res.status(400).json({ error: 'Оцінка повинна бути цілим числом від 0 до 100.' });
        }

        const db = await getDbFn();
        const result = await quickRateTrackRecord(db, req.user!.id, {
          title,
          artistName,
          artistImageUrl: req.body?.artistImageUrl ? String(req.body.artistImageUrl) : null,
          artistSpotifyId: req.body?.artistSpotifyId ? String(req.body.artistSpotifyId) : null,
          artistSpotifyUrl: req.body?.artistSpotifyUrl ? String(req.body.artistSpotifyUrl) : null,
          albumTitle: req.body?.albumTitle ? String(req.body.albumTitle) : null,
          coverUrl: req.body?.coverUrl ? String(req.body.coverUrl) : null,
          durationMs: req.body?.durationMs ? Number(req.body.durationMs) : null,
          spotifyId: req.body?.spotifyId ? String(req.body.spotifyId) : null,
          spotifyUrl: req.body?.spotifyUrl ? String(req.body.spotifyUrl) : null,
          isExplicit: Boolean(req.body?.isExplicit),
          rating,
          note: typeof req.body?.note === 'string' ? req.body.note : '',
        });

        return res.status(201).json({ ok: true, ...result });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Failed to save quick rating',
        });
      }
    }
  );

  return router;
}
