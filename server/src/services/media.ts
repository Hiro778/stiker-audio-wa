import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import { probeMedia, runFfmpeg } from '../utils/mediaExec.js';
import { safeUnlink } from '../utils/tempStore.js';

export type CropMode = 'contain' | 'cover' | 'circle' | 'rounded';
export type AudioMode = 'full' | 'crop';
export type BackdropTone = 'dark' | 'light';

export const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
export const ALLOWED_VIDEO_EXTS = new Set(['.gif', '.mp4', '.webm', '.mov', '.mkv', '.avi']);
export const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.opus', '.webm', '.mp4']);

export interface BuildSoundStickerOptions {
  visualPath: string;
  audioPath?: string;
  useVideoAudio?: boolean;
  outDir: string;
  cropMode?: CropMode;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  backdrop?: BackdropTone;
  audioMode?: AudioMode;
  startTime?: number;
  endTime?: number;
  volume?: number;
  fps?: number;
  maxKb?: number;
}

export interface BuildSoundStickerResult {
  webpPath: string;
  audioPath: string;
  mp4Path: string;
  webpSizeBytes: number;
  audioSizeBytes: number;
  mp4SizeBytes: number;
  isAnimated: boolean;
  stickerDurationSec: number;
  fullDurationSec: number;
  fpsUsed: number;
  maxKb: number;
  overLimit: boolean;
  audioMode: AudioMode;
}

function getBackdropRgba(backdrop: BackdropTone): { r: number; g: number; b: number; hex: string } {
  return backdrop === 'light'
    ? { r: 245, g: 243, b: 238, hex: '0xF5F3EE' }
    : { r: 23, g: 21, b: 19, hex: '0x171513' };
}

function buildAlphaMaskSvg(cropMode: CropMode): Buffer | null {
  if (cropMode === 'circle') {
    return Buffer.from('<svg width="512" height="512"><circle cx="256" cy="256" r="256" fill="#fff"/></svg>');
  }
  if (cropMode === 'rounded') {
    return Buffer.from('<svg width="512" height="512"><rect x="0" y="0" width="512" height="512" rx="72" ry="72" fill="#fff"/></svg>');
  }
  return null;
}

function buildCornerMatteSvg(cropMode: CropMode, colorHex: string): Buffer | null {
  const fill = colorHex === '0xF5F3EE' ? '#F5F3EE' : '#171513';
  if (cropMode === 'circle') {
    return Buffer.from(
      `<svg width="512" height="512"><path fill="${fill}" fill-rule="evenodd" d="M0 0h512v512H0z M256 0a256 256 0 1 0 0 512 256 256 0 1 0 0-512z"/></svg>`,
    );
  }
  if (cropMode === 'rounded') {
    return Buffer.from(
      `<svg width="512" height="512"><path fill="${fill}" fill-rule="evenodd" d="M0 0h512v512H0z M72 0h368a72 72 0 0 1 72 72v368a72 72 0 0 1-72 72H72a72 72 0 0 1-72-72V72A72 72 0 0 1 72 0z"/></svg>`,
    );
  }
  return null;
}

function buildWebpProfiles(targetFps: number): Array<{ fps: number; size: number; q: number; denoise: boolean }> {
  const fps = Math.round(Math.min(24, Math.max(10, targetFps)));
  const fpsMid = Math.min(fps, 15);
  const fpsLow = Math.min(fps, 12);
  return [
    { fps, size: 512, q: 78, denoise: false },
    { fps, size: 512, q: 62, denoise: false },
    { fps, size: 512, q: 46, denoise: true },
    { fps, size: 512, q: 30, denoise: true },
    { fps: fpsMid, size: 384, q: 26, denoise: true },
    { fps: fpsMid, size: 320, q: 20, denoise: true },
    { fps: fpsLow, size: 256, q: 16, denoise: true },
  ];
}

