import type { Db } from '../db.ts';

export const MAX_SHOWCASE_BADGES = 8;

export interface UnlockedBadge {
  key: string;
  category: 'discography' | 'album' | 'activity' | 'milestone';
  icon: 'crown' | 'flame' | 'gem' | 'zap' | 'refresh' | 'clock' | 'swords' | 'feather' | 'trophy';
  tier: 'bronze' | 'silver' | 'gold' | 'platinum';
  titleUk: string;
  titleEn: string;
  reasonUk: string;
  reasonEn: string;
}

export interface UserBadgesPayload {
  unlocked: UnlockedBadge[];
  showcase: UnlockedBadge[];
  showcaseKeys: string[];
  showBadges: boolean;
  maxShowcase: number;
  hasAny: boolean;
}

type BadgeRule = (db: Db, userId: number) => Promise<UnlockedBadge[]>;

const fullDiscographyRule: BadgeRule = async (db, userId) => {
  const rows = await db.all<{
    artist_id: number;
    artist_name: string;
    artist_slug: string;
    release_id: number;
    total_tracks: number;
    rated_tracks: number;
    release_rating: number | null;
  }>(
    `SELECT
      a.id AS artist_id,
      a.name AS artist_name,
      a.slug AS artist_slug,
      r.id AS release_id,
      COUNT(DISTINCT rs.song_id) AS total_tracks,
      COUNT(DISTINCT CASE WHEN sr.rating IS NOT NULL THEN rs.song_id END) AS rated_tracks,
      rr.rating AS release_rating
    FROM releases r
    JOIN artists a ON a.id = r.artist_id
    JOIN user_artists ua ON ua.artist_id = r.artist_id AND ua.user_id = ?
    LEFT JOIN release_songs rs ON rs.release_id = r.id
    LEFT JOIN song_ratings sr ON sr.song_id = rs.song_id AND sr.user_id = ? AND sr.rating IS NOT NULL
    LEFT JOIN release_ratings rr ON rr.release_id = r.id AND rr.user_id = ?
    WHERE r.category = 'Studio Albums'
      AND r.is_alt_or_secondary = 0
      AND NOT EXISTS (
        SELECT 1 FROM user_hidden_releases uhr WHERE uhr.user_id = ? AND uhr.release_id = r.id
      )
    GROUP BY r.id`,
    [userId, userId, userId, userId]
  );

  const byArtist = new Map<
    number,
    {
      name: string;
      slug: string;
      albums: { totalTracks: number; ratedTracks: number; releaseRating: number | null }[];
    }
  >();

  for (const r of rows) {
    const entry = byArtist.get(r.artist_id) || {
      name: r.artist_name,
      slug: r.artist_slug,
      albums: [],
    };
    entry.albums.push({
      totalTracks: Number(r.total_tracks || 0),
      ratedTracks: Number(r.rated_tracks || 0),
      releaseRating: r.release_rating !== null ? Number(r.release_rating) : null,
    });
    byArtist.set(r.artist_id, entry);
  }

  const unlocked: UnlockedBadge[] = [];
  for (const [, info] of byArtist) {
    const albumCount = info.albums.length;
    const totalStudioTracks = info.albums.reduce((s, a) => s + a.totalTracks, 0);
    if (albumCount < 3 || totalStudioTracks < 25) continue;
    const allDone = info.albums.every(
      (a) => a.totalTracks > 0 && a.ratedTracks >= a.totalTracks && a.releaseRating !== null
    );
    if (allDone) {
      unlocked.push({
        key: `full_discography:${info.slug}`,
        category: 'discography',
        icon: 'crown',
        tier: 'platinum',
        titleUk: `Повна дискографія: ${info.name}`,
        titleEn: `Full Discography: ${info.name}`,
        reasonUk: `Оцінено всі ${albumCount} студійних альбомів і всі ${totalStudioTracks} треків ${info.name}`,
        reasonEn: `Rated all ${albumCount} studio albums and all ${totalStudioTracks} tracks by ${info.name}`,
      });
    }
  }
  return unlocked;
};

