import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import { config } from './config.js';
import { createApiRouter } from './routes/api.js';
import { WhatsAppLocalClient } from './services/waClient.js';
import { ensureUploadsDir } from './utils/tempStore.js';

export async function createAppServer(opts: { authDir?: string } = {}): Promise<{
  app: express.Express;
  httpServer: http.Server;
  waClient: WhatsAppLocalClient;
}> {
  await fs.mkdir(config.TEMP_DIR, { recursive: true });
  await ensureUploadsDir();

  const waClient = new WhatsAppLocalClient(opts.authDir ?? config.AUTH_DIR);

  const allowedOrigins = config.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const app = express();
  app.use(
    cors({
      origin: allowedOrigins.length === 1 ? allowedOrigins[0] : allowedOrigins,
      methods: ['GET', 'POST', 'DELETE'],
    }),
  );
  app.use(express.json({ limit: '1mb' }));

  app.use('/api', createApiRouter(waClient));

  try {
    await fs.access(path.join(config.CLIENT_DIST_DIR, 'index.html'));
    app.use(express.static(config.CLIENT_DIST_DIR));
  } catch {
    // Dev mode uses Vite proxy on port 5173
  }

  const httpServer = http.createServer(app);
  return { app, httpServer, waClient };
}