function buildWebpScaleFilter(cropMode: CropMode, fps: number, size: number, denoise: boolean, animated: boolean): string {
  const fpsPart = animated ? `fps=${fps},` : '';
  const denoisePart = animated && denoise ? ',hqdn3d=2:1.5:4:3' : '';

  if (cropMode === 'contain') {
    const scaled = `${fpsPart}scale=${size}:${size}:force_original_aspect_ratio=decrease:flags=lanczos${denoisePart}`;
    const upscaled = size < 512 ? `${scaled},scale=512:512:force_original_aspect_ratio=decrease:flags=bilinear` : scaled;
    return `${upscaled},format=yuva420p,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
  }

  const base = `${fpsPart}scale=${size}:${size}:force_original_aspect_ratio=increase:flags=lanczos,crop=${size}:${size}${denoisePart},format=yuva420p`;
  return size < 512 ? `${base},scale=512:512:flags=bilinear` : base;
}

async function renderStillStickerAndMp4Frame(
  inputPath: string,
  transparentWebpPng: string,
  opaqueMp4Png: string,
  opts: { cropMode: CropMode; scale: number; offsetX: number; offsetY: number; backdrop: BackdropTone },
): Promise<void> {
  const inputBuf = await fs.readFile(inputPath);
  const base = sharp(inputBuf).rotate().ensureAlpha();
  const meta = await base.metadata();
  const srcW = meta.width ?? 512;
  const srcH = meta.height ?? 512;

  const baseFitRatio =
    opts.cropMode === 'contain' ? Math.min(512 / srcW, 512 / srcH) : Math.max(512 / srcW, 512 / srcH);
  const targetW = Math.max(16, Math.round(srcW * baseFitRatio * opts.scale));
  const targetH = Math.max(16, Math.round(srcH * baseFitRatio * opts.scale));
  const resizedBuf = await base.resize(targetW, targetH, { fit: 'fill' }).png().toBuffer();

  const left = Math.round((512 - targetW) / 2 + opts.offsetX);
  const top = Math.round((512 - targetH) / 2 + opts.offsetY);

  const srcLeft = Math.max(0, -left);
  const srcTop = Math.max(0, -top);
  const dstLeft = Math.max(0, left);
  const dstTop = Math.max(0, top);
  const visibleW = Math.min(targetW - srcLeft, 512 - dstLeft);
  const visibleH = Math.min(targetH - srcTop, 512 - dstTop);

  let fgCanvas = sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  });

  if (visibleW > 0 && visibleH > 0) {
    const cropped = await sharp(resizedBuf)
      .extract({ left: srcLeft, top: srcTop, width: visibleW, height: visibleH })
      .png()
      .toBuffer();
    fgCanvas = fgCanvas.composite([{ input: cropped, left: dstLeft, top: dstTop }]);
  }

  let fgBuf = await fgCanvas.png().toBuffer();
  const maskSvg = buildAlphaMaskSvg(opts.cropMode);
  if (maskSvg) {
    fgBuf = await sharp(fgBuf).composite([{ input: maskSvg, blend: 'dest-in' }]).png().toBuffer();
  }

  // Save transparent 512x512 PNG for lossless/lossy WhatsApp WebP sticker
  await fs.writeFile(transparentWebpPng, fgBuf);

  // Save solid-backdrop 512x512 PNG for H.264 MP4 combined export
  const bg = getBackdropRgba(opts.backdrop);
  await sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 } },
  })
    .composite([{ input: fgBuf, left: 0, top: 0 }])
    .removeAlpha()
    .png()
    .toFile(opaqueMp4Png);
}

export async function buildSoundStickerBundle(opts: BuildSoundStickerOptions): Promise<BuildSoundStickerResult> {
  const visualExt = path.extname(opts.visualPath).toLowerCase();
  const isImageExt = ALLOWED_IMAGE_EXTS.has(visualExt);
  const isVideoExt = ALLOWED_VIDEO_EXTS.has(visualExt);

  if (!isImageExt && !isVideoExt) {
    throw new AppError(400, 'VISUAL_FORMAT_UNSUPPORTED', `Format visual ${visualExt} tidak didukung.`);
  }

  const audioSourcePath = opts.useVideoAudio ? opts.visualPath : opts.audioPath;
  if (!audioSourcePath) {
    throw new AppError(400, 'AUDIO_REQUIRED', 'Pilih file audio, rekam suara, atau gunakan suara video.');
  }

  const audioExt = path.extname(audioSourcePath).toLowerCase();
  if (audioExt && !ALLOWED_AUDIO_EXTS.has(audioExt)) {
    throw new AppError(400, 'AUDIO_FORMAT_UNSUPPORTED', `Format audio ${audioExt} tidak didukung.`);
  }

  const audioProbe = await probeMedia(audioSourcePath);
  const audioStream = audioProbe.streams.find((s) => s.codec_type === 'audio');
  if (!audioStream) {
    throw new AppError(
      400,
      'AUDIO_STREAM_MISSING',
      opts.useVideoAudio
        ? 'Video yang dipilih tidak memiliki track audio. Pilih file audio terpisah.'
        : 'File audio tidak memiliki stream suara yang valid.',
    );
  }

  const srcDuration = Number(audioStream.duration ?? audioProbe.format.duration ?? 0);
  if (!Number.isFinite(srcDuration) || srcDuration <= 0.1) {
    throw new AppError(400, 'AUDIO_DURATION_UNKNOWN', 'Durasi audio tidak valid.');
  }

  const audioMode: AudioMode = opts.audioMode ?? 'full';
  let startSec = 0;
  let fullDurationSec = Math.min(srcDuration, config.MAX_FULL_MP4_SEC);

  if (audioMode === 'crop') {
    startSec = Math.max(0, Math.min(opts.startTime ?? 0, Math.max(0, srcDuration - 0.3)));
    const rawEnd = opts.endTime ?? srcDuration;
    const clampedEnd = Math.min(srcDuration, Math.max(startSec + 0.3, rawEnd));
    fullDurationSec = Math.min(config.MAX_FULL_MP4_SEC, Number((clampedEnd - startSec).toFixed(3)));
  } else {
    fullDurationSec = Number(fullDurationSec.toFixed(3));
  }

  // WhatsApp Sound Sticker protocol caps audio+animation cleanly at MAX_STICKER_DURATION_SEC (15s)
  const stickerDurationSec = Number(Math.min(fullDurationSec, config.MAX_STICKER_DURATION_SEC).toFixed(3));

  const cropMode: CropMode = opts.cropMode ?? 'contain';
  const scale = Math.min(3, Math.max(0.2, opts.scale ?? 1));
  const offsetX = Math.min(256, Math.max(-256, opts.offsetX ?? 0));
  const offsetY = Math.min(256, Math.max(-256, opts.offsetY ?? 0));
  const backdrop: BackdropTone = opts.backdrop ?? 'dark';
  const volume = Math.min(2.5, Math.max(0.1, opts.volume ?? 1));
  const fps = Math.round(Math.min(24, Math.max(10, opts.fps ?? 15)));
  const maxKb = Math.min(2048, Math.max(150, opts.maxKb ?? config.DEFAULT_MAX_WEBP_KB));
  const maxBytes = maxKb * 1024;
  const bg = getBackdropRgba(backdrop);

  await fs.mkdir(opts.outDir, { recursive: true });
  const webpPath = path.join(opts.outDir, 'sticker.webp');
  const audioPath = path.join(opts.outDir, 'audio.ogg');
  const mp4Path = path.join(opts.outDir, 'combined.mp4');

  const workStickerPng = path.join(opts.outDir, 'work-sticker.png');
  const workMp4Png = path.join(opts.outDir, 'work-mp4.png');
  const workGif = path.join(opts.outDir, 'work-anim.gif');
  const workWav = path.join(opts.outDir, 'work-full.wav');
  const workMatte = path.join(opts.outDir, 'work-matte.png');

  try {
    // 1. Extract normalized WAV for combined MP4 & OGG Opus encoding
    await runFfmpeg([
      '-y',
      '-ss', String(startSec),
      '-t', String(fullDurationSec),
      '-i', audioSourcePath,
      '-vn',
      '-ac', '2',
      '-ar', '44100',
      '-af', `volume=${volume.toFixed(2)}`,
      workWav,
    ]);

    // 2. Encode WhatsApp-ready mono 48kHz OGG/Opus sticker audio (<= 15s)
    await runFfmpeg([
      '-y',
      '-i', workWav,
      '-t', String(stickerDurationSec),
      '-c:a', 'libopus',
      '-b:a', '64k',
      '-ac', '1',
      '-ar', '48000',
      audioPath,
    ]);

    // 3. Determine whether visual is animated or still
    let isAnimated = false;
    let videoInputPath: string | null = null;

    if (visualExt === '.webp') {
      const webpBuf = await fs.readFile(opts.visualPath);
      const webpMeta = await sharp(webpBuf).metadata();
      if ((webpMeta.pages ?? 1) > 1) {
        await sharp(webpBuf, { animated: true })
          .resize(512, 512, {
            fit: cropMode === 'contain' ? 'contain' : 'cover',
            background: { r: bg.r, g: bg.g, b: bg.b, alpha: 1 },
          })
          .gif({ effort: 1, dither: 0 })
          .toFile(workGif);
        videoInputPath = workGif;
        isAnimated = true;
      }
    } else if (isVideoExt) {
      const vProbe = await probeMedia(opts.visualPath);
      if (!vProbe.streams.some((s) => s.codec_type === 'video')) {
        throw new AppError(400, 'VIDEO_STREAM_MISSING', 'File video/GIF tidak memiliki stream visual yang valid.');
      }
      videoInputPath = opts.visualPath;
      isAnimated = true;
    }

    let fpsUsed = fps;
    let webpSizeBytes = 0;

    if (!videoInputPath) {
      await renderStillStickerAndMp4Frame(opts.visualPath, workStickerPng, workMp4Png, {
        cropMode,
        scale,
        offsetX,
        offsetY,
        backdrop,
      });

      // Build static transparent 512x512 WebP (trying lossless, falling back to q80 if > maxBytes)
      await runFfmpeg(['-y', '-i', workStickerPng, '-vcodec', 'libwebp', '-lossless', '1', webpPath]);
      webpSizeBytes = (await fs.stat(webpPath)).size;
      if (webpSizeBytes > maxBytes) {
        await runFfmpeg(['-y', '-i', workStickerPng, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '80', webpPath]);
        webpSizeBytes = (await fs.stat(webpPath)).size;
      }
      fpsUsed = 1;

      // Build unified 512x512 MP4 for Save (SV) / non-linked share
      await runFfmpeg([
        '-y',
        '-loop', '1',
        '-framerate', '15',
        '-i', workMp4Png,
        '-i', workWav,
        '-t', String(fullDurationSec),
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-c:v', 'libx264',
        '-tune', 'stillimage',
        '-preset', 'veryfast',
        '-crf', '22',
        '-pix_fmt', 'yuv420p',
        '-c:a', 'aac',
        '-b:a', '128k',
        '-shortest',
        '-movflags', '+faststart',
        mp4Path,
      ]);
    } else {
      // Animated GIF/Video -> smart size ladder for smooth WebP animation <= 495 KB on WhatsApp HP
      const profiles = buildWebpProfiles(fps);
      for (const p of profiles) {
        const vf = buildWebpScaleFilter(cropMode, p.fps, p.size, p.denoise, true);
        await runFfmpeg([
          '-y',
          '-stream_loop', '-1',
          '-i', videoInputPath,
          '-t', String(stickerDurationSec),
          '-vf', vf,
          '-vcodec', 'libwebp_anim',
          '-lossless', '0',
          '-compression_level', '4',
          '-q:v', String(p.q),
          '-loop', '0',
          '-an',
          webpPath,
        ]);
        webpSizeBytes = (await fs.stat(webpPath)).size;
        fpsUsed = p.fps;
        if (webpSizeBytes <= maxBytes) break;
      }

      // Build unified 512x512 MP4 looping videoInputPath across fullDurationSec
      const mp4Filter =
        cropMode === 'contain'
          ? `fps=24,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=${bg.hex},format=yuv420p`
          : 'fps=24,scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=yuv420p';

      const matteSvg = buildCornerMatteSvg(cropMode, bg.hex);
      if (matteSvg) {
        await sharp(matteSvg).png().toFile(workMatte);
        await runFfmpeg([
          '-y',
          '-stream_loop', '-1',
          '-i', videoInputPath,
          '-i', workWav,
          '-i', workMatte,
          '-t', String(fullDurationSec),
          '-filter_complex', `[0:v]${mp4Filter}[v0];[v0][2:v]overlay=0:0,format=yuv420p[vout]`,
          '-map', '[vout]',
          '-map', '1:a:0',
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '23',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-movflags', '+faststart',
          mp4Path,
        ]);
      } else {
        await runFfmpeg([
          '-y',
          '-stream_loop', '-1',
          '-i', videoInputPath,
          '-i', workWav,
          '-t', String(fullDurationSec),
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-vf', mp4Filter,
          '-c:v', 'libx264',
          '-preset', 'veryfast',
          '-crf', '23',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-movflags', '+faststart',
          mp4Path,
        ]);
      }
    }

    const audioSizeBytes = (await fs.stat(audioPath)).size;
    const mp4SizeBytes = (await fs.stat(mp4Path)).size;

    return {
      webpPath,
      audioPath,
      mp4Path,
      webpSizeBytes,
      audioSizeBytes,
      mp4SizeBytes,
      isAnimated,
      stickerDurationSec,
      fullDurationSec,
      fpsUsed,
      maxKb,
      overLimit: webpSizeBytes > maxBytes,
      audioMode,
    };
  } finally {
    await safeUnlink(workStickerPng);
    await safeUnlink(workMp4Png);
    await safeUnlink(workGif);
    await safeUnlink(workWav);
    await safeUnlink(workMatte);
  }
}
