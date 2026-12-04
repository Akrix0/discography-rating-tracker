import crypto from 'node:crypto';
import type { Db } from '../db.ts';
import type { TelegramNotifPrefs } from '../types.ts';
import { computeUnlockedBadges, type UnlockedBadge } from './badges.ts';
import { sha256Hex } from './security.ts';

export const DEFAULT_TG_NOTIF_PREFS: TelegramNotifPrefs = {
  dm: true,
  social: true,
  comments: true,
  badges: true,
  weeklyDigest: true,
};

export type TelegramLang = 'uk' | 'en';
export type TelegramNotifCategory = keyof TelegramNotifPrefs;

interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

interface InlineKeyboardMarkup {
  inline_keyboard: InlineButton[][];
}

interface LinkedUserRow {
  id: number;
  slug: string;
  display_name: string;
  telegram_chat_id: string;
  telegram_lang: string | null;
  telegram_notifications_enabled: number | null;
  telegram_notif_prefs_json: string | null;
}

let digestIntervalStarted = false;

export function getTelegramConfig() {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  return {
    botToken,
    botUsername: botUsername || null,
    webhookSecret,
  };
}

export function normalizeTelegramLang(raw: unknown): TelegramLang {
  return String(raw || '').toLowerCase().startsWith('en') ? 'en' : 'uk';
}

export function parseTelegramNotifPrefs(raw: unknown): TelegramNotifPrefs {
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      obj = {};
    }
  } else if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }
  return {
    dm: typeof obj.dm === 'boolean' ? obj.dm : DEFAULT_TG_NOTIF_PREFS.dm,
    social: typeof obj.social === 'boolean' ? obj.social : DEFAULT_TG_NOTIF_PREFS.social,
    comments: typeof obj.comments === 'boolean' ? obj.comments : DEFAULT_TG_NOTIF_PREFS.comments,
    badges: typeof obj.badges === 'boolean' ? obj.badges : DEFAULT_TG_NOTIF_PREFS.badges,
    weeklyDigest:
      typeof obj.weeklyDigest === 'boolean'
        ? obj.weeklyDigest
        : DEFAULT_TG_NOTIF_PREFS.weeklyDigest,
  };
}

export function escapeTelegramHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function getPublicAppUrl(): string | null {
  const raw = (process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || '')
    .trim()
    .replace(/\/+$/, '');
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0'
    ) {
      return null;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return raw;
  } catch {
    return null;
  }
}

export function buildProgressBar(current: number, total: number, width = 10): string {
  if (total <= 0) return '░'.repeat(width);
  const ratio = Math.max(0, Math.min(1, current / total));
  const filled = Math.round(ratio * width);
  return '█'.repeat(filled) + '░'.repeat(Math.max(0, width - filled));
}

function formatReleaseTypeLabel(releaseType: string, lang: TelegramLang): string {
  const mapUk: Record<string, string> = {
    album: 'Альбом',
    deluxe_album: 'Deluxe',
    ep: 'EP',
    single: 'Сингл',
    live: 'Live',
    compilation: 'Збірка',
    demo: 'Демо',
    other: 'Реліз',
  };
  const mapEn: Record<string, string> = {
    album: 'Album',
    deluxe_album: 'Deluxe',
    ep: 'EP',
    single: 'Single',
    live: 'Live',
    compilation: 'Compilation',
    demo: 'Demo',
    other: 'Release',
  };
  return (lang === 'uk' ? mapUk : mapEn)[releaseType] || (lang === 'uk' ? 'Реліз' : 'Release');
}

function isValidHttpsImageUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('https://')) return null;
  return trimmed;
}

async function tgApiCall(method: string, body: Record<string, unknown>): Promise<boolean> {
  if (process.env.NODE_ENV === 'test') return true;
  const { botToken } = getTelegramConfig();
  if (!botToken) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function sendTelegramMessage(
  chatId: string,
  html: string,
  replyMarkup?: InlineKeyboardMarkup
): Promise<boolean> {
  if (!chatId) return false;
  return tgApiCall('sendMessage', {
    chat_id: chatId,
    text: html,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function sendTelegramPhoto(
  chatId: string,
  photoUrl: string | null | undefined,
  captionHtml: string,
  replyMarkup?: InlineKeyboardMarkup
): Promise<boolean> {
  const validPhoto = isValidHttpsImageUrl(photoUrl);
  if (validPhoto) {
    const ok = await tgApiCall('sendPhoto', {
      chat_id: chatId,
      photo: validPhoto,
      caption: captionHtml,
      parse_mode: 'HTML',
      ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
    });
    if (ok) return true;
  }
  return sendTelegramMessage(chatId, captionHtml, replyMarkup);
}

async function editTelegramMessage(
  chatId: string,
  messageId: number,
  html: string,
  replyMarkup?: InlineKeyboardMarkup
): Promise<boolean> {
  return tgApiCall('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text: html,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
    ...(replyMarkup ? { reply_markup: replyMarkup } : {}),
  });
}

async function answerCallbackQuery(callbackQueryId: string, text?: string): Promise<void> {
  if (!callbackQueryId) return;
  await tgApiCall('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  });
}

function mainMenuKeyboard(lang: TelegramLang): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        { text: lang === 'uk' ? '📊 Статистика' : '📊 Stats', callback_data: 'menu:stats' },
        { text: lang === 'uk' ? '🏆 Мій Топ' : '🏆 My Top', callback_data: 'top:tracks:1' },
      ],
      [
        { text: lang === 'uk' ? '🎧 Що далі' : '🎧 Next Up', callback_data: 'next:0' },
        { text: lang === 'uk' ? '🌐 Мова / Language' : '🌐 Language', callback_data: 'menu:lang' },
      ],
    ],
  };
}

function langPickerKeyboard(currentLang: TelegramLang): InlineKeyboardMarkup {
  return {
    inline_keyboard: [
      [
        {
          text: currentLang === 'uk' ? '• Українська' : 'Українська',
          callback_data: 'lang:uk',
        },
        {
          text: currentLang === 'en' ? '• English' : 'English',
          callback_data: 'lang:en',
        },
      ],
    ],
  };
}

