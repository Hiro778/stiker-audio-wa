import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from './errors.js';

const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function assertValidJobId(jobId: string): string {
  if (!UUID_V4_RE.test(jobId)) {
    throw new AppError(400, 'INVALID_JOB_ID', 'Format jobId tidak valid.');
  }
  return jobId;
}

export function getJobDir(jobId: string): string {
  assertValidJobId(jobId);
  return path.join(config.TEMP_DIR, jobId);
}

export async function ensureUploadsDir(): Promise<string> {
  await fs.mkdir(config.UPLOADS_DIR, { recursive: true });
  return config.UPLOADS_DIR;
}

export async function createJobDir(existingJobId?: string): Promise<{ jobId: string; dir: string }> {
  const jobId = existingJobId ? assertValidJobId(existingJobId) : crypto.randomUUID();
  const dir = path.join(config.TEMP_DIR, jobId);
  await fs.mkdir(dir, { recursive: true });
  return { jobId, dir };
}

export async function safeUnlink(filePath: string | undefined | null): Promise<void> {
  if (!filePath) return;
  try {
    await fs.unlink(filePath);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

export async function cleanupJob(jobId: string): Promise<void> {
  const dir = getJobDir(jobId);
  await fs.rm(dir, { recursive: true, force: true });
}

export async function sweepExpiredTempJobs(ttlMs = config.TEMP_TTL_MINUTES * 60_000): Promise<number> {
  await ensureUploadsDir();
  const entries = await fs.readdir(config.TEMP_DIR, { withFileTypes: true });
  const now = Date.now();
  let removed = 0;

  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('_')) continue;
    const full = path.join(config.TEMP_DIR, entry.name);
    try {
      const stat = await fs.stat(full);
      if (now - stat.mtimeMs > ttlMs) {
        await fs.rm(full, { recursive: true, force: true });
        removed += 1;
      }
    } catch {
      // Ignore transient sweep race
    }
  }

  // Clean stale individual files inside _uploads without ever deleting _uploads itself
  try {
    const uploadEntries = await fs.readdir(config.UPLOADS_DIR, { withFileTypes: true });
    for (const file of uploadEntries) {
      if (!file.isFile()) continue;
      const full = path.join(config.UPLOADS_DIR, file.name);
      const stat = await fs.stat(full);
      if (now - stat.mtimeMs > ttlMs) {
        await safeUnlink(full);
        removed += 1;
      }
    }
  } catch {
    // Ignore transient upload cleanup race
  }

  return removed;
}

export function startTempSweeper(): () => void {
  const timer = setInterval(() => {
    void sweepExpiredTempJobs();
  }, 5 * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}
