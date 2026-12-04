import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type Client, type InArgs, type InStatement } from '@libsql/client';
import type { CatalogFile, Category, ReleaseType } from './types.ts';
import {
  decryptText,
  encryptText,
  getAdminEmail,
  getAdminUsername,
  isAdminConfigured,
  slugifyNickname,
} from './services/security.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '..');
export const DATA_DIR = path.join(ROOT_DIR, 'data');
export const DB_PATH = process.env.MM_DB_PATH || path.join(DATA_DIR, 'tracker.sqlite');
export const SEED_MM_PATH = path.join(DATA_DIR, 'seed-mother-mother.json');

export interface Db {
  client: Client;
  get<T = Record<string, unknown>>(sql: string, args?: InArgs): Promise<T | undefined>;
  all<T = Record<string, unknown>>(sql: string, args?: InArgs): Promise<T[]>;
  run(sql: string, args?: InArgs): Promise<{ changes: number; lastInsertRowid: number }>;
  batch(stmts: InStatement[]): Promise<void>;
  exec(sql: string): Promise<void>;
}

let dbPromise: Promise<Db> | null = null;

export function isReleaseSecondary(category: Category | string, releaseType: ReleaseType | string): number {
  return category === 'Alternate Versions' ||
    category === 'Remixes' ||
    category === 'Live Versions' ||
    releaseType === 'live' ||
    releaseType === 'demo'
    ? 1
    : 0;
}

export function isSongSecondary(category: Category | string, versionTag: string | null | undefined): number {
  return category === 'Alternate Versions' ||
    category === 'Remixes' ||
    category === 'Live Versions' ||
    Boolean(versionTag && versionTag.trim().length > 0)
    ? 1
    : 0;
}

function createDbWrapper(client: Client): Db {
  return {
    client,
    async get<T = Record<string, unknown>>(sql: string, args: InArgs = []): Promise<T | undefined> {
      const res = await client.execute({ sql, args });
      return (res.rows[0] as unknown as T) ?? undefined;
    },
    async all<T = Record<string, unknown>>(sql: string, args: InArgs = []): Promise<T[]> {
      const res = await client.execute({ sql, args });
      return res.rows as unknown as T[];
    },
    async run(sql: string, args: InArgs = []): Promise<{ changes: number; lastInsertRowid: number }> {
      const res = await client.execute({ sql, args });
      return {
        changes: res.rowsAffected,
        lastInsertRowid: res.lastInsertRowid !== undefined ? Number(res.lastInsertRowid) : 0,
      };
    },
    async batch(stmts: InStatement[]): Promise<void> {
      const CHUNK = 80;
      for (let i = 0; i < stmts.length; i += CHUNK) {
        await client.batch(stmts.slice(i, i + CHUNK), 'write');
      }
    },
    async exec(sql: string): Promise<void> {
      await client.executeMultiple(sql);
    },
  };
}

export function getDb(): Promise<Db> {
  if (!dbPromise) {
    dbPromise = initDb();
  }
  return dbPromise;
}

