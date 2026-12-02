export type CropMode = 'contain' | 'center' | 'top' | 'bottom' | 'left' | 'right' | 'rounded' | 'circle';
export type StickerMode = 'auto' | 'static' | 'animated';
export type AudioMode = 'full' | 'crop';
export type TargetType = 'self' | 'contact' | 'group' | 'channel';
export type WaPhase = 'disconnected' | 'connecting' | 'qr' | 'connected';

export interface VisualConfig {
  stickerMode: StickerMode;
  cropMode: CropMode;
  scale: number;
  offsetX: number;
  offsetY: number;
  visualStartSec: number;
  durationSec: number;
  fps: number;
  maxKb: number;
}

export interface AudioConfig {
  audioMode: AudioMode;
  audioStartSec: number;
  audioEndSec: number;
  volume: number;
  useVideoAudio: boolean;
}

export interface ConvertResponse {
  jobId: string;
  webpUrl: string;
  audioUrl: string;
  webpSizeBytes: number;
  audioSizeBytes: number;
  isAnimated: boolean;
  durationSec: number;
  fpsUsed: number;
  maxKb: number;
  profileUsed: string;
  overLimit: boolean;
}

export interface WaSentRecord {
  messageId: string;
  targetType: TargetType;
  targetLabel: string;
  isAnimated: boolean;
  durationSec: number;
  sentAt: string;
}

export interface WaPublicState {
  phase: WaPhase;
  qrDataUrl: string;
  user: { name: string; maskedAccount: string } | null;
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
