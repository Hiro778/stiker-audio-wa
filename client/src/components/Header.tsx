import { RotateCcw, Sparkles } from 'lucide-react';

interface HeaderProps {
  isBusy: boolean;
  hasAnyMedia: boolean;
  onLoadDemo: () => void;
  onReset: () => void;
}

export function Header({ isBusy, hasAnyMedia, onLoadDemo, onReset }: HeaderProps) {
  return (
    <header className="border-b border-[var(--border-line)] bg-[var(--bg-canvas)]">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-block h-2.5 w-2.5 rounded-full bg-[var(--accent-amber)]" aria-hidden="true" />
            <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">Sonic Sticker</h1>
          </div>
          <p className="text-sm text-[var(--text-secondary)]">
            Gabungkan visual stiker dan audio jadi satu file siap simpan & kirim ke nomor tujuan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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