const albumCompletionAndQualityRule: BadgeRule = async (db, userId) => {
  const rows = await db.all<{
    release_id: number;
    title: string;
    artist_name: string;
    total_tracks: number;
    rated_tracks: number;
    avg_track_rating: number | null;
    min_track_rating: number | null;
    max_track_rating: number | null;
    release_rating: number | null;
  }>(
    `SELECT
      r.id AS release_id,
      r.title,
      a.name AS artist_name,
      COUNT(DISTINCT rs.song_id) AS total_tracks,
      COUNT(DISTINCT CASE WHEN sr.rating IS NOT NULL THEN rs.song_id END) AS rated_tracks,
      ROUND(AVG(sr.rating), 1) AS avg_track_rating,
      MIN(sr.rating) AS min_track_rating,
      MAX(sr.rating) AS max_track_rating,
      rr.rating AS release_rating
    FROM releases r
    JOIN artists a ON a.id = r.artist_id
    JOIN user_artists ua ON ua.artist_id = r.artist_id AND ua.user_id = ?
    LEFT JOIN release_songs rs ON rs.release_id = r.id
    LEFT JOIN song_ratings sr ON sr.song_id = rs.song_id AND sr.user_id = ? AND sr.rating IS NOT NULL
    LEFT JOIN release_ratings rr ON rr.release_id = r.id AND rr.user_id = ?
    WHERE NOT EXISTS (
      SELECT 1 FROM user_hidden_releases uhr WHERE uhr.user_id = ? AND uhr.release_id = r.id
    )
    GROUP BY r.id`,
    [userId, userId, userId, userId]
  );

  const unlocked: UnlockedBadge[] = [];

  let marathonRel: { title: string; total: number } | null = null;
  let ultraRel: { title: string; total: number } | null = null;
  let flawlessRel: { title: string; avg: number; relRating: number } | null = null;
  let contrastRel: { title: string; max: number; min: number } | null = null;

  for (const r of rows) {
    const total = Number(r.total_tracks || 0);
    const rated = Number(r.rated_tracks || 0);
    const relRating = r.release_rating !== null ? Number(r.release_rating) : null;
    const avg = r.avg_track_rating !== null ? Number(r.avg_track_rating) : null;
    const min = r.min_track_rating !== null ? Number(r.min_track_rating) : null;
    const max = r.max_track_rating !== null ? Number(r.max_track_rating) : null;
    const completed = total > 0 && rated >= total && relRating !== null;

    if (completed && total >= 20 && (!marathonRel || total > marathonRel.total)) {
      marathonRel = { title: r.title, total };
    }
    if (completed && total >= 30 && (!ultraRel || total > ultraRel.total)) {
      ultraRel = { title: r.title, total };
    }
    if (
      completed &&
      total >= 8 &&
      avg !== null &&
      avg >= 90 &&
      relRating !== null &&
      relRating >= 95 &&
      !flawlessRel
    ) {
      flawlessRel = { title: r.title, avg, relRating };
    }
    if (max !== null && min !== null && max >= 90 && min <= 40 && max - min >= 50 && !contrastRel) {
      contrastRel = { title: r.title, max, min };
    }
  }

  if (marathonRel) {
    unlocked.push({
      key: 'marathon_20',
      category: 'album',
      icon: 'flame',
      tier: 'silver',
      titleUk: 'Марафонець (20+)',
      titleEn: 'Marathoner (20+)',
      reasonUk: `Повністю оцінено реліз «${marathonRel.title}» (${marathonRel.total} треків)`,
      reasonEn: `Fully rated "${marathonRel.title}" (${marathonRel.total} tracks)`,
    });
  }

  if (ultraRel) {
    unlocked.push({
      key: 'ultramarathon_30',
      category: 'album',
      icon: 'flame',
      tier: 'gold',
      titleUk: 'Ультрамарафонець (30+)',
      titleEn: 'Ultramarathoner (30+)',
      reasonUk: `Повністю оцінено великий реліз «${ultraRel.title}» (${ultraRel.total} треків)`,
      reasonEn: `Fully rated massive release "${ultraRel.title}" (${ultraRel.total} tracks)`,
    });
  }

  if (flawlessRel) {
    unlocked.push({
      key: 'flawless_album',
      category: 'album',
      icon: 'gem',
      tier: 'gold',
      titleUk: 'Бездоганний альбом',
      titleEn: 'Flawless Album',
      reasonUk: `«${flawlessRel.title}»: оцінка альбому ${flawlessRel.relRating} і середнє треків ${flawlessRel.avg}`,
      reasonEn: `"${flawlessRel.title}": album score ${flawlessRel.relRating} with ${flawlessRel.avg} track avg`,
    });
  }

  if (contrastRel) {
    unlocked.push({
      key: 'contrast_shower',
      category: 'album',
      icon: 'zap',
      tier: 'silver',
      titleUk: 'Контрастний душ',
      titleEn: 'Contrast Shower',
      reasonUk: `В альбомі «${contrastRel.title}» є треки від ${contrastRel.min} до ${contrastRel.max}`,
      reasonEn: `In "${contrastRel.title}" track ratings span from ${contrastRel.min} to ${contrastRel.max}`,
    });
  }

  return unlocked;
};

