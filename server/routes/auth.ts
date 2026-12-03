import crypto from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { allocateUniqueUserSlug, type Db } from '../db.ts';
import {
  createRateLimiter,
  DUMMY_SCRYPT_HASH,
  generateSecureToken,
  getAdminEmail,
  getAdminUsername,
  hashPassword,
  isAdminConfigured,
  isStrictAdminRow,
  sanitizeAvatarInput,
  sha256Hex,
  slugifyNickname,
  verifyAdminUnlockCookieValue,
  verifyPassword,
} from '../services/security.ts';
import type { UserDTO, VisibilityMode } from '../types.ts';

export const SESSION_COOKIE_NAME = 'dtr_session';
export const ADMIN_UNLOCK_COOKIE_NAME = 'dtr_admin_unlock';
const GOOGLE_STATE_COOKIE_NAME = 'dtr_google_state';
const SESSION_TTL_DAYS = 30;
const MAX_EMAIL_LEN = 254;
const MAX_PASSWORD_LEN = 256;

function getGoogleOAuthConfig(req?: Request) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  let redirectUri = '';
  if (req) {
    const protoHeader = String(req.get('x-forwarded-proto') || '').split(',')[0].trim();
    const proto = protoHeader || req.protocol || 'http';
    const host = String(req.get('x-forwarded-host') || req.get('host') || '').trim();
    if (host) {
      redirectUri = `${proto}://${host}/api/auth/google/callback`;
    }
  }
  return {
    enabled: Boolean(clientId && clientSecret),
    clientId,
    clientSecret,
    redirectUri,
  };
}

function getTelegramConfig() {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@/, '');
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  return {
    botToken,
    botUsername: botUsername || null,
    webhookSecret,
  };
}

function normalizeBotLang(raw: unknown): 'uk' | 'en' {
  return String(raw || '').toLowerCase().startsWith('en') ? 'en' : 'uk';
}

