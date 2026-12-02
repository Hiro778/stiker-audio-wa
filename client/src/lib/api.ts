import { convertInBrowser } from './browserConverter';
import type {
  AudioConfig,
  ChannelInfo,
  ConvertResponse,
  GroupSummary,
  VisualConfig,
  WaPublicState,
  WaSentRecord,
} from '../types/sonic';

const STORAGE_BACKEND_KEY = 'sonic_sticker_backend_url';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function getStoredBackendUrl(): string {
  try {
    return (localStorage.getItem(STORAGE_BACKEND_KEY) || '').replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function setStoredBackendUrl(url: string): string {
  const clean = url.trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(STORAGE_BACKEND_KEY, clean);
    else localStorage.removeItem(STORAGE_BACKEND_KEY);
  } catch {
    // Ignore storage restriction
  }
  return clean;
}

export function resolveApiBase(): string {
  const stored = getStoredBackendUrl();
  if (stored) return stored;
  const envBase = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '');
  if (envBase) return envBase;
  return '';
}

function apiUrl(path: string): string {
  const base = resolveApiBase();
  return `${base}${path}`;
}

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), init);
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    throw new ApiError(
      res.status,
      String(data.code || 'API_ERROR'),
      String(data.message || data.error || `Permintaan gagal (${res.status})`),
    );
  }
  return data as T;
}

export async function checkBackendAvailable(): Promise<boolean> {
  // Pure static host without configured backend won't have /api/health JSON
  const base = resolveApiBase();
  const isGithubPages = typeof window !== 'undefined' && window.location.hostname.endsWith('github.io');
  if (isGithubPages && !base) return false;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 1800);
  try {
    const res = await fetch(apiUrl('/api/health'), { signal: controller.signal });
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { ok?: boolean; service?: string } | null;
    return Boolean(data?.ok && data?.service === 'sonic-sticker');
  } catch {
    return false;
  } finally {
    window.clearTimeout(timer);
  }
}

function prefixMediaUrl(url: string): string {
  const base = resolveApiBase();
  return base && url.startsWith('/') ? `${base}${url}` : url;
}

export const api = {
  getWaStatus: () => requestJson<WaPublicState>('/api/status'),
  connectWa: () => requestJson<WaPublicState>('/api/wa/connect', { method: 'POST' }),
  disconnectWa: () => requestJson<WaPublicState>('/api/wa/disconnect', { method: 'POST' }),
  logoutWa: () => requestJson<WaPublicState>('/api/wa/logout', { method: 'POST' }),
  requestPairingCode: (phone: string) =>
    requestJson<{ ok: boolean; code: string }>('/api/wa/pairing-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ phone }),
    }),
  listGroups: () => requestJson<{ groups: GroupSummary[] }>('/api/wa/groups'),
  resolveChannel: (input: string) =>
    requestJson<{ channel: ChannelInfo }>('/api/wa/resolve-channel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input }),
    }),

  convertStickerAndAudio: async (params: {
    visualFile: File;
    audioFile: File | null;
    visualConfig: VisualConfig;
    audioConfig: AudioConfig;
    preferBackend: boolean;
  }): Promise<ConvertResponse> => {
    if (params.preferBackend) {
      const fd = new FormData();
      fd.append('visual', params.visualFile, params.visualFile.name);
      if (params.audioFile && !params.audioConfig.useVideoAudio) {
        fd.append('audio', params.audioFile, params.audioFile.name);
      }

      fd.append('cropMode', params.visualConfig.cropMode);
      fd.append('scale', String(params.visualConfig.scale));
      fd.append('offsetX', String(params.visualConfig.offsetX));
      fd.append('offsetY', String(params.visualConfig.offsetY));
      fd.append('backdrop', params.visualConfig.backdrop);

      fd.append('audioMode', params.audioConfig.audioMode);
      fd.append('startTime', String(params.audioConfig.startTime));
      fd.append('endTime', String(params.audioConfig.endTime));
      fd.append('volume', String(params.audioConfig.volume));
      fd.append('useVideoAudio', params.audioConfig.useVideoAudio ? 'true' : 'false');

      const raw = await requestJson<Omit<ConvertResponse, 'sourceEngine'>>('/api/convert', {
        method: 'POST',
        body: fd,
      });

      return {
        ...raw,
        sourceEngine: 'server',
        webpUrl: prefixMediaUrl(raw.webpUrl),
        webpDownloadUrl: prefixMediaUrl(raw.webpDownloadUrl),
        audioUrl: prefixMediaUrl(raw.audioUrl),
        audioDownloadUrl: prefixMediaUrl(raw.audioDownloadUrl),
        mp4Url: prefixMediaUrl(raw.mp4Url),
        mp4DownloadUrl: prefixMediaUrl(raw.mp4DownloadUrl),
      };
    }

    return convertInBrowser({
      visualFile: params.visualFile,
      audioFile: params.audioFile,
      visualConfig: params.visualConfig,
      audioConfig: params.audioConfig,
    });
  },

  sendSoundSticker: (params: {
    jobId: string;
    targetPhone?: string;
    targetJid?: string;
    targetLabel?: string;
  }) =>
    requestJson<{ ok: boolean; record: WaSentRecord }>('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }),

  deleteJob: (res: ConvertResponse | null) => {
    if (!res) return;
    if (res.sourceEngine === 'browser-wasm') {
      URL.revokeObjectURL(res.webpUrl);
      URL.revokeObjectURL(res.audioUrl);
      URL.revokeObjectURL(res.mp4Url);
      return;
    }
    void fetch(apiUrl(`/api/jobs/${res.jobId}`), { method: 'DELETE' }).catch(() => {});
  },
};

export { apiUrl };
