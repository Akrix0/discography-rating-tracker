import crypto from 'node:crypto';

export interface CloudinaryConfig {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

export function getCloudinaryConfig(): CloudinaryConfig | null {
  const cloudName = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = (process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = (process.env.CLOUDINARY_API_SECRET || '').trim();
  if (!cloudName || !apiKey || !apiSecret) return null;
  return { cloudName, apiKey, apiSecret };
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryConfig() !== null;
}

export function detectImageMime(buf: Buffer): string | null {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  // GIF
  const head6 = buf.subarray(0, 6).toString('ascii');
  if (head6 === 'GIF87a' || head6 === 'GIF89a') {
    return 'image/gif';
  }
  // WebP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

function signCloudinaryParams(params: Record<string, string | number>, apiSecret: string): string {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sorted}${apiSecret}`).digest('hex');
}

export async function uploadImageToCloudinary(
  buffer: Buffer,
  mimeType: string,
  options: {
    folder: string;
    transformation?: string;
  }
): Promise<{ url: string; publicId: string }> {
  const cfg = getCloudinaryConfig();
  if (!cfg) {
    throw new Error('CLOUDINARY_NOT_CONFIGURED');
  }

  const timestamp = Math.floor(Date.now() / 1000);
  const signPayload: Record<string, string | number> = {
    folder: options.folder,
    timestamp,
    ...(options.transformation ? { transformation: options.transformation } : {}),
  };
  const signature = signCloudinaryParams(signPayload, cfg.apiSecret);

  const form = new FormData();
  const ext = mimeType.split('/')[1] || 'webp';
  const blob = new Blob([new Uint8Array(buffer)], { type: mimeType });
  form.append('file', blob, `upload.${ext}`);
  form.append('api_key', cfg.apiKey);
  form.append('timestamp', String(timestamp));
  form.append('folder', options.folder);
  if (options.transformation) {
    form.append('transformation', options.transformation);
  }
  form.append('signature', signature);

  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/upload`, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(20_000),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Cloudinary upload failed (${res.status}): ${errText.slice(0, 160)}`);
  }

  const data = (await res.json()) as { secure_url?: string; public_id?: string };
  if (!data.secure_url || !data.public_id) {
    throw new Error('Cloudinary returned incomplete upload metadata');
  }

  return {
    url: data.secure_url,
    publicId: data.public_id,
  };
}

export async function uploadAvatarToCloudinary(
  buffer: Buffer,
  mimeType: string
): Promise<{ url: string; publicId: string }> {
  return uploadImageToCloudinary(buffer, mimeType, {
    folder: 'dtr/avatars',
    transformation: 'c_fill,w_512,h_512,g_auto/f_auto,q_auto',
  });
}

export async function deleteImageFromCloudinary(publicId: string): Promise<boolean> {
  const cfg = getCloudinaryConfig();
  if (!cfg || !publicId.trim()) return false;

  const timestamp = Math.floor(Date.now() / 1000);
  const signature = signCloudinaryParams(
    {
      public_id: publicId,
      timestamp,
    },
    cfg.apiSecret
  );

  const body = new URLSearchParams({
    public_id: publicId,
    timestamp: String(timestamp),
    api_key: cfg.apiKey,
    signature,
  });

  try {
    const res = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(cfg.cloudName)}/image/destroy`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(10_000),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}
