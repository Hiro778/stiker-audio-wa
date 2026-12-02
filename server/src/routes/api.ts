import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { config } from '../config.js';
import { buildSoundStickerAssets } from '../services/media.js';
import type { TargetType, WhatsAppLocalClient } from '../services/waClient.js';
import { AppError, toErrorPayload } from '../utils/errors.js';
import {
  assertValidJobId,
  cleanupJob,
  createJobDir,
  ensureUploadsDir,
  getJobDir,
  safeUnlink,
} from '../utils/tempStore.js';

const ConvertBodySchema = z.object({
  stickerMode: z.enum(['auto', 'static', 'animated']).default('auto'),
  cropMode: z.enum(['contain', 'center', 'top', 'bottom', 'left', 'right', 'rounded', 'circle']).default('contain'),
  scale: z.coerce.number().min(0.2).max(3).default(1),
  offsetX: z.coerce.number().min(-256).max(256).default(0),
  offsetY: z.coerce.number().min(-256).max(256).default(0),
  visualStartSec: z.coerce.number().min(0).default(0),
  durationSec: z.coerce.number().min(1).max(15).default(5),
  fps: z.coerce.number().min(10).max(30).default(15),
  maxKb: z.coerce.number().min(0).max(4096).default(config.DEFAULT_MAX_WEBP_KB),
  audioMode: z.enum(['full', 'crop']).default('full'),
  audioStartSec: z.coerce.number().min(0).default(0),
  audioEndSec: z.coerce.number().min(0).optional(),
  volume: z.coerce.number().min(0.1).max(2.5).default(1),
  useVideoAudio: z.enum(['true', 'false']).optional(),
});

const SendBodySchema = z.object({
  jobId: z.string(),
  targetType: z.enum(['self', 'contact', 'group', 'channel']),
  targetPhone: z.string().optional().default(''),
  targetJid: z.string().optional().default(''),
  targetLabel: z.string().optional().default(''),
});

