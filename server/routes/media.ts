import express, { Router, type Request, type Response } from 'express';
import { getUserSetting, setUserSetting, type Db } from '../db.ts';
import {
  deleteImageFromCloudinary,
  detectImageMime,
  isCloudinaryConfigured,
  uploadAvatarToCloudinary,
} from '../services/mediaStorage.ts';
import { attachUserMiddleware, requireAuth } from './auth.ts';

const MAX_AVATAR_BYTES = 15 * 1024 * 1024; // 15 MB

export function createMediaRouter(getDbFn: () => Promise<Db>): Router {
  const router = Router();

  router.post(
    '/avatar',
    attachUserMiddleware(getDbFn),
    requireAuth,
    express.raw({
      type: ['image/*', 'application/octet-stream'],
      limit: '16mb',
    }),
    async (req: Request, res: Response) => {
      try {
        const buf = req.body as Buffer;
        if (!Buffer.isBuffer(buf) || buf.length === 0) {
          return res.status(400).json({ error: 'Файл зображення не передано.' });
        }
        if (buf.length > MAX_AVATAR_BYTES) {
          return res.status(413).json({ error: 'Максимальний розмір фото — 15 МБ.' });
        }

        const mime = detectImageMime(buf);
        if (!mime) {
          return res.status(400).json({
            error: 'Непідтримуваний формат зображення (дозволені JPEG, PNG, WebP, GIF).',
          });
        }

        if (!isCloudinaryConfigured()) {
          return res.status(503).json({
            error:
              'Завантаження фото на сервер не налаштоване (відсутні CLOUDINARY_* ключі в .env). Ви можете вставити зовнішнє HTTPS-посилання на аватарку нижче.',
            code: 'CLOUDINARY_NOT_CONFIGURED',
          });
        }

        const db = await getDbFn();
        const userId = req.user!.id;
        const oldPublicId = await getUserSetting(db, userId, 'avatar_public_id');

        const uploaded = await uploadAvatarToCloudinary(buf, mime);

        await db.run('UPDATE users SET avatar_url = ? WHERE id = ?', [uploaded.url, userId]);
        await setUserSetting(db, userId, 'avatar_public_id', uploaded.publicId);

        if (oldPublicId && oldPublicId !== uploaded.publicId) {
          void deleteImageFromCloudinary(oldPublicId);
        }

        return res.json({ ok: true, avatarUrl: uploaded.url });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Не вдалося завантажити аватарку',
        });
      }
    }
  );

  router.delete(
    '/avatar',
    attachUserMiddleware(getDbFn),
    requireAuth,
    async (req: Request, res: Response) => {
      try {
        const db = await getDbFn();
        const userId = req.user!.id;
        const oldPublicId = await getUserSetting(db, userId, 'avatar_public_id');

        if (oldPublicId) {
          void deleteImageFromCloudinary(oldPublicId);
          await setUserSetting(db, userId, 'avatar_public_id', null);
        }
        await db.run('UPDATE users SET avatar_url = NULL WHERE id = ?', [userId]);
        return res.json({ ok: true });
      } catch (err) {
        return res.status(500).json({
          error: err instanceof Error ? err.message : 'Не вдалося видалити аватарку',
        });
      }
    }
  );

  return router;
}
