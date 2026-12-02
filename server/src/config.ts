import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SERVER_ROOT = path.resolve(__dirname, '..');
export const WORKSPACE_ROOT = path.resolve(SERVER_ROOT, '..');

dotenv.config({ path: path.join(WORKSPACE_ROOT, '.env') });

const EnvSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  MAX_UPLOAD_MB: z.coerce.number().positive().max(100).default(50),
  MAX_STICKER_DURATION_SEC: z.coerce.number().positive().max(30).default(15),
  MAX_FULL_MP4_SEC: z.coerce.number().positive().max(600).default(180),
  DEFAULT_MAX_WEBP_KB: z.coerce.number().positive().max(4096).default(495),
  TEMP_TTL_MINUTES: z.coerce.number().positive().max(1440).default(30),
});

const parsed = EnvSchema.parse(process.env);

export const config = {
  ...parsed,
  MAX_UPLOAD_BYTES: parsed.MAX_UPLOAD_MB * 1024 * 1024,
  TEMP_DIR: path.join(SERVER_ROOT, 'temp'),
  UPLOADS_DIR: path.join(SERVER_ROOT, 'temp', '_uploads'),
  AUTH_DIR: path.join(SERVER_ROOT, '.auth'),
  CLIENT_DIST_DIR: path.join(WORKSPACE_ROOT, 'client', 'dist'),
} as const;
