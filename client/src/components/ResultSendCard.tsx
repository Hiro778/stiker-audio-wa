import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Layers,
  Loader2,
  LogOut,
  Pause,
  Play,
  QrCode,
  Send,
  Unplug,
  Volume2,
} from 'lucide-react';
import type {
  ChannelInfo,
  ConvertResponse,
  GroupSummary,
  TargetType,
  WaPublicState,
} from '../types/sonic';

interface ResultSendCardProps {
  canConvert: boolean;
  isConverting: boolean;
  isSending: boolean;
  result: ConvertResponse | null;
  waState: WaPublicState;
  groups: GroupSummary[];
  resolvedChannel: ChannelInfo | null;
  targetType: TargetType | null;
  phoneNumber: string;
  selectedGroupJid: string;
  channelInput: string;
  onChangeTargetType: (t: TargetType) => void;
  onChangePhoneNumber: (v: string) => void;
  onChangeGroupJid: (v: string) => void;
  onChangeChannelInput: (v: string) => void;
  onConvert: () => void;
  onSendSoundSticker: () => void;
  onConnectWa: () => void;
  onDisconnectWa: () => void;
  onLogoutWa: () => void;
  onRequestPairingCode: (phone: string) => Promise<string | null>;
  onLoadGroups: () => void;
  onResolveChannel: () => void;
}

function isValidPhoneDigits(raw: string): boolean {
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  return d.length >= 8 && d.length <= 15;
}