async function initDb(): Promise<Db> {
  const tursoUrl = process.env.TURSO_DATABASE_URL?.trim();
  const tursoToken = process.env.TURSO_AUTH_TOKEN?.trim();

  let client: Client;
  if (tursoUrl) {
    client = createClient({
      url: tursoUrl,
      authToken: tursoToken || undefined,
    });
    console.log(`[DB] Connected to remote Turso database: ${tursoUrl}`);
  } else {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
    // Check if an older single-user v2 local sqlite exists without users table
    if (fs.existsSync(DB_PATH)) {
      const probe = createClient({ url: `file:${DB_PATH.replace(/\\/g, '/')}` });
      try {
        const tbl = await probe.execute(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='users'`
        );
        const oldRel = await probe.execute(
          `SELECT name FROM sqlite_master WHERE type='table' AND name='releases'`
        );
        if (oldRel.rows.length > 0 && tbl.rows.length === 0) {
          probe.close();
          const backupPath = DB_PATH.replace(/\.sqlite$/, '.v2.backup.sqlite');
          if (!fs.existsSync(backupPath)) {
            fs.renameSync(DB_PATH, backupPath);
            for (const ext of ['-wal', '-shm']) {
              if (fs.existsSync(DB_PATH + ext)) {
                fs.renameSync(DB_PATH + ext, backupPath + ext);
              }
            }
            console.log(`[DB] Backed up legacy single-user DB to ${backupPath}`);
          }
        } else {
          probe.close();
        }
      } catch {
        probe.close();
      }
    }
    client = createClient({ url: `file:${DB_PATH.replace(/\\/g, '/')}` });
    console.log(`[DB] Connected to local SQLite (libSQL): ${DB_PATH}`);
  }

  const db = createDbWrapper(client);
  await db.exec('PRAGMA foreign_keys = ON;');
  await createSchema(db);
  await seedMotherMotherIfEmpty(db);
  return db;
}

async function createSchema(db: Db): Promise<void> {
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      email_verified INTEGER NOT NULL DEFAULT 0,
      display_name TEXT NOT NULL,
      avatar_url TEXT,
      password_hash TEXT,
      google_id TEXT UNIQUE,
      failed_login_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_agent TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_settings (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value_enc TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, key)
    );

    CREATE TABLE IF NOT EXISTS artists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      image_url TEXT,
      spotify_id TEXT UNIQUE,
      spotify_url TEXT,
      mb_id TEXT,
      deezer_id TEXT,
      itunes_id TEXT,
      import_prefs_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_artists (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      added_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, artist_id)
    );

    CREATE TABLE IF NOT EXISTS releases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      release_type TEXT NOT NULL,
      release_date TEXT,
      release_year INTEGER,
      cover_url TEXT,
      spotify_id TEXT,
      spotify_url TEXT,
      is_alt_or_secondary INTEGER NOT NULL DEFAULT 0,
      is_verified INTEGER NOT NULL DEFAULT 1,
      verification_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS songs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      canonical_key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      version_tag TEXT,
      category TEXT NOT NULL,
      is_alt_or_secondary INTEGER NOT NULL DEFAULT 0,
      primary_release_id INTEGER REFERENCES releases(id) ON DELETE SET NULL,
      duration_ms INTEGER,
      cover_url TEXT,
      spotify_id TEXT,
      spotify_url TEXT,
      is_explicit INTEGER NOT NULL DEFAULT 0,
      is_verified INTEGER NOT NULL DEFAULT 1,
      verification_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS release_songs (
      release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
      song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      track_number INTEGER NOT NULL DEFAULT 1,
      disc_number INTEGER NOT NULL DEFAULT 1,
      track_title_on_release TEXT,
      spotify_track_id_on_release TEXT,
      PRIMARY KEY (release_id, disc_number, track_number, song_id)
    );

    CREATE TABLE IF NOT EXISTS song_ratings (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      rating INTEGER CHECK (rating IS NULL OR (rating >= 0 AND rating <= 100)),
      rank_order INTEGER,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, song_id)
    );

    CREATE TABLE IF NOT EXISTS release_ratings (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
      rating INTEGER CHECK (rating IS NULL OR (rating >= 0 AND rating <= 100)),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, release_id)
    );

    CREATE TABLE IF NOT EXISTS release_best_tracks (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
      song_id INTEGER NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, release_id)
    );
    CREATE INDEX IF NOT EXISTS idx_release_best_tracks_user_song ON release_best_tracks(user_id, song_id);

    CREATE TABLE IF NOT EXISTS user_hidden_releases (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      release_id INTEGER NOT NULL REFERENCES releases(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (user_id, release_id)
    );
    CREATE INDEX IF NOT EXISTS idx_hidden_releases_user ON user_hidden_releases(user_id);

    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('song', 'release')),
      target_id INTEGER NOT NULL,
      content_enc TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (user_id, target_type, target_id)
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_user_artists_user ON user_artists(user_id);
    CREATE INDEX IF NOT EXISTS idx_releases_artist ON releases(artist_id);
    CREATE INDEX IF NOT EXISTS idx_releases_category ON releases(category);
    CREATE INDEX IF NOT EXISTS idx_releases_year ON releases(release_year);
    CREATE INDEX IF NOT EXISTS idx_songs_artist ON songs(artist_id);
    CREATE INDEX IF NOT EXISTS idx_songs_category ON songs(category);
    CREATE INDEX IF NOT EXISTS idx_songs_secondary ON songs(is_alt_or_secondary);
    CREATE INDEX IF NOT EXISTS idx_songs_primary_release ON songs(primary_release_id);
    CREATE INDEX IF NOT EXISTS idx_release_songs_song ON release_songs(song_id);
    CREATE INDEX IF NOT EXISTS idx_song_ratings_user ON song_ratings(user_id);
    CREATE INDEX IF NOT EXISTS idx_release_ratings_user ON release_ratings(user_id);
    CREATE INDEX IF NOT EXISTS idx_notes_user_target ON notes(user_id, target_type, target_id);

    CREATE TABLE IF NOT EXISTS visitor_sessions (
      visitor_id TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      ip_hash TEXT,
      country TEXT,
      device_type TEXT NOT NULL DEFAULT 'desktop',
      browser TEXT NOT NULL DEFAULT 'Other',
      os TEXT NOT NULL DEFAULT 'Other',
      current_path TEXT NOT NULL DEFAULT '/',
      referrer TEXT,
      page_views INTEGER NOT NULL DEFAULT 1,
      first_seen_at TEXT NOT NULL,
      last_seen_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_visitor_last_seen ON visitor_sessions(last_seen_at);
    CREATE INDEX IF NOT EXISTS idx_visitor_user ON visitor_sessions(user_id);

    CREATE TABLE IF NOT EXISTS visit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visitor_id TEXT NOT NULL,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      path TEXT NOT NULL,
      country TEXT,
      device_type TEXT NOT NULL DEFAULT 'desktop',
      browser TEXT NOT NULL DEFAULT 'Other',
      os TEXT NOT NULL DEFAULT 'Other',
      referrer TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_visit_logs_created ON visit_logs(created_at);
    CREATE INDEX IF NOT EXISTS idx_visit_logs_visitor ON visit_logs(visitor_id);

    CREATE TABLE IF NOT EXISTS user_follows (
      follower_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      following_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL,
      PRIMARY KEY (follower_id, following_id),
      CHECK (follower_id != following_id)
    );
    CREATE INDEX IF NOT EXISTS idx_follows_follower ON user_follows(follower_id);
    CREATE INDEX IF NOT EXISTS idx_follows_following ON user_follows(following_id);

    CREATE TABLE IF NOT EXISTS user_privacy_allowlist (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      scope TEXT NOT NULL CHECK (scope IN ('ratings', 'notes', 'connections')),
      created_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, viewer_id, scope)
    );
    CREATE INDEX IF NOT EXISTS idx_allowlist_owner_scope ON user_privacy_allowlist(owner_id, scope);

    CREATE TABLE IF NOT EXISTS notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type TEXT NOT NULL CHECK (type IN (
        'new_follower', 'became_friends',
        'rating_comment', 'comment_reply', 'rating_reaction', 'comment_reaction',
        'new_message', 'message_reaction'
      )),
      metadata_json TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, is_read, created_at);

    CREATE TABLE IF NOT EXISTS rating_comments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('song', 'release')),
      target_id INTEGER NOT NULL,
      author_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      reply_to_comment_id INTEGER REFERENCES rating_comments(id) ON DELETE SET NULL,
      content TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rating_comments_target ON rating_comments(owner_id, target_type, target_id, created_at);

    CREATE TABLE IF NOT EXISTS rating_reactions (
      owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('song', 'release')),
      target_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (owner_id, target_type, target_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS comment_reactions (
      comment_id INTEGER NOT NULL REFERENCES rating_comments(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (comment_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS direct_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      body TEXT NOT NULL DEFAULT '',
      reply_to_message_id INTEGER REFERENCES direct_messages(id) ON DELETE SET NULL,
      shared_rating_json TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      edited_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_dm_pair_created ON direct_messages(sender_id, recipient_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_dm_recipient_unread ON direct_messages(recipient_id, is_read, created_at);

    CREATE TABLE IF NOT EXISTS message_reactions (
      message_id INTEGER NOT NULL REFERENCES direct_messages(id) ON DELETE CASCADE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      emoji TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (message_id, user_id)
    );

    CREATE TABLE IF NOT EXISTS rating_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('song', 'release')),
      target_id INTEGER NOT NULL,
      old_rating INTEGER,
      new_rating INTEGER,
      note TEXT,
      changed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_rating_history_lookup
      ON rating_history(user_id, target_type, target_id, changed_at DESC);

    CREATE TABLE IF NOT EXISTS user_tags (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      color TEXT NOT NULL DEFAULT '#e09f5a',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, name)
    );

    CREATE TABLE IF NOT EXISTS rating_tags (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('song', 'release')),
      target_id INTEGER NOT NULL,
      tag_id INTEGER NOT NULL REFERENCES user_tags(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, target_type, target_id, tag_id)
    );
    CREATE INDEX IF NOT EXISTS idx_rating_tags_lookup
      ON rating_tags(user_id, target_type, target_id);

    CREATE TABLE IF NOT EXISTS user_recovery_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_recovery_codes_user ON user_recovery_codes(user_id);

    CREATE TABLE IF NOT EXISTS user_blocks (
      blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (blocker_id, blocked_id),
      CHECK (blocker_id != blocked_id)
    );

    CREATE TABLE IF NOT EXISTS content_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      target_type TEXT NOT NULL CHECK (target_type IN ('user', 'comment', 'message')),
      target_id INTEGER,
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_content_reports_status ON content_reports(status, created_at DESC);

    CREATE TABLE IF NOT EXISTS artist_notes (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      note_enc TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, artist_id)
    );

    CREATE TABLE IF NOT EXISTS user_badge_showcase (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_key TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, badge_key)
    );

    CREATE TABLE IF NOT EXISTS user_known_badges (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      badge_key TEXT NOT NULL,
      unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, badge_key)
    );

    CREATE TABLE IF NOT EXISTS telegram_link_tokens (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS password_reset_codes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_password_reset_codes_user
      ON password_reset_codes(user_id, created_at DESC);
  `);

  // Migrate existing notifications table to include Stage 2/3 types and metadata_json
  const notifDdl = await db.get<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'notifications'"
  );
  if (notifDdl?.sql && !notifDdl.sql.includes('rating_comment')) {
    await db.exec(`
      CREATE TABLE notifications_v2 (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        recipient_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL CHECK (type IN (
          'new_follower', 'became_friends',
          'rating_comment', 'comment_reply', 'rating_reaction', 'comment_reaction',
          'new_message', 'message_reaction'
        )),
        metadata_json TEXT,
        is_read INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );
      INSERT INTO notifications_v2 (id, recipient_id, actor_id, type, metadata_json, is_read, created_at)
      SELECT id, recipient_id, actor_id, type, NULL, is_read, created_at FROM notifications;
      DROP TABLE notifications;
      ALTER TABLE notifications_v2 RENAME TO notifications;
      CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_id, is_read, created_at);
    `);
  }

  const songCols = await db.all<{ name: string }>('PRAGMA table_info(songs)');
  const songColNames = new Set(songCols.map((c) => c.name));
  if (!songColNames.has('youtube_id')) {
    await db.exec('ALTER TABLE songs ADD COLUMN youtube_id TEXT;');
  }

  const srRatedCols = await db.all<{ name: string }>('PRAGMA table_info(song_ratings)');
  if (!srRatedCols.some((c) => c.name === 'rated_at')) {
    await db.exec(`
      ALTER TABLE song_ratings ADD COLUMN rated_at TEXT;
      UPDATE song_ratings SET rated_at = updated_at WHERE rating IS NOT NULL AND rated_at IS NULL;
    `);
  }
  if (!srRatedCols.some((c) => c.name === 'criteria_json')) {
    await db.exec('ALTER TABLE song_ratings ADD COLUMN criteria_json TEXT;');
  }

  const rrRatedCols = await db.all<{ name: string }>('PRAGMA table_info(release_ratings)');
  if (!rrRatedCols.some((c) => c.name === 'rated_at')) {
    await db.exec(`
      ALTER TABLE release_ratings ADD COLUMN rated_at TEXT;
      UPDATE release_ratings SET rated_at = updated_at WHERE rating IS NOT NULL AND rated_at IS NULL;
    `);
  }
  if (!rrRatedCols.some((c) => c.name === 'criteria_json')) {
    await db.exec('ALTER TABLE release_ratings ADD COLUMN criteria_json TEXT;');
  }

  // Migrate existing user_privacy_allowlist tables whose CHECK constraint lacked 'connections'
  const allowDdl = await db.get<{ sql: string }>(
    "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'user_privacy_allowlist'"
  );
  if (allowDdl?.sql && !allowDdl.sql.includes("'connections'")) {
    await db.exec(`
      CREATE TABLE user_privacy_allowlist_v2 (
        owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        viewer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        scope TEXT NOT NULL CHECK (scope IN ('ratings', 'notes', 'connections')),
        created_at TEXT NOT NULL,
        PRIMARY KEY (owner_id, viewer_id, scope)
      );
      INSERT INTO user_privacy_allowlist_v2 (owner_id, viewer_id, scope, created_at)
      SELECT owner_id, viewer_id, scope, created_at FROM user_privacy_allowlist;
      DROP TABLE user_privacy_allowlist;
      ALTER TABLE user_privacy_allowlist_v2 RENAME TO user_privacy_allowlist;
      CREATE INDEX IF NOT EXISTS idx_allowlist_owner_scope ON user_privacy_allowlist(owner_id, scope);
    `);
  }

  const userCols = await db.all<{ name: string }>('PRAGMA table_info(users)');
  const colNames = new Set(userCols.map((c) => c.name));
  if (!colNames.has('is_admin')) {
    await db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0;');
  }
  if (!colNames.has('last_seen_at')) {
    await db.exec('ALTER TABLE users ADD COLUMN last_seen_at TEXT;');
  }
  if (!colNames.has('last_path')) {
    await db.exec('ALTER TABLE users ADD COLUMN last_path TEXT;');
  }
  if (!colNames.has('bio')) {
    await db.exec("ALTER TABLE users ADD COLUMN bio TEXT NOT NULL DEFAULT '';");
  }
  if (!colNames.has('ratings_visibility')) {
    await db.exec("ALTER TABLE users ADD COLUMN ratings_visibility TEXT NOT NULL DEFAULT 'everyone';");
  }
  if (!colNames.has('notes_visibility')) {
    await db.exec("ALTER TABLE users ADD COLUMN notes_visibility TEXT NOT NULL DEFAULT 'nobody';");
  }
  if (!colNames.has('connections_visibility')) {
    await db.exec(
      "ALTER TABLE users ADD COLUMN connections_visibility TEXT NOT NULL DEFAULT 'everyone';"
    );
  }
  if (!colNames.has('slug')) {
    await db.exec('ALTER TABLE users ADD COLUMN slug TEXT;');
  }
  if (!colNames.has('show_badges')) {
    await db.exec('ALTER TABLE users ADD COLUMN show_badges INTEGER NOT NULL DEFAULT 1;');
  }
  if (!colNames.has('google_id')) {
    await db.exec('ALTER TABLE users ADD COLUMN google_id TEXT;');
  }
  if (!colNames.has('telegram_chat_id')) {
    await db.exec('ALTER TABLE users ADD COLUMN telegram_chat_id TEXT;');
  }
  if (!colNames.has('preferred_lang')) {
    await db.exec("ALTER TABLE users ADD COLUMN preferred_lang TEXT NOT NULL DEFAULT 'uk';");
  }
  if (!colNames.has('telegram_lang')) {
    await db.exec("ALTER TABLE users ADD COLUMN telegram_lang TEXT NOT NULL DEFAULT 'uk';");
  }
  if (!colNames.has('telegram_notifications_enabled')) {
    await db.exec('ALTER TABLE users ADD COLUMN telegram_notifications_enabled INTEGER NOT NULL DEFAULT 1;');
  }
  if (!colNames.has('telegram_notif_prefs_json')) {
    await db.exec('ALTER TABLE users ADD COLUMN telegram_notif_prefs_json TEXT;');
  }
  if (!colNames.has('telegram_last_digest_at')) {
    await db.exec('ALTER TABLE users ADD COLUMN telegram_last_digest_at TEXT;');
  }
  await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_slug ON users(slug);');
  await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_google_id ON users(google_id);');
  await db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_users_telegram_chat_id ON users(telegram_chat_id);');

  const srCols = await db.all<{ name: string }>('PRAGMA table_info(song_ratings)');
  const srColNames = new Set(srCols.map((c) => c.name));
  if (!srColNames.has('rank_order')) {
    await db.exec('ALTER TABLE song_ratings ADD COLUMN rank_order INTEGER;');
  }

  const missingSlugUsers = await db.all<{ id: number; display_name: string }>(
    `SELECT id, display_name FROM users WHERE slug IS NULL OR slug = '' ORDER BY id ASC`
  );
  for (const u of missingSlugUsers) {
    const allocated = await allocateUniqueUserSlug(db, u.display_name, Number(u.id));
    await db.run('UPDATE users SET slug = ? WHERE id = ?', [allocated, Number(u.id)]);
  }

  // Strictly enforce admin flag for the configured owner account (email + username)
  if (isAdminConfigured()) {
    await db.run(
      `UPDATE users
       SET is_admin = CASE
         WHEN lower(email) = ?
           AND (lower(COALESCE(slug, '')) = ? OR lower(display_name) = ?)
         THEN 1
         ELSE 0
       END`,
      [getAdminEmail(), getAdminUsername(), getAdminUsername()]
    );
  } else {
    await db.run(`UPDATE users SET is_admin = 0`);
  }

  // Reclassify Spotify Singles from EPs to Singles if previously misclassified by track count
  await db.run(
    `UPDATE releases SET category = 'Singles', release_type = 'single'
     WHERE category = 'EPs' AND lower(title) LIKE '%spotify singles%'`
  );
  await db.run(
    `UPDATE songs SET category = 'Singles'
     WHERE category = 'EPs'
       AND version_tag IS NULL
       AND primary_release_id IN (SELECT id FROM releases WHERE lower(title) LIKE '%spotify singles%')`
  );

  await deduplicateDashVersionSongs(db);
}

function normalizeSongKeyPart(str: string): string {
  return (str || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\u0400-\u04ff]+/g, ' ')
    .trim();
}

function isStudioMasterMixSuffix(tag: string): boolean {
  const s = (tag || '').trim();
  if (!s) return false;
  if (
    /\b(acoustic|demo|live|take\s+\d+|sped up|slowed|instrumental|mashup|smashup|karaoke|club remix|dub mix)\b/i.test(
      s
    )
  ) {
    return false;
  }
  return (
    /\b(remaster(ed)?|stereo(\s+mix)?|mono(\s+mix)?|dolby\s+atmos|spatial\s+audio|anthology\s+version|naked\s+version|original\s+mix|album\s+mix|single\s+mix|giles\s+martin)\b/i.test(
      s
    ) ||
    /\b(19|20)\d{2}\s+(re)?mix\b/i.test(s) ||
    /\b(re)?mix\s+(19|20)\d{2}\b/i.test(s)
  );
}

async function deduplicateDashVersionSongs(db: Db): Promise<void> {
  const candidates = await db.all<{
    id: number;
    artist_id: number;
    title: string;
    spotify_id: string | null;
    spotify_url: string | null;
    duration_ms: number | null;
    cover_url: string | null;
    youtube_id: string | null;
  }>(
    `SELECT id, artist_id, title, spotify_id, spotify_url, duration_ms, cover_url, youtube_id
     FROM songs
     WHERE version_tag IS NULL AND title LIKE '% - %'`
  );

  if (candidates.length === 0) return;

  const dashVersionRe =
    /^(.*?)\s+-\s+(Sped Up|Slowed Down|Slowed|Acoustic|Chill Version|Spotify Singles|Live.*|Demo|.*Remix|.*Mix|.*Version|SMASHUP|Instrumental|Radio Edit|Extended.*)$/i;

  let mergedCount = 0;
  let normalizedCount = 0;

  for (const dup of candidates) {
    const m = dup.title.trim().match(dashVersionRe);
    if (!m) continue;
    const cleanTitle = m[1].trim();
    const rawTag = m[2].trim();
    if (!cleanTitle || !rawTag || isStudioMasterMixSuffix(rawTag)) continue;

    let versionTag = rawTag;
    if (/^sped up$/i.test(versionTag)) versionTag = 'Sped Up';
    else if (/^slowed down$/i.test(versionTag) || /^slowed$/i.test(versionTag)) versionTag = 'Slowed Down';
    else if (/^demo$/i.test(versionTag)) versionTag = 'Demo';

    const targetKey = `${Number(dup.artist_id)}::${normalizeSongKeyPart(cleanTitle)}::${normalizeSongKeyPart(versionTag)}`;
    const keep = await db.get<{ id: number }>(
      `SELECT id FROM songs WHERE canonical_key = ? AND id != ?`,
      [targetKey, Number(dup.id)]
    );

    if (keep) {
      const keepId = Number(keep.id);
      const dupId = Number(dup.id);

      await db.run(
        `UPDATE songs
         SET spotify_id = COALESCE(spotify_id, ?),
             spotify_url = COALESCE(spotify_url, ?),
             duration_ms = COALESCE(duration_ms, ?),
             cover_url = COALESCE(cover_url, ?),
             youtube_id = COALESCE(youtube_id, ?)
         WHERE id = ?`,
        [dup.spotify_id, dup.spotify_url, dup.duration_ms, dup.cover_url, dup.youtube_id, keepId]
      );

      // Migrate user ratings & dependent records without losing any data
      await db.run(
        `INSERT OR IGNORE INTO song_ratings (user_id, song_id, rating, rank_order, updated_at, rated_at, criteria_json)
         SELECT user_id, ?, rating, rank_order, updated_at, rated_at, criteria_json
         FROM song_ratings WHERE song_id = ?`,
        [keepId, dupId]
      );
      await db.run(
        `UPDATE release_best_tracks SET song_id = ? WHERE song_id = ?`,
        [keepId, dupId]
      );
      await db.run(
        `INSERT OR IGNORE INTO notes (user_id, target_type, target_id, content_enc, updated_at)
         SELECT user_id, target_type, ?, content_enc, updated_at
         FROM notes WHERE target_type = 'song' AND target_id = ?`,
        [keepId, dupId]
      );
      await db.run(`DELETE FROM notes WHERE target_type = 'song' AND target_id = ?`, [dupId]);
      await db.run(
        `UPDATE rating_comments SET target_id = ? WHERE target_type = 'song' AND target_id = ?`,
        [keepId, dupId]
      );
      await db.run(
        `INSERT OR IGNORE INTO rating_reactions (owner_id, target_type, target_id, user_id, emoji, created_at)
         SELECT owner_id, target_type, ?, user_id, emoji, created_at
         FROM rating_reactions WHERE target_type = 'song' AND target_id = ?`,
        [keepId, dupId]
      );
      await db.run(`DELETE FROM rating_reactions WHERE target_type = 'song' AND target_id = ?`, [dupId]);
      await db.run(
        `UPDATE rating_history SET target_id = ? WHERE target_type = 'song' AND target_id = ?`,
        [keepId, dupId]
      );
      await db.run(
        `INSERT OR IGNORE INTO rating_tags (user_id, target_type, target_id, tag_id, created_at)
         SELECT user_id, target_type, ?, tag_id, created_at
         FROM rating_tags WHERE target_type = 'song' AND target_id = ?`,
        [keepId, dupId]
      );
      await db.run(`DELETE FROM rating_tags WHERE target_type = 'song' AND target_id = ?`, [dupId]);

      // Preserve any release_songs links where keepId isn't already linked to that release
      const dupLinks = await db.all<{
        release_id: number;
        track_number: number;
        disc_number: number;
        track_title_on_release: string | null;
        spotify_track_id_on_release: string | null;
      }>(
        `SELECT release_id, track_number, disc_number, track_title_on_release, spotify_track_id_on_release
         FROM release_songs WHERE song_id = ?`,
        [dupId]
      );
      for (const link of dupLinks) {
        const alreadyLinked = await db.get<{ cnt: number }>(
          `SELECT COUNT(*) AS cnt FROM release_songs WHERE release_id = ? AND song_id = ?`,
          [Number(link.release_id), keepId]
        );
        if (!alreadyLinked || Number(alreadyLinked.cnt) === 0) {
          await db.run(
            `INSERT OR IGNORE INTO release_songs (
              release_id, song_id, track_number, disc_number,
              track_title_on_release, spotify_track_id_on_release
            ) VALUES (?, ?, ?, ?, ?, ?)`,
            [
              Number(link.release_id),
              keepId,
              Number(link.track_number),
              Number(link.disc_number),
              link.track_title_on_release,
              link.spotify_track_id_on_release,
            ]
          );
        } else if (link.spotify_track_id_on_release) {
          await db.run(
            `UPDATE release_songs
             SET spotify_track_id_on_release = COALESCE(spotify_track_id_on_release, ?)
             WHERE release_id = ? AND song_id = ?`,
            [link.spotify_track_id_on_release, Number(link.release_id), keepId]
          );
        }
      }

      await db.run(`DELETE FROM songs WHERE id = ?`, [dupId]);
      mergedCount++;
    } else {
      await db.run(
        `UPDATE songs SET title = ?, version_tag = ?, canonical_key = ? WHERE id = ?`,
        [cleanTitle, versionTag, targetKey, Number(dup.id)]
      );
      normalizedCount++;
    }
  }

  if (mergedCount > 0 || normalizedCount > 0) {
    console.log(
      `[DB] Deduplicated dash-version songs: merged=${mergedCount}, normalized=${normalizedCount}`
    );
  }
}

async function seedMotherMotherIfEmpty(db: Db): Promise<void> {
  const row = await db.get<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM artists');
  if (row && Number(row.cnt) > 0) return;

  if (!fs.existsSync(SEED_MM_PATH)) {
    console.warn(`[DB] Seed file not found at ${SEED_MM_PATH}.`);
    return;
  }

  const catalog = JSON.parse(fs.readFileSync(SEED_MM_PATH, 'utf8')) as CatalogFile;
  const mmPrefs = JSON.stringify({
    includeCore: true,
    includeDeluxe: true,
    includeLive: true,
    includeRemixes: true,
    includeAlternate: true,
  });

  const artistRes = await db.run(
    `INSERT OR IGNORE INTO artists (
      slug, name, image_url, spotify_id, spotify_url, mb_id, deezer_id, itunes_id,
      import_prefs_json, last_synced_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))`,
    [
      'mother-mother',
      'Mother Mother',
      'https://image-cdn-fa.spotifycdn.com/image/ab67616100005174b87f3a2808a2660deca9a3b7',
      '0e86yPdC41PGRkLp2Q1Bph',
      'https://open.spotify.com/artist/0e86yPdC41PGRkLp2Q1Bph',
      '69681b02-05b8-4685-80cb-e98983b7a96f',
      '380362',
      '215388019',
      mmPrefs,
    ]
  );

  let artistId = artistRes.lastInsertRowid;
  if (!artistId) {
    const found = await db.get<{ id: number }>('SELECT id FROM artists WHERE slug = ?', [
      'mother-mother',
    ]);
    artistId = found?.id ?? 0;
  }
  if (!artistId) return;

  // Batch insert releases
  const relStmts: InStatement[] = catalog.releases.map((rel) => ({
    sql: `INSERT OR IGNORE INTO releases (
      artist_id, slug, title, category, release_type, release_date, release_year,
      cover_url, spotify_id, spotify_url, is_alt_or_secondary, is_verified, verification_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      artistId,
      `mother-mother--${rel.slug}`,
      rel.title,
      rel.category,
      rel.release_type,
      rel.release_date ?? null,
      rel.release_year ?? null,
      rel.cover_url ?? null,
      rel.spotify_id ?? null,
      rel.spotify_url ?? null,
      isReleaseSecondary(rel.category, rel.release_type),
      rel.is_verified ? 1 : 0,
      rel.verification_note ?? null,
    ],
  }));
  await db.batch(relStmts);

  const relRows = await db.all<{ id: number; slug: string }>(
    'SELECT id, slug FROM releases WHERE artist_id = ?',
    [artistId]
  );
  const releaseIdBySlug = new Map<string, number>();
  for (const r of relRows) {
    const origSlug = r.slug.replace(/^mother-mother--/, '');
    releaseIdBySlug.set(origSlug, Number(r.id));
  }

  // Batch insert songs
  const songStmts: InStatement[] = catalog.songs.map((song) => ({
    sql: `INSERT OR IGNORE INTO songs (
      artist_id, canonical_key, title, version_tag, category, is_alt_or_secondary,
      primary_release_id, duration_ms, cover_url, spotify_id, spotify_url,
      is_explicit, is_verified, verification_note
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    args: [
      artistId,
      `${artistId}::${song.canonical_key}`,
      song.title,
      song.version_tag ?? null,
      song.category,
      isSongSecondary(song.category, song.version_tag),
      song.primary_release_slug ? releaseIdBySlug.get(song.primary_release_slug) ?? null : null,
      song.duration_ms ?? null,
      song.cover_url ?? null,
      song.spotify_id ?? null,
      song.spotify_url ?? null,
      song.is_explicit ? 1 : 0,
      song.is_verified ? 1 : 0,
      song.verification_note ?? null,
    ],
  }));
  await db.batch(songStmts);

  const songRows = await db.all<{ id: number; canonical_key: string }>(
    'SELECT id, canonical_key FROM songs WHERE artist_id = ?',
    [artistId]
  );
  const songIdByKey = new Map<string, number>();
  const prefix = `${artistId}::`;
  for (const s of songRows) {
    songIdByKey.set(s.canonical_key.startsWith(prefix) ? s.canonical_key.slice(prefix.length) : s.canonical_key, Number(s.id));
  }

  // Batch insert release_songs
  const linkStmts: InStatement[] = [];
  for (const rel of catalog.releases) {
    const relId = releaseIdBySlug.get(rel.slug);
    if (!relId) continue;
    for (const t of rel.tracks) {
      const songId = songIdByKey.get(t.canonical_key);
      if (!songId) continue;
      linkStmts.push({
        sql: `INSERT OR IGNORE INTO release_songs (
          release_id, song_id, track_number, disc_number,
          track_title_on_release, spotify_track_id_on_release
        ) VALUES (?, ?, ?, ?, ?, ?)`,
        args: [
          relId,
          songId,
          t.track_number,
          t.disc_number ?? 1,
          t.track_title_on_release ?? null,
          t.spotify_track_id_on_release ?? null,
        ],
      });
    }
  }
  await db.batch(linkStmts);
  console.log(`[DB] Seeded Mother Mother (${relRows.length} releases, ${songRows.length} songs).`);
}

export async function allocateUniqueUserSlug(
  db: Db,
  displayName: string,
  excludeUserId?: number
): Promise<string> {
  const base = slugifyNickname(displayName);
  let candidate = base;
  let suffix = 2;
  while (true) {
    const row = excludeUserId
      ? await db.get<{ id: number }>(
          'SELECT id FROM users WHERE lower(slug) = lower(?) AND id != ?',
          [candidate, excludeUserId]
        )
      : await db.get<{ id: number }>(
          'SELECT id FROM users WHERE lower(slug) = lower(?)',
          [candidate]
        );
    if (!row) return candidate;
    candidate = `${base}-${suffix++}`;
  }
}

export async function attachDefaultArtistsForUser(db: Db, userId: number): Promise<void> {
  const mm = await db.get<{ id: number }>('SELECT id FROM artists WHERE slug = ?', ['mother-mother']);
  if (mm) {
    await db.run('INSERT OR IGNORE INTO user_artists (user_id, artist_id) VALUES (?, ?)', [
      userId,
      mm.id,
    ]);
  }
}

export async function getUserSetting(db: Db, userId: number, key: string): Promise<string | null> {
  const row = await db.get<{ value_enc: string }>(
    'SELECT value_enc FROM user_settings WHERE user_id = ? AND key = ?',
    [userId, key]
  );
  if (!row) return null;
  return decryptText(row.value_enc);
}

export async function setUserSetting(
  db: Db,
  userId: number,
  key: string,
  value: string | null
): Promise<void> {
  if (value === null || value === '') {
    await db.run('DELETE FROM user_settings WHERE user_id = ? AND key = ?', [userId, key]);
    return;
  }
  await db.run(
    `INSERT INTO user_settings (user_id, key, value_enc, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, key) DO UPDATE SET value_enc = excluded.value_enc, updated_at = excluded.updated_at`,
    [userId, key, encryptText(value)]
  );
}
