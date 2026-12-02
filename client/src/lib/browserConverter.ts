import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import type { AudioConfig, ConvertResponse, VisualConfig } from '../types/sonic';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoadPromise: Promise<FFmpeg> | null = null;

async function getFfmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance?.loaded) return ffmpegInstance;
  if (!ffmpegLoadPromise) {
    ffmpegLoadPromise = (async () => {
      const ff = new FFmpeg();
      const coreURL = new URL('ffmpeg/ffmpeg-core.js', document.baseURI).href;
      const wasmURL = new URL('ffmpeg/ffmpeg-core.wasm', document.baseURI).href;
      await ff.load({ coreURL, wasmURL });
      ffmpegInstance = ff;
      return ff;
    })();
  }
  return ffmpegLoadPromise;
}

async function execChecked(ff: FFmpeg, args: string[], label: string): Promise<void> {
  const code = await ff.exec(args);
  if (code !== 0) {
    throw new Error(`FFmpeg browser gagal pada tahap ${label} (exit ${code}).`);
  }
}

async function renderCanvasPairPng(
  visualFile: File,
  cfg: VisualConfig,
): Promise<{ transparentPng: Uint8Array; opaquePng: Uint8Array }> {
  const url = URL.createObjectURL(visualFile);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Gambar tidak dapat dibaca oleh browser.'));
      el.src = url;
    });

    const drawStage = (withBackdrop: boolean) => {
      const canvas = document.createElement('canvas');
      canvas.width = 512;
      canvas.height = 512;
      const ctx = canvas.getContext('2d')!;

      if (withBackdrop) {
        ctx.fillStyle = cfg.backdrop === 'light' ? '#F5F3EE' : '#171513';
        ctx.fillRect(0, 0, 512, 512);
      } else {
        ctx.clearRect(0, 0, 512, 512);
      }

      ctx.save();
      if (cfg.cropMode === 'circle') {
        ctx.beginPath();
        ctx.arc(256, 256, 256, 0, Math.PI * 2);
        ctx.clip();
      } else if (cfg.cropMode === 'rounded') {
        ctx.beginPath();
        ctx.roundRect(0, 0, 512, 512, 72);
        ctx.clip();
      }

      const baseRatio =
        cfg.cropMode === 'contain'
          ? Math.min(512 / img.naturalWidth, 512 / img.naturalHeight)
          : Math.max(512 / img.naturalWidth, 512 / img.naturalHeight);
      const w = img.naturalWidth * baseRatio * cfg.scale;
      const h = img.naturalHeight * baseRatio * cfg.scale;
      const x = (512 - w) / 2 + cfg.offsetX;
      const y = (512 - h) / 2 + cfg.offsetY;
      ctx.drawImage(img, x, y, w, h);
      ctx.restore();

      return new Promise<Uint8Array>((resolve, reject) => {
        canvas.toBlob((blob) => {
          if (!blob) return reject(new Error('Gagal ekspor canvas PNG.'));
          blob.arrayBuffer().then((b) => resolve(new Uint8Array(b)));
        }, 'image/png');
      });
    };

    const [transparentPng, opaquePng] = await Promise.all([drawStage(false), drawStage(true)]);
    return { transparentPng, opaquePng };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function detectMediaDurationSec(file: File): Promise<number> {
  const url = URL.createObjectURL(file);
  try {
    return await new Promise<number>((resolve) => {
      const el = document.createElement(file.type.startsWith('video/') ? 'video' : 'audio');
      el.preload = 'metadata';
      el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 5);
      el.onerror = () => resolve(5);
      el.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function getExt(name: string, fallback: string): string {
  const m = name.toLowerCase().match(/\.[a-z0-9]{1,6}$/);
  return m ? m[0] : fallback;
}

export async function convertInBrowser(params: {
  visualFile: File;
  audioFile: File | null;
  visualConfig: VisualConfig;
  audioConfig: AudioConfig;
}): Promise<ConvertResponse> {
  const ff = await getFfmpeg();
  const jobId = crypto.randomUUID();

  const isVideo =
    params.visualFile.type.startsWith('video/') ||
    /\.(mp4|webm|mov|gif|mkv|avi)$/i.test(params.visualFile.name);
  const audioSourceFile = params.audioConfig.useVideoAudio ? params.visualFile : params.audioFile;
  if (!audioSourceFile) {
    throw new Error('Pilih file audio, rekam suara, atau aktifkan suara video.');
  }

  const rawDuration = await detectMediaDurationSec(audioSourceFile);
  let startSec = 0;
  let fullDurationSec = Math.min(rawDuration, 180);
  if (params.audioConfig.audioMode === 'crop') {
    startSec = Math.max(0, Math.min(params.audioConfig.startTime, Math.max(0, rawDuration - 0.3)));
    const endSec = Math.min(rawDuration, Math.max(startSec + 0.3, params.audioConfig.endTime));
    fullDurationSec = Number((endSec - startSec).toFixed(2));
  } else {
    fullDurationSec = Number(fullDurationSec.toFixed(2));
  }
  const stickerDurationSec = Number(Math.min(fullDurationSec, 15).toFixed(2));

  const inAudioName = `in_audio_${jobId}${getExt(audioSourceFile.name, '.wav')}`;
  const inVideoName = `in_visual_${jobId}${getExt(params.visualFile.name, '.mp4')}`;
  const wavName = `work_${jobId}.wav`;
  const stickerPng = `sticker_${jobId}.png`;
  const mp4Png = `mp4_${jobId}.png`;
  const outWebp = `out_${jobId}.webp`;
  const outOgg = `out_${jobId}.ogg`;
  const outMp4 = `out_${jobId}.mp4`;

  const tempFiles = [inAudioName, inVideoName, wavName, stickerPng, mp4Png, outWebp, outOgg, outMp4];

  try {
    await ff.writeFile(inAudioName, await fetchFile(audioSourceFile));
    await execChecked(
      ff,
      [
        '-y',
        '-ss', String(startSec),
        '-t', String(fullDurationSec),
        '-i', inAudioName,
        '-vn',
        '-ac', '2',
        '-ar', '44100',
        '-af', `volume=${params.audioConfig.volume.toFixed(2)}`,
        wavName,
      ],
      'audio-wav',
    );

    await execChecked(
      ff,
      ['-y', '-i', wavName, '-t', String(stickerDurationSec), '-c:a', 'libopus', '-b:a', '64k', '-ac', '1', '-ar', '48000', outOgg],
      'audio-opus',
    );

    let isAnimated = false;
    const bgHex = params.visualConfig.backdrop === 'light' ? '0xF5F3EE' : '0x171513';

    if (!isVideo) {
      const { transparentPng, opaquePng } = await renderCanvasPairPng(params.visualFile, params.visualConfig);
      await ff.writeFile(stickerPng, transparentPng);
      await ff.writeFile(mp4Png, opaquePng);

      await execChecked(ff, ['-y', '-i', stickerPng, '-vcodec', 'libwebp', '-lossless', '0', '-q:v', '82', outWebp], 'still-webp');
      await execChecked(
        ff,
        [
          '-y',
          '-loop', '1',
          '-framerate', '12',
          '-i', mp4Png,
          '-i', wavName,
          '-t', String(fullDurationSec),
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-crf', '24',
          '-pix_fmt', 'yuv420p',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-shortest',
          '-movflags', '+faststart',
          outMp4,
        ],
        'still-mp4',
      );
    } else {
      isAnimated = true;
      await ff.writeFile(inVideoName, await fetchFile(params.visualFile));

      const webpVf =
        params.visualConfig.cropMode === 'contain'
          ? 'fps=12,scale=512:512:force_original_aspect_ratio=decrease,format=yuva420p,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000'
          : 'fps=12,scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=yuva420p';

      await execChecked(
        ff,
        [
          '-y',
          '-stream_loop', '-1',
          '-i', inVideoName,
          '-t', String(stickerDurationSec),
          '-vf', webpVf,
          '-vcodec', 'libwebp_anim',
          '-lossless', '0',
          '-q:v', '60',
          '-loop', '0',
          '-an',
          outWebp,
        ],
        'anim-webp',
      );

      const mp4Vf =
        params.visualConfig.cropMode === 'contain'
          ? `fps=20,scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=${bgHex},format=yuv420p`
          : 'fps=20,scale=512:512:force_original_aspect_ratio=increase,crop=512:512,format=yuv420p';

      await execChecked(
        ff,
        [
          '-y',
          '-stream_loop', '-1',
          '-i', inVideoName,
          '-i', wavName,
          '-t', String(fullDurationSec),
          '-map', '0:v:0',
          '-map', '1:a:0',
          '-vf', mp4Vf,
          '-c:v', 'libx264',
          '-preset', 'ultrafast',
          '-crf', '25',
          '-c:a', 'aac',
          '-b:a', '128k',
          '-movflags', '+faststart',
          outMp4,
        ],
        'video-mp4',
      );
    }

    const webpBytes = new Uint8Array((await ff.readFile(outWebp)) as Uint8Array);
    const oggBytes = new Uint8Array((await ff.readFile(outOgg)) as Uint8Array);
    const mp4Bytes = new Uint8Array((await ff.readFile(outMp4)) as Uint8Array);

    const webpBlob = new Blob([webpBytes], { type: 'image/webp' });
    const oggBlob = new Blob([oggBytes], { type: 'audio/ogg' });
    const mp4Blob = new Blob([mp4Bytes], { type: 'video/mp4' });

    const webpUrl = URL.createObjectURL(webpBlob);
    const audioUrl = URL.createObjectURL(oggBlob);
    const mp4Url = URL.createObjectURL(mp4Blob);

    return {
      jobId,
      sourceEngine: 'browser-wasm',
      webpUrl,
      webpDownloadUrl: webpUrl,
      audioUrl,
      audioDownloadUrl: audioUrl,
      mp4Url,
      mp4DownloadUrl: mp4Url,
      webpSizeBytes: webpBytes.byteLength,
      audioSizeBytes: oggBytes.byteLength,
      mp4SizeBytes: mp4Bytes.byteLength,
      isAnimated,
      stickerDurationSec,
      fullDurationSec,
      fpsUsed: isAnimated ? 12 : 1,
      maxKb: 495,
      overLimit: webpBytes.byteLength > 495 * 1024,
      audioMode: params.audioConfig.audioMode,
    };
  } finally {
    for (const f of tempFiles) {
      await ff.deleteFile(f).catch(() => {});
    }
  }
}
