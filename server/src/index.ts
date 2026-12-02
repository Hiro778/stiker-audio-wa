import { config } from './config.js';
import { createAppServer } from './app.js';
import { startTempSweeper, sweepExpiredTempJobs } from './utils/tempStore.js';

async function main(): Promise<void> {
  await sweepExpiredTempJobs();
  const stopSweeper = startTempSweeper();
  const { httpServer, waClient } = await createAppServer();

  // Auto-resume saved WhatsApp session silently if auth exists (no manual re-pairing needed)
  void waClient.autoConnectIfSaved();

  httpServer.listen(config.PORT, () => {
    console.log(`[sonic-sticker] Studio API ready on http://localhost:${config.PORT}`);
  });

  const shutdown = () => {
    stopSweeper();
    void waClient.disconnect();
    httpServer.close(() => process.exit(0));
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[sonic-sticker] Fatal startup error:', err);
  process.exit(1);
});