export function ResultSendCard({
  canConvert,
  isConverting,
  isSending,
  result,
  waState,
  groups,
  resolvedChannel,
  targetType,
  phoneNumber,
  selectedGroupJid,
  channelInput,
  onChangeTargetType,
  onChangePhoneNumber,
  onChangeGroupJid,
  onChangeChannelInput,
  onConvert,
  onSendSoundSticker,
  onConnectWa,
  onDisconnectWa,
  onLogoutWa,
  onRequestPairingCode,
  onLoadGroups,
  onResolveChannel,
}: ResultSendCardProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [pairPhone, setPairPhone] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  const isWaConnected = waState.phase === 'connected';

  useEffect(() => {
    setIsPlaying(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [result?.audioUrl]);

  useEffect(() => {
    if (isWaConnected) setPairingCode(null);
  }, [isWaConnected]);

  const togglePreviewAudio = async () => {
    if (!result || !audioRef.current) return;
    const el = audioRef.current;
    if (isPlaying) {
      el.pause();
      el.currentTime = 0;
      setIsPlaying(false);
      return;
    }
    setIsPlaying(true);
    el.currentTime = 0;
    try {
      await el.play();
    } catch {
      setIsPlaying(false);
    }
  };

  const isTargetValid =
    targetType === 'self' ||
    (targetType === 'contact' && isValidPhoneDigits(phoneNumber)) ||
    (targetType === 'group' && Boolean(selectedGroupJid)) ||
    (targetType === 'channel' && Boolean(resolvedChannel?.canPost));

  const canSend = Boolean(result && isWaConnected && targetType && isTargetValid && !isSending);

  return (
    <aside className="studio-panel rounded-2xl p-5 space-y-5 lg:sticky lg:top-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] flex items-baseline gap-2.5">
          <span className="font-mono text-xs font-semibold text-[var(--accent-jade)] tabular-nums">03</span>
          <span>Konversi, Preview & Kirim</span>
        </h2>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Hasilkan WebP + OGG/Opus lalu kirim sebagai satu Sound Sticker asli ke WhatsApp.
        </p>
      </div>

      {/* Convert Button */}
      <button
        type="button"
        disabled={!canConvert || isConverting}
        onClick={onConvert}
        className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-amber)] px-4 text-sm font-bold text-[var(--accent-amber-ink)] transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        {isConverting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
        <span>{isConverting ? 'Mengonversi WebP + Opus...' : 'Konversi & Preview'}</span>
      </button>

      {/* Sound Sticker Preview (WebP + OGG/Opus ONLY — No MP4) */}
      <div className="studio-inset rounded-xl p-3.5 space-y-3">
        {isConverting ? (
          <div className="aspect-square w-full rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
        ) : !result ? (
          <div className="aspect-square w-full flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-line)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">Belum ada hasil konversi</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              Klik Konversi & Preview untuk memeriksa visual WebP dan suara OGG/Opus sebelum dikirim.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-canvas)] p-4 flex flex-col items-center">
              <button
                type="button"
                aria-label="Ketuk stiker untuk memutar suara"
                onClick={() => void togglePreviewAudio()}
                className="relative rounded-xl p-2 transition-transform active:scale-95 cursor-pointer"
              >
                <img
                  src={result.webpUrl}
                  alt="Preview Sound Sticker WebP"
                  className="h-44 w-44 object-contain"
                />
                <span
                  className={`absolute top-2 right-2 flex h-9 w-9 items-center justify-center rounded-full border ${
                    isPlaying
                      ? 'border-[var(--accent-jade)] bg-[var(--accent-jade)] text-[var(--accent-jade-ink)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--accent-amber)]'
                  }`}
                >
                  <Volume2 className="h-4 w-4" />
                </span>
              </button>

              <button
                type="button"
                onClick={() => void togglePreviewAudio()}
                className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                ) : (
                  <Play className="h-3.5 w-3.5 text-[var(--accent-amber)]" />
                )}
                <span>{isPlaying ? 'Pause Suara Stiker' : 'Putar Suara Stiker'}</span>
              </button>

              <audio ref={audioRef} src={result.audioUrl} onEnded={() => setIsPlaying(false)} className="hidden" />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5 text-[var(--accent-jade)] font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {result.isAnimated ? `Animasi ${result.fpsUsed}fps` : 'Stiker Diam'} · {result.durationSec}s
              </span>
              <span>
                WebP {(result.webpSizeBytes / 1024).toFixed(1)} KB · OGG {(result.audioSizeBytes / 1024).toFixed(1)} KB
              </span>
            </div>

            {result.overLimit && (
              <div className="flex items-start gap-2 rounded-lg border border-[var(--accent-coral)] bg-[var(--accent-coral-soft)] p-2.5 text-xs text-[var(--text-primary)]">
                <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--accent-coral)]" />
                <span>
                  WebP melebihi batas {result.maxKb} KB. Turunkan FPS/durasi agar animasi tidak membeku di WhatsApp HP.
                </span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Linked Devices Connection */}
      <div className="space-y-3 border-t border-[var(--border-line)] pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Koneksi Linked Devices
          </span>

          <div className="flex items-center gap-1.5">
            {!isWaConnected ? (
              <button
                type="button"
                onClick={onConnectWa}
                disabled={waState.phase === 'connecting'}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-jade)] cursor-pointer disabled:opacity-45"
              >
                <QrCode className="h-3.5 w-3.5 text-[var(--accent-jade)]" />
                <span>{waState.phase === 'connecting' ? 'Menghubungkan...' : 'Hubungkan'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onDisconnectWa}
                  title="Putuskan sementara (sesi tetap tersimpan)"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-2.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <Unplug className="h-3.5 w-3.5" />
                  <span>Putus</span>
                </button>
                <button
                  type="button"
                  onClick={onLogoutWa}
                  title="Logout & hapus sesi lokal"
                  className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--accent-coral)] bg-[var(--accent-coral-soft)] px-2.5 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  <LogOut className="h-3.5 w-3.5 text-[var(--accent-coral)]" />
                  <span>Logout</span>
                </button>
              </>
            )}
          </div>
        </div>

        {isWaConnected && waState.user && (
          <div className="rounded-xl border border-[var(--accent-jade)] bg-[var(--accent-jade-soft)] px-3.5 py-2.5 text-xs font-mono text-[var(--text-primary)]">
            Terhubung: {waState.user.name} ({waState.user.maskedAccount})
          </div>
        )}

        {!isWaConnected && (
          <div className="studio-inset rounded-xl p-3 space-y-3">
            {waState.phase === 'qr' && waState.qrDataUrl && (
              <div className="text-center space-y-2">
                <div className="inline-block rounded-xl bg-[var(--text-primary)] p-2">
                  <img src={waState.qrDataUrl} alt="WhatsApp QR Code" className="h-44 w-44" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Scan QR lewat WhatsApp HP → Perangkat Tertaut → Tautkan Perangkat.
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--text-muted)] block">
                Atau hubungkan lewat Kode Pairing (format 628...):
              </span>
              <div className="flex gap-2">
                <input
                  type="tel"
                  placeholder="6281234567890"
                  value={pairPhone}
                  onChange={(e) => setPairPhone(e.target.value)}
                  className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-3 text-xs font-mono text-[var(--text-primary)]"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const code = await onRequestPairingCode(pairPhone);
                    if (code) setPairingCode(code);
                  }}
                  className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                >
                  Kode
                </button>
              </div>
              {pairingCode && (
                <div className="rounded-lg bg-[var(--accent-amber-soft)] py-2 text-center font-mono text-base font-bold tracking-widest text-[var(--accent-amber)]">
                  {pairingCode}
                </div>
              )}
            </div>

            {waState.lastError && <p className="text-xs text-[var(--accent-coral)]">{waState.lastError}</p>}
          </div>
        )}
      </div>

      {/* Explicit Target Selection (Required before sending) */}
      <div className="space-y-3 border-t border-[var(--border-line)] pt-4">
        <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] block">
          Tujuan Pengiriman (Wajib Dipilih)
        </span>

        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { id: 'self', label: 'Message Yourself' },
              { id: 'contact', label: 'Nomor Kontak Lain' },
              { id: 'group', label: 'Grup WhatsApp' },
              { id: 'channel', label: 'Saluran / Channel' },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTargetType(t.id)}
              className={`min-h-11 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                targetType === t.id
                  ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {targetType === 'contact' && (
          <input
            aria-label="Nomor kontak WhatsApp tujuan"
            type="tel"
            placeholder="6281234567890 atau 0812..."
            value={phoneNumber}
            onChange={(e) => onChangePhoneNumber(e.target.value)}
            className="min-h-11 w-full rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-sm font-mono tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-jade)] focus:outline-none"
          />
        )}

        {targetType === 'group' && (
          <div className="flex gap-2">
            <select
              aria-label="Pilih grup WhatsApp"
              value={selectedGroupJid}
              onChange={(e) => onChangeGroupJid(e.target.value)}
              className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-xs text-[var(--text-primary)] focus:border-[var(--accent-jade)] focus:outline-none"
            >
              <option value="">{groups.length ? '-- Pilih Grup --' : '-- Klik Muat Grup --'}</option>
              {groups.map((g) => (
                <option key={g.jid} value={g.jid}>
                  {g.name} ({g.participantsCount})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!isWaConnected}
              onClick={onLoadGroups}
              className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
            >
              Muat
            </button>
          </div>
        )}

        {targetType === 'channel' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="https://whatsapp.com/channel/... atau ...@newsletter"
                value={channelInput}
                onChange={(e) => onChangeChannelInput(e.target.value)}
                className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-xs font-mono text-[var(--text-primary)]"
              />
              <button
                type="button"
                disabled={!isWaConnected || !channelInput.trim()}
                onClick={onResolveChannel}
                className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
              >
                Cek
              </button>
            </div>
            {resolvedChannel && (
              <div
                className={`text-xs font-mono ${
                  resolvedChannel.canPost ? 'text-[var(--accent-jade)]' : 'text-[var(--accent-coral)]'
                }`}
              >
                {resolvedChannel.name} ({resolvedChannel.role})
                {!resolvedChannel.canPost && ' — hanya OWNER/ADMIN yang dapat mengirim.'}
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          disabled={!canSend}
          onClick={onSendSoundSticker}
          className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-jade)] px-4 text-sm font-bold text-[var(--accent-jade-ink)] transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          <span>{isSending ? 'Mengirim Sound Sticker...' : 'Kirim Stiker Bersuara'}</span>
        </button>

        {!targetType && (
          <p className="text-xs text-[var(--text-muted)]">
            Pilih tujuan pengiriman di atas sebelum menekan Kirim Stiker Bersuara.
          </p>
        )}

        {waState.history.length > 0 && (
          <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] p-3 space-y-1.5 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Log Pengiriman Lokal</div>
            {waState.history.slice(0, 5).map((item) => (
              <div key={item.messageId} className="flex items-center justify-between gap-2">
                <span className="truncate">{item.targetLabel}</span>
                <span className="text-[var(--accent-jade)] shrink-0">
                  {item.isAnimated ? 'Anim' : 'Diam'} · {item.durationSec}s
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