function escapeTelegramHtml(raw: string): string {
  return raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const TG_MESSAGES = {
  uk: {
    welcome:
      '<b>Discography &amp; Rating Tracker</b>\n\nЩоб прив’язати Telegram до свого акаунту, відкрийте <b>Налаштування → Безпека</b> на сайті та натисніть <b>«Підключити Telegram»</b>.',
    invalidToken:
      'Посилання для прив’язки недійсне або його термін дії минув.\n\nПоверніться в <b>Налаштування</b> на сайті та згенеруйте нове посилання.',
    alreadyLinked:
      'Цей Telegram уже прив’язано до іншого акаунту.\n\nСпочатку відв’яжіть його в Налаштуваннях того акаунту.',
    linkedSuccess: (name: string) =>
      `<b>Telegram успішно підключено!</b>\n\nАкаунт: <b>${escapeTelegramHtml(name)}</b>\nТепер ви зможете автоматично отримувати одноразові коди для відновлення пароля прямо в цей чат.`,
    resetCode: (name: string, code: string) =>
      `<b>Відновлення пароля</b>\n\nАкаунт: <b>${escapeTelegramHtml(name)}</b>\nВаш код (натисніть, щоб скопіювати): <code>${code}</code>\n\nКод дійсний <b>15 хвилин</b>. Якщо ви не надсилали запит — просто проігноруйте це повідомлення.`,
  },
  en: {
    welcome:
      '<b>Discography &amp; Rating Tracker</b>\n\nTo link Telegram to your account, open <b>Settings → Security</b> on the website and click <b>"Connect Telegram"</b>.',
    invalidToken:
      'This link token is invalid or has expired.\n\nGo back to <b>Settings</b> on the website and generate a new link.',
    alreadyLinked:
      'This Telegram account is already linked to another profile.\n\nUnlink it in that account’s Settings first.',
    linkedSuccess: (name: string) =>
      `<b>Telegram connected!</b>\n\nAccount: <b>${escapeTelegramHtml(name)}</b>\nYou will now receive one-time password reset codes directly in this chat.`,
    resetCode: (name: string, code: string) =>
      `<b>Password Reset</b>\n\nAccount: <b>${escapeTelegramHtml(name)}</b>\nYour code (tap to copy): <code>${code}</code>\n\nValid for <b>15 minutes</b>. If you didn’t request this, you can safely ignore this message.`,
  },
} as const;

async function sendTelegramMessage(chatId: string, text: string): Promise<boolean> {
  if (process.env.NODE_ENV === 'test') return true;
  const { botToken } = getTelegramConfig();
  if (!botToken || !chatId) return false;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function handleTelegramUpdate(db: Db, update: Record<string, unknown> | null | undefined) {
  const msg = update?.message as Record<string, unknown> | undefined;
  const chat = msg?.chat as Record<string, unknown> | undefined;
  const from = msg?.from as Record<string, unknown> | undefined;
  const text = typeof msg?.text === 'string' ? msg.text.trim() : '';
  const chatId = chat?.id !== undefined && chat?.id !== null ? String(chat.id) : '';
  if (!chatId || !text) return;

  const fallbackLang: 'uk' | 'en' = String(from?.language_code || '')
    .toLowerCase()
    .startsWith('uk')
    ? 'uk'
    : 'en';

  const match = text.match(/^\/start(?:@\w+)?\s+link_([a-f0-9]+)$/i);
  if (!match) {
    if (text.startsWith('/start')) {
      const linkedUser = await db.get<{ preferred_lang: string | null }>(
        'SELECT preferred_lang FROM users WHERE telegram_chat_id = ? LIMIT 1',
        [chatId]
      );
      const lang = linkedUser?.preferred_lang
        ? normalizeBotLang(linkedUser.preferred_lang)
        : fallbackLang;
      await sendTelegramMessage(chatId, TG_MESSAGES[lang].welcome);
    }
    return;
  }

  const rawToken = match[1];
  const tokenHash = sha256Hex(rawToken);
  const nowIso = new Date().toISOString();
  await db.run('DELETE FROM telegram_link_tokens WHERE expires_at <= ?', [nowIso]);

  const tokenRow = await db.get<{ user_id: number; expires_at: string }>(
    `SELECT user_id, expires_at FROM telegram_link_tokens WHERE token_hash = ? AND expires_at > ?`,
    [tokenHash, nowIso]
  );

  if (!tokenRow) {
    await sendTelegramMessage(chatId, TG_MESSAGES[fallbackLang].invalidToken);
    return;
  }

  const targetUser = await db.get<{ display_name: string; preferred_lang: string | null }>(
    'SELECT display_name, preferred_lang FROM users WHERE id = ?',
    [tokenRow.user_id]
  );
  const lang = targetUser?.preferred_lang
    ? normalizeBotLang(targetUser.preferred_lang)
    : fallbackLang;

  await db.run('DELETE FROM telegram_link_tokens WHERE token_hash = ?', [tokenHash]);

  const otherUser = await db.get<{ id: number }>(
    'SELECT id FROM users WHERE telegram_chat_id = ? AND id != ?',
    [chatId, tokenRow.user_id]
  );
  if (otherUser) {
    await sendTelegramMessage(chatId, TG_MESSAGES[lang].alreadyLinked);
    return;
  }

  await db.run(
    `UPDATE users SET telegram_chat_id = ?, updated_at = datetime('now') WHERE id = ?`,
    [chatId, tokenRow.user_id]
  );

  await sendTelegramMessage(
    chatId,
    TG_MESSAGES[lang].linkedSuccess(targetUser?.display_name || 'User')
  );
}

declare global {
  namespace Express {
    interface Request {
      user?: UserDTO;
      sessionIdHash?: string;
    }
  }
}

function cookieOptions(maxAgeMs: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    maxAge: maxAgeMs,
    path: '/',
  };
}

function parseVisibility(raw: unknown, fallback: VisibilityMode): VisibilityMode {
  return raw === 'everyone' || raw === 'friends' || raw === 'selected' || raw === 'nobody'
    ? raw
    : fallback;
}

function mapUserRow(r: Record<string, unknown>): UserDTO {
  return {
    id: Number(r.id),
    slug: r.slug ? String(r.slug) : slugifyNickname(String(r.display_name || '')),
    email: String(r.email),
    displayName: String(r.display_name),
    avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
    bio: r.bio ? String(r.bio) : '',
    ratingsVisibility: parseVisibility(r.ratings_visibility, 'everyone'),
    notesVisibility: parseVisibility(r.notes_visibility, 'nobody'),
    connectionsVisibility: parseVisibility(r.connections_visibility, 'everyone'),
    createdAt: String(r.created_at),
    isAdmin: isStrictAdminRow(r),
    hasPassword: Boolean(r.password_hash),
    googleLinked: Boolean(r.google_id),
    telegramLinked: Boolean(r.telegram_chat_id),
  };
}

async function createSessionForUser(
  db: Db,
  userId: number,
  req: Request,
  res: Response
): Promise<void> {
  const rawToken = generateSecureToken(32);
  const tokenHash = sha256Hex(rawToken);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + SESSION_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const ua = String(req.get('user-agent') || '').slice(0, 250);

  // Clean up expired sessions opportunistically
  await db.run('DELETE FROM sessions WHERE expires_at <= ?', [nowIso]);
  await db.run(
    `INSERT INTO sessions (id, user_id, user_agent, expires_at) VALUES (?, ?, ?, ?)`,
    [tokenHash, userId, ua, expiresAt]
  );

  res.cookie(SESSION_COOKIE_NAME, rawToken, cookieOptions(SESSION_TTL_DAYS * 24 * 60 * 60 * 1000));
}

export function attachUserMiddleware(getDbFn: () => Promise<Db>) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const rawToken = req.cookies?.[SESSION_COOKIE_NAME];
      if (!rawToken || typeof rawToken !== 'string') {
        next();
        return;
      }
      const db = await getDbFn();
      const tokenHash = sha256Hex(rawToken);
      const row = await db.get<Record<string, unknown>>(
        `SELECT u.*, s.expires_at
         FROM sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.id = ? AND s.expires_at > ?`,
        [tokenHash, new Date().toISOString()]
      );
      if (row) {
        req.user = mapUserRow(row);
        req.sessionIdHash = tokenHash;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Необхідна авторизація. Будь ласка, увійдіть в акаунт.' });
    return;
  }
  next();
}

