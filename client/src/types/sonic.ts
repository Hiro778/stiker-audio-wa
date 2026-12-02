export type CropMode = 'contain' | 'cover' | 'circle' | 'rounded';
export type AudioMode = 'full' | 'crop';
export type BackdropTone = 'dark' | 'light';
export type TargetType = 'contact' | 'self' | 'group' | 'channel';
export type WaPhase = 'disconnected' | 'connecting' | 'qr' | 'connected';

export interface VisualConfig {
  cropMode: CropMode;
  scale: number;
  offsetX: number;
  offsetY: number;
  backdrop: BackdropTone;
}

export interface AudioConfig {
  audioMode: AudioMode;
  startTime: number;
  endTime: number;
  volume: number;
  useVideoAudio: boolean;
}

export interface ConvertResponse {
  jobId: string;
  sourceEngine: 'server' | 'browser-wasm';
  webpUrl: string;
  webpDownloadUrl: string;
  audioUrl: string;
  audioDownloadUrl: string;
  mp4Url: string;
  mp4DownloadUrl: string;
  webpSizeBytes: number;
  audioSizeBytes: number;
  mp4SizeBytes: number;
  isAnimated: boolean;
  stickerDurationSec: number;
  fullDurationSec: number;
  fpsUsed: number;
  maxKb: number;
  overLimit: boolean;
  audioMode: AudioMode;
}

export interface WaSentRecord {
  messageId: string;
  targetJid: string;
  targetType: TargetType;
  targetLabel: string;
  isSelf: boolean;
  isAnimated: boolean;
  durationSec: number;
  sentAt: string;
}

export interface WaPublicState {
  phase: WaPhase;
  qrDataUrl: string;
  user: { id: string; selfJid: string; name: string } | null;
  hasSavedSession: boolean;
  lastError: string;
  history: WaSentRecord[];
}

export interface GroupSummary {
  jid: string;
  name: string;
  participantsCount: number;
  announce: boolean;
}

export interface ChannelInfo {
  jid: string;
  name: string;
  role: string;
  subscribers: number;
  invite: string;
  canPost: boolean;
}

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}
