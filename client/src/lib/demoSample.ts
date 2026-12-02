export async function createDemoStickerVisual(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1E1B18';
  ctx.fillRect(0, 0, 512, 512);

  ctx.fillStyle = '#2A2520';
  ctx.beginPath();
  ctx.roundRect(44, 44, 424, 424, 72);
  ctx.fill();

  ctx.lineWidth = 8;
  ctx.strokeStyle = '#E5A03D';
  ctx.stroke();

  ctx.fillStyle = '#E5A03D';
  ctx.beginPath();
  ctx.arc(256, 186, 62, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#171513';
  ctx.beginPath();
  ctx.moveTo(238, 152);
  ctx.lineTo(290, 186);
  ctx.lineTo(238, 220);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#F5F1EB';
  ctx.font = '700 48px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SONIC', 256, 314);

  ctx.fillStyle = '#47C98A';
  ctx.font = '600 24px monospace';
  ctx.fillText('STICKER + AUDIO', 256, 368);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Gagal membuat sampel gambar'))), 'image/png');
  });
  return new File([blob], 'contoh-stiker.png', { type: 'image/png' });
}

export function createDemoSynthAudio(): File {
  const sampleRate = 44100;
  const durationSec = 3.2;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const freq = t < 1.0 ? 440 : t < 2.0 ? 554.37 : 659.25;
    const env = Math.sin(Math.PI * Math.min(1, t / durationSec)) * 0.55;
    const sample = Math.sin(2 * Math.PI * freq * t) * env;
    view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true);
  }

  return new File([buffer], 'contoh-audio.wav', { type: 'audio/wav' });
}