const MESSAGES = {
  uk: {
    unlinkedWelcome:
      '<b>Discography &amp; Rating Tracker</b>\n\nЩоб прив’язати Telegram до свого акаунту, відкрийте <b>Налаштування → Безпека</b> на сайті та натисніть <b>«Підключити Telegram»</b>.',
    linkRequired:
      '<b>Акаунт не підключено</b>\n\nСпочатку прив’яжіть Telegram у <b>Налаштування → Безпека</b> на сайті.',
    invalidToken:
      '<b>Недійсне посилання</b>\n\nТермін дії посилання минув або воно вже використане. Згенеруйте нове в <b>Налаштуваннях</b>.',
    alreadyLinked:
      '<b>Telegram вже прив’язаний</b>\n\nЦей Telegram уже підключено до іншого акаунту. Спочатку відв’яжіть його там.',
    linkedWelcome: (name: string) =>
      `<b>Telegram успішно підключено!</b>\n\nАкаунт: <b>${escapeTelegramHtml(name)}</b>\n<blockquote>Доступні команди: /stats, /top, /next, /search, /lang, /reset</blockquote>`,
    menuHome: (name: string) =>
      `<b>Discography &amp; Rating Tracker</b>\n\nВітаємо, <b>${escapeTelegramHtml(name)}</b>!\n<blockquote>Оберіть дію нижче або скористайтеся командами: /stats, /top, /next, /search, /lang, /reset</blockquote>`,
    resetCode: (name: string, code: string) =>
      `<b>Відновлення пароля</b>\n\nАкаунт: <b>${escapeTelegramHtml(name)}</b>\nВаш код (натисніть, щоб скопіювати): <code>${code}</code>\n\nКод дійсний <b>15 хвилин</b>. Якщо ви не надсилали запит — проігноруйте це повідомлення.`,
    langPrompt: (cur: TelegramLang) =>
      `<b>Мова Telegram-бота</b>\n\nПоточна мова: <code>${cur === 'uk' ? 'Українська' : 'English'}</code>\n<blockquote>Це налаштування діє лише для бота і не змінює мову сайту.</blockquote>`,
    langSaved:
      '<b>Мову бота оновлено!</b>\n\nПоточна мова: <code>Українська</code>\nУсі команди та сповіщення бота тепер надходитимуть українською.',
    searchUsage:
      '<b>Швидкий пошук</b>\n\nВкажіть назву треку або релізу:\n<code>/search Hayloft</code>',
    searchEmpty: (q: string) =>
      `<b>Нічого не знайдено</b>\n\nЗа запитом <code>${escapeTelegramHtml(q)}</code> у вашій бібліотеці збігів немає.`,
    noUnratedReleases:
      '<b>Усі студійні релізи оцінено!</b>\n\nУ вашій бібліотеці не залишилося неоцінених студійних альбомів або EP.',
    noTopTracks: 'Ви ще не оцінили жодного треку.',
    noTopReleases: 'Ви ще не оцінили жодного релізу.',
    openProfile: 'Відкрити профіль',
    openOnSite: 'Відкрити на сайті',
    listenSpotify: 'Слухати у Spotify',
    anotherRelease: 'Інший реліз',
    notRated: 'Не оцінено',
  },
  en: {
    unlinkedWelcome:
      '<b>Discography &amp; Rating Tracker</b>\n\nTo link Telegram to your account, open <b>Settings → Security</b> on the website and click <b>"Connect Telegram"</b>.',
    linkRequired:
      '<b>Account not linked</b>\n\nPlease link your Telegram in <b>Settings → Security</b> on the website first.',
    invalidToken:
      '<b>Invalid link</b>\n\nThis link token is invalid or expired. Generate a new one in <b>Settings</b>.',
    alreadyLinked:
      '<b>Telegram already linked</b>\n\nThis Telegram account is already connected to another profile. Unlink it there first.',
    linkedWelcome: (name: string) =>
      `<b>Telegram connected!</b>\n\nAccount: <b>${escapeTelegramHtml(name)}</b>\n<blockquote>Available commands: /stats, /top, /next, /search, /lang, /reset</blockquote>`,
    menuHome: (name: string) =>
      `<b>Discography &amp; Rating Tracker</b>\n\nWelcome back, <b>${escapeTelegramHtml(name)}</b>!\n<blockquote>Choose an action below or use: /stats, /top, /next, /search, /lang, /reset</blockquote>`,
    resetCode: (name: string, code: string) =>
      `<b>Password Reset</b>\n\nAccount: <b>${escapeTelegramHtml(name)}</b>\nYour code (tap to copy): <code>${code}</code>\n\nValid for <b>15 minutes</b>. If you didn’t request this, you can safely ignore this message.`,
    langPrompt: (cur: TelegramLang) =>
      `<b>Telegram Bot Language</b>\n\nCurrent language: <code>${cur === 'uk' ? 'Українська' : 'English'}</code>\n<blockquote>This setting only applies to the bot and does not affect the website language.</blockquote>`,
    langSaved:
      '<b>Bot language updated!</b>\n\nCurrent language: <code>English</code>\nAll bot commands and notifications will now be sent in English.',
    searchUsage:
      '<b>Quick Search</b>\n\nProvide a track or release name:\n<code>/search Hayloft</code>',
    searchEmpty: (q: string) =>
      `<b>No results</b>\n\nNo tracks or releases matched <code>${escapeTelegramHtml(q)}</code> in your library.`,
    noUnratedReleases:
      '<b>All caught up!</b>\n\nYou have no unrated studio albums or EPs left in your library.',
    noTopTracks: 'You haven’t rated any tracks yet.',
    noTopReleases: 'You haven’t rated any releases yet.',
    openProfile: 'Open Profile',
    openOnSite: 'Open on site',
    listenSpotify: 'Listen on Spotify',
    anotherRelease: 'Another release',
    notRated: 'Not rated',
  },
} as const;

async function findLinkedUserByChatId(db: Db, chatId: string): Promise<LinkedUserRow | undefined> {
  return db.get<LinkedUserRow>(
    `SELECT id, slug, display_name, telegram_chat_id, telegram_lang,
            telegram_notifications_enabled, telegram_notif_prefs_json
     FROM users
     WHERE telegram_chat_id = ?
     LIMIT 1`,
    [chatId]
  );
}

