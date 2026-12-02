import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Layers,
  Loader2,
  LogOut,
  QrCode,
  Send,
  Server,
  Share2,
  Volume2,
} from 'lucide-react';
import { normalizeWhatsAppPhone } from '../lib/phone';
import type {
  ChannelInfo,
  ConvertResponse,
  GroupSummary,
  TargetType,
  WaPublicState,
} from '../types/sonic';

interface ResultSendCardProps {
  backendAvailable: boolean;
  backendUrlDraft: string;
  canConvert: boolean;
  isConverting: boolean;
  isSending: boolean;
  result: ConvertResponse | null;
  waState: WaPublicState;
  groups: GroupSummary[];
  resolvedChannel: ChannelInfo | null;
  targetType: TargetType;
  countryCode: string;
  phoneNumber: string;
  selectedGroupJid: string;
  channelInput: string;
  onChangeBackendUrlDraft: (v: string) => void;
  onSaveBackendUrl: () => void;
  onChangeTargetType: (t: TargetType) => void;
  onChangeCountryCode: (v: string) => void;
  onChangePhoneNumber: (v: string) => void;
  onChangeGroupJid: (v: string) => void;
  onChangeChannelInput: (v: string) => void;
  onConvert: () => void;
  onSendSoundSticker: () => void;
  onSaveAndOpenWa: () => void;
  onNativeShare: () => void;
  onConnectWa: () => void;
  onRequestPairingCode: (phone: string) => Promise<string | null>;
  onLogoutWa: () => void;
  onLoadGroups: () => void;
  onResolveChannel: () => void;
}

const COUNTRY_CODES = [
  { code: '62', label: '+62 (ID)' },
  { code: '60', label: '+60 (MY)' },
  { code: '65', label: '+65 (SG)' },
  { code: '1', label: '+1 (US)' },
  { code: '44', label: '+44 (UK)' },
  { code: '81', label: '+81 (JP)' },
];

