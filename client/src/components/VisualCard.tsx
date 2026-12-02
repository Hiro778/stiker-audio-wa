import { useEffect, useRef, useState } from 'react';
import { Move, RotateCcw, Upload } from 'lucide-react';
import type { BackdropTone, CropMode, VisualConfig } from '../types/sonic';

interface VisualCardProps {
  visualFile: File | null;
  visualUrl: string | null;
  isVideoSource: boolean;
  config: VisualConfig;
  onSelectFile: (file: File) => void;
  onChangeConfig: (next: VisualConfig) => void;
}

const CROP_OPTIONS: Array<{ id: CropMode; label: string }> = [
  { id: 'contain', label: 'Utuh' },
  { id: 'cover', label: 'Penuh' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'circle', label: 'Bulat' },
];

const BACKDROP_OPTIONS: Array<{ id: BackdropTone; label: string }> = [
  { id: 'dark', label: 'Latar Gelap' },
  { id: 'light', label: 'Latar Terang' },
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

    if (isVideoSource) {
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
  }, [visualUrl, isVideoSource]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const draw = () => {
      ctx.fillStyle = config.backdrop === 'light' ? '#F5F3EE' : '#171513';
      ctx.fillRect(0, 0, 512, 512);

      const source = isVideoSource ? videoRef.current : imageRef.current;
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
          const x = (512 - w) / 2 + config.offsetX;
          const y = (512 - h) / 2 + config.offsetY;
          ctx.drawImage(source, x, y, w, h);
          ctx.restore();
        }
      }

      if (isVideoSource && videoRef.current) {
        rafId = requestAnimationFrame(draw);
      }
    };

    draw();
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [config, isVideoSource, loadedTick]);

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

  return (
    <section className="studio-panel rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)] flex items-baseline gap-2.5">
            <span className="font-mono text-xs font-semibold text-[var(--accent-amber)] tabular-nums">01</span>
            <span>Visual Stiker</span>
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Unggah PNG, JPG, WebP (statis/animasi), GIF, MP4, atau WebM.
          </p>
        </div>

        <label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent-amber)] transition-colors cursor-pointer">
          <Upload className="h-4 w-4 text-[var(--accent-amber)]" />
          <span>{visualFile ? 'Ganti Visual' : 'Pilih Stiker'}</span>
          <input
            type="file"
            accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onSelectFile(f);
              e.currentTarget.value = '';
            }}
          />
        </label>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[248px_1fr] gap-5 items-start">
        <div className="space-y-2">
          <div className="relative aspect-square w-full max-w-[248px] mx-auto overflow-hidden rounded-xl border border-[var(--border-line)] checker-stage">
            {!visualUrl ? (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-5 text-center">
                <p className="text-sm font-medium text-[var(--text-secondary)]">Belum ada visual</p>
                <p className="text-xs text-[var(--text-muted)] mt-1">
                  Pilih gambar/GIF/video atau klik Coba Contoh di atas.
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
          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Bentuk Bingkai (512×512)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CROP_OPTIONS.map((opt) => {
                const active = config.cropMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...config, cropMode: opt.id })}
                    className={`min-h-11 rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              Latar Belakang Kanvas
            </span>
            <div className="grid grid-cols-2 gap-2">
              {BACKDROP_OPTIONS.map((opt) => {
                const active = config.backdrop === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeConfig({ ...config, backdrop: opt.id })}
                    className={`min-h-11 rounded-xl border px-3 text-sm font-medium transition-colors cursor-pointer ${
                      active
                        ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                        : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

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
        </div>
      </div>
    </section>
  );
}
