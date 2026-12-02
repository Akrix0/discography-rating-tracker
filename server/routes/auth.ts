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
const SESSION_TTL_DAYS = 30;
const MAX_EMAIL_LEN = 254;
const MAX_PASSWORD_LEN = 256;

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
    const recoveryCodes = await generateRecoveryCodesForUser(db, userId);

    const created = await db.get<Record<string, unknown>>('SELECT * FROM users WHERE id = ?', [userId]);
    res.status(201).json({ user: mapUserRow(created!), recoveryCodes });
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
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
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
    if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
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