export function ResultSendCard({
  backendAvailable,
  backendUrlDraft,
  canConvert,
  isConverting,
  isSending,
  result,
  waState,
  groups,
  resolvedChannel,
  targetType,
  countryCode,
  phoneNumber,
  selectedGroupJid,
  channelInput,
  onChangeBackendUrlDraft,
  onSaveBackendUrl,
  onChangeTargetType,
  onChangeCountryCode,
  onChangePhoneNumber,
  onChangeGroupJid,
  onChangeChannelInput,
  onConvert,
  onSendSoundSticker,
  onSaveAndOpenWa,
  onNativeShare,
  onConnectWa,
  onRequestPairingCode,
  onLogoutWa,
  onLoadGroups,
  onResolveChannel,
}: ResultSendCardProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlayingTap, setIsPlayingTap] = useState(false);
  const [previewMode, setPreviewMode] = useState<'sticker' | 'mp4'>('sticker');
  const [showLinkBox, setShowLinkBox] = useState(false);
  const [pairPhone, setPairPhone] = useState('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);

  const phone = normalizeWhatsAppPhone(countryCode, phoneNumber);
  const isWaConnected = backendAvailable && waState.phase === 'connected';
  const canWebShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  useEffect(() => {
    setIsPlayingTap(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [result?.audioUrl]);

  useEffect(() => {
    if (waState.phase === 'connected') {
      setShowLinkBox(false);
      setPairingCode(null);
    }
  }, [waState.phase]);

  const handleTapSticker = async () => {
    if (!result || !audioRef.current) return;
    const el = audioRef.current;
    if (isPlayingTap) {
      el.pause();
      el.currentTime = 0;
      setIsPlayingTap(false);
      return;
    }
    setIsPlayingTap(true);
    el.currentTime = 0;
    try {
      await el.play();
    } catch {
      setIsPlayingTap(false);
    }
  };

  const canSendDirect =
    Boolean(result && isWaConnected) &&
    (targetType === 'self' ||
      (targetType === 'contact' && phone.valid) ||
      (targetType === 'group' && Boolean(selectedGroupJid)) ||
      (targetType === 'channel' && Boolean(resolvedChannel?.canPost)));

  return (
    <aside className="studio-panel rounded-2xl p-5 space-y-5 lg:sticky lg:top-6">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)] flex items-baseline gap-2.5">
          <span className="font-mono text-xs font-semibold text-[var(--accent-jade)] tabular-nums">03</span>
          <span>Gabung, Simpan & Kirim</span>
        </h2>
        <p className="text-sm text-[var(--text-secondary)] mt-0.5">
          Satukan stiker & audio, pratinjau suara ketuk, lalu simpan atau kirim ke WhatsApp.
        </p>
      </div>

      {/* Primary Action */}
      <button
        type="button"
        disabled={!canConvert || isConverting}
        onClick={onConvert}
        className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-jade)] px-4 text-sm font-bold text-[var(--accent-jade-ink)] transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
      >
        {isConverting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Layers className="h-4 w-4" />}
        <span>{isConverting ? 'Memproses Stiker & Audio...' : 'Gabungkan Stiker & Audio'}</span>
      </button>

      {/* Interactive Sound Sticker Preview + Save (SV) */}
      <div className="studio-inset rounded-xl p-3.5 space-y-3">
        {isConverting ? (
          <div className="aspect-square w-full rounded-lg bg-[var(--bg-elevated)] animate-pulse" />
        ) : !result ? (
          <div className="aspect-square w-full flex flex-col items-center justify-center rounded-lg border border-dashed border-[var(--border-line)] p-6 text-center">
            <p className="text-sm font-medium text-[var(--text-secondary)]">Preview Sound Sticker</p>
            <p className="text-xs text-[var(--text-muted)] mt-1">
              {backendAvailable
                ? 'Diproses lewat server lokal: WebP 512×512 + Ogg/Opus + MP4.'
                : 'Diproses langsung di browser (WASM): WebP 512×512 + Ogg/Opus + MP4.'}
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewMode('sticker')}
                className={`min-h-11 rounded-lg border text-xs font-semibold cursor-pointer ${
                  previewMode === 'sticker'
                    ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-line)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'
                }`}
              >
                Tap Stiker WA
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('mp4')}
                className={`min-h-11 rounded-lg border text-xs font-semibold cursor-pointer ${
                  previewMode === 'mp4'
                    ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-line)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'
                }`}
              >
                Video MP4
              </button>
            </div>

            {previewMode === 'sticker' ? (
              <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-canvas)] p-4 flex flex-col items-center">
                <button
                  type="button"
                  aria-label="Ketuk stiker untuk memutar suara"
                  onClick={() => void handleTapSticker()}
                  className="relative rounded-xl p-2 transition-transform active:scale-95 cursor-pointer"
                >
                  <img
                    src={result.webpUrl}
                    alt="Preview WhatsApp Sound Sticker"
                    className="h-44 w-44 object-contain"
                  />
                  <span
                    className={`absolute top-2 right-2 flex h-9 w-9 items-center justify-center rounded-full border ${
                      isPlayingTap
                        ? 'border-[var(--accent-jade)] bg-[var(--accent-jade)] text-[var(--accent-jade-ink)]'
                        : 'border-[var(--border-strong)] bg-[var(--bg-panel)] text-[var(--accent-amber)]'
                    }`}
                  >
                    <Volume2 className="h-4 w-4" />
                  </span>
                </button>
                <span className="text-xs font-mono text-[var(--text-muted)] mt-1">
                  {isPlayingTap ? 'Memutar suara stiker...' : 'Ketuk stiker untuk dengar suara'}
                </span>
                <audio ref={audioRef} src={result.audioUrl} onEnded={() => setIsPlayingTap(false)} className="hidden" />
              </div>
            ) : (
              <div className="aspect-square w-full overflow-hidden rounded-lg border border-[var(--border-line)] bg-[var(--bg-canvas)]">
                <video key={result.mp4Url} src={result.mp4Url} controls loop playsInline className="h-full w-full object-contain" />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5 text-[var(--accent-jade)] font-semibold">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {result.isAnimated ? 'Animasi' : 'Statis'} ({result.stickerDurationSec}s)
              </span>
              <span>
                WebP {(result.webpSizeBytes / 1024).toFixed(0)}KB · Opus {(result.audioSizeBytes / 1024).toFixed(0)}KB
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <a
                href={result.mp4DownloadUrl}
                download={`sonic-sticker-${result.jobId.slice(0, 8)}.mp4`}
                className="min-h-11 col-span-3 sm:col-span-1 inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-2.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--accent-jade)]"
              >
                <Download className="h-3.5 w-3.5 text-[var(--accent-jade)]" />
                <span>Simpan .MP4</span>
              </a>
              <a
                href={result.webpDownloadUrl}
                download={`sticker-${result.jobId.slice(0, 8)}.webp`}
                className="min-h-11 inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-2 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                .WebP
              </a>
              <a
                href={result.audioDownloadUrl}
                download={`audio-${result.jobId.slice(0, 8)}.ogg`}
                className="min-h-11 inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-2 text-xs font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                .Ogg
              </a>
            </div>

            {canWebShare && (
              <button
                type="button"
                onClick={onNativeShare}
                className="w-full min-h-11 inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-4 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
                <span>Bagikan File Langsung</span>
              </button>
            )}
          </>
        )}
      </div>

      {/* Destination & Send */}
      <div className="space-y-3 border-t border-[var(--border-line)] pt-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Tujuan Kirim WhatsApp
          </span>
          {isWaConnected ? (
            <button
              type="button"
              onClick={onLogoutWa}
              title="Putuskan sesi WhatsApp"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-mono text-[var(--accent-jade)] hover:text-[var(--accent-coral)] cursor-pointer"
            >
              <span>{waState.user?.name || 'WA Terhubung'}</span>
              <LogOut className="h-3.5 w-3.5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setShowLinkBox((v) => !v);
                if (!showLinkBox && backendAvailable && waState.phase === 'disconnected') onConnectWa();
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-[var(--accent-amber)] hover:underline cursor-pointer"
            >
              {backendAvailable ? <QrCode className="h-3.5 w-3.5" /> : <Server className="h-3.5 w-3.5" />}
              <span>{showLinkBox ? 'Tutup Panel' : backendAvailable ? 'Tautkan WA (Opsional)' : 'Info Server WA'}</span>
            </button>
          )}
        </div>

        {/* Target Type Pills */}
        {backendAvailable && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {(
              [
                { id: 'contact', label: 'Nomor' },
                { id: 'self', label: 'Diri Sendiri' },
                { id: 'group', label: 'Grup' },
                { id: 'channel', label: 'Saluran' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTargetType(t.id)}
                className={`min-h-11 rounded-lg border px-2 text-xs font-semibold transition-colors cursor-pointer ${
                  targetType === t.id
                    ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)] text-[var(--text-primary)]'
                    : 'border-[var(--border-line)] bg-[var(--bg-inset)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        )}

        {(targetType === 'contact' || !backendAvailable) && (
          <div className="space-y-1.5">
            <div className="grid grid-cols-[112px_1fr] gap-2">
              <select
                aria-label="Kode negara"
                value={countryCode}
                onChange={(e) => onChangeCountryCode(e.target.value)}
                className="min-h-11 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-2.5 text-sm text-[var(--text-primary)] focus:border-[var(--accent-jade)] focus:outline-none"
              >
                {COUNTRY_CODES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>

              <input
                aria-label="Nomor WhatsApp tujuan"
                type="tel"
                placeholder="081234567890"
                value={phoneNumber}
                onChange={(e) => onChangePhoneNumber(e.target.value)}
                className="min-h-11 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-sm font-mono tabular-nums text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-jade)] focus:outline-none"
              />
            </div>
            <div className="text-xs font-mono tabular-nums text-[var(--text-muted)]">
              {phone.valid ? `Tujuan: ${phone.formatted}` : 'Masukkan nomor tujuan (8–15 digit)'}
            </div>
          </div>
        )}

        {backendAvailable && targetType === 'group' && (
          <div className="flex gap-2">
            <select
              aria-label="Pilih grup WhatsApp"
              value={selectedGroupJid}
              onChange={(e) => onChangeGroupJid(e.target.value)}
              className="min-h-11 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-sm text-[var(--text-primary)] focus:border-[var(--accent-jade)] focus:outline-none"
            >
              <option value="">{groups.length ? '-- Pilih Grup --' : '-- Muat daftar grup --'}</option>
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

        {backendAvailable && targetType === 'channel' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Link saluran atau ...@newsletter"
                value={channelInput}
                onChange={(e) => onChangeChannelInput(e.target.value)}
                className="min-h-11 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] px-3 text-xs font-mono text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent-jade)] focus:outline-none"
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
              <div className="text-xs font-mono text-[var(--text-secondary)]">
                {resolvedChannel.name} ({resolvedChannel.role})
              </div>
            )}
          </div>
        )}

        {/* Compact Optional Linked-Device OR Backend Config Drawer */}
        {showLinkBox && !isWaConnected && (
          <div className="studio-inset rounded-xl p-3.5 space-y-3 text-center">
            {backendAvailable ? (
              <>
                {waState.phase === 'qr' && waState.qrDataUrl ? (
                  <div className="space-y-2">
                    <div className="inline-block rounded-xl bg-[var(--text-primary)] p-2">
                      <img src={waState.qrDataUrl} alt="WhatsApp QR" className="h-44 w-44" />
                    </div>
                    <p className="text-xs text-[var(--text-secondary)]">
                      Scan lewat WhatsApp HP → Perangkat Tertaut (tersimpan otomatis).
                    </p>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {waState.phase === 'connecting'
                      ? 'Menghubungkan ke WhatsApp...'
                      : 'Scan QR atau masukkan nomor untuk Kode Pairing.'}
                  </p>
                )}

                <div className="flex gap-2">
                  <input
                    type="tel"
                    placeholder="62812... (opsional pairing code)"
                    value={pairPhone}
                    onChange={(e) => setPairPhone(e.target.value)}
                    className="min-h-11 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-3 text-xs font-mono text-[var(--text-primary)]"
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
                  <div className="rounded-lg bg-[var(--accent-amber-soft)] py-2 font-mono text-base font-bold tracking-widest text-[var(--accent-amber)]">
                    {pairingCode}
                  </div>
                )}
                {waState.lastError && <p className="text-xs text-[var(--accent-coral)]">{waState.lastError}</p>}
              </>
            ) : (
              <div className="space-y-2.5 text-left">
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  GitHub Pages hanya menjalankan web statis (WASM). Pembuatan, edit suara, preview, & simpan file
                  berjalan 100% di browser. Untuk kirim otomatis sebagai Stiker WA tanpa buka aplikasi, hubungkan URL
                  backend Node.js:
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder="https://server-anda.com atau http://localhost:3001"
                    value={backendUrlDraft}
                    onChange={(e) => onChangeBackendUrlDraft(e.target.value)}
                    className="min-h-11 min-w-0 flex-1 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-3 text-xs font-mono text-[var(--text-primary)]"
                  />
                  <button
                    type="button"
                    onClick={onSaveBackendUrl}
                    className="min-h-11 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-3 text-xs font-semibold text-[var(--text-primary)] cursor-pointer"
                  >
                    Hubungkan
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Send Actions */}
        {isWaConnected ? (
          <button
            type="button"
            disabled={!canSendDirect || isSending}
            onClick={onSendSoundSticker}
            className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-jade)] px-4 text-sm font-bold text-[var(--accent-jade-ink)] transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            <span>{isSending ? 'Mengirim Sound Sticker...' : 'Kirim Sound Sticker ke WA'}</span>
          </button>
        ) : (
          <button
            type="button"
            disabled={!result || !phone.valid}
            onClick={onSaveAndOpenWa}
            className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent-jade)] px-4 text-sm font-bold text-[var(--accent-jade-ink)] transition-opacity hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
          >
            <ExternalLink className="h-4 w-4" />
            <span>Simpan (.MP4) & Buka Chat WA</span>
          </button>
        )}

        {isWaConnected && waState.history.length > 0 && (
          <div className="rounded-xl border border-[var(--border-line)] bg-[var(--bg-inset)] p-3 space-y-1 text-xs font-mono tabular-nums text-[var(--text-secondary)]">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">Terkirim Terakhir</div>
            <div>
              {waState.history[0].isSelf
                ? 'Message Yourself'
                : waState.history[0].targetLabel || waState.history[0].targetJid}{' '}
              · {waState.history[0].durationSec}s
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}