async function renderStatsPayload(
  db: Db,
  user: LinkedUserRow,
  lang: TelegramLang
): Promise<{ html: string; replyMarkup?: InlineKeyboardMarkup }> {
  const [songStats, libTotal, relStats, topArtist, badges] = await Promise.all([
    db.get<{ rated_cnt: number; avg_rating: number | null }>(
      `SELECT COUNT(*) AS rated_cnt, AVG(rating) AS avg_rating
       FROM song_ratings
       WHERE user_id = ? AND rating IS NOT NULL`,
      [user.id]
    ),
    db.get<{ total_cnt: number }>(
      `SELECT COUNT(*) AS total_cnt
       FROM songs s
       JOIN user_artists ua ON ua.artist_id = s.artist_id AND ua.user_id = ?`,
      [user.id]
    ),
    db.get<{ rated_cnt: number }>(
      `SELECT COUNT(*) AS rated_cnt
       FROM release_ratings
       WHERE user_id = ? AND rating IS NOT NULL`,
      [user.id]
    ),
    db.get<{ name: string; cnt: number; avg_r: number | null }>(
      `SELECT a.name, COUNT(*) AS cnt, AVG(sr.rating) AS avg_r
       FROM song_ratings sr
       JOIN songs s ON s.id = sr.song_id
       JOIN artists a ON a.id = s.artist_id
       WHERE sr.user_id = ? AND sr.rating IS NOT NULL
       GROUP BY a.id
       ORDER BY cnt DESC, avg_r DESC
       LIMIT 1`,
      [user.id]
    ),
    computeUnlockedBadges(db, user.id),
  ]);

  const ratedSongs = Number(songStats?.rated_cnt || 0);
  const totalSongs = Number(libTotal?.total_cnt || 0);
  const ratedReleases = Number(relStats?.rated_cnt || 0);
  const avgScore =
    songStats?.avg_rating !== null && songStats?.avg_rating !== undefined
      ? Number(songStats.avg_rating).toFixed(1)
      : '—';
  const pct = totalSongs > 0 ? Math.round((ratedSongs / totalSongs) * 100) : 0;
  const bar = buildProgressBar(ratedSongs, totalSongs);
  const topArtistLabel = topArtist
    ? `${escapeTelegramHtml(topArtist.name)} (${Number(topArtist.cnt)})`
    : '—';

  const html =
    lang === 'uk'
      ? `<b>Профіль: ${escapeTelegramHtml(user.display_name)}</b>\n\n` +
        `<code>${bar} ${pct}% (${ratedSongs}/${totalSongs})</code>\n` +
        `<blockquote>` +
        `Треків оцінено: <b>${ratedSongs}</b>\n` +
        `Релізів оцінено: <b>${ratedReleases}</b>\n` +
        `Середній бал: <b>${avgScore}</b>/100\n` +
        `Топ-артист: <b>${topArtistLabel}</b>\n` +
        `Бейджів відкрито: <b>${badges.length}</b>` +
        `</blockquote>`
      : `<b>Profile: ${escapeTelegramHtml(user.display_name)}</b>\n\n` +
        `<code>${bar} ${pct}% (${ratedSongs}/${totalSongs})</code>\n` +
        `<blockquote>` +
        `Tracks rated: <b>${ratedSongs}</b>\n` +
        `Releases rated: <b>${ratedReleases}</b>\n` +
        `Average score: <b>${avgScore}</b>/100\n` +
        `Top artist: <b>${topArtistLabel}</b>\n` +
        `Badges unlocked: <b>${badges.length}</b>` +
        `</blockquote>`;

  const appUrl = getPublicAppUrl();
  const replyMarkup: InlineKeyboardMarkup | undefined = appUrl
    ? {
        inline_keyboard: [[{ text: MESSAGES[lang].openProfile, url: `${appUrl}/u/${user.slug}` }]],
      }
    : undefined;

  return { html, replyMarkup };
}

async function renderTopPayload(
  db: Db,
  user: LinkedUserRow,
  lang: TelegramLang,
  tab: 'tracks' | 'releases',
  page: number
): Promise<{ html: string; replyMarkup: InlineKeyboardMarkup }> {
  const perPage = tab === 'tracks' ? 4 : 5;
  const limit = tab === 'tracks' ? 10 : 5;

  let lines: string[] = [];
  let totalItems = 0;

  if (tab === 'tracks') {
    const rows = await db.all<{
      title: string;
      version_tag: string | null;
      artist_name: string;
      rating: number;
    }>(
      `SELECT s.title, s.version_tag, a.name AS artist_name, sr.rating
       FROM song_ratings sr
       JOIN songs s ON s.id = sr.song_id
       JOIN artists a ON a.id = s.artist_id
       WHERE sr.user_id = ? AND sr.rating IS NOT NULL
       ORDER BY sr.rating DESC, sr.rank_order ASC, s.title ASC
       LIMIT ?`,
      [user.id, limit]
    );
    totalItems = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
    const safePage = Math.max(1, Math.min(page, totalPages));
    const slice = rows.slice((safePage - 1) * perPage, safePage * perPage);
    lines = slice.map((r, idx) => {
      const rank = (safePage - 1) * perPage + idx + 1;
      const ver = r.version_tag ? ` [${escapeTelegramHtml(r.version_tag)}]` : '';
      return `${rank}. <b>${escapeTelegramHtml(r.title)}</b>${ver} — ${escapeTelegramHtml(r.artist_name)} · <code>${Number(r.rating)}/100</code>`;
    });
    const header =
      lang === 'uk'
        ? `<b>Топ-10 треків · ${escapeTelegramHtml(user.display_name)}</b>`
        : `<b>Top 10 Tracks · ${escapeTelegramHtml(user.display_name)}</b>`;
    const body =
      lines.length > 0
        ? `<blockquote>${lines.join('\n')}</blockquote>`
        : `<blockquote>${MESSAGES[lang].noTopTracks}</blockquote>`;
    return {
      html: `${header}\n\n<code>${lang === 'uk' ? 'Сторінка' : 'Page'} ${safePage}/${totalPages}</code>\n${body}`,
      replyMarkup: buildTopKeyboard(lang, 'tracks', safePage, totalPages),
    };
  }

  const rows = await db.all<{
    title: string;
    artist_name: string;
    release_year: number | null;
    rating: number;
  }>(
    `SELECT r.title, a.name AS artist_name, r.release_year, rr.rating
     FROM release_ratings rr
     JOIN releases r ON r.id = rr.release_id
     JOIN artists a ON a.id = r.artist_id
     WHERE rr.user_id = ? AND rr.rating IS NOT NULL
     ORDER BY rr.rating DESC, r.release_year DESC, r.title ASC
     LIMIT ?`,
    [user.id, limit]
  );
  totalItems = rows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / perPage));
  const safePage = Math.max(1, Math.min(page, totalPages));
  const slice = rows.slice((safePage - 1) * perPage, safePage * perPage);
  lines = slice.map((r, idx) => {
    const rank = (safePage - 1) * perPage + idx + 1;
    const yr = r.release_year ? ` (${r.release_year})` : '';
    return `${rank}. <b>${escapeTelegramHtml(r.title)}</b>${yr} — ${escapeTelegramHtml(r.artist_name)} · <code>${Number(r.rating)}/100</code>`;
  });
  const header =
    lang === 'uk'
      ? `<b>Топ-5 релізів · ${escapeTelegramHtml(user.display_name)}</b>`
      : `<b>Top 5 Releases · ${escapeTelegramHtml(user.display_name)}</b>`;
  const body =
    lines.length > 0
      ? `<blockquote>${lines.join('\n')}</blockquote>`
      : `<blockquote>${MESSAGES[lang].noTopReleases}</blockquote>`;

  return {
    html: `${header}\n\n<code>${lang === 'uk' ? 'Сторінка' : 'Page'} ${safePage}/${totalPages}</code>\n${body}`,
    replyMarkup: buildTopKeyboard(lang, 'releases', safePage, totalPages),
  };
}