export function requireAdmin(getDbFn: () => Promise<Db>) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.user || !req.user.isAdmin) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const db = await getDbFn();
      const row = await db.get<Record<string, unknown>>(
        `SELECT id, email, slug, display_name, password_hash, is_admin FROM users WHERE id = ?`,
        [req.user.id]
      );
      if (!isStrictAdminRow(row)) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireAdminUnlocked(getDbFn: () => Promise<Db>) {
  const adminCheck = requireAdmin(getDbFn);
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    await adminCheck(req, res, () => {
      const token = req.cookies?.[ADMIN_UNLOCK_COOKIE_NAME];
      const verified = verifyAdminUnlockCookieValue(token, req.user!.id);
      if (!verified.valid) {
        res.status(403).json({
          error: 'Введіть пароль адміністратора для доступу до панелі.',
          code: 'ADMIN_LOCKED',
        });
        return;
      }
      next();
    });
  };
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeRecoveryCode(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

async function generateRecoveryCodesForUser(db: Db, userId: number): Promise<string[]> {
  await db.run(`DELETE FROM user_recovery_codes WHERE user_id = ?`, [userId]);
  const plainCodes: string[] = [];
  const now = new Date().toISOString();
  for (let i = 0; i < 8; i++) {
    let raw = '';
    for (let j = 0; j < 8; j++) {
      raw += RECOVERY_ALPHABET[crypto.randomInt(RECOVERY_ALPHABET.length)];
    }
    const formatted = `${raw.slice(0, 4)}-${raw.slice(4)}`;
    plainCodes.push(formatted);
    await db.run(
      `INSERT INTO user_recovery_codes (user_id, code_hash, created_at) VALUES (?, ?, ?)`,
      [userId, sha256Hex(normalizeRecoveryCode(formatted)), now]
    );
  }
  return plainCodes;
}

export function createAuthRouter(getDbFn: () => Promise<Db>) {
  const router = express.Router();

  const authRateLimit = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 30,
    message: 'Забагато спроб входу або реєстрації. Зачекайте 15 хвилин.',
  });

  router.get('/me', (req, res) => {
    res.json({ user: req.user || null });
  });

  router.get('/providers', (req, res) => {
    const google = getGoogleOAuthConfig(req);
    const tg = getTelegramConfig();
    res.json({
      googleEnabled: google.enabled,
      telegramBotUsername: tg.botUsername,
    });
  });

  router.get('/google', (req, res) => {
    const cfg = getGoogleOAuthConfig(req);
    if (!cfg.enabled || !cfg.redirectUri) {
      res.redirect('/login?oauthError=google_not_configured');
      return;
    }
    const state = generateSecureToken(24);
    res.cookie(GOOGLE_STATE_COOKIE_NAME, sha256Hex(state), cookieOptions(10 * 60 * 1000));
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('client_id', cfg.clientId);
    url.searchParams.set('redirect_uri', cfg.redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('prompt', 'select_account');
    res.redirect(url.toString());
  });

  router.get('/google/callback', async (req, res) => {
    const cfg = getGoogleOAuthConfig(req);
    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    const cookieHash =
      typeof req.cookies?.[GOOGLE_STATE_COOKIE_NAME] === 'string'
        ? req.cookies[GOOGLE_STATE_COOKIE_NAME]
        : '';
    res.clearCookie(GOOGLE_STATE_COOKIE_NAME, { path: '/' });

    if (!cfg.enabled || !cfg.redirectUri || !code || !state || !cookieHash) {
      res.redirect('/login?oauthError=google_failed');
      return;
    }

    const expectedBuf = Buffer.from(cookieHash, 'utf8');
    const actualBuf = Buffer.from(sha256Hex(state), 'utf8');
    if (
      expectedBuf.length !== actualBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, actualBuf)
    ) {
      res.redirect('/login?oauthError=google_failed');
      return;
    }

    try {
      const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: cfg.clientId,
          client_secret: cfg.clientSecret,
          redirect_uri: cfg.redirectUri,
          grant_type: 'authorization_code',
        }),
      });
      if (!tokenRes.ok) {
        res.redirect('/login?oauthError=google_failed');
        return;
      }
      const tokenJson = (await tokenRes.json()) as { access_token?: string };
      if (!tokenJson.access_token) {
        res.redirect('/login?oauthError=google_failed');
        return;
      }

      const infoRes = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      if (!infoRes.ok) {
        res.redirect('/login?oauthError=google_failed');
        return;
      }
      const info = (await infoRes.json()) as {
        sub?: string;
        email?: string;
        email_verified?: boolean;
        name?: string;
        picture?: string;
      };
      const googleSub = typeof info.sub === 'string' ? info.sub.trim() : '';
      const email = typeof info.email === 'string' ? info.email.trim().toLowerCase() : '';
      if (!googleSub || !email) {
        res.redirect('/login?oauthError=google_failed');
        return;
      }

      const db = await getDbFn();
      let userRow = await db.get<Record<string, unknown>>(
        'SELECT * FROM users WHERE google_id = ? LIMIT 1',
        [googleSub]
      );
      if (!userRow) {
        userRow = await db.get<Record<string, unknown>>(
          'SELECT * FROM users WHERE lower(email) = ? LIMIT 1',
          [email]
        );
      }

      const picture =
        typeof info.picture === 'string' && info.picture.startsWith('https://')
          ? info.picture
          : null;

      let userId: number;
      if (userRow) {
        userId = Number(userRow.id);
        await db.run(
          `UPDATE users
           SET google_id = COALESCE(google_id, ?),
               avatar_url = COALESCE(avatar_url, ?),
               email_verified = 1,
               updated_at = datetime('now')
           WHERE id = ?`,
          [googleSub, picture, userId]
        );
      } else {
        const displayName = (typeof info.name === 'string' && info.name.trim()) || email.split('@')[0];
        const clipped = displayName.slice(0, 60);
        const ins = await db.run(
          `INSERT INTO users (email, display_name, password_hash, email_verified, google_id, avatar_url)
           VALUES (?, ?, '', 1, ?, ?)`,
          [email, clipped, googleSub, picture]
        );
        userId = ins.lastInsertRowid;
        const slug = await allocateUniqueUserSlug(db, clipped, userId);
        await db.run('UPDATE users SET slug = ? WHERE id = ?', [slug, userId]);
        if (
          isAdminConfigured() &&
          email === getAdminEmail() &&
          (slug.toLowerCase() === getAdminUsername() ||
            clipped.trim().toLowerCase() === getAdminUsername())
        ) {
          await db.run('UPDATE users SET is_admin = 1 WHERE id = ?', [userId]);
        }
      }

      await createSessionForUser(db, userId, req, res);
      res.redirect('/');
    } catch {
      res.redirect('/login?oauthError=google_failed');
    }
  });

  router.post('/telegram/link-start', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const tg = getTelegramConfig();
    if (!tg.botUsername) {
      res.status(503).json({ error: 'Telegram-бота ще не налаштовано на сервері.' });
      return;
    }
    const userId = req.user!.id;
    if (req.body?.lang === 'uk' || req.body?.lang === 'en') {
      await db.run('UPDATE users SET preferred_lang = ? WHERE id = ?', [req.body.lang, userId]);
    }
    const rawToken = generateSecureToken(24);
    const tokenHash = sha256Hex(rawToken);
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
    await db.run('DELETE FROM telegram_link_tokens WHERE user_id = ? OR expires_at <= ?', [
      userId,
      new Date().toISOString(),
    ]);
    await db.run(
      `INSERT INTO telegram_link_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)`,
      [tokenHash, userId, expiresAt]
    );
    res.json({
      deepLink: `https://t.me/${tg.botUsername}?start=link_${rawToken}`,
      botUsername: tg.botUsername,
      expiresInSec: 600,
    });
  });

  router.post('/telegram/webhook', async (req, res) => {
    const tg = getTelegramConfig();
    if (!tg.webhookSecret) {
      res.status(503).json({ error: 'Telegram webhook secret is not configured.' });
      return;
    }
    const headerSecret = String(req.get('x-telegram-bot-api-secret-token') || '');
    const a = Buffer.from(headerSecret, 'utf8');
    const b = Buffer.from(tg.webhookSecret, 'utf8');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      res.status(403).json({ error: 'Invalid Telegram webhook secret.' });
      return;
    }
    const db = await getDbFn();
    await handleTelegramUpdate(db, req.body);
    res.json({ ok: true });
  });

  router.delete('/telegram/unlink', requireAuth, async (req, res) => {
    const db = await getDbFn();
    await db.run(
      `UPDATE users SET telegram_chat_id = NULL, updated_at = datetime('now') WHERE id = ?`,
      [req.user!.id]
    );
    res.json({ ok: true });
  });

  router.post('/forgot-password', authRateLimit, async (req, res) => {
    const db = await getDbFn();
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (EMAIL_REGEX.test(email) && email.length <= MAX_EMAIL_LEN) {
      const userRow = await db.get<{
        id: number;
        display_name: string;
        telegram_chat_id: string | null;
        preferred_lang: string | null;
      }>(
        `SELECT id, display_name, telegram_chat_id, preferred_lang FROM users WHERE lower(email) = ? LIMIT 1`,
        [email]
      );
      if (userRow?.telegram_chat_id) {
        const code = String(crypto.randomInt(100000, 1000000));
        const codeHash = sha256Hex(code);
        const nowIso = new Date().toISOString();
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
        await db.run('DELETE FROM password_reset_codes WHERE user_id = ? AND expires_at <= ?', [
          userRow.id,
          nowIso,
        ]);
        await db.run(
          `INSERT INTO password_reset_codes (user_id, code_hash, expires_at) VALUES (?, ?, ?)`,
          [userRow.id, codeHash, expiresAt]
        );
        const lang =
          req.body?.lang === 'uk' || req.body?.lang === 'en'
            ? (req.body.lang as 'uk' | 'en')
            : normalizeBotLang(userRow.preferred_lang);
        await sendTelegramMessage(
          String(userRow.telegram_chat_id),
          TG_MESSAGES[lang].resetCode(userRow.display_name, code)
        );
      }
    }
    res.json({ ok: true });
  });

  router.post('/reset-password/confirm', authRateLimit, async (req, res) => {
    const db = await getDbFn();
    const newPassword = String(req.body?.newPassword || '');
    const resetToken = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
    const email = String(req.body?.email || '').trim().toLowerCase();
    const code = String(req.body?.code || '').trim();

    if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LEN) {
      res.status(400).json({ error: 'Новий пароль повинен містити від 8 до 256 символів.' });
      return;
    }

    const nowIso = new Date().toISOString();
    let targetUserId: number | null = null;
    let codeRowId: number | null = null;

    if (resetToken) {
      const tokenHash = sha256Hex(resetToken);
      const row = await db.get<{ id: number; user_id: number }>(
        `SELECT id, user_id FROM password_reset_codes
         WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?
         ORDER BY id DESC LIMIT 1`,
        [tokenHash, nowIso]
      );
      if (row) {
        targetUserId = Number(row.user_id);
        codeRowId = Number(row.id);
      }
    } else {
      if (!EMAIL_REGEX.test(email) || !/^\d{6}$/.test(code)) {
        res.status(400).json({ error: 'Введіть коректну пошту та 6-значний код.' });
        return;
      }
      const userRow = await db.get<{ id: number }>(
        `SELECT id FROM users WHERE lower(email) = ? LIMIT 1`,
        [email]
      );
      if (userRow) {
        const row = await db.get<{ id: number }>(
          `SELECT id FROM password_reset_codes
           WHERE user_id = ? AND code_hash = ? AND used_at IS NULL AND expires_at > ?
           ORDER BY id DESC LIMIT 1`,
          [userRow.id, sha256Hex(code), nowIso]
        );
        if (row) {
          targetUserId = Number(userRow.id);
          codeRowId = Number(row.id);
        }
      }
    }

    if (!targetUserId || !codeRowId) {
      res.status(401).json({ error: 'Невірний або прострочений код чи посилання відновлення.' });
      return;
    }

    const nextHash = await hashPassword(newPassword);
    await db.run(`UPDATE password_reset_codes SET used_at = ? WHERE id = ?`, [nowIso, codeRowId]);
    await db.run(
      `UPDATE users SET password_hash = ?, failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`,
      [nextHash, targetUserId]
    );
    await db.run(`DELETE FROM sessions WHERE user_id = ?`, [targetUserId]);

    res.json({ ok: true });
  });

  router.post('/register', authRateLimit, async (req, res) => {
    const db = await getDbFn();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const displayName = String(req.body?.displayName || '').trim() || email.split('@')[0];

    if (!EMAIL_REGEX.test(email) || email.length > MAX_EMAIL_LEN) {
      res.status(400).json({ error: 'Введіть коректну електронну пошту.' });
      return;
    }
    if (password.length < 8 || password.length > MAX_PASSWORD_LEN) {
      res.status(400).json({ error: 'Пароль повинен містити від 8 до 256 символів.' });
      return;
    }

    const existing = await db.get<{ id: number }>('SELECT id FROM users WHERE email = ?', [email]);
    if (existing) {
      res.status(409).json({ error: 'Акаунт із такою поштою вже існує.' });
      return;
    }

    const passwordHash = await hashPassword(password);
    const ins = await db.run(
      `INSERT INTO users (email, display_name, password_hash, email_verified)
       VALUES (?, ?, ?, 0)`,
      [email, displayName.slice(0, 60), passwordHash]
    );

    const userId = ins.lastInsertRowid;
    const slug = await allocateUniqueUserSlug(db, displayName.slice(0, 60), userId);
    await db.run('UPDATE users SET slug = ? WHERE id = ?', [slug, userId]);
    if (
      isAdminConfigured() &&
      email === getAdminEmail() &&
      (slug.toLowerCase() === getAdminUsername() ||
        displayName.trim().toLowerCase() === getAdminUsername())
    ) {
      await db.run('UPDATE users SET is_admin = 1 WHERE id = ?', [userId]);
    }
    await createSessionForUser(db, userId, req, res);

    const created = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', [userId]);
    res.status(201).json({ user: mapUserRow(created!) });
  });

  router.post('/login', authRateLimit, async (req, res) => {
    const db = await getDbFn();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password || email.length > MAX_EMAIL_LEN || password.length > MAX_PASSWORD_LEN) {
      res.status(400).json({ error: 'Введіть коректну електронну пошту та пароль.' });
      return;
    }

    const userRow = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE email = ?', [
      email,
    ]);
    if (!userRow) {
      // Constant-time mitigation against timing-based email enumeration
      await verifyPassword(password, DUMMY_SCRYPT_HASH);
      res.status(401).json({ error: 'Невірна пошта або пароль.' });
      return;
    }

    if (userRow.locked_until && String(userRow.locked_until) > new Date().toISOString()) {
      res.status(423).json({
        error: 'Акаунт тимчасово заблоковано через серію невдалих спроб. Спробуйте через 15 хвилин.',
      });
      return;
    }

    const storedHash = userRow.password_hash ? String(userRow.password_hash) : '';
    const valid = await verifyPassword(password, storedHash);
    if (!valid) {
      const nextAttempts = Number(userRow.failed_login_attempts || 0) + 1;
      const lockedUntil =
        nextAttempts >= 7 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
      await db.run(
        `UPDATE users SET failed_login_attempts = ?, locked_until = ? WHERE id = ?`,
        [nextAttempts, lockedUntil, Number(userRow.id)]
      );
      res.status(401).json({ error: 'Невірна пошта або пароль.' });
      return;
    }

    await db.run(
      `UPDATE users SET failed_login_attempts = 0, locked_until = NULL, updated_at = datetime('now') WHERE id = ?`,
      [Number(userRow.id)]
    );

    await createSessionForUser(db, Number(userRow.id), req, res);
    res.json({ user: mapUserRow(userRow) });
  });

  router.post('/logout', async (req, res) => {
    const db = await getDbFn();
    if (req.sessionIdHash) {
      await db.run('DELETE FROM sessions WHERE id = ?', [req.sessionIdHash]);
    }
    await db.run('DELETE FROM sessions WHERE expires_at <= ?', [new Date().toISOString()]);
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.clearCookie(ADMIN_UNLOCK_COOKIE_NAME, { path: '/api/admin' });
    res.json({ ok: true });
  });

  router.put('/profile', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const displayName =
      req.body?.displayName !== undefined ? String(req.body.displayName).trim() : undefined;
    const bio = req.body?.bio !== undefined ? String(req.body.bio).trim().slice(0, 500) : undefined;
    const hasAvatarField = req.body !== null && typeof req.body === 'object' && 'avatarUrl' in req.body;
    const email =
      req.body?.email !== undefined ? String(req.body.email).trim().toLowerCase() : undefined;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');

    const userRow = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', [
      userId,
    ]);
    if (!userRow) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }

    const emailChanged = email !== undefined && email !== String(userRow.email);
    const passwordChanged = Boolean(newPassword);

    // Require currentPassword verification whenever sensitive credentials (email or password) change
    if ((emailChanged || passwordChanged) && userRow.password_hash) {
      if (currentPassword.length > MAX_PASSWORD_LEN) {
        res.status(400).json({ error: 'Некоректний пароль.' });
        return;
      }
      const ok = await verifyPassword(currentPassword, String(userRow.password_hash));
      if (!ok) {
        res.status(400).json({ error: 'Поточний пароль вказано невірно.' });
        return;
      }
    }

    if (displayName !== undefined) {
      if (displayName.length < 1) {
        res.status(400).json({ error: 'Нікнейм не може бути порожнім.' });
        return;
      }
      const clippedName = displayName.slice(0, 60);
      const nextSlug = await allocateUniqueUserSlug(db, clippedName, userId);
      await db.run(
        `UPDATE users SET display_name = ?, slug = ?, updated_at = datetime('now') WHERE id = ?`,
        [clippedName, nextSlug, userId]
      );
    } else if (!userRow.slug) {
      const fallbackSlug = await allocateUniqueUserSlug(
        db,
        String(userRow.display_name || ''),
        userId
      );
      await db.run(`UPDATE users SET slug = ? WHERE id = ?`, [fallbackSlug, userId]);
    }

    if (bio !== undefined) {
      await db.run(`UPDATE users SET bio = ?, updated_at = datetime('now') WHERE id = ?`, [
        bio,
        userId,
      ]);
    }

    if (hasAvatarField) {
      const sanitized = sanitizeAvatarInput(req.body.avatarUrl);
      if (sanitized === 'invalid') {
        res.status(400).json({
          error: 'Некоректне зображення аватара (дозволено https:// URL або PNG/JPG/WebP до 100 KB).',
        });
        return;
      }
      await db.run(`UPDATE users SET avatar_url = ?, updated_at = datetime('now') WHERE id = ?`, [
        sanitized,
        userId,
      ]);
    }

    if (emailChanged && email !== undefined) {
      if (!EMAIL_REGEX.test(email) || email.length > MAX_EMAIL_LEN) {
        res.status(400).json({ error: 'Некоректна електронна пошта.' });
        return;
      }
      const dup = await db.get<{ id: number }>('SELECT id FROM users WHERE email = ? AND id != ?', [
        email,
        userId,
      ]);
      if (dup) {
        res.status(409).json({ error: 'Ця пошта вже використовується іншим акаунтом.' });
        return;
      }
      await db.run(
        `UPDATE users SET email = ?, updated_at = datetime('now') WHERE id = ?`,
        [email, userId]
      );
    }

    if (passwordChanged) {
      if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LEN) {
        res.status(400).json({ error: 'Новий пароль повинен містити від 8 до 256 символів.' });
        return;
      }
      const hash = await hashPassword(newPassword);
      await db.run(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`, [
        hash,
        userId,
      ]);
      // Revoke all other sessions for security while preserving current session
      if (req.sessionIdHash) {
        await db.run(`DELETE FROM sessions WHERE user_id = ? AND id != ?`, [
          userId,
          req.sessionIdHash,
        ]);
      }
    }

    const updated = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', [
      userId,
    ]);
    res.json({ user: mapUserRow(updated!) });
  });

  router.post('/recovery-codes/regenerate', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const currentPassword = String(req.body?.currentPassword || '');
    const row = await db.get<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = ?`,
      [userId]
    );
    if (!row) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    if (row.password_hash && !(await verifyPassword(currentPassword, row.password_hash))) {
      res.status(401).json({ error: 'Невірний поточний пароль.' });
      return;
    }
    const recoveryCodes = await generateRecoveryCodesForUser(db, userId);
    res.json({ recoveryCodes });
  });

  router.post('/reset-password', authRateLimit, async (req, res) => {
    const db = await getDbFn();
    const email = String(req.body?.email || '').trim().toLowerCase();
    const recoveryCode = normalizeRecoveryCode(String(req.body?.recoveryCode || ''));
    const newPassword = String(req.body?.newPassword || '');

    if (!EMAIL_REGEX.test(email) || recoveryCode.length < 8) {
      res.status(400).json({ error: 'Введіть коректну пошту та резервний код.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LEN) {
      res.status(400).json({ error: 'Новий пароль повинен містити від 8 до 256 символів.' });
      return;
    }

    const userRow = await db.get<{ id: number }>(
      `SELECT id FROM users WHERE lower(email) = ?`,
      [email]
    );
    if (!userRow) {
      res.status(401).json({ error: 'Невірна пошта або резервний код.' });
      return;
    }

    const codeHash = sha256Hex(recoveryCode);
    const codeRow = await db.get<{ id: number }>(
      `SELECT id FROM user_recovery_codes
       WHERE user_id = ? AND code_hash = ? AND used_at IS NULL
       LIMIT 1`,
      [userRow.id, codeHash]
    );
    if (!codeRow) {
      res.status(401).json({ error: 'Невірний або вже використаний резервний код.' });
      return;
    }

    const nextHash = await hashPassword(newPassword);
    const now = new Date().toISOString();
    await db.run(`UPDATE user_recovery_codes SET used_at = ? WHERE id = ?`, [now, codeRow.id]);
    await db.run(
      `UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`,
      [nextHash, userRow.id]
    );
    await db.run(`DELETE FROM sessions WHERE user_id = ?`, [userRow.id]);

    res.json({ ok: true });
  });

  router.put('/password', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const currentPassword = String(req.body?.currentPassword || '');
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length < 8 || newPassword.length > MAX_PASSWORD_LEN) {
      res.status(400).json({ error: 'Новий пароль повинен містити від 8 до 256 символів.' });
      return;
    }
    const row = await db.get<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = ?`,
      [userId]
    );
    if (!row) {
      res.status(404).json({ error: 'Користувача не знайдено.' });
      return;
    }
    if (row.password_hash && !(await verifyPassword(currentPassword, row.password_hash))) {
      res.status(401).json({ error: 'Невірний поточний пароль.' });
      return;
    }
    const hash = await hashPassword(newPassword);
    await db.run(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`, [
      hash,
      userId,
    ]);
    if (req.sessionIdHash) {
      await db.run(`DELETE FROM sessions WHERE user_id = ? AND id != ?`, [
        userId,
        req.sessionIdHash,
      ]);
    }
    res.json({ ok: true });
  });

  router.delete('/account', requireAuth, async (req, res) => {
    const db = await getDbFn();
    const userId = req.user!.id;
    const password = String(req.body?.password || '');
    const row = await db.get<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE id = ?`,
      [userId]
    );
    if (!row || !(await verifyPassword(password, row.password_hash))) {
      res.status(401).json({ error: 'Невірний пароль для підтвердження видалення.' });
      return;
    }
    await db.run(`DELETE FROM users WHERE id = ?`, [userId]);
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    res.clearCookie(ADMIN_UNLOCK_COOKIE_NAME, { path: '/api/admin' });
    res.json({ ok: true });
  });

  return router;
}
