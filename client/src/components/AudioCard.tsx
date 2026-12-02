import { useEffect, useRef, useState } from 'react';
import { Film, Mic, Pause, Play, Square, Upload, Volume2 } from 'lucide-react';
import type { AudioConfig, AudioMode } from '../types/sonic';

interface AudioCardProps {
  audioFile: File | null;
  isVideoVisual: boolean;
  config: AudioConfig;
  onSelectFile: (file: File) => void;
  onChangeConfig: (next: AudioConfig) => void;
}

const CROP_PRESETS = [3, 5, 10, 15];

export function AudioCard({
  audioFile,
  isVideoVisual,
  config,
  onSelectFile,
  onChangeConfig,
}: AudioCardProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const decodedBufferRef = useRef<AudioBuffer | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const fallbackAudioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recTimerRef = useRef<number | null>(null);
  const waveDragRef = useRef<{ active: boolean; anchorSec: number }>({ active: false, anchorSec: 0 });

  const [peaks, setPeaks] = useState<number[]>([]);
  const [totalDuration, setTotalDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [audioFallbackUrl, setAudioFallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    stopPlayback();
    decodedBufferRef.current = null;
    setPeaks([]);
    setTotalDuration(0);

    if (!audioFile) {
      setAudioFallbackUrl(null);
      return;
    }

    const objUrl = URL.createObjectURL(audioFile);
    setAudioFallbackUrl(objUrl);

    let cancelled = false;
    (async () => {
      try {
        const arr = await audioFile.arrayBuffer();
        const ctx = audioCtxRef.current ?? new AudioContext();
        audioCtxRef.current = ctx;
        const decoded = await ctx.decodeAudioData(arr);
        if (cancelled) return;

        decodedBufferRef.current = decoded;
        const dur = Number(decoded.duration.toFixed(2));
        setTotalDuration(dur);

        const ch = decoded.getChannelData(0);
        const bars = 96;
        const step = Math.max(1, Math.floor(ch.length / bars));
        const nextPeaks: number[] = [];
        for (let i = 0; i < bars; i++) {
          let max = 0;
          const start = i * step;
          const end = Math.min(ch.length, start + step);
          for (let j = start; j < end; j++) {
            const v = Math.abs(ch[j]);
            if (v > max) max = v;
          }
          nextPeaks.push(max);
        }
        const highest = Math.max(...nextPeaks, 0.01);
        setPeaks(nextPeaks.map((p) => p / highest));

        onChangeConfig({
          ...config,
          useVideoAudio: false,
          startTime: 0,
          endTime: dur,
        });
      } catch {
        const probe = document.createElement('audio');
        probe.src = objUrl;
        probe.onloadedmetadata = () => {
          if (cancelled || !Number.isFinite(probe.duration)) return;
          const dur = Number(probe.duration.toFixed(2));
          setTotalDuration(dur);
          setPeaks(Array.from({ length: 72 }, (_, idx) => 0.3 + ((idx * 17) % 60) / 100));
          onChangeConfig({ ...config, useVideoAudio: false, startTime: 0, endTime: dur });
        };
      }
    })();

    return () => {
      cancelled = true;
      URL.revokeObjectURL(objUrl);
    };
  }, [audioFile]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (peaks.length === 0 || totalDuration <= 0) return;

    const isCrop = config.audioMode === 'crop';
    const selStartX = isCrop ? (config.startTime / totalDuration) * w : 0;
    const selEndX = isCrop ? (config.endTime / totalDuration) * w : w;

    ctx.fillStyle = 'rgba(229, 160, 61, 0.14)';
    ctx.fillRect(selStartX, 0, Math.max(2, selEndX - selStartX), h);

    const barW = w / peaks.length;
    peaks.forEach((p, idx) => {
      const x = idx * barW;
      const active = x >= selStartX && x <= selEndX;
      const barH = Math.max(6, p * (h - 22));
      const y = (h - barH) / 2;
      ctx.fillStyle = active ? '#E5A03D' : '#4E4841';
      ctx.beginPath();
      ctx.roundRect(x + 1, y, Math.max(2, barW - 2), barH, 2);
      ctx.fill();
    });

    if (isCrop) {
      ctx.strokeStyle = '#F2B857';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(selStartX, 0);
      ctx.lineTo(selStartX, h);
      ctx.moveTo(selEndX, 0);
      ctx.lineTo(selEndX, h);
      ctx.stroke();
    }

    if (isPlaying) {
      const px = (playheadSec / totalDuration) * w;
      ctx.strokeStyle = '#F5F1EB';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
  }, [peaks, totalDuration, config, isPlaying, playheadSec]);

  function stopPlayback() {
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.stop();
      } catch {
        // Ignore already stopped
      }
      sourceNodeRef.current.disconnect();
      sourceNodeRef.current = null;
    }
    if (fallbackAudioRef.current) {
      fallbackAudioRef.current.pause();
      fallbackAudioRef.current.currentTime = 0;
    }
    setIsPlaying(false);
  }

  async function togglePlay() {
    if (isPlaying) {
      stopPlayback();
      return;
    }

    const startOffset = config.audioMode === 'crop' ? config.startTime : 0;
    const endOffset = config.audioMode === 'crop' ? config.endTime : totalDuration;
    const playDur = Math.max(0.2, endOffset - startOffset);

    const decoded = decodedBufferRef.current;
    if (decoded) {
      const ctx = audioCtxRef.current ?? new AudioContext();
      audioCtxRef.current = ctx;
      if (ctx.state === 'suspended') await ctx.resume();

      const src = ctx.createBufferSource();
      src.buffer = decoded;
      const gain = ctx.createGain();
      gain.gain.value = config.volume;
      src.connect(gain);
      gain.connect(ctx.destination);

      const startedAt = ctx.currentTime;
      src.start(0, startOffset, playDur);
      sourceNodeRef.current = src;
      gainNodeRef.current = gain;
      setIsPlaying(true);

      const tick = () => {
        if (!sourceNodeRef.current) return;
        const elapsed = ctx.currentTime - startedAt;
        if (elapsed >= playDur) {
          stopPlayback();
          return;
        }
        setPlayheadSec(startOffset + elapsed);
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);

      src.onended = () => {
        sourceNodeRef.current = null;
        setIsPlaying(false);
      };
      return;
    }

    if (fallbackAudioRef.current && audioFallbackUrl) {
      const el = fallbackAudioRef.current;
      el.volume = Math.min(1, config.volume);
      el.currentTime = startOffset;
      await el.play();
      setIsPlaying(true);
    }
  }

  async function toggleRecording() {
    setMicError(null);
    if (isRecording) {
      mediaRecorderRef.current?.stop();
      if (recTimerRef.current) clearInterval(recTimerRef.current);
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: BlobPart[] = [];
      const recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
        const ext = blob.type.includes('ogg') ? 'ogg' : 'webm';
        onSelectFile(new File([blob], `rekaman-suara.${ext}`, { type: blob.type }));
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingSec(0);
      setIsRecording(true);
      recTimerRef.current = window.setInterval(() => {
        setRecordingSec((s) => Number((s + 0.1).toFixed(1)));
      }, 100);
    } catch {
      setMicError('Izin mikrofon ditolak atau perangkat audio tidak ditemukan.');
    }
  }

  const pointerToSec = (clientX: number, canvas: HTMLCanvasElement) => {
    const rect = canvas.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return Number((ratio * totalDuration).toFixed(2));
  };

  const handleWavePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (config.audioMode !== 'crop' || totalDuration <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const sec = pointerToSec(e.clientX, e.currentTarget);
    waveDragRef.current = { active: true, anchorSec: sec };
  };

  const handleWavePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!waveDragRef.current.active) return;
    const sec = pointerToSec(e.clientX, e.currentTarget);
    const a = waveDragRef.current.anchorSec;
    const s = Math.min(a, sec);
    const end = Math.max(s + 0.3, Math.max(a, sec));
    onChangeConfig({
      ...config,
      startTime: Number(s.toFixed(2)),
      endTime: Number(Math.min(totalDuration, end).toFixed(2)),
    });
  };

  const handleWavePointerUp = () => {
    waveDragRef.current.active = false;
  };

  const setAudioMode = (mode: AudioMode) => {
    onChangeConfig({
      ...config,
      audioMode: mode,
      ...(mode === 'full' && totalDuration > 0 ? { startTime: 0, endTime: totalDuration } : {}),
    });
  };

  const selectedDur =
    config.audioMode === 'full' ? totalDuration : Math.max(0, config.endTime - config.startTime);

  return (
    <section className="studio-panel rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)] flex items-baseline gap-2.5">
            <span className="font-mono text-xs font-semibold text-[var(--accent-amber)] tabular-nums">02</span>
            <span>Audio & Edit Suara</span>
          </h2>
          <p className="text-sm text-[var(--text-secondary)] mt-0.5">
            Pakai Full Audio atau potong bagian tertentu (maks. 15 detik untuk Sound Sticker WA).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleRecording}
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors cursor-pointer ${
              isRecording
                ? 'border-[var(--accent-coral)] bg-[var(--accent-coral-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-primary)] hover:border-[var(--accent-amber)]'
            }`}
          >
            {isRecording ? (
              <Square className="h-4 w-4 text-[var(--accent-coral)]" />
            ) : (
              <Mic className="h-4 w-4 text-[var(--accent-amber)]" />
            )}
            <span className="tabular-nums">{isRecording ? `Stop (${recordingSec.toFixed(1)}s)` : 'Rekam Suara'}</span>
          </button>

          <label className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent-amber)] transition-colors cursor-pointer">
            <Upload className="h-4 w-4 text-[var(--accent-amber)]" />
            <span>{audioFile ? 'Ganti Audio' : 'Pilih Audio'}</span>
            <input
              type="file"
              accept=".mp3,.wav,.ogg,.m4a,.opus,.aac,audio/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onSelectFile(f);
                e.currentTarget.value = '';
              }}
            />
          </label>
        </div>
      </div>

      {micError && (
        <div className="rounded-xl border border-[var(--accent-coral)] bg-[var(--accent-coral-soft)] px-4 py-3 text-sm text-[var(--text-primary)]">
          {micError}
        </div>
      )}

      {isVideoVisual && (
        <button
          type="button"
          onClick={() => onChangeConfig({ ...config, useVideoAudio: !config.useVideoAudio })}
          className={`w-full min-h-11 flex items-center justify-between rounded-xl border px-4 text-sm font-medium transition-colors cursor-pointer ${
            config.useVideoAudio
              ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
              : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          <span className="inline-flex items-center gap-2">
            <Film className="h-4 w-4 text-[var(--accent-amber)]" />
            Gunakan suara asli dari video stiker
          </span>
          <span className="font-mono text-xs uppercase">{config.useVideoAudio ? 'Aktif' : 'Nonaktif'}</span>
        </button>
      )}

      <div className="space-y-2">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
          Mode Durasi Audio
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setAudioMode('full')}
            className={`min-h-11 rounded-xl border px-4 py-2.5 text-left transition-colors cursor-pointer ${
              config.audioMode === 'full'
                ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <div className="text-sm font-semibold">Full Audio (Utuh)</div>
            <div className="text-xs text-[var(--text-muted)]">Pakai seluruh durasi suara tanpa crop manual</div>
          </button>

          <button
            type="button"
            onClick={() => setAudioMode('crop')}
            className={`min-h-11 rounded-xl border px-4 py-2.5 text-left transition-colors cursor-pointer ${
              config.audioMode === 'crop'
                ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <div className="text-sm font-semibold">Potong Audio (Crop)</div>
            <div className="text-xs text-[var(--text-muted)]">Seret waveform untuk pilih detik awal–akhir</div>
          </button>
        </div>
      </div>

      <div className="studio-inset rounded-xl p-3.5 space-y-2">
        {!audioFile ? (
          <div className="h-24 flex flex-col items-center justify-center text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">
              {config.useVideoAudio ? 'Memakai track suara dari video stiker' : 'Belum ada file atau rekaman suara'}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Format: MP3, WAV, OGG, M4A (otomatis dikonversi ke Ogg/Opus mono 48kHz).
            </p>
          </div>
        ) : (
          <>
            <canvas
              ref={canvasRef}
              width={720}
              height={104}
              onPointerDown={handleWavePointerDown}
              onPointerMove={handleWavePointerMove}
              onPointerUp={handleWavePointerUp}
              onPointerCancel={handleWavePointerUp}
              className={`h-24 w-full rounded-lg touch-none ${config.audioMode === 'crop' ? 'cursor-crosshair' : 'cursor-default'}`}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)] font-mono tabular-nums">
              <span className="truncate max-w-[240px]">{audioFile.name}</span>
              <span>
                Durasi dipakai: {selectedDur.toFixed(2)} dtk / {totalDuration.toFixed(2)} dtk
              </span>
            </div>
          </>
        )}
      </div>

      {audioFallbackUrl && <audio ref={fallbackAudioRef} src={audioFallbackUrl} onEnded={stopPlayback} className="hidden" />}

      {audioFile && (
        <div className="space-y-4">
          {config.audioMode === 'crop' && totalDuration > 0.3 && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)]">Mulai</span>
                    <span className="font-mono text-[var(--text-primary)] tabular-nums">
                      {config.startTime.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Waktu mulai audio"
                    min={0}
                    max={Math.max(0, totalDuration - 0.3)}
                    step={0.05}
                    value={config.startTime}
                    onChange={(e) => {
                      const s = Number(e.target.value);
                      const nextEnd = Math.max(s + 0.3, config.endTime);
                      onChangeConfig({ ...config, startTime: s, endTime: Number(Math.min(totalDuration, nextEnd).toFixed(2)) });
                    }}
                    className="h-2 w-full accent-[var(--accent-amber)] cursor-pointer"
                  />
                </label>

                <label className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="font-semibold uppercase tracking-wider text-[var(--text-muted)]">Selesai</span>
                    <span className="font-mono text-[var(--text-primary)] tabular-nums">
                      {config.endTime.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Waktu selesai audio"
                    min={0.3}
                    max={totalDuration}
                    step={0.05}
                    value={config.endTime}
                    onChange={(e) => {
                      const end = Number(e.target.value);
                      const nextStart = Math.min(config.startTime, end - 0.3);
                      onChangeConfig({ ...config, startTime: Number(Math.max(0, nextStart).toFixed(2)), endTime: end });
                    }}
                    className="h-2 w-full accent-[var(--accent-amber)] cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-[var(--text-muted)]">Preset cepat:</span>
                {CROP_PRESETS.filter((sec) => sec <= totalDuration + 0.05).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      const end = Math.min(totalDuration, Number((config.startTime + sec).toFixed(2)));
                      onChangeConfig({ ...config, endTime: end });
                    }}
                    className="min-h-11 rounded-lg border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-xs font-mono font-medium text-[var(--text-secondary)] hover:border-[var(--accent-amber)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    {sec} dtk
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-4">
            <button
              type="button"
              onClick={togglePlay}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] hover:border-[var(--accent-amber)] cursor-pointer"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 text-[var(--accent-amber)]" />
              ) : (
                <Play className="h-4 w-4 text-[var(--accent-amber)]" />
              )}
              <span>{isPlaying ? 'Pause' : 'Putar Audio'}</span>
            </button>

            <label className="flex flex-1 min-w-[180px] max-w-xs items-center gap-3 text-xs">
              <Volume2 className="h-4 w-4 shrink-0 text-[var(--accent-amber)]" />
              <input
                type="range"
                aria-label="Volume audio"
                min={0.2}
                max={2.0}
                step={0.05}
                value={config.volume}
                onChange={(e) => {
                  const vol = Number(e.target.value);
                  if (gainNodeRef.current) gainNodeRef.current.gain.value = vol;
                  if (fallbackAudioRef.current) fallbackAudioRef.current.volume = Math.min(1, vol);
                  onChangeConfig({ ...config, volume: vol });
                }}
                className="h-2 w-full accent-[var(--accent-amber)] cursor-pointer"
              />
              <span className="font-mono w-11 text-right text-[var(--text-primary)] tabular-nums">
                {Math.round(config.volume * 100)}%
              </span>
            </label>
          </div>
        </div>
      )}
    </section>
  );
}
