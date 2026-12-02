import { RotateCcw, Sparkles, Wifi, WifiOff } from 'lucide-react';
import type { WaPublicState } from '../types/sonic';

interface HeaderProps {
  waState: WaPublicState;
  isBusy: boolean;
  hasAnyMedia: boolean;
  onLoadDemo: () => void;
  onReset: () => void;
}

const PHASE_LABEL: Record<WaPublicState['phase'], string> = {
  disconnected: 'WA Terputus',
  initializing: 'Menghubungkan...',
  connecting: 'Menghubungkan WA...',
  qr: 'Menunggu Scan QR',
  connected: 'WA Terhubung',
} as Record<string, string>;

export function Header({ waState, isBusy, hasAnyMedia, onLoadDemo, onReset }: HeaderProps) {
  const connected = waState.phase === 'connected';
  const label = PHASE_LABEL[waState.phase] || 'WA Terputus';

  return (
    <header className="border-b border-[var(--border-line)] bg-[var(--bg-canvas)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--accent-amber)]" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Sonic Sticker</h1>
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            Studio lokal pembuat & pengirim WhatsApp Sound Sticker asli (WebP + Ogg/Opus).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            className={`inline-flex min-h-11 items-center gap-2 rounded-xl border px-3.5 text-xs font-mono ${
              connected
                ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)] text-[var(--text-primary)]'
                : waState.phase === 'qr' || waState.phase === 'connecting'
                  ? 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--border-line)] bg-[var(--bg-panel)] text-[var(--text-secondary)]'
            }`}
          >
            {connected ? (
              <Wifi className="h-3.5 w-3.5 text-[var(--accent-jade)]" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-[var(--text-muted)]" />
            )}
            <span>
              {label}
              {connected && waState.user ? ` (${waState.user.name})` : ''}
            </span>
          </div>

          <button
            type="button"
            disabled={isBusy}
            onClick={onLoadDemo}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-elevated)] px-4 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:border-[var(--accent-amber)] disabled:opacity-45 cursor-pointer"
          >
            <Sparkles className="h-4 w-4 text-[var(--accent-amber)]" />
            <span>Coba Contoh</span>
          </button>

          {hasAnyMedia && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onReset}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border-line)] bg-[var(--bg-panel)] px-4 text-sm font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)] disabled:opacity-45 cursor-pointer"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Mulai Baru</span>
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
