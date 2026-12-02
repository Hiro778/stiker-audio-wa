import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import { probeMedia, runFfmpeg } from '../utils/mediaExec.js';
import { safeUnlink } from '../utils/tempStore.js';

export type CropMode = 'contain' | 'center' | 'top' | 'bottom' | 'left' | 'right' | 'rounded' | 'circle';
export type StickerMode = 'auto' | 'static' | 'animated';
export type AudioMode = 'full' | 'crop';

export const ALLOWED_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
export const ALLOWED_VIDEO_EXTS = new Set(['.gif', '.mp4', '.webm', '.mov', '.mkv', '.avi']);
export const ALLOWED_AUDIO_EXTS = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.aac', '.opus', '.webm', '.mp4']);

const CROP_OFFSETS: Record<string, string> = {
  center: '(iw-min(iw\\,ih))/2:(ih-min(iw\\,ih))/2',
  top: '(iw-min(iw\\,ih))/2:0',
  bottom: '(iw-min(iw\\,ih))/2:ih-min(iw\\,ih)',
  left: '0:(ih-min(iw\\,ih))/2',
  right: 'iw-min(iw\\,ih):(ih-min(iw\\,ih))/2',
};

export interface BuildSoundStickerOptions {
  visualPath: string;
  audioPath?: string;
  useVideoAudio?: boolean;
  outDir: string;
  stickerMode?: StickerMode;
  cropMode?: CropMode;
  scale?: number;
  offsetX?: number;
  offsetY?: number;
  visualStartSec?: number;
  durationSec?: number;
  fps?: number;
  maxKb?: number;
  audioMode?: AudioMode;
  audioStartSec?: number;
  audioEndSec?: number;
  volume?: number;
}