const historyAndActivityRule: BadgeRule = async (db, userId) => {
  const unlocked: UnlockedBadge[] = [];

  const [reevalRow, duelRow, decadesRow, notesCountRow, artistNotesCountRow] = await Promise.all([
    db.get<{ max_diff: number | null }>(
      `SELECT MAX(ABS(new_rating - old_rating)) AS max_diff
       FROM rating_history
       WHERE user_id = ? AND old_rating IS NOT NULL AND new_rating IS NOT NULL`,
      [userId]
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt
       FROM rating_history
       WHERE user_id = ? AND note = 'Track Duel'`,
      [userId]
    ),
    db.get<{ cnt: number }>(
      `SELECT COUNT(DISTINCT CAST(r.release_year / 10 AS INTEGER) * 10) AS cnt
       FROM release_ratings rr
       JOIN releases r ON r.id = rr.release_id
       WHERE rr.user_id = ? AND rr.rating IS NOT NULL AND r.release_year IS NOT NULL`,
      [userId]
    ),
    db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM notes WHERE user_id = ?`, [userId]),
    db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM artist_notes WHERE user_id = ?`, [userId]),
  ]);

  const maxDiff = reevalRow?.max_diff !== null && reevalRow?.max_diff !== undefined ? Number(reevalRow.max_diff) : 0;
  if (maxDiff >= 20) {
    unlocked.push({
      key: 'reevaluation',
      category: 'activity',
      icon: 'refresh',
      tier: 'bronze',
      titleUk: 'Переосмислення',
      titleEn: 'Re-evaluation',
      reasonUk: `Змінено оцінку на ${maxDiff} балів після повторного прослуховування`,
      reasonEn: `Revised a rating by ${maxDiff} points upon relistening`,
    });
  }

  const decadesCount = Number(decadesRow?.cnt || 0);
  if (decadesCount >= 4) {
    unlocked.push({
      key: 'time_machine',
      category: 'activity',
      icon: 'clock',
      tier: 'silver',
      titleUk: 'Машина часу',
      titleEn: 'Time Machine',
      reasonUk: `Оцінено релізи з ${decadesCount} різних десятиліть`,
      reasonEn: `Rated releases across ${decadesCount} different decades`,
    });
  }

  if (Number(duelRow?.cnt || 0) >= 1) {
    unlocked.push({
      key: 'duelist',
      category: 'activity',
      icon: 'swords',
      tier: 'bronze',
      titleUk: 'Дуелянт',
      titleEn: 'Duelist',
      reasonUk: 'Успішно проведено турнірну дуель треків',
      reasonEn: 'Completed and applied a Song Duel tournament',
    });
  }

  const totalNotes = Number(notesCountRow?.cnt || 0) + Number(artistNotesCountRow?.cnt || 0);
  if (totalNotes >= 20) {
    unlocked.push({
      key: 'chronicler',
      category: 'activity',
      icon: 'feather',
      tier: 'silver',
      titleUk: 'Літописець',
      titleEn: 'Chronicler',
      reasonUk: `Написано ${totalNotes} особистих нотаток до треків, релізів і виконавців`,
      reasonEn: `Wrote ${totalNotes} personal notes across tracks, releases, and artists`,
    });
  }

  return unlocked;
};

const milestonesRule: BadgeRule = async (db, userId) => {
  const row = await db.get<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM song_ratings WHERE user_id = ? AND rating IS NOT NULL`,
    [userId]
  );
  const count = Number(row?.cnt || 0);
  const thresholds: {
    n: number;
    tier: UnlockedBadge['tier'];
  }[] = [
    { n: 100, tier: 'bronze' },
    { n: 250, tier: 'silver' },
    { n: 500, tier: 'gold' },
    { n: 1000, tier: 'platinum' },
  ];

  const unlocked: UnlockedBadge[] = [];
  for (const th of thresholds) {
    if (count >= th.n) {
      unlocked.push({
        key: `milestone_${th.n}`,
        category: 'milestone',
        icon: 'trophy',
        tier: th.tier,
        titleUk: `${th.n} оцінених пісень`,
        titleEn: `${th.n} Rated Songs`,
        reasonUk: `Досягнуто рубіж у ${th.n} оцінених треків`,
        reasonEn: `Reached the milestone of ${th.n} rated tracks`,
      });
    }
  }
  return unlocked;
};

const BADGE_RULES: BadgeRule[] = [
  fullDiscographyRule,
  albumCompletionAndQualityRule,
  historyAndActivityRule,
  milestonesRule,
];

export async function computeUnlockedBadges(db: Db, userId: number): Promise<UnlockedBadge[]> {
  const lists = await Promise.all(BADGE_RULES.map((rule) => rule(db, userId)));
  return lists.flat();
}

export async function checkAndNotifyNewBadges(
  db: Db,
  userId: number,
  onNewBadge: (badge: UnlockedBadge) => Promise<void> | void
): Promise<void> {
  try {
    const userRow = await db.get<{
      telegram_chat_id: string | null;
      telegram_notifications_enabled: number | null;
    }>(
      `SELECT telegram_chat_id, telegram_notifications_enabled FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    if (!userRow?.telegram_chat_id || Number(userRow.telegram_notifications_enabled ?? 1) !== 1) {
      return;
    }

    const knownRows = await db.all<{ badge_key: string }>(
      `SELECT badge_key FROM user_known_badges WHERE user_id = ?`,
      [userId]
    );
    const knownSet = new Set(knownRows.map((r) => r.badge_key));
    const current = await computeUnlockedBadges(db, userId);

    if (knownSet.size === 0) {
      const stmts = [
        {
          sql: `INSERT OR IGNORE INTO user_known_badges (user_id, badge_key) VALUES (?, '__seeded__')`,
          args: [userId],
        },
        ...current.map((b) => ({
          sql: `INSERT OR IGNORE INTO user_known_badges (user_id, badge_key) VALUES (?, ?)`,
          args: [userId, b.key],
        })),
      ];
      await db.batch(stmts);
      return;
    }

    const newlyUnlocked = current.filter((b) => !knownSet.has(b.key));
    if (newlyUnlocked.length === 0) return;

    await db.batch(
      newlyUnlocked.map((b) => ({
        sql: `INSERT OR IGNORE INTO user_known_badges (user_id, badge_key) VALUES (?, ?)`,
        args: [userId, b.key],
      }))
    );

    for (const badge of newlyUnlocked) {
      await onNewBadge(badge);
    }
  } catch {
    // Non-critical notification check
  }
}

export async function getUserBadgesPayload(db: Db, userId: number): Promise<UserBadgesPayload> {
  const [unlocked, userRow, showcaseRows] = await Promise.all([
    computeUnlockedBadges(db, userId),
    db.get<{ show_badges: number | null }>('SELECT show_badges FROM users WHERE id = ?', [userId]),
    db.all<{ badge_key: string; sort_order: number }>(
      'SELECT badge_key, sort_order FROM user_badge_showcase WHERE user_id = ? ORDER BY sort_order ASC',
      [userId]
    ),
  ]);

  const showBadges = userRow?.show_badges === null || userRow?.show_badges === undefined
    ? true
    : Number(userRow.show_badges) === 1;

  if (unlocked.length === 0) {
    return {
      unlocked: [],
      showcase: [],
      showcaseKeys: [],
      showBadges,
      maxShowcase: MAX_SHOWCASE_BADGES,
      hasAny: false,
    };
  }

  const unlockedMap = new Map(unlocked.map((b) => [b.key, b]));
  const validSaved = showcaseRows
    .map((r) => unlockedMap.get(r.badge_key))
    .filter((b): b is UnlockedBadge => Boolean(b))
    .slice(0, MAX_SHOWCASE_BADGES);

  const showcase =
    validSaved.length > 0 ? validSaved : unlocked.slice(0, MAX_SHOWCASE_BADGES);

  return {
    unlocked,
    showcase,
    showcaseKeys: showcase.map((b) => b.key),
    showBadges,
    maxShowcase: MAX_SHOWCASE_BADGES,
    hasAny: true,
  };
}