function buildTopKeyboard(
  lang: TelegramLang,
  activeTab: 'tracks' | 'releases',
  page: number,
  totalPages: number
): InlineKeyboardMarkup {
  const rows: InlineButton[][] = [
    [
      {
        text: activeTab === 'tracks' ? (lang === 'uk' ? '• Треки' : '• Tracks') : (lang === 'uk' ? 'Треки' : 'Tracks'),
        callback_data: 'top:tracks:1',
      },
      {
        text: activeTab === 'releases' ? (lang === 'uk' ? '• Релізи' : '• Releases') : (lang === 'uk' ? 'Релізи' : 'Releases'),
        callback_data: 'top:releases:1',
      },
    ],
  ];

  if (totalPages > 1) {
    const prevPage = page > 1 ? page - 1 : totalPages;
    const nextPage = page < totalPages ? page + 1 : 1;
    rows.push([
      { text: '◀️', callback_data: `top:${activeTab}:${prevPage}` },
      { text: `${page}/${totalPages}`, callback_data: `top:${activeTab}:${page}` },
      { text: '▶️', callback_data: `top:${activeTab}:${nextPage}` },
    ]);
  }

  return { inline_keyboard: rows };
}

async function sendNextUpCard(
  db: Db,
  user: LinkedUserRow,
  chatId: string,
  lang: TelegramLang,
  offset: number
): Promise<void> {
  const candidates = await db.all<{
    id: number;
    slug: string;
    title: string;
    artist_name: string;
    release_year: number | null;
    release_type: string;
    cover_url: string | null;
    spotify_url: string | null;
    track_count: number;
    rated_tracks: number;
  }>(
    `SELECT
      r.id, r.slug, r.title, a.name AS artist_name, r.release_year, r.release_type,
      r.cover_url, r.spotify_url,
      COUNT(DISTINCT rs.song_id) AS track_count,
      COUNT(DISTINCT CASE WHEN sr.rating IS NOT NULL THEN rs.song_id END) AS rated_tracks
    FROM releases r
    JOIN artists a ON a.id = r.artist_id
    JOIN user_artists ua ON ua.artist_id = r.artist_id AND ua.user_id = ?
    LEFT JOIN release_ratings rr ON rr.release_id = r.id AND rr.user_id = ?
    LEFT JOIN release_songs rs ON rs.release_id = r.id
    LEFT JOIN song_ratings sr ON sr.song_id = rs.song_id AND sr.user_id = ? AND sr.rating IS NOT NULL
    WHERE r.category IN ('Studio Albums', 'EPs')
      AND r.is_alt_or_secondary = 0
      AND NOT EXISTS (
        SELECT 1 FROM user_hidden_releases uhr WHERE uhr.user_id = ? AND uhr.release_id = r.id
      )
      AND rr.rating IS NULL
    GROUP BY r.id
    HAVING track_count > 0 AND rated_tracks < track_count
    ORDER BY CASE WHEN r.category = 'Studio Albums' THEN 0 ELSE 1 END, r.release_year ASC, r.id ASC
    LIMIT 25`,
    [user.id, user.id, user.id, user.id]
  );

  if (candidates.length === 0) {
    await sendTelegramMessage(chatId, MESSAGES[lang].noUnratedReleases);
    return;
  }

  const pickIndex = ((offset % candidates.length) + candidates.length) % candidates.length;
  const pick = candidates[pickIndex];
  const yearPart = pick.release_year ? String(pick.release_year) : '—';
  const typeLabel = formatReleaseTypeLabel(pick.release_type, lang);
  const trackCount = Number(pick.track_count || 0);
  const ratedTracks = Number(pick.rated_tracks || 0);
  const tracksLabel = lang === 'uk' ? `${trackCount} треків` : `${trackCount} tracks`;
  const progressLine =
    lang === 'uk'
      ? `Оцінено треків: ${ratedTracks}/${trackCount}`
      : `Tracks rated: ${ratedTracks}/${trackCount}`;

  const caption =
    (lang === 'uk' ? '<b>Що послухати далі</b>\n\n' : '<b>Next Up to Listen</b>\n\n') +
    `<b>${escapeTelegramHtml(pick.title)}</b>\n` +
    `${escapeTelegramHtml(pick.artist_name)}\n` +
    `<code>${yearPart} · ${typeLabel} · ${tracksLabel}</code>\n\n` +
    `<blockquote>${progressLine}</blockquote>`;

  const buttons: InlineButton[][] = [];
  const linkRow: InlineButton[] = [];
  const appUrl = getPublicAppUrl();
  if (appUrl) {
    linkRow.push({ text: MESSAGES[lang].openOnSite, url: `${appUrl}/releases/${pick.slug}` });
  }
  if (pick.spotify_url && pick.spotify_url.startsWith('https://')) {
    linkRow.push({ text: MESSAGES[lang].listenSpotify, url: pick.spotify_url });
  }
  if (linkRow.length > 0) buttons.push(linkRow);
  buttons.push([{ text: MESSAGES[lang].anotherRelease, callback_data: `next:${pickIndex + 1}` }]);

  await sendTelegramPhoto(chatId, pick.cover_url, caption, { inline_keyboard: buttons });
}

