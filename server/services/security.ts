import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const DEV_FALLBACK_SECRET = 'local-dev-discography-tracker-encryption-secret-do-not-use-in-prod';

// Precompute a valid scrypt hash once at module load for constant-time dummy login checks
export const DUMMY_SCRYPT_HASH = (() => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync('dummy-timing-equalizer-password', salt, 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `scrypt$${salt}$${derived.toString('hex')}`;
})();

function getEncryptionKeyBuffer(): Buffer {
  const raw = process.env.ENCRYPTION_KEY?.trim();
  if (!raw || raw.length < 32) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        '[SECURITY FATAL] ENCRYPTION_KEY must be set in production and be at least 32 characters long.'
      );
    }
    return crypto.createHash('sha256').update(DEV_FALLBACK_SECRET).digest();
  }
  return crypto.createHash('sha256').update(raw).digest();
}

export function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

export function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  return new Promise((resolve) => {
    if (!storedHash || !storedHash.startsWith('scrypt$')) {
      resolve(false);
      return;
    }
    const parts = storedHash.split('$');
    if (parts.length !== 3) {
      resolve(false);
      return;
    }
    const [, salt, hashHex] = parts;
    const expected = Buffer.from(hashHex, 'hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derived) => {
      if (err || derived.length !== expected.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derived, expected));
    });
  });
}

export function encryptText(plain: string): string {
  if (!plain) return '';
  const key = getEncryptionKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptText(stored: string | null | undefined): string {
  if (!stored) return '';
  if (!stored.startsWith('enc:v1:')) return stored;
  try {
    const parts = stored.split(':');
    if (parts.length !== 5) return '';
    const [, , ivHex, tagHex, cipherHex] = parts;
    const key = getEncryptionKeyBuffer();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(cipherHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export function sanitizeHttpUrl(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeAvatarInput(raw: unknown): string | null | 'invalid' {
  if (raw === null || raw === undefined) return null;
  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  if (trimmed.startsWith('data:')) {
    // Allow only compact base64 raster images (strictly blocks SVG/HTML XSS)
    if (
      trimmed.length <= 140_000 &&
      /^data:image\/(webp|jpeg|jpg|png|gif);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)
    ) {
      return trimmed;
    }
    return 'invalid';
  }

  if (trimmed.length > 1000) return 'invalid';
  const httpUrl = sanitizeHttpUrl(trimmed);
  return httpUrl || 'invalid';
}

export function generateSecureToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function csrfProtection(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  if (req.path === '/auth/telegram/webhook') {
    next();
    return;
  }
  const header = req.get('x-requested-with');
  if (header !== 'DiscographyTracker') {
    res.status(403).json({ error: 'Запит відхилено перевіркою безпеки (CSRF).' });
    return;
  }
  next();
}

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  message?: string;
}) {
  const hits = new Map<string, { count: number; resetAt: number }>();

  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits.entries()) {
      if (v.resetAt <= now) hits.delete(k);
    }
  }, Math.max(30_000, opts.windowMs));
  cleanup.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const rec = hits.get(ip);
    if (!rec || rec.resetAt <= now) {
      hits.set(ip, { count: 1, resetAt: now + opts.windowMs });
      next();
      return;
    }
    rec.count += 1;
    if (rec.count > opts.max) {
      res.status(429).json({
        error:
          opts.message ||
          'Забагато запитів. Будь ласка, зачекайте кілька хвилин і спробуйте знову.',
      });
      return;
    }
    next();
  };
}