export function createApiRouter(waClient: WhatsAppLocalClient): express.Router {
  const router = express.Router();
  const sseClients = new Set<Response>();

  waClient.onStateChange((state) => {
    const payload = `event: state\ndata: ${JSON.stringify(state)}\n\n`;
    for (const clientRes of sseClients) {
      try {
        clientRes.write(payload);
      } catch {
        sseClients.delete(clientRes);
      }
    }
  });

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      ensureUploadsDir()
        .then((dir) => cb(null, dir))
        .catch((err) => cb(err as Error, config.UPLOADS_DIR));
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname || '').toLowerCase();
      cb(null, `${crypto.randomUUID()}${ext}`);
    },
  });

  const upload = multer({
    storage,
    limits: {
      fileSize: config.MAX_UPLOAD_BYTES,
      files: 2,
    },
  });

  const asyncRoute =
    (fn: (req: Request, res: Response, next: NextFunction) => Promise<void>) =>
    (req: Request, res: Response, next: NextFunction) => {
      fn(req, res, next).catch(next);
    };

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'sonic-sticker',
      waPhase: waClient.getState().phase,
      maxStickerDurationSec: config.MAX_STICKER_DURATION_SEC,
    });
  });

  router.get('/status', (_req, res) => {
    res.json(waClient.getState());
  });

  router.get('/events', (req, res) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    });
    res.write(`event: state\ndata: ${JSON.stringify(waClient.getState())}\n\n`);
    sseClients.add(res);
    req.on('close', () => {
      sseClients.delete(res);
    });
  });

  router.post(
    '/wa/connect',
    asyncRoute(async (_req, res) => {
      const state = await waClient.connect();
      res.json(state);
    }),
  );

  router.post(
    '/wa/pairing-code',
    asyncRoute(async (req, res) => {
      const phone = String((req.body as { phone?: string } | undefined)?.phone || '');
      const code = await waClient.requestPairingCode(phone);
      res.json({ ok: true, code });
    }),
  );

  router.post(
    '/wa/disconnect',
    asyncRoute(async (_req, res) => {
      const state = await waClient.disconnect();
      res.json(state);
    }),
  );

  router.post(
    '/wa/logout',
    asyncRoute(async (_req, res) => {
      const state = await waClient.logout();
      res.json(state);
    }),
  );

  router.get(
    '/wa/groups',
    asyncRoute(async (_req, res) => {
      const groups = await waClient.listGroups();
      res.json({ groups });
    }),
  );

  router.post(
    '/wa/resolve-channel',
    asyncRoute(async (req, res) => {
      const input = String((req.body as { input?: string } | undefined)?.input || '');
      const channel = await waClient.resolveChannel(input);
      res.json({ channel });
    }),
  );

  router.post(
    '/convert',
    upload.fields([
      { name: 'visual', maxCount: 1 },
      { name: 'audio', maxCount: 1 },
    ]),
    asyncRoute(async (req, res) => {
      const files = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
      const visualFile = files.visual?.[0];
      const audioFile = files.audio?.[0];

      try {
        if (!visualFile) {
          throw new AppError(400, 'VISUAL_REQUIRED', 'Pilih file gambar, GIF, WebP, atau video terlebih dahulu.');
        }

        const parsed = ConvertBodySchema.safeParse(req.body ?? {});
        if (!parsed.success) {
          throw new AppError(400, 'INVALID_CONVERT_PARAMS', 'Parameter konversi media tidak valid.');
        }

        const useVideoAudio = parsed.data.useVideoAudio === 'true';
        if (!useVideoAudio && !audioFile) {
          throw new AppError(400, 'AUDIO_REQUIRED', 'Pilih file audio, rekam suara, atau gunakan suara video.');
        }

        const { jobId, dir } = await createJobDir();
        try {
          const result = await buildSoundStickerAssets({
            visualPath: visualFile.path,
            audioPath: audioFile?.path,
            useVideoAudio,
            outDir: dir,
            stickerMode: parsed.data.stickerMode,
            cropMode: parsed.data.cropMode,
            scale: parsed.data.scale,
            offsetX: parsed.data.offsetX,
            offsetY: parsed.data.offsetY,
            visualStartSec: parsed.data.visualStartSec,
            durationSec: parsed.data.durationSec,
            fps: parsed.data.fps,
            maxKb: parsed.data.maxKb,
            audioMode: parsed.data.audioMode,
            audioStartSec: parsed.data.audioStartSec,
            audioEndSec: parsed.data.audioEndSec,
            volume: parsed.data.volume,
          });

          const ts = Date.now();
          res.json({
            jobId,
            webpUrl: `/api/jobs/${jobId}/sticker.webp?t=${ts}`,
            audioUrl: `/api/jobs/${jobId}/audio.ogg?t=${ts}`,
            webpSizeBytes: result.webpSizeBytes,
            audioSizeBytes: result.audioSizeBytes,
            isAnimated: result.isAnimated,
            durationSec: result.durationSec,
            fpsUsed: result.fpsUsed,
            maxKb: result.maxKb,
            profileUsed: result.profileUsed,
            overLimit: result.overLimit,
          });
        } catch (err) {
          await cleanupJob(jobId);
          throw err;
        }
      } finally {
        await safeUnlink(visualFile?.path);
        await safeUnlink(audioFile?.path);
      }
    }),
  );

  router.get(
    '/jobs/:jobId/:asset',
    asyncRoute(async (req, res) => {
      const jobId = assertValidJobId(String(req.params.jobId ?? ''));
      const asset = String(req.params.asset ?? '');

      const assetMap: Record<string, { file: string; mime: string }> = {
        'sticker.webp': { file: 'sticker.webp', mime: 'image/webp' },
        'audio.ogg': { file: 'audio.ogg', mime: 'audio/ogg' },
      };

      const meta = assetMap[asset];
      if (!meta) {
        throw new AppError(404, 'ASSET_NOT_FOUND', 'Aset preview tidak ditemukan.');
      }

      const filePath = path.join(getJobDir(jobId), meta.file);
      try {
        await fs.access(filePath);
      } catch {
        throw new AppError(404, 'ASSET_NOT_FOUND', 'File hasil belum dibuat atau sudah kedaluwarsa.');
      }

      res.setHeader('Content-Type', meta.mime);
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(filePath);
    }),
  );

  router.delete(
    '/jobs/:jobId',
    asyncRoute(async (req, res) => {
      const jobId = assertValidJobId(String(req.params.jobId ?? ''));
      await cleanupJob(jobId);
      res.json({ ok: true, jobId });
    }),
  );

  router.post(
    '/send',
    asyncRoute(async (req, res) => {
      const parsed = SendBodySchema.safeParse(req.body ?? {});
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_SEND_BODY', 'Pilih tujuan pengiriman dan pastikan jobId valid.');
      }

      const jobId = assertValidJobId(parsed.data.jobId);
      const dir = getJobDir(jobId);
      const webpPath = path.join(dir, 'sticker.webp');
      const oggPath = path.join(dir, 'audio.ogg');
      const metaPath = path.join(dir, 'meta.json');

      let isAnimated = false;
      let durationSec = 5;
      try {
        const webpBuf = await fs.readFile(webpPath);
        await fs.access(oggPath);
        isAnimated = webpBuf.includes(Buffer.from('ANIM', 'ascii'));
        try {
          const metaRaw = JSON.parse(await fs.readFile(metaPath, 'utf8')) as {
            isAnimated?: boolean;
            durationSec?: number;
          };
          if (typeof metaRaw.isAnimated === 'boolean') isAnimated = metaRaw.isAnimated;
          if (typeof metaRaw.durationSec === 'number') durationSec = metaRaw.durationSec;
        } catch {
          // Use binary header fallback
        }
      } catch {
        throw new AppError(404, 'STICKER_NOT_READY', 'Konversi & preview stiker terlebih dahulu sebelum mengirim.');
      }

      const record = await waClient.sendSoundSticker({
        webpPath,
        oggPath,
        isAnimated,
        durationSec,
        targetType: parsed.data.targetType as TargetType,
        targetPhone: parsed.data.targetPhone,
        targetJid: parsed.data.targetJid,
        targetLabel: parsed.data.targetLabel,
      });

      res.json({ ok: true, record });
    }),
  );

  router.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({
        code: 'FILE_TOO_LARGE',
        message: `Ukuran file melebihi batas maksimal ${config.MAX_UPLOAD_MB} MB.`,
      });
      return;
    }
    const payload = toErrorPayload(err);
    res.status(payload.statusCode).json({
      code: payload.code,
      message: payload.message,
      ...(payload.details ? { details: payload.details } : {}),
    });
  });

  return router;
}
