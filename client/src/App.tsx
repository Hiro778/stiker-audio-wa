import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { AudioCard } from './components/AudioCard';
import { Header } from './components/Header';
import { ResultSendCard } from './components/ResultSendCard';
import { VisualCard } from './components/VisualCard';
import { api } from './lib/api';
import { createDemoStickerVisual, createDemoSynthAudio } from './lib/demoSample';
import type {
  AudioConfig,
  ChannelInfo,
  ConvertResponse,
  GroupSummary,
  TargetType,
  ToastItem,
  VisualConfig,
  WaPublicState,
} from './types/sonic';

const DEFAULT_VISUAL: VisualConfig = {
  stickerMode: 'auto',
  cropMode: 'contain',
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  visualStartSec: 0,
  durationSec: 5,
  fps: 15,
  maxKb: 495,
};

const DEFAULT_AUDIO: AudioConfig = {
  audioMode: 'full',
  audioStartSec: 0,
  audioEndSec: 5,
  volume: 1,
  useVideoAudio: false,
};

const INITIAL_WA_STATE: WaPublicState = {
  phase: 'disconnected',
  qrDataUrl: '',
  user: null,
  hasSavedSession: false,
  lastError: '',
  history: [],
};

export function App() {
  const [visualFile, setVisualFile] = useState<File | null>(null);
  const [visualObjectUrl, setVisualObjectUrl] = useState<string | null>(null);
  const [visualConfig, setVisualConfig] = useState<VisualConfig>(DEFAULT_VISUAL);

  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioConfig, setAudioConfig] = useState<AudioConfig>(DEFAULT_AUDIO);

  const [result, setResult] = useState<ConvertResponse | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [isSending, setIsSending] = useState(false);

  const [waState, setWaState] = useState<WaPublicState>(INITIAL_WA_STATE);
  const [groups, setGroups] = useState<GroupSummary[]>([]);
  const [resolvedChannel, setResolvedChannel] = useState<ChannelInfo | null>(null);

  const [targetType, setTargetType] = useState<TargetType | null>(null);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [selectedGroupJid, setSelectedGroupJid] = useState('');
  const [channelInput, setChannelInput] = useState('');

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: ToastItem['type'], title: string, message?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, title, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  useEffect(() => {
    void api.getWaStatus().then(setWaState).catch(() => {});

    const es = new EventSource('/api/events');
    es.addEventListener('state', (ev) => {
      try {
        setWaState(JSON.parse((ev as MessageEvent<string>).data) as WaPublicState);
      } catch {
        // Ignore malformed SSE event
      }
    });
    return () => es.close();
  }, []);

  useEffect(() => {
    if (!visualFile) {
      setVisualObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(visualFile);
    setVisualObjectUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [visualFile]);

  const isVideoVisual = Boolean(
    visualFile && (visualFile.type.startsWith('video/') || /\.(mp4|webm|mov|gif|mkv|avi)$/i.test(visualFile.name)),
  );

  const runConvert = async (vFile: File, aFile: File | null, vCfg: VisualConfig, aCfg: AudioConfig) => {
    setIsConverting(true);
    if (result?.jobId) api.deleteJob(result.jobId);
    try {
      const res = await api.convertSoundSticker({
        visualFile: vFile,
        audioFile: aFile,
        visualConfig: vCfg,
        audioConfig: aCfg,
      });
      setResult(res);
      pushToast(
        'success',
        'Konversi berhasil',
        `${res.isAnimated ? `Animasi ${res.fpsUsed}fps` : 'Stiker Diam'} · WebP ${(res.webpSizeBytes / 1024).toFixed(1)} KB + OGG ${(res.audioSizeBytes / 1024).toFixed(1)} KB`,
      );
    } catch (err) {
      pushToast('error', 'Konversi gagal', err instanceof Error ? err.message : undefined);
    } finally {
      setIsConverting(false);
    }
  };

  const handleLoadDemo = async () => {
    try {
      const demoVisual = await createDemoStickerVisual();
      const demoAudio = createDemoSynthAudio();
      const nextVisual: VisualConfig = { ...DEFAULT_VISUAL, stickerMode: 'static', durationSec: 3.5 };
      const nextAudio: AudioConfig = {
        audioMode: 'full',
        audioStartSec: 0,
        audioEndSec: 3.2,
        volume: 1,
        useVideoAudio: false,
      };
      setVisualFile(demoVisual);
      setAudioFile(demoAudio);
      setVisualConfig(nextVisual);
      setAudioConfig(nextAudio);
      await runConvert(demoVisual, demoAudio, nextVisual, nextAudio);
    } catch (err) {
      pushToast('error', 'Gagal memuat contoh', err instanceof Error ? err.message : undefined);
    }
  };

  const handleReset = () => {
    if (result?.jobId) api.deleteJob(result.jobId);
    setVisualFile(null);
    setAudioFile(null);
    setVisualConfig(DEFAULT_VISUAL);
    setAudioConfig(DEFAULT_AUDIO);
    setResult(null);
  };

  const handleSendSoundSticker = async () => {
    if (!result || !targetType) return;
    setIsSending(true);
    try {
      let targetJid = '';
      let targetLabel = '';

      if (targetType === 'group') {
        targetJid = selectedGroupJid;
        targetLabel = groups.find((g) => g.jid === selectedGroupJid)?.name || selectedGroupJid;
      } else if (targetType === 'channel') {
        targetJid = resolvedChannel?.jid || '';
        targetLabel = resolvedChannel?.name || targetJid;
      } else if (targetType === 'contact') {
        targetLabel = phoneNumber.trim();
      }

      const { record } = await api.sendSoundSticker({
        jobId: result.jobId,
        targetType,
        targetPhone: targetType === 'contact' ? phoneNumber : '',
        targetJid,
        targetLabel,
      });

      pushToast(
        'success',
        'Sound Sticker terkirim!',
        `Tujuan: ${record.targetLabel} (ID: ${record.messageId})`,
      );
    } catch (err) {
      // Preserve conversion result so user does not lose work on send error
      pushToast('error', 'Pengiriman gagal (hasil konversi dipertahankan)', err instanceof Error ? err.message : undefined);
    } finally {
      setIsSending(false);
    }
  };

  const canConvert = Boolean(visualFile && (audioFile || (isVideoVisual && audioConfig.useVideoAudio)));

  return (
    <div className="min-h-screen bg-[var(--bg-canvas)] text-[var(--text-primary)]">
      <Header
        waState={waState}
        isBusy={isConverting || isSending}
        hasAnyMedia={Boolean(visualFile || audioFile || result)}
        onLoadDemo={() => void handleLoadDemo()}
        onReset={handleReset}
      />

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <div className="grid grid-cols-1 lg:grid-cols-[1fr_400px] gap-6 items-start">
          <div className="space-y-6 min-w-0">
            <VisualCard
              visualFile={visualFile}
              visualUrl={visualObjectUrl}
              isVideoSource={isVideoVisual}
              config={visualConfig}
              onSelectFile={(f) => {
                setVisualFile(f);
                const vid = f.type.startsWith('video/') || /\.(mp4|webm|mov|gif|mkv|avi)$/i.test(f.name);
                setVisualConfig((prev) => ({
                  ...prev,
                  stickerMode: vid ? 'animated' : 'static',
                }));
                setAudioConfig((prev) => ({ ...prev, useVideoAudio: vid && !audioFile }));
                setResult(null);
              }}
              onChangeConfig={(next) => {
                setVisualConfig(next);
                setResult(null);
              }}
            />

            <AudioCard
              audioFile={audioFile}
              isVideoVisual={isVideoVisual}
              maxDurationSec={visualConfig.durationSec}
              config={audioConfig}
              onSelectFile={(f) => {
                setAudioFile(f);
                setResult(null);
              }}
              onChangeConfig={(next) => {
                setAudioConfig(next);
                setResult(null);
              }}
            />
          </div>

          <ResultSendCard
            canConvert={canConvert}
            isConverting={isConverting}
            isSending={isSending}
            result={result}
            waState={waState}
            groups={groups}
            resolvedChannel={resolvedChannel}
            targetType={targetType}
            phoneNumber={phoneNumber}
            selectedGroupJid={selectedGroupJid}
            channelInput={channelInput}
            onChangeTargetType={setTargetType}
            onChangePhoneNumber={setPhoneNumber}
            onChangeGroupJid={setSelectedGroupJid}
            onChangeChannelInput={(val) => {
              setChannelInput(val);
              setResolvedChannel(null);
            }}
            onConvert={() => {
              if (visualFile) void runConvert(visualFile, audioFile, visualConfig, audioConfig);
            }}
            onSendSoundSticker={() => void handleSendSoundSticker()}
            onConnectWa={() => void api.connectWa().catch((e) => pushToast('error', 'Gagal koneksi WA', String(e)))}
            onDisconnectWa={() => void api.disconnectWa()}
            onLogoutWa={() => void api.logoutWa()}
            onRequestPairingCode={async (p) => {
              try {
                const { code } = await api.requestPairingCode(p);
                return code;
              } catch (err) {
                pushToast('error', 'Gagal meminta kode pairing', err instanceof Error ? err.message : undefined);
                return null;
              }
            }}
            onLoadGroups={() =>
              void api
                .listGroups()
                .then((res) => setGroups(res.groups))
                .catch((err) => pushToast('error', 'Gagal memuat grup', err instanceof Error ? err.message : undefined))
            }
            onResolveChannel={() =>
              void api
                .resolveChannel(channelInput)
                .then((res) => setResolvedChannel(res.channel))
                .catch((err) => pushToast('error', 'Gagal cek saluran', err instanceof Error ? err.message : undefined))
            }
          />
        </div>
      </main>

      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2rem)] sm:w-80 pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            role="status"
            className={`pointer-events-auto flex items-start gap-2.5 rounded-xl border p-3.5 text-sm ${
              t.type === 'error'
                ? 'border-[var(--accent-coral)] bg-[var(--accent-coral-soft)] text-[var(--text-primary)]'
                : t.type === 'success'
                  ? 'border-[var(--accent-jade)] bg-[var(--accent-jade-soft)] text-[var(--text-primary)]'
                  : 'border-[var(--accent-amber)] bg-[var(--accent-amber-soft)] text-[var(--text-primary)]'
            }`}
          >
            {t.type === 'error' ? (
              <XCircle className="h-4 w-4 shrink-0 mt-0.5 text-[var(--accent-coral)]" />
            ) : t.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[var(--accent-jade)]" />
            ) : (
              <Info className="h-4 w-4 shrink-0 mt-0.5 text-[var(--accent-amber)]" />
            )}
            <div className="flex-1 min-w-0">
              <div className="font-semibold">{t.title}</div>
              {t.message && <div className="text-xs text-[var(--text-secondary)] mt-0.5">{t.message}</div>}
            </div>
            <button
              type="button"
              aria-label="Tutup notifikasi"
              onClick={() => setToasts((prev) => prev.filter((item) => item.id !== t.id))}
              className="min-h-8 min-w-8 flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default App;
