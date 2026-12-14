import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { badRequest } from './errors.js';

const ROOT = process.env.STORAGE_DIR ?? path.resolve(process.cwd(), 'storage');

/**
 * Private document storage. Files are written outside the web root with content-hashed
 * names, so a path cannot be guessed or enumerated, and are never served statically.
 * Production: replace with an encrypted S3 bucket + SSE-KMS and short-lived signed URLs.
 */
export async function saveDataUrlImage(userId: string, dataUrl: string, tag: string): Promise<string> {
  const match = /^data:(image\/(png|jpe?g|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl.trim());
  if (!match) throw badRequest('INVALID_IMAGE', 'Upload a PNG, JPEG or WebP image');
  const mime = match[1];
  const buf = Buffer.from(match[3], 'base64');
  if (buf.length > 5 * 1024 * 1024) throw badRequest('IMAGE_TOO_LARGE', 'Images must be under 5 MB');
  const ext = mime === 'image/png' ? 'png' : mime === 'image/webp' ? 'webp' : 'jpg';
  const hash = crypto.createHash('sha256').update(buf).digest('hex').slice(0, 32);
  const dir = path.join(ROOT, 'kyc', userId);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${tag}-${hash}.${ext}`);
  await fs.writeFile(file, buf, { mode: 0o600 });
  return path.relative(ROOT, file);
}

export async function readPrivate(relPath: string) {
  const full = path.resolve(ROOT, relPath);
  if (!full.startsWith(path.resolve(ROOT))) throw badRequest('INVALID_PATH', 'Invalid file path');
  return fs.readFile(full);
}
