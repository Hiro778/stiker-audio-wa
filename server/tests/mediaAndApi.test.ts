import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createAppServer } from '../src/app.js';
import { assertValidOggOpusMono, assertValidWebp, buildSoundStickerAssets } from '../src/services/media.js';
import { runFfmpeg } from '../src/utils/mediaExec.js';
import { cleanupJob, createJobDir } from '../src/utils/tempStore.js';

describe('Sound Sticker media pipeline & local API', () => {
  let jobId: string;
  let dir: string;
  let samplePng: string;
  let videoWithAudio: string;
  let silentVideo: string;
  let separateWav: string;

  beforeAll(async () => {
    ({ jobId, dir } = await createJobDir());
    samplePng = path.join(dir, 'sample.png');
    videoWithAudio = path.join(dir, 'av.mp4');
    silentVideo = path.join(dir, 'silent.mp4');
    separateWav = path.join(dir, 'tone.wav');

    await sharp({
      create: { width: 640, height: 480, channels: 4, background: { r: 229, g: 160, b: 61, alpha: 1 } },
    })
      .png()
      .toFile(samplePng);

    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=3',
      '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
      videoWithAudio,
    ]);

    await runFfmpeg([
      '-y',
      '-f', 'lavfi', '-i', 'testsrc=s=320x240:d=2.5',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an',
      silentVideo,
    ]);

    await runFfmpeg(['-y', '-f', 'lavfi', '-i', 'sine=frequency=580:duration=4', '-ac', '2', '-ar', '44100', separateWav]);
  });

  afterAll(async () => {
    await cleanupJob(jobId);
  });

  it('builds static WebP + mono OGG/Opus for still image + separate audio (no MP4 output)', async () => {
    const outDir = path.join(dir, 'out-static');
    const res = await buildSoundStickerAssets({
      visualPath: samplePng,
      audioPath: separateWav,
      outDir,
      stickerMode: 'static',
      cropMode: 'rounded',
      audioMode: 'crop',
      audioStartSec: 0.5,
      audioEndSec: 2.5,
    });

    expect(res.isAnimated).toBe(false);
    expect(res.durationSec).toBeGreaterThanOrEqual(1.8);
    expect(res.durationSec).toBeLessThanOrEqual(2.3);
    await assertValidWebp(res.webpPath, false);
    await assertValidOggOpusMono(res.audioPath);

    const files = await fs.readdir(outDir);
    expect(files.some((f) => f.endsWith('.mp4'))).toBe(false);
  });

  it('builds animated WebP + mono OGG/Opus for video with original audio and video with separate audio', async () => {
    const outOrig = path.join(dir, 'out-vid-orig');
    const origRes = await buildSoundStickerAssets({
      visualPath: videoWithAudio,
      useVideoAudio: true,
      outDir: outOrig,
      stickerMode: 'animated',
      cropMode: 'center',
      durationSec: 2.5,
      fps: 15,
      maxKb: 495,
    });
    expect(origRes.isAnimated).toBe(true);
    expect(origRes.webpSizeBytes).toBeLessThanOrEqual(495 * 1024);
    await assertValidWebp(origRes.webpPath, true);
    await assertValidOggOpusMono(origRes.audioPath);

    const outSep = path.join(dir, 'out-vid-sep');
    const sepRes = await buildSoundStickerAssets({
      visualPath: silentVideo,
      audioPath: separateWav,
      useVideoAudio: false,
      outDir: outSep,
      stickerMode: 'animated',
      cropMode: 'contain',
      durationSec: 3,
      fps: 12,
      maxKb: 495,
    });
    expect(sepRes.isAnimated).toBe(true);
    expect(sepRes.webpSizeBytes).toBeLessThanOrEqual(495 * 1024);
    await assertValidWebp(sepRes.webpPath, true);
    await assertValidOggOpusMono(sepRes.audioPath);
  }, 20_000);

  it('rejects silent video when useVideoAudio=true and rejects forcing animated mode on still PNG', async () => {
    await expect(
      buildSoundStickerAssets({
        visualPath: silentVideo,
        useVideoAudio: true,
        outDir: path.join(dir, 'err-silent'),
      }),
    ).rejects.toMatchObject({ code: 'AUDIO_STREAM_MISSING' });

    await expect(
      buildSoundStickerAssets({
        visualPath: samplePng,
        audioPath: separateWav,
        stickerMode: 'animated',
        outDir: path.join(dir, 'err-static'),
      }),
    ).rejects.toMatchObject({ code: 'STATIC_IMAGE_NOT_ANIMATED' });
  });

  it('serves sanitized /api/status, /api/convert, /api/jobs/* and rejects /api/send when disconnected', async () => {
    const { httpServer, waClient } = await createAppServer({ authDir: path.join(dir, 'auth') });
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));

    let createdJobId: string | null = null;
    try {
      const addr = httpServer.address() as { port: number };
      const base = `http://127.0.0.1:${addr.port}`;

      const statusRes = await fetch(`${base}/api/status`);
      expect(statusRes.status).toBe(200);
      const statusJson = (await statusRes.json()) as Record<string, unknown>;
      expect(statusJson.phase).toBe('disconnected');
      expect(statusJson).not.toHaveProperty('qrText');
      expect(statusJson).not.toHaveProperty('creds');

      const fd = new FormData();
      fd.append('visual', new Blob([await fs.readFile(samplePng)], { type: 'image/png' }), 'sample.png');
      fd.append('audio', new Blob([await fs.readFile(separateWav)], { type: 'audio/wav' }), 'tone.wav');
      fd.append('stickerMode', 'static');
      fd.append('durationSec', '3');

      const convRes = await fetch(`${base}/api/convert`, { method: 'POST', body: fd });
      expect(convRes.status).toBe(200);
      const convJson = (await convRes.json()) as {
        jobId: string;
        webpUrl: string;
        audioUrl: string;
        isAnimated: boolean;
      };
      createdJobId = convJson.jobId;
      expect(convJson.isAnimated).toBe(false);

      const webpRes = await fetch(`${base}${convJson.webpUrl}`);
      expect(webpRes.status).toBe(200);
      expect(webpRes.headers.get('content-type')).toBe('image/webp');

      const oggRes = await fetch(`${base}${convJson.audioUrl}`);
      expect(oggRes.status).toBe(200);
      expect(oggRes.headers.get('content-type')).toBe('audio/ogg');

      // Sending while disconnected must return explicit error (never fake success or fallback)
      const sendRes = await fetch(`${base}/api/send`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobId: convJson.jobId, targetType: 'self' }),
      });
      expect(sendRes.status).toBe(409);

      // Verify converted assets are preserved after failed send
      const retryWebp = await fetch(`${base}${convJson.webpUrl}`);
      expect(retryWebp.status).toBe(200);
    } finally {
      if (createdJobId) await cleanupJob(createdJobId);
      await waClient.disconnect();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    }
  }, 15_000);
});