export interface BuildSoundStickerResult {
  webpPath: string;
  audioPath: string;
  webpSizeBytes: number;
  audioSizeBytes: number;
  isAnimated: boolean;
  durationSec: number;
  fpsUsed: number;
  maxKb: number;
  profileUsed: string;
  overLimit: boolean;
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

function buildMaskSvg(cropMode: CropMode): Buffer | null {
  if (cropMode === 'circle') {
    return Buffer.from('<svg width="512" height="512"><circle cx="256" cy="256" r="256" fill="#fff"/></svg>');
  }
  if (cropMode === 'rounded') {
    return Buffer.from('<svg width="512" height="512"><rect x="0" y="0" width="512" height="512" rx="72" ry="72" fill="#fff"/></svg>');
  }
  return null;
}

function buildVideoProfiles(targetFps: number): Array<{ fps: number; size: number; q: number; denoise: boolean }> {
  const fps = Math.round(clamp(targetFps, 10, 30));
  const fpsMid = Math.min(fps, 15);
  const fpsLow = Math.min(fps, 12);
  return [
    { fps, size: 512, q: 78, denoise: false },
    { fps, size: 512, q: 65, denoise: false },
    { fps, size: 512, q: 50, denoise: false },
    { fps, size: 512, q: 35, denoise: true },
    { fps, size: 512, q: 22, denoise: true },
    { fps, size: 384, q: 26, denoise: true },
    { fps: fpsMid, size: 320, q: 22, denoise: true },
    { fps: fpsMid, size: 288, q: 16, denoise: true },
    { fps: fpsLow, size: 256, q: 14, denoise: true },
    { fps: fpsLow, size: 224, q: 10, denoise: true },
  ];
}

function buildVideoScaleFilter(cropMode: CropMode, fps: number, size: number, denoise: boolean, animated: boolean): string {
  const fpsPart = animated ? `fps=${fps},` : '';
  const denoisePart = animated && denoise ? ',hqdn3d=2:1.5:4:3' : '';

  if (cropMode === 'contain') {
    const scaled = `${fpsPart}scale=${size}:${size}:force_original_aspect_ratio=decrease:flags=lanczos${denoisePart}`;
    const at512 = size < 512 ? `${scaled},scale=512:512:force_original_aspect_ratio=decrease:flags=bilinear` : scaled;
    return `${at512},format=yuva420p,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
  }

  const offset = CROP_OFFSETS[cropMode] ?? CROP_OFFSETS.center;
  const base = `${fpsPart}crop=min(iw\\,ih):min(iw\\,ih):${offset},scale=${size}:${size}:flags=lanczos${denoisePart},format=yuva420p`;
  return size < 512 ? `${base},scale=512:512:flags=bilinear` : base;
}

async function renderStillPng(
  inputPath: string,
  outPngPath: string,
  opts: { cropMode: CropMode; scale: number; offsetX: number; offsetY: number },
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

  const shiftX =
    opts.cropMode === 'left'
      ? Math.round((targetW - 512) / 2)
      : opts.cropMode === 'right'
        ? -Math.round((targetW - 512) / 2)
        : 0;
  const shiftY =
    opts.cropMode === 'top'
      ? Math.round((targetH - 512) / 2)
      : opts.cropMode === 'bottom'
        ? -Math.round((targetH - 512) / 2)
        : 0;

  const left = Math.round((512 - targetW) / 2 + shiftX + opts.offsetX);
  const top = Math.round((512 - targetH) / 2 + shiftY + opts.offsetY);

  const srcLeft = Math.max(0, -left);
  const srcTop = Math.max(0, -top);
  const dstLeft = Math.max(0, left);
  const dstTop = Math.max(0, top);
  const visibleW = Math.min(targetW - srcLeft, 512 - dstLeft);
  const visibleH = Math.min(targetH - srcTop, 512 - dstTop);

  let canvas = sharp({
    create: { width: 512, height: 512, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
  });

  if (visibleW > 0 && visibleH > 0) {
    const cropped = await sharp(resizedBuf)
      .extract({ left: srcLeft, top: srcTop, width: visibleW, height: visibleH })
      .png()
      .toBuffer();
    canvas = canvas.composite([{ input: cropped, left: dstLeft, top: dstTop }]);
  }

  let pngBuf = await canvas.png().toBuffer();
  const maskSvg = buildMaskSvg(opts.cropMode);
  if (maskSvg) {
    pngBuf = await sharp(pngBuf).composite([{ input: maskSvg, blend: 'dest-in' }]).png().toBuffer();
  }
  await fs.writeFile(outPngPath, pngBuf);
}

export async function assertValidOggOpusMono(oggPath: string): Promise<void> {
  const buf = await fs.readFile(oggPath);
  if (buf.length < 36 || buf.subarray(0, 4).toString('ascii') !== 'OggS') {
    throw new AppError(500, 'AUDIO_INVALID_CONTAINER', 'Output audio bukan container OGG yang valid.');
  }
  const idx = buf.indexOf(Buffer.from('OpusHead', 'ascii'));
  if (idx === -1 || idx + 10 > buf.length || buf[idx + 9] !== 1) {
    throw new AppError(500, 'AUDIO_INVALID_OPUS', 'Output audio wajib mono OGG/Opus (1 channel).');
  }
}

export async function assertValidWebp(webpPath: string, expectedAnimated: boolean): Promise<void> {
  const buf = await fs.readFile(webpPath);
  if (
    buf.length < 24 ||
    buf.subarray(0, 4).toString('ascii') !== 'RIFF' ||
    buf.subarray(8, 12).toString('ascii') !== 'WEBP'
  ) {
    throw new AppError(500, 'STICKER_INVALID_WEBP', 'Output stiker bukan file WebP yang valid.');
  }
  const hasAnim = buf.includes(Buffer.from('ANIM', 'ascii'));
  if (expectedAnimated && !hasAnim) {
    throw new AppError(500, 'STICKER_EXPECTED_ANIMATED', 'Mode stiker bergerak gagal menghasilkan Animated WebP.');
  }
  if (!expectedAnimated && hasAnim) {
    throw new AppError(500, 'STICKER_EXPECTED_STATIC', 'Mode stiker diam menghasilkan WebP animasi.');
  }
}

export async function buildSoundStickerAssets(opts: BuildSoundStickerOptions): Promise<BuildSoundStickerResult> {
  const visualExt = path.extname(opts.visualPath).toLowerCase();
  const isImageExt = ALLOWED_IMAGE_EXTS.has(visualExt);
  const isVideoExt = ALLOWED_VIDEO_EXTS.has(visualExt);

  if (!isImageExt && !isVideoExt) {
    throw new AppError(400, 'VISUAL_FORMAT_UNSUPPORTED', `Format visual ${visualExt} tidak didukung.`);
  }

  // Detect whether uploaded visual has motion frames (video, GIF, or animated WebP)
  let visualHasMotion = isVideoExt;
  if (visualExt === '.webp') {
    const webpMeta = await sharp(await fs.readFile(opts.visualPath)).metadata();
    visualHasMotion = (webpMeta.pages ?? 1) > 1;
  }

  const requestedMode: StickerMode = opts.stickerMode ?? 'auto';
  if (requestedMode === 'animated' && !visualHasMotion) {
    throw new AppError(
      400,
      'STATIC_IMAGE_NOT_ANIMATED',
      'File gambar diam (PNG/JPG/WebP statis) tidak memiliki animasi. Pilih mode Stiker Diam atau unggah MP4/GIF.',
    );
  }

  const outputAnimated = requestedMode === 'animated' ? true : requestedMode === 'static' ? false : visualHasMotion;

  const audioSourcePath = opts.useVideoAudio ? opts.visualPath : opts.audioPath;
  if (!audioSourcePath) {
    throw new AppError(400, 'AUDIO_REQUIRED', 'Pilih file audio, rekam suara, atau gunakan suara asli video.');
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
        ? 'Video tidak memiliki track suara (bisu). Unggah file audio terpisah.'
        : 'File audio tidak memiliki stream suara yang valid.',
    );
  }

  const srcAudioDur = Number(audioStream.duration ?? audioProbe.format.duration ?? 0);
  if (!Number.isFinite(srcAudioDur) || srcAudioDur <= 0.1) {
    throw new AppError(400, 'AUDIO_DURATION_UNKNOWN', 'Durasi audio tidak valid.');
  }

  const maxStickerDur = config.MAX_STICKER_DURATION_SEC;
  const requestedCap = clamp(opts.durationSec ?? 5, 1, maxStickerDur);
  const audioMode: AudioMode = opts.audioMode ?? 'full';

  let audioStart = 0;
  let finalDuration = Math.min(srcAudioDur, requestedCap);

  if (audioMode === 'crop') {
    audioStart = clamp(opts.audioStartSec ?? 0, 0, Math.max(0, srcAudioDur - 0.5));
    const rawEnd = opts.audioEndSec ?? srcAudioDur;
    const clampedEnd = Math.min(srcAudioDur, Math.max(audioStart + 0.5, rawEnd));
    finalDuration = clamp(Number((clampedEnd - audioStart).toFixed(2)), 0.5, maxStickerDur);
  } else {
    finalDuration = clamp(Number(Math.min(srcAudioDur, requestedCap).toFixed(2)), 0.5, maxStickerDur);
  }

  const cropMode: CropMode = opts.cropMode ?? 'contain';
  const scale = clamp(opts.scale ?? 1, 0.2, 3);
  const offsetX = clamp(opts.offsetX ?? 0, -256, 256);
  const offsetY = clamp(opts.offsetY ?? 0, -256, 256);
  const visualStartSec = Math.max(0, opts.visualStartSec ?? 0);
  const volume = clamp(opts.volume ?? 1, 0.1, 2.5);
  const targetFps = Math.round(clamp(opts.fps ?? 15, 10, 30));
  const rawMaxKb = opts.maxKb ?? config.DEFAULT_MAX_WEBP_KB;
  const maxKb = rawMaxKb === 0 ? 0 : Math.round(clamp(rawMaxKb, 150, 4096));
  const maxBytes = maxKb === 0 ? Infinity : maxKb * 1024;

  await fs.mkdir(opts.outDir, { recursive: true });
  const webpPath = path.join(opts.outDir, 'sticker.webp');
  const audioPath = path.join(opts.outDir, 'audio.ogg');

  const workFramePng = path.join(opts.outDir, 'work-frame.png');
  const workGif = path.join(opts.outDir, 'work-anim.gif');
  const workMattePng = path.join(opts.outDir, 'work-matte.png');

  try {
    // 1. Encode mono 48 kHz OGG/Opus audio track
    const audioArgs = ['-y'];
    if (audioStart > 0) audioArgs.push('-ss', String(audioStart));
    audioArgs.push(
      '-i', audioSourcePath,
      '-vn',
      '-t', String(finalDuration),
      '-c:a', 'libopus',
      '-b:a', '64k',
      '-ac', '1',
      '-ar', '48000',
      '-af', `volume=${volume.toFixed(2)}`,
      '-avoid_negative_ts', 'make_zero',
      audioPath,
    );
    await runFfmpeg(audioArgs);
    await assertValidOggOpusMono(audioPath);

    // 2. Encode Static WebP OR Animated WebP (NEVER MP4)
    let fpsUsed = 1;
    let profileUsed = 'static-512';
    let webpSizeBytes = 0;

    if (!outputAnimated) {
      let frameSourcePath = opts.visualPath;
      if (visualHasMotion) {
        // Extract single frame from video/GIF/animated WebP at visualStartSec
        if (visualExt === '.webp') {
          const buf = await fs.readFile(opts.visualPath);
          await sharp(buf, { page: 0 }).png().toFile(workFramePng);
        } else {
          await runFfmpeg([
            '-y',
            ...(visualStartSec > 0 ? ['-ss', String(visualStartSec)] : []),
            '-i', opts.visualPath,
            '-frames:v', '1',
            workFramePng,
          ]);
        }
        frameSourcePath = workFramePng;
      }

      const workFinalPng = `${workFramePng}.final.png`;
      try {
        await renderStillPng(frameSourcePath, workFinalPng, { cropMode, scale, offsetX, offsetY });
        await runFfmpeg(['-y', '-i', workFinalPng, '-vcodec', 'libwebp', '-lossless', '1', webpPath]);
        webpSizeBytes = (await fs.stat(webpPath)).size;
        profileUsed = 'static-lossless-512';

        if (webpSizeBytes > maxBytes) {
          await runFfmpeg(['-y', '-i', workFinalPng, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '80', webpPath]);
          webpSizeBytes = (await fs.stat(webpPath)).size;
          profileUsed = 'static-q80-512';
        }
      } finally {
        await safeUnlink(workFinalPng);
      }
    } else {
      let animInputPath = opts.visualPath;
      if (visualExt === '.webp') {
        const buf = await fs.readFile(opts.visualPath);
        await sharp(buf, { animated: true })
          .resize(512, 512, { fit: cropMode === 'contain' ? 'contain' : 'cover', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .gif({ effort: 1, dither: 0 })
          .toFile(workGif);
        animInputPath = workGif;
      } else {
        const vProbe = await probeMedia(opts.visualPath);
        if (!vProbe.streams.some((s) => s.codec_type === 'video')) {
          throw new AppError(400, 'VIDEO_STREAM_MISSING', 'File video/GIF tidak memiliki stream visual yang valid.');
        }
      }

      const profiles = buildVideoProfiles(targetFps);
      const maskSvg = buildMaskSvg(cropMode);
      if (maskSvg) {
        await sharp(maskSvg).png().toFile(workMattePng);
      }

      for (const prof of profiles) {
        const vf = buildVideoScaleFilter(cropMode, prof.fps, prof.size, prof.denoise, true);
        const args = ['-y'];
        if (visualStartSec > 0 && visualExt !== '.webp') args.push('-ss', String(visualStartSec));

        if (maskSvg) {
          args.push(
            '-stream_loop', '-1',
            '-i', animInputPath,
            '-i', workMattePng,
            '-t', String(finalDuration),
            '-filter_complex', `[0:v]${vf}[v0];[v0][1:v]alphamerge,format=yuva420p[vout]`,
            '-map', '[vout]',
          );
        } else {
          args.push(
            '-stream_loop', '-1',
            '-i', animInputPath,
            '-t', String(finalDuration),
            '-vf', vf,
          );
        }

        args.push(
          '-vcodec', 'libwebp_anim',
          '-lossless', '0',
          '-compression_level', '4',
          '-q:v', String(prof.q),
          '-loop', '0',
          '-an',
          webpPath,
        );

        await runFfmpeg(args);
        webpSizeBytes = (await fs.stat(webpPath)).size;
        fpsUsed = prof.fps;
        profileUsed = `${prof.size}px-${prof.fps}fps-q${prof.q}`;
        if (webpSizeBytes <= maxBytes) break;
      }
    }

    await assertValidWebp(webpPath, outputAnimated);
    const outOggProbe = await probeMedia(audioPath);
    const audioDurationSec = Number(
      Number(outOggProbe.streams.find((s) => s.codec_type === 'audio')?.duration ?? outOggProbe.format.duration ?? finalDuration).toFixed(1),
    );
    const audioSizeBytes = (await fs.stat(audioPath)).size;

    await fs.writeFile(
      path.join(opts.outDir, 'meta.json'),
      JSON.stringify({
        isAnimated: outputAnimated,
        durationSec: audioDurationSec,
        fpsUsed,
        maxKb,
        profileUsed,
        webpSizeBytes,
        audioSizeBytes,
      }),
    );

    return {
      webpPath,
      audioPath,
      webpSizeBytes,
      audioSizeBytes,
      isAnimated: outputAnimated,
      durationSec: audioDurationSec,
      fpsUsed,
      maxKb,
      profileUsed,
      overLimit: maxBytes !== Infinity && webpSizeBytes > maxBytes,
    };
  } finally {
    await safeUnlink(workFramePng);
    await safeUnlink(workGif);
    await safeUnlink(workMattePng);
  }
}
