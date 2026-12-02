import type {
  AudioConfig,
  ChannelInfo,
  ConvertResponse,
  GroupSummary,
  TargetType,
  VisualConfig,
  WaPublicState,
  WaSentRecord,
} from '../types/sonic';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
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

  convertSoundSticker: async (params: {
    visualFile: File;
    audioFile: File | null;
    visualConfig: VisualConfig;
    audioConfig: AudioConfig;
  }): Promise<ConvertResponse> => {
    const fd = new FormData();
    fd.append('visual', params.visualFile, params.visualFile.name);
    if (params.audioFile && !params.audioConfig.useVideoAudio) {
      fd.append('audio', params.audioFile, params.audioFile.name);
    }

    fd.append('stickerMode', params.visualConfig.stickerMode);
    fd.append('cropMode', params.visualConfig.cropMode);
    fd.append('scale', String(params.visualConfig.scale));
    fd.append('offsetX', String(params.visualConfig.offsetX));
    fd.append('offsetY', String(params.visualConfig.offsetY));
    fd.append('visualStartSec', String(params.visualConfig.visualStartSec));
    fd.append('durationSec', String(params.visualConfig.durationSec));
    fd.append('fps', String(params.visualConfig.fps));
    fd.append('maxKb', String(params.visualConfig.maxKb));

    fd.append('audioMode', params.audioConfig.audioMode);
    fd.append('audioStartSec', String(params.audioConfig.audioStartSec));
    fd.append('audioEndSec', String(params.audioConfig.audioEndSec));
    fd.append('volume', String(params.audioConfig.volume));
    fd.append('useVideoAudio', params.audioConfig.useVideoAudio ? 'true' : 'false');

    return requestJson<ConvertResponse>('/api/convert', { method: 'POST', body: fd });
  },

  sendSoundSticker: (params: {
    jobId: string;
    targetType: TargetType;
    targetPhone?: string;
    targetJid?: string;
    targetLabel?: string;
  }) =>
    requestJson<{ ok: boolean; record: WaSentRecord }>('/api/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    }),

  deleteJob: (jobId: string) => {
    void fetch(`/api/jobs/${jobId}`, { method: 'DELETE' }).catch(() => {});
  },
};