async function handleSearchCommand(
  db: Db,
  user: LinkedUserRow,
  chatId: string,
  lang: TelegramLang,
  query: string
): Promise<void> {
  const q = query.trim();
  if (!q) {
    await sendTelegramMessage(chatId, MESSAGES[lang].searchUsage);
    return;
  }

  const like = `%${q.toLowerCase()}%`;
  const [releases, songs] = await Promise.all([
    db.all<{
      slug: string;
      title: string;
      artist_name: string;
      release_year: number | null;
      rating: number | null;
    }>(
      `SELECT r.slug, r.title, a.name AS artist_name, r.release_year, rr.rating
       FROM releases r
       JOIN artists a ON a.id = r.artist_id
       JOIN user_artists ua ON ua.artist_id = r.artist_id AND ua.user_id = ?
       LEFT JOIN release_ratings rr ON rr.release_id = r.id AND rr.user_id = ?
       WHERE LOWER(r.title) LIKE ? OR LOWER(a.name) LIKE ?
       ORDER BY CASE WHEN rr.rating IS NOT NULL THEN 0 ELSE 1 END, r.release_year DESC
       LIMIT 3`,
      [user.id, user.id, like, like]
    ),
    db.all<{
      title: string;
      version_tag: string | null;
      artist_name: string;
      primary_release_slug: string | null;
      rating: number | null;
    }>(
      `SELECT s.title, s.version_tag, a.name AS artist_name, r.slug AS primary_release_slug, sr.rating
       FROM songs s
       JOIN artists a ON a.id = s.artist_id
       JOIN user_artists ua ON ua.artist_id = s.artist_id AND ua.user_id = ?
       LEFT JOIN releases r ON r.id = s.primary_release_id
       LEFT JOIN song_ratings sr ON sr.song_id = s.id AND sr.user_id = ?
       WHERE LOWER(s.title) LIKE ? OR LOWER(a.name) LIKE ?
       ORDER BY CASE WHEN sr.rating IS NOT NULL THEN 0 ELSE 1 END, s.title ASC
       LIMIT 5`,
      [user.id, user.id, like, like]
    ),
  ]);

  const lines: string[] = [];
  const urlButtons: InlineButton[] = [];
  const appUrl = getPublicAppUrl();

  for (const r of releases) {
    if (lines.length >= 5) break;
    const score = r.rating !== null ? `<code>${Number(r.rating)}/100</code>` : `<i>${MESSAGES[lang].notRated}</i>`;
    const yr = r.release_year ? ` (${r.release_year})` : '';
    lines.push(`💿 <b>${escapeTelegramHtml(r.title)}</b>${yr} — ${escapeTelegramHtml(r.artist_name)} · ${score}`);
    if (appUrl && urlButtons.length < 2) {
      urlButtons.push({ text: r.title.slice(0, 24), url: `${appUrl}/releases/${r.slug}` });
    }
  }

  for (const s of songs) {
    if (lines.length >= 5) break;
    const ver = s.version_tag ? ` [${escapeTelegramHtml(s.version_tag)}]` : '';
    const score = s.rating !== null ? `<code>${Number(s.rating)}/100</code>` : `<i>${MESSAGES[lang].notRated}</i>`;
    lines.push(`🎵 <b>${escapeTelegramHtml(s.title)}</b>${ver} — ${escapeTelegramHtml(s.artist_name)} · ${score}`);
    if (appUrl && s.primary_release_slug && urlButtons.length < 2) {
      urlButtons.push({ text: s.title.slice(0, 24), url: `${appUrl}/releases/${s.primary_release_slug}` });
    }
  }

  if (lines.length === 0) {
    await sendTelegramMessage(chatId, MESSAGES[lang].searchEmpty(q));
    return;
  }

  const header =
    lang === 'uk'
      ? `<b>Результати пошуку</b> · <code>${escapeTelegramHtml(q)}</code>`
      : `<b>Search Results</b> · <code>${escapeTelegramHtml(q)}</code>`;
  const replyMarkup: InlineKeyboardMarkup | undefined =
    urlButtons.length > 0 ? { inline_keyboard: [urlButtons] } : undefined;

  await sendTelegramMessage(
    chatId,
    `${header}\n\n<blockquote>${lines.join('\n')}</blockquote>`,
    replyMarkup
  );
}

async function handleResetCommand(db: Db, user: LinkedUserRow, chatId: string, lang: TelegramLang): Promise<void> {
  const code = String(crypto.randomInt(100000, 1000000));
  const codeHash = sha256Hex(code);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
  await db.run('DELETE FROM password_reset_codes WHERE user_id = ? AND expires_at <= ?', [
    user.id,
    nowIso,
  ]);
  await db.run(
    `INSERT INTO password_reset_codes (user_id, code_hash, expires_at) VALUES (?, ?, ?)`,
    [user.id, codeHash, expiresAt]
  );
  await sendTelegramMessage(chatId, MESSAGES[lang].resetCode(user.display_name, code));
}

export async function sendResetCodeToTelegram(
  chatId: string,
  displayName: string,
  code: string,
  lang: TelegramLang
): Promise<boolean> {
  return sendTelegramMessage(chatId, MESSAGES[lang].resetCode(displayName, code));
}

export async function seedKnownBadgesForUser(db: Db, userId: number): Promise<void> {
  try {
    const badges = await computeUnlockedBadges(db, userId);
    const stmts = [
      {
        sql: `INSERT OR IGNORE INTO user_known_badges (user_id, badge_key) VALUES (?, '__seeded__')`,
        args: [userId],
      },
      ...badges.map((b) => ({
        sql: `INSERT OR IGNORE INTO user_known_badges (user_id, badge_key) VALUES (?, ?)`,
        args: [userId, b.key],
      })),
    ];
    await db.batch(stmts);
  } catch {
    // Non-critical seeding failure should never block auth or linking
  }
}

export type TelegramNotificationPayload =
  | {
      kind: 'dm';
      actorName: string;
      preview?: string;
      reactionEmoji?: string;
    }
  | {
      kind: 'social';
      actorName: string;
      actorSlug: string;
      event: 'new_follower' | 'became_friends';
    }
  | {
      kind: 'comments';
      actorName: string;
      ownerSlug: string;
      event: 'rating_comment' | 'comment_reply' | 'rating_reaction' | 'comment_reaction';
      preview?: string;
      emoji?: string;
    }
  | {
      kind: 'badges';
      badge: UnlockedBadge;
    }
  | {
      kind: 'weeklyDigest';
      ratedSongs: number;
      ratedReleases: number;
      avgScore: string;
      topPickText: string | null;
    };

