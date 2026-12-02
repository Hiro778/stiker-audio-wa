import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppServer } from '../src/app.js';
import { config } from '../src/config.js';
import { buildSoundStickerBundle } from '../src/services/media.js';
import { probeMedia, runFfmpeg } from '../src/utils/mediaExec.js';
import { cleanupJob, createJobDir, sweepExpiredTempJobs } from '../src/utils/tempStore.js';

describe('media bundle & HTTP /api/convert', () => {
  let jobId: string;
  let dir: string;
  let samplePng: string;
  let animWebp: string;
  let shortMp4: string;
  let longWav: string;
  let medWav: string;

  beforeAll(async () => {
    ({ jobId, dir } = await createJobDir());
    samplePng = path.join(dir, 'sample.png');
    animWebp = path.join(dir, 'anim.webp');
    shortMp4 = path.join(dir, 'short.mp4');
    longWav = path.join(dir, 'long-12s.wav');
    medWav = path.join(dir, 'med-35s.wav');

    await sharp({
      create: { width: 640, height: 480, channels: 4, background: { r: 229, g: 160, b: 61, alpha: 1 } },
    })
      .png()
      .toFile(samplePng);

    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'testsrc=s=256x256:d=1.2', '-c:v', 'libwebp_anim', '-loop', '0', animWebp]);
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=1.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', shortMp4]);
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12', '-ac', '2', '-ar', '44100', longWav]);
    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'sine=frequency=580:duration=3.5', '-ac', '2', '-ar', '44100', medWav]);
  });

  afterAll(async () => {
    await cleanupJob(jobId);
  });

  it('builds WebP + mono OGG + MP4 from PNG + 12s WAV in full audio mode', async () => {
    const outDir = path.join(dir, 'out-full');
    const res = await buildSoundStickerBundle({
      visualPath: samplePng,
      audioPath: longWav,
      outDir,
      cropMode: 'rounded',
      audioMode: 'full',
    });

    expect(res.isAnimated).toBe(false);
    expect(res.fullDurationSec).toBeGreaterThanOrEqual(11.5);
    expect(res.stickerDurationSec).toBeGreaterThanOrEqual(11.5);

    const oggBuf = await fs.readFile(res.audioPath);
    expect(oggBuf.subarray(0, 4).toString('ascii')).toBe('OggS');
    const mp4Probe = await probeMedia(res.mp4Path);
    expect(mp4Probe.streams.some((s) => s.codec_type === 'video' && s.width === 512)).toBe(true);
    expect(mp4Probe.streams.some((s) => s.codec_type === 'audio')).toBe(true);
  });

  it('handles crop mode, animated WebP, and short MP4 video <= 495 KB WebP', async () => {
    const outCrop = path.join(dir, 'out-crop');
    const cropRes = await buildSoundStickerBundle({
      visualPath: animWebp,
      audioPath: longWav,
      outDir: outCrop,
      cropMode: 'contain',
      audioMode: 'crop',
      startTime: 0.5,
      endTime: 2.5,
      volume: 1.2,
    });
    expect(cropRes.isAnimated).toBe(true);
    expect(cropRes.stickerDurationSec).toBeLessThanOrEqual(2.3);
    expect(cropRes.webpSizeBytes).toBeLessThanOrEqual(495 * 1024);

    const outVideo = path.join(dir, 'out-video');
    const vidRes = await buildSoundStickerBundle({
      visualPath: shortMp4,
      audioPath: medWav,
      outDir: outVideo,
      cropMode: 'cover',
      audioMode: 'full',
    });
    expect(vidRes.isAnimated).toBe(true);
    expect(vidRes.webpSizeBytes).toBeLessThanOrEqual(495 * 1024);
  }, 20_000);

  it('serves /api/convert, /api/jobs/*, /api/status and resists expired temp sweep', async () => {
    const { httpServer, waClient } = await createAppServer({ authDir: path.join(dir, 'auth') });
    await new Promise<void>((resolve) => httpServer.listen(0, resolve));

    const { dir: staleDir } = await createJobDir();
    let createdJobId: string | null = null;

    try {
      const oldDate = new Date(Date.now() - 120_000);
      await fs.utimes(staleDir, oldDate, oldDate);
      await sweepExpiredTempJobs(60_000);
      await expect(fs.access(staleDir)).rejects.toThrow();
      expect((await fs.stat(config.UPLOADS_DIR)).isDirectory()).toBe(true);

      const addr = httpServer.address() as { port: number };
      const statusRes = await fetch(`http://127.0.0.1:${addr.port}/api/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as { phase: string };
      expect(statusJson.phase).toBe('disconnected');

      const fd = new FormData();
      fd.append('visual', new Blob([await fs.readFile(samplePng)], { type: 'image/png' }), 'sample.png');
      fd.append('audio', new Blob([await fs.readFile(medWav)], { type: 'audio/wav' }), 'med.wav');
      fd.append('audioMode', 'full');

      const convRes = await fetch(`http://127.0.0.1:${addr.port}/api/convert`, { method: 'POST', body: fd });
      expect(convRes.status).toBe(200);
      const convJson = (await convRes.json()) as {
        jobId: string;
        webpUrl: string;
        audioUrl: string;
        mp4DownloadUrl: string;
      };
      createdJobId = convJson.jobId;

      const webpRes = await fetch(`http://127.0.0.1:${addr.port}${convJson.webpUrl}`);
      expect(webpRes.status).toBe(200);
      expect(webpRes.headers.get('content-type')).toBe('image/webp');

      const oggRes = await fetch(`http://127.0.0.1:${addr.port}${convJson.audioUrl}`);
      expect(oggRes.status).toBe(200);
      expect(oggRes.headers.get('content-type')).toBe('audio/ogg');

      const mp4Res = await fetch(`http://127.0.0.1:${addr.port}${convJson.mp4DownloadUrl}`);
      expect(mp4Res.status).toBe(200);
      expect(mp4Res.headers.get('content-type')).toBe('video/mp4');
    } finally {
      if (createdJobId) await cleanupJob(createdJobId);
      await waClient.disconnect();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  }, 15_000);
});
