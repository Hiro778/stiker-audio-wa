import { useEffect, useRef, useState } from 'react';
import { Move, RotateCcw, Upload } from 'lucide-react';
import type { CropMode, StickerMode, VisualConfig } from '../types/sonic';

interface VisualCardProps {
  visualFile: File | null;
  visualUrl: string | null;
  isVideoSource: boolean;
  config: VisualConfig;
  onSelectFile: (file: File) => void;
  onChangeConfig: (next: VisualConfig) => void;
}

const STICKER_MODES: Array<{ id: StickerMode; label: string }> = [
  { id: 'auto', label: 'Otomatis' },
  { id: 'static', label: 'Stiker Diam' },
  { id: 'animated', label: 'Stiker Bergerak' },
];

const CROP_OPTIONS: Array<{ id: CropMode; label: string }> = [
  { id: 'contain', label: 'Utuh' },
  { id: 'center', label: 'Tengah' },
  { id: 'top', label: 'Atas' },
  { id: 'bottom', label: 'Bawah' },
  { id: 'left', label: 'Kiri' },
  { id: 'right', label: 'Kanan' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'circle', label: 'Bulat' },
];

const MAX_KB_OPTIONS = [
  { value: 300, label: '300 KB (Ringan)' },
  { value: 495, label: '495 KB (Disarankan)' },
  { value: 750, label: '750 KB' },
  { value: 1024, label: '1 MB' },
  { value: 2048, label: '2 MB' },
  { value: 0, label: 'Tanpa Batas' },
];