export async function sendTelegramNotification(
  db: Db,
  userId: number,
  category: TelegramNotifCategory,
  payload: TelegramNotificationPayload
): Promise<void> {
  try {
    const user = await db.get<LinkedUserRow>(
      `SELECT id, slug, display_name, telegram_chat_id, telegram_lang,
              telegram_notifications_enabled, telegram_notif_prefs_json
       FROM users WHERE id = ? LIMIT 1`,
      [userId]
    );
    if (!user?.telegram_chat_id) return;
    if (Number(user.telegram_notifications_enabled ?? 1) !== 1) return;
    const prefs = parseTelegramNotifPrefs(user.telegram_notif_prefs_json);
    if (!prefs[category]) return;

    const lang = normalizeTelegramLang(user.telegram_lang);
    const appUrl = getPublicAppUrl();
    let html = '';
    let btnText = '';
    let btnUrl = '';

    if (payload.kind === 'dm') {
      const actor = escapeTelegramHtml(payload.actorName);
      if (payload.reactionEmoji) {
        html =
          lang === 'uk'
            ? `<b>Реакція на повідомлення</b>\n\n<b>${actor}</b> відреагував(ла) ${escapeTelegramHtml(payload.reactionEmoji)}${payload.preview ? `\n<blockquote>${escapeTelegramHtml(payload.preview)}</blockquote>` : ''}`
            : `<b>Message Reaction</b>\n\n<b>${actor}</b> reacted ${escapeTelegramHtml(payload.reactionEmoji)}${payload.preview ? `\n<blockquote>${escapeTelegramHtml(payload.preview)}</blockquote>` : ''}`;
      } else {
        html =
          lang === 'uk'
            ? `<b>Нове повідомлення</b>\n\nВід: <b>${actor}</b>\n<blockquote>${escapeTelegramHtml(payload.preview || '...')}</blockquote>`
            : `<b>New Direct Message</b>\n\nFrom: <b>${actor}</b>\n<blockquote>${escapeTelegramHtml(payload.preview || '...')}</blockquote>`;
      }
      btnText = lang === 'uk' ? 'Відкрити чат' : 'Open chat';
      btnUrl = appUrl ? `${appUrl}/messages` : '';
    } else if (payload.kind === 'social') {
      const actor = escapeTelegramHtml(payload.actorName);
      if (payload.event === 'became_friends') {
        html =
          lang === 'uk'
            ? `<b>Новий друг!</b>\n\n<blockquote>Ви та <b>${actor}</b> тепер підписані одне на одного.</blockquote>`
            : `<b>New Friend!</b>\n\n<blockquote>You and <b>${actor}</b> now follow each other.</blockquote>`;
      } else {
        html =
          lang === 'uk'
            ? `<b>Новий підписник</b>\n\n<blockquote><b>${actor}</b> підписався(лася) на ваш профіль.</blockquote>`
            : `<b>New Follower</b>\n\n<blockquote><b>${actor}</b> started following your profile.</blockquote>`;
      }
      btnText = lang === 'uk' ? 'Профіль' : 'Profile';
      btnUrl = appUrl ? `${appUrl}/u/${payload.actorSlug}` : '';
    } else if (payload.kind === 'comments') {
      const actor = escapeTelegramHtml(payload.actorName);
      const quote = payload.preview ? `\n<blockquote>${escapeTelegramHtml(payload.preview)}</blockquote>` : '';
      if (payload.event === 'comment_reply') {
        html =
          lang === 'uk'
            ? `<b>Відповідь на коментар</b>\n\n<b>${actor}</b> відповів(ла) на ваш коментар.${quote}`
            : `<b>Comment Reply</b>\n\n<b>${actor}</b> replied to your comment.${quote}`;
      } else if (payload.event === 'rating_reaction' || payload.event === 'comment_reaction') {
        html =
          lang === 'uk'
            ? `<b>Нова реакція</b>\n\n<b>${actor}</b> залишив(ла) реакцію ${escapeTelegramHtml(payload.emoji || '')}.${quote}`
            : `<b>New Reaction</b>\n\n<b>${actor}</b> reacted ${escapeTelegramHtml(payload.emoji || '')}.${quote}`;
      } else {
        html =
          lang === 'uk'
            ? `<b>Новий коментар</b>\n\n<b>${actor}</b> прокоментував(ла) вашу оцінку.${quote}`
            : `<b>New Comment</b>\n\n<b>${actor}</b> commented on your rating.${quote}`;
      }
      btnText = lang === 'uk' ? 'Переглянути' : 'View';
      btnUrl = appUrl ? `${appUrl}/u/${payload.ownerSlug}` : '';
    } else if (payload.kind === 'badges') {
      const title = lang === 'uk' ? payload.badge.titleUk : payload.badge.titleEn;
      const reason = lang === 'uk' ? payload.badge.reasonUk : payload.badge.reasonEn;
      html =
        lang === 'uk'
          ? `<b>Відкрито секретний бейдж!</b>\n\n🏆 <b>${escapeTelegramHtml(title)}</b>\n<blockquote>${escapeTelegramHtml(reason)}</blockquote>`
          : `<b>Secret Badge Unlocked!</b>\n\n🏆 <b>${escapeTelegramHtml(title)}</b>\n<blockquote>${escapeTelegramHtml(reason)}</blockquote>`;
      btnText = lang === 'uk' ? 'Профіль' : 'Profile';
      btnUrl = appUrl ? `${appUrl}/u/${user.slug}` : '';
    } else if (payload.kind === 'weeklyDigest') {
      const topLine = payload.topPickText
        ? `\n${lang === 'uk' ? 'Найвища оцінка тижня' : 'Highest rated'}: <b>${escapeTelegramHtml(payload.topPickText)}</b>`
        : '';
      html =
        lang === 'uk'
          ? `<b>Тижневий дайджест</b>\n\n<code>Останні 7 днів</code>\n<blockquote>Треків оцінено: <b>${payload.ratedSongs}</b>\nРелізів оцінено: <b>${payload.ratedReleases}</b>\nСередній бал тижня: <b>${payload.avgScore}</b>/100${topLine}</blockquote>`
          : `<b>Weekly Digest</b>\n\n<code>Past 7 days</code>\n<blockquote>Tracks rated: <b>${payload.ratedSongs}</b>\nReleases rated: <b>${payload.ratedReleases}</b>\nWeekly average: <b>${payload.avgScore}</b>/100${topLine}</blockquote>`;
      btnText = lang === 'uk' ? 'Відкрити профіль' : 'Open Profile';
      btnUrl = appUrl ? `${appUrl}/u/${user.slug}` : '';
    }

    if (!html) return;
    const replyMarkup: InlineKeyboardMarkup | undefined =
      btnText && btnUrl ? { inline_keyboard: [[{ text: btnText, url: btnUrl }]] } : undefined;
    await sendTelegramMessage(String(user.telegram_chat_id), html, replyMarkup);
  } catch {
    // Fire-and-forget: never disrupt core API flow
  }
}

