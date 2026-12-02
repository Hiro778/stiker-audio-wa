import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const clientDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcDir = path.join(clientDir, 'node_modules', '@ffmpeg', 'core', 'dist', 'esm');
const destDir = path.join(clientDir, 'public', 'ffmpeg');

fs.mkdirSync(destDir, { recursive: true });

for (const file of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) {
  const src = path.join(srcDir, file);
  const dest = path.join(destDir, file);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing ${src}. Run npm --prefix client install first.`);
  }
  const srcStat = fs.statSync(src);
  const destStat = fs.existsSync(dest) ? fs.statSync(dest) : null;
  if (!destStat || destStat.size !== srcStat.size) {
    fs.copyFileSync(src, dest);
    console.log(`[sync-ffmpeg] Copied ${file} (${(srcStat.size / (1024 * 1024)).toFixed(1)} MB)`);
  }
}
