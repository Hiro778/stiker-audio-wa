import { config } from './config.js';
import { createAppServer } from './app.js';
import { startTempSweeper, sweepExpiredTempJobs } from './utils/tempStore.js';

async function main(): Promise<void> {
  await sweepExpiredTempJobs();
  const stopSweeper = startTempSweeper();
  const { httpServer, waClient } = await createAppServer();

  // Auto-resume saved Linked Device session silently
  void waClient.autoConnectIfSaved();

  // Bind strictly to 127.0.0.1 so local studio never exposes backend to public network
  httpServer.listen(config.PORT, config.HOST, () => {
    console.log(`[sonic-sticker] Local Studio API ready on http://${config.HOST}:${config.PORT}`);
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