export async function handleTelegramUpdate(
  db: Db,
  update: Record<string, unknown> | null | undefined
): Promise<void> {
  if (!update) return;

  // 1. Callback query handling
  const cb = update.callback_query as Record<string, unknown> | undefined;
  if (cb) {
    const cbId = String(cb.id || '');
    const data = typeof cb.data === 'string' ? cb.data : '';
    const cbMsg = cb.message as Record<string, unknown> | undefined;
    const cbChat = cbMsg?.chat as Record<string, unknown> | undefined;
    const chatId = cbChat?.id !== undefined && cbChat?.id !== null ? String(cbChat.id) : '';
    const messageId = cbMsg?.message_id !== undefined ? Number(cbMsg.message_id) : 0;

    try {
      if (!chatId || !data) return;
      const user = await findLinkedUserByChatId(db, chatId);
      const from = cb.from as Record<string, unknown> | undefined;
      const fallbackLang = normalizeTelegramLang(from?.language_code);
      if (!user) {
        await sendTelegramMessage(chatId, MESSAGES[fallbackLang].linkRequired);
        return;
      }

      const lang = normalizeTelegramLang(user.telegram_lang);

      if (data === 'menu:stats') {
        const { html, replyMarkup } = await renderStatsPayload(db, user, lang);
        await sendTelegramMessage(chatId, html, replyMarkup);
        return;
      }

      if (data === 'menu:lang') {
        await sendTelegramMessage(chatId, MESSAGES[lang].langPrompt(lang), langPickerKeyboard(lang));
        return;
      }

      if (data === 'lang:uk' || data === 'lang:en') {
        const nextLang: TelegramLang = data === 'lang:en' ? 'en' : 'uk';
        await db.run(
          `UPDATE users SET telegram_lang = ?, updated_at = datetime('now') WHERE id = ?`,
          [nextLang, user.id]
        );
        if (messageId > 0) {
          await editTelegramMessage(
            chatId,
            messageId,
            MESSAGES[nextLang].langSaved,
            langPickerKeyboard(nextLang)
          );
        } else {
          await sendTelegramMessage(chatId, MESSAGES[nextLang].langSaved, langPickerKeyboard(nextLang));
        }
        return;
      }

      if (data.startsWith('top:')) {
        const [, tabRaw, pageRaw] = data.split(':');
        const tab = tabRaw === 'releases' ? 'releases' : 'tracks';
        const page = Math.max(1, Number(pageRaw) || 1);
        const { html, replyMarkup } = await renderTopPayload(db, user, lang, tab, page);
        if (messageId > 0) {
          await editTelegramMessage(chatId, messageId, html, replyMarkup);
        } else {
          await sendTelegramMessage(chatId, html, replyMarkup);
        }
        return;
      }

      if (data.startsWith('next:')) {
        const offset = Math.max(0, Number(data.slice(5)) || 0);
        await sendNextUpCard(db, user, chatId, lang, offset);
        return;
      }
    } finally {
      await answerCallbackQuery(cbId);
    }
    return;
  }

  // 2. Message command handling
  const msg = update.message as Record<string, unknown> | undefined;
  const chat = msg?.chat as Record<string, unknown> | undefined;
  const from = msg?.from as Record<string, unknown> | undefined;
  const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
  const chatId = chat?.id !== undefined && chat?.id !== null ? String(chat.id) : '';
  if (!chatId || !text) return;

  const fallbackLang: TelegramLang = String(from?.language_code || '')
    .toLowerCase()
    .startsWith('uk')
    ? 'uk'
    : 'en';

  // Deep-link account connection: /start link_<token>
  const linkMatch = text.match(/^\/start(?:@\w+)?\s+link_([a-f0-9]+)$/i);
  if (linkMatch) {
    const rawToken = linkMatch[1];
    const tokenHash = sha256Hex(rawToken);
    const nowIso = new Date().toISOString();
    await db.run('DELETE FROM telegram_link_tokens WHERE expires_at <= ?', [nowIso]);

    const tokenRow = await db.get<{ user_id: number; expires_at: string }>(
      `SELECT user_id, expires_at FROM telegram_link_tokens WHERE token_hash = ? AND expires_at > ?`,
      [tokenHash, nowIso]
    );
    if (!tokenRow) {
      await sendTelegramMessage(chatId, MESSAGES[fallbackLang].invalidToken);
      return;
    }

    const targetUser = await db.get<{ display_name: string; telegram_lang: string | null }>(
      'SELECT display_name, telegram_lang FROM users WHERE id = ?',
      [tokenRow.user_id]
    );
    await db.run('DELETE FROM telegram_link_tokens WHERE token_hash = ?', [tokenHash]);

    const otherUser = await db.get<{ id: number }>(
      'SELECT id FROM users WHERE telegram_chat_id = ? AND id != ?',
      [chatId, tokenRow.user_id]
    );
    const detectedLang = fallbackLang;
    if (otherUser) {
      await sendTelegramMessage(chatId, MESSAGES[detectedLang].alreadyLinked);
      return;
    }

    await db.run(
      `UPDATE users SET telegram_chat_id = ?, telegram_lang = ?, updated_at = datetime('now') WHERE id = ?`,
      [chatId, detectedLang, tokenRow.user_id]
    );
    await seedKnownBadgesForUser(db, tokenRow.user_id);

    await sendTelegramMessage(
      chatId,
      MESSAGES[detectedLang].linkedWelcome(targetUser?.display_name || 'User'),
      mainMenuKeyboard(detectedLang)
    );
    return;
  }

  const cmdMatch = text.match(/^\/([a-z0-9_]+)(?:@\w+)?(?:\s+([\s\S]*))?$/i);
  if (!cmdMatch) return;
  const cmd = cmdMatch[1].toLowerCase();
  const args = (cmdMatch[2] || '').trim();

  const user = await findLinkedUserByChatId(db, chatId);

  if (cmd === 'start') {
    if (!user) {
      await sendTelegramMessage(chatId, MESSAGES[fallbackLang].unlinkedWelcome);
      return;
    }
    const lang = normalizeTelegramLang(user.telegram_lang);
    await sendTelegramMessage(chatId, MESSAGES[lang].menuHome(user.display_name), mainMenuKeyboard(lang));
    return;
  }

  if (!user) {
    await sendTelegramMessage(chatId, MESSAGES[fallbackLang].linkRequired);
    return;
  }

  const lang = normalizeTelegramLang(user.telegram_lang);

  if (cmd === 'stats') {
    const { html, replyMarkup } = await renderStatsPayload(db, user, lang);
    await sendTelegramMessage(chatId, html, replyMarkup);
  } else if (cmd === 'top') {
    const { html, replyMarkup } = await renderTopPayload(db, user, lang, 'tracks', 1);
    await sendTelegramMessage(chatId, html, replyMarkup);
  } else if (cmd === 'next') {
    await sendNextUpCard(db, user, chatId, lang, 0);
  } else if (cmd === 'search') {
    await handleSearchCommand(db, user, chatId, lang, args);
  } else if (cmd === 'lang') {
    await sendTelegramMessage(chatId, MESSAGES[lang].langPrompt(lang), langPickerKeyboard(lang));
  } else if (cmd === 'reset') {
    await handleResetCommand(db, user, chatId, lang);
  }
}