export function VisualCard({
  visualFile,
  visualUrl,
  isVideoSource,
  config,
  onSelectFile,
  onChangeConfig,
}: VisualCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; startY: number; origX: number; origY: number }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const [loadedTick, setLoadedTick] = useState(0);

  useEffect(() => {
    imageRef.current = null;
    videoRef.current = null;
    if (!visualUrl) return;

    if (isVideoSource && !visualFile?.name.toLowerCase().endsWith('.gif')) {
      const video = document.createElement('video');
      video.src = visualUrl;
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.onloadeddata = () => {
        videoRef.current = video;
        void video.play().catch(() => {});
        setLoadedTick((t) => t + 1);
      };
      return () => {
        video.pause();
        video.src = '';
      };
    }

    const img = new Image();
    img.src = visualUrl;
    img.onload = () => {
      imageRef.current = img;
      setLoadedTick((t) => t + 1);
    };
  }, [visualUrl, isVideoSource, visualFile]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const draw = () => {
      ctx.clearRect(0, 0, 512, 512);
      const source = videoRef.current || imageRef.current;

      if (source) {
        const srcW = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
        const srcH = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;

        if (srcW > 0 && srcH > 0) {
          ctx.save();
          if (config.cropMode === 'circle') {
            ctx.beginPath();
            ctx.arc(256, 256, 256, 0, Math.PI * 2);
            ctx.clip();
          } else if (config.cropMode === 'rounded') {
            ctx.beginPath();
            ctx.roundRect(0, 0, 512, 512, 72);
            ctx.clip();
          }

          const baseRatio =
            config.cropMode === 'contain' ? Math.min(512 / srcW, 512 / srcH) : Math.max(512 / srcW, 512 / srcH);
          const w = srcW * baseRatio * config.scale;
          const h = srcH * baseRatio * config.scale;

          let shiftX = 0;
          let shiftY = 0;
          if (config.cropMode === 'left') shiftX = (w - 512) / 2;
          if (config.cropMode === 'right') shiftX = -(w - 512) / 2;
          if (config.cropMode === 'top') shiftY = (h - 512) / 2;
          if (config.cropMode === 'bottom') shiftY = -(h - 512) / 2;

          const x = (512 - w) / 2 + shiftX + config.offsetX;
          const y = (512 - h) / 2 + shiftY + config.offsetY;
          ctx.drawImage(source, x, y, w, h);
          ctx.restore();
        }
      }

      if (videoRef.current) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [config, loadedTick]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!visualUrl || isVideoSource) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: config.offsetX,
      origY: config.offsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = 512 / Math.max(1, rect.width);
    const dx = Math.round((e.clientX - dragRef.current.startX) * ratio);
    const dy = Math.round((e.clientY - dragRef.current.startY) * ratio);
    onChangeConfig({
      ...config,
      offsetX: Math.max(-256, Math.min(256, dragRef.current.origX + dx)),
      offsetY: Math.max(-256, Math.min(256, dragRef.current.origY + dy)),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  const willAnimate = config.stickerMode === 'animated' || (config.stickerMode === 'auto' && isVideoSource);

  return (
    <section className="studio-panel rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)] flex items-baseline gap-2.5">
            <span className="font-mono text-xs font-semibold text-[var(--accent-amber)] tabular-nums">01</span>
            <span>Visual Stiker (512×512 WebP)</span>
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Pilih gambar diam (PNG, JPG, WebP) atau bergerak (MP4, GIF, WebM).
          </p>
        </div>

        <label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent-amber)] transition-colors cursor-pointer">
          <Upload className="h-4 w-4 text-[var(--accent-amber)]" />
          <span>{visualFile ? 'Ganti Media' : 'Pilih Gambar/Video'}</span>
          <input
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov,.mkv,.avi"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectFile(f);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-5 items-start">
        <div className="space-y-2">
          <div className="relative aspect-square w-full max-w-[240px] mx-auto overflow-hidden rounded-xl border border-[var(--border-line)] checker-stage">
            {!visualUrl ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                <p className="text-sm font-medium text-[var(--text-secondary)]">Belum ada visual</p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Pilih gambar/GIF/MP4 atau klik Coba Contoh di atas.
                </p>
              </div>
            ) : (
              <canvas
                ref={canvasRef}
                width={512}
                height={512}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className={`h-full w-full touch-none ${isVideoSource ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'}`}
              />
            )}
          </div>
          {visualFile && (
            <div className="flex items-center justify-between px-1 text-xs text-[var(--text-muted)]">
              <span className="truncate max-w-[150px] font-mono">{visualFile.name}</span>
              {!isVideoSource && (
                <span className="inline-flex items-center gap-1 text-[var(--text-secondary)]">
                  <Move className="h-3.5 w-3.5" /> Geser
                </span>
              )}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {/* Pilihan Stiker Diam vs Bergerak */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Tipe Output Stiker
            </span>
            <div className="grid grid-cols-3 gap-2">
              {STICKER_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  disabled={m.id === 'animated' && Boolean(visualFile) && !isVideoSource}
                  onClick={() => onChangeConfig({ ...config, stickerMode: m.id })}
                  className={`min-h-11 rounded-xl border px-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                    config.stickerMode === m.id
                      ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Crop Mode */}
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Mode Crop (512×512 Transparan)
            </span>
            <div className="grid grid-cols-4 gap-1.5">
              {CROP_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onChangeConfig({ ...config, cropMode: opt.id })}
                  className={`min-h-11 rounded-xl border px-2 text-xs font-medium transition-colors cursor-pointer ${
                    config.cropMode === opt.id
                      ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                      : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Still Image Zoom/Reset */}
          {!isVideoSource && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)]">Zoom Gambar</span>
                <span className="font-mono text-[var(--text-primary)] tabular-nums">{config.scale.toFixed(2)}×</span>
              </div>
              <div className="flex items-center gap-3">
                <input
                  type="range"
                  aria-label="Zoom Gambar"
                  min={0.4}
                  max={2.6}
                  step={0.05}
                  value={config.scale}
                  onChange={(e) => onChangeConfig({ ...config, scale: Number(e.target.value) })}
                  className="h-2 w-full accent-[var(--accent-amber)] cursor-pointer"
                />
                <button
                  type="button"
                  title="Reset posisi dan zoom"
                  onClick={() => onChangeConfig({ ...config, scale: 1, offsetX: 0, offsetY: 0 })}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <RotateCcw className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          {/* Duration, FPS & Max WebP Size */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1 text-xs">
              <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                Durasi Maks (1–15 dtk)
              </span>
              <input
                type="number"
                min={1}
                max={15}
                step={0.5}
                value={config.durationSec}
                onChange={(e) =>
                  onChangeConfig({ ...config, durationSec: Math.min(15, Math.max(1, Number(e.target.value) || 5)) })
                }
                className="min-h-11 w-full rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-sm font-mono tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                Batas Ukuran WebP
              </span>
              <select
                value={config.maxKb}
                onChange={(e) => onChangeConfig({ ...config, maxKb: Number(e.target.value) })}
                className="min-h-11 w-full rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-xs font-mono text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
              >
                {MAX_KB_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {isVideoSource && (
              <>
                <label className="space-y-1 text-xs">
                  <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
                    Mulai Video (detik)
                  </span>
                  <input
                    type="number"
                    min={0}
                    step={0.5}
                    value={config.visualStartSec}
                    onChange={(e) =>
                      onChangeConfig({ ...config, visualStartSec: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="min-h-11 w-full rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-sm font-mono tabular-nums text-[var(--text-primary)] focus:border-[var(--accent-amber)] focus:outline-none"
                  />
                </label>

                {willAnimate && (
                  <label className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)]">Target FPS</span>
                      <span className="font-mono text-[var(--text-primary)] tabular-nums">{config.fps} fps</span>
                    </div>
                    <div className="min-h-11 flex items-center">
                      <input
                        type="range"
                        min={10}
                        max={30}
                        step={1}
                        value={config.fps}
                        onChange={(e) => onChangeConfig({ ...config, fps: Number(e.target.value) })}
                        className="h-2 w-full accent-[var(--accent-amber)] cursor-pointer"
                      />
                    </div>
                  </label>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