export function getAdminEmail(): string {
  return (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
}

export function getAdminUsername(): string {
  return (process.env.ADMIN_USERNAME || '').trim().replace(/^@/, '').toLowerCase();
}

export function getAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

export function isAdminConfigured(): boolean {
  return Boolean(getAdminEmail() && getAdminUsername() && getAdminPassword());
}

/**
 * Multi-layer admin verification: strictly requires ADMIN_EMAIL, ADMIN_USERNAME,
 * and ADMIN_PASSWORD to be configured in env, plus matching email and username (slug or displayName).
 */
export function isStrictAdminRow(row: Record<string, unknown> | undefined | null): boolean {
  if (!row || !isAdminConfigured()) return false;
  if (!row.password_hash) return false;
  if (String(row.email || '').trim().toLowerCase() !== getAdminEmail()) return false;
  const expectedUser = getAdminUsername();
  const rowSlug = String(row.slug || '').trim().toLowerCase();
  const rowDisplay = String(row.display_name || '').trim().toLowerCase();
  return rowSlug === expectedUser || rowDisplay === expectedUser;
}

export function verifyAdminPanelPassword(candidate: string): boolean {
  const expected = getAdminPassword();
  const clean = String(candidate || '');
  if (!expected || !clean) return false;
  const a = crypto.createHash('sha256').update(clean).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
}

function getAdminUnlockSigningSecret(): Buffer {
  return crypto
    .createHash('sha256')
    .update(getEncryptionKeyBuffer())
    .update(`:${getAdminPassword()}`)
    .digest();
}

export function createAdminUnlockCookieValue(
  userId: number,
  ttlMs = 6 * 60 * 60 * 1000
): { value: string; expiresAt: string } {
  const expMs = Date.now() + ttlMs;
  const payload = `${userId}.${expMs}`;
  const sig = crypto
    .createHmac('sha256', getAdminUnlockSigningSecret())
    .update(payload)
    .digest('hex');
  return {
    value: `${payload}.${sig}`,
    expiresAt: new Date(expMs).toISOString(),
  };
}

export function verifyAdminUnlockCookieValue(
  cookieVal: string | undefined,
  expectedUserId: number
): { valid: boolean; expiresAt: string | null } {
  if (!cookieVal || !isAdminConfigured()) return { valid: false, expiresAt: null };
  const parts = String(cookieVal).split('.');
  if (parts.length !== 3) return { valid: false, expiresAt: null };
  const [uidStr, expStr, sigHex] = parts;
  const uid = Number(uidStr);
  const expMs = Number(expStr);
  if (!Number.isInteger(uid) || uid !== expectedUserId || !Number.isFinite(expMs) || expMs <= Date.now()) {
    return { valid: false, expiresAt: null };
  }
  const expectedSig = crypto
    .createHmac('sha256', getAdminUnlockSigningSecret())
    .update(`${uidStr}.${expStr}`)
    .digest('hex');
  const a = Buffer.from(sigHex, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || a.length === 0) return { valid: false, expiresAt: null };
  if (!crypto.timingSafeEqual(a, b)) return { valid: false, expiresAt: null };
  return { valid: true, expiresAt: new Date(expMs).toISOString() };
}

export function hashIpForAnalytics(ip: string): string {
  return sha256Hex(`dtr-analytics-ip:${ip}`).slice(0, 16);
}

const CYRILLIC_MAP: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'h', ґ: 'g', д: 'd', е: 'e', є: 'ye',
  ж: 'zh', з: 'z', и: 'y', і: 'i', ї: 'yi', й: 'y', к: 'k', л: 'l',
  м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u',
  ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ь: '',
  ю: 'yu', я: 'ya', ы: 'y', э: 'e', ё: 'yo', ъ: '',
};

/**
 * Generates an ASCII URL-safe slug from any nickname with Ukrainian/Cyrillic transliteration.
 * Never returns pure digits so slugs never collide with numeric user IDs.
 */
export function slugifyNickname(raw: string): string {
  const lower = String(raw || '').trim().toLowerCase();
  let transliterated = '';
  for (const ch of lower) {
    transliterated += Object.prototype.hasOwnProperty.call(CYRILLIC_MAP, ch)
      ? CYRILLIC_MAP[ch]
      : ch;
  }
  const slug = transliterated
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 42)
    .replace(/-+$/g, '');

  if (!slug) return 'user';
  if (/^\d+$/.test(slug)) return `u-${slug}`;
  return slug;
}