export async function runWeeklyDigestPass(db: Db): Promise<number> {
  const cutoffIso = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  const candidates = await db.all<LinkedUserRow>(
    `SELECT id, slug, display_name, telegram_chat_id, telegram_lang,
            telegram_notifications_enabled, telegram_notif_prefs_json
     FROM users
     WHERE telegram_chat_id IS NOT NULL
       AND telegram_notifications_enabled = 1
       AND (telegram_last_digest_at IS NULL OR telegram_last_digest_at <= datetime('now', '-7 days'))`
  );

  let sent = 0;
  for (const u of candidates) {
    const prefs = parseTelegramNotifPrefs(u.telegram_notif_prefs_json);
    if (!prefs.weeklyDigest) continue;

    const [songAgg, relAgg, topSong] = await Promise.all([
      db.get<{ cnt: number; avg_r: number | null }>(
        `SELECT COUNT(*) AS cnt, AVG(rating) AS avg_r
         FROM song_ratings
         WHERE user_id = ? AND rating IS NOT NULL AND COALESCE(rated_at, updated_at) >= ?`,
        [u.id, cutoffIso]
      ),
      db.get<{ cnt: number; avg_r: number | null }>(
        `SELECT COUNT(*) AS cnt, AVG(rating) AS avg_r
         FROM release_ratings
         WHERE user_id = ? AND rating IS NOT NULL AND COALESCE(rated_at, updated_at) >= ?`,
        [u.id, cutoffIso]
      ),
      db.get<{ title: string; rating: number }>(
        `SELECT s.title, sr.rating
         FROM song_ratings sr
         JOIN songs s ON s.id = sr.song_id
         WHERE sr.user_id = ? AND sr.rating IS NOT NULL AND COALESCE(sr.rated_at, sr.updated_at) >= ?
         ORDER BY sr.rating DESC, COALESCE(sr.rated_at, sr.updated_at) DESC
         LIMIT 1`,
        [u.id, cutoffIso]
      ),
    ]);

    const ratedSongs = Number(songAgg?.cnt || 0);
    const ratedReleases = Number(relAgg?.cnt || 0);
    if (ratedSongs === 0 && ratedReleases === 0) continue;

    const avgVal = songAgg?.avg_r ?? relAgg?.avg_r;
    const avgScore = avgVal !== null && avgVal !== undefined ? Number(avgVal).toFixed(1) : '—';
    const topPickText = topSong ? `${topSong.title} (${Number(topSong.rating)}/100)` : null;

    await sendTelegramNotification(db, u.id, 'weeklyDigest', {
      kind: 'weeklyDigest',
      ratedSongs,
      ratedReleases,
      avgScore,
      topPickText,
    });
    await db.run(`UPDATE users SET telegram_last_digest_at = datetime('now') WHERE id = ?`, [u.id]);
    sent++;
  }
  return sent;
}

export async function initTelegramBot(getDbFn: () => Promise<Db>): Promise<void> {
  if (process.env.NODE_ENV === 'test') return;
  const { botToken } = getTelegramConfig();
  if (!botToken) return;

  const commandsUk = [
    { command: 'start', description: 'Прив’язати акаунт / Головне меню' },
    { command: 'stats', description: 'Моя статистика профілю' },
    { command: 'top', description: 'Топ треків та альбомів' },
    { command: 'next', description: 'Що послухати далі' },
    { command: 'search', description: 'Пошук треку або релізу' },
    { command: 'lang', description: 'Змінити мову бота (UA / EN)' },
    { command: 'reset', description: 'Отримати код скидання пароля' },
  ];
  const commandsEn = [
    { command: 'start', description: 'Link account / Main menu' },
    { command: 'stats', description: 'My profile statistics' },
    { command: 'top', description: 'Top tracks and releases' },
    { command: 'next', description: 'What to listen next' },
    { command: 'search', description: 'Search a track or release' },
    { command: 'lang', description: 'Change bot language (UA / EN)' },
    { command: 'reset', description: 'Get password reset code' },
  ];

  void Promise.allSettled([
    tgApiCall('setMyCommands', { commands: commandsUk, language_code: 'uk' }),
    tgApiCall('setMyCommands', { commands: commandsEn }),
    tgApiCall('setMyDescription', {
      language_code: 'uk',
      description:
        'Компаньйон для Discography & Rating Tracker: статистика профілю, топи треків, рекомендації що послухати далі, пошук, push-сповіщення та швидке скидання пароля.',
    }),
    tgApiCall('setMyDescription', {
      description:
        'Companion bot for Discography & Rating Tracker: profile stats, top tracks & albums, Next Up recommendations, library search, push notifications, and password reset codes.',
    }),
    tgApiCall('setMyShortDescription', {
      language_code: 'uk',
      short_description: 'Компаньйон для Discography & Rating Tracker: топи, статистика та сповіщення.',
    }),
    tgApiCall('setMyShortDescription', {
      short_description: 'Companion for Discography & Rating Tracker: stats, tops & alerts.',
    }),
  ]);

  if (!digestIntervalStarted) {
    digestIntervalStarted = true;
    const runPass = async () => {
      try {
        const db = await getDbFn();
        await runWeeklyDigestPass(db);
      } catch {
        // Non-critical background digest
      }
    };
    setTimeout(() => void runPass(), 60 * 1000).unref();
    setInterval(() => void runPass(), 6 * 60 * 60 * 1000).unref();
  }
}
