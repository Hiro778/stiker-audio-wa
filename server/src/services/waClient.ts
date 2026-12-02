import crypto from 'node:crypto';
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  prepareWAMessageMedia,
  proto,
  useMultiFileAuthState,
} from 'baileys';
import pino from 'pino';
import QRCode from 'qrcode';
import { config } from '../config.js';
import { AppError } from '../utils/errors.js';
import {
  installAudioStickerEncodeHook,
  registerPendingAudioSticker,
  unregisterPendingAudioSticker,
} from './protoPatch.js';

dns.setDefaultResultOrder('ipv4first');
installAudioStickerEncodeHook(proto);

const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 3000;
const RESTART_DELAY_MS = 1000;

export type WaPhase = 'disconnected' | 'connecting' | 'qr' | 'connected';

export interface WaSentRecord {
  messageId: string;
  targetJid: string;
  targetType: 'self' | 'contact' | 'group' | 'channel';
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

export function parseChannelInput(raw: string): { type: 'jid' | 'invite'; key: string } | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d+@newsletter$/i.test(s)) {
    return { type: 'jid', key: s.toLowerCase() };
  }
  const urlMatch = s.match(/whatsapp\.com\/channel\/([A-Za-z0-9_-]{10,64})/i);
  if (urlMatch) {
    return { type: 'invite', key: urlMatch[1] };
  }
  if (/^[A-Za-z0-9_-]{15,64}$/.test(s)) {
    return { type: 'invite', key: s };
  }
  return null;
}

export function normalizeTargetDescriptor(params: {
  targetJid?: string;
  targetPhone?: string;
  selfJid?: string;
} = {}): { jid: string; targetType: 'self' | 'contact' | 'group' | 'channel' } {
  const { targetJid = '', targetPhone = '', selfJid = '' } = params;
  const explicitJid = String(targetJid || '').trim();
  if (explicitJid) {
    if (explicitJid.endsWith('@g.us')) return { jid: explicitJid, targetType: 'group' };
    if (explicitJid.endsWith('@newsletter')) return { jid: explicitJid, targetType: 'channel' };
    if (explicitJid.endsWith('@s.whatsapp.net') || explicitJid.endsWith('@lid')) {
      return {
        jid: explicitJid,
        targetType: selfJid && explicitJid === selfJid ? 'self' : 'contact',
      };
    }
    throw new AppError(400, 'INVALID_TARGET_JID', 'Format JID tujuan tidak valid.');
  }

  const rawTarget = String(targetPhone || '').trim();
  if (!rawTarget) {
    if (!selfJid) throw new AppError(400, 'SELF_JID_MISSING', 'JID diri sendiri belum tersedia.');
    return { jid: selfJid, targetType: 'self' };
  }
  if (rawTarget.endsWith('@g.us')) return { jid: rawTarget, targetType: 'group' };
  if (rawTarget.endsWith('@newsletter')) return { jid: rawTarget, targetType: 'channel' };

  let digits = rawTarget.replace(/\D/g, '');
  if (digits.startsWith('0')) {
    digits = `62${digits.slice(1)}`;
  }
  if (digits.length < 8 || digits.length > 15) {
    throw new AppError(
      400,
      'INVALID_PHONE_NUMBER',
      'Nomor tujuan tidak valid. Kosongkan untuk Message Yourself, atau masukkan nomor 8–15 digit (misal 62812... / 0812...).',
    );
  }
  const jid = `${digits}@s.whatsapp.net`;
  return {
    jid,
    targetType: selfJid && jid === selfJid ? 'self' : 'contact',
  };
}

type BaileysSocket = ReturnType<typeof makeWASocket>;

interface ConnectionUpdateEvent {
  connection?: 'open' | 'close' | 'connecting';
  lastDisconnect?: { error?: { output?: { statusCode?: number }; message?: string } };
  qr?: string;
}

export class WhatsAppLocalClient {
  private readonly authDir: string;
  private sock: BaileysSocket | null = null;
  private authState: Awaited<ReturnType<typeof useMultiFileAuthState>>['state'] | null = null;
  private phase: WaPhase = 'disconnected';
  private qrDataUrl = '';
  private user: { id: string; selfJid: string; name: string } | null = null;
  private lastError = '';
  private history: WaSentRecord[] = [];
  private listeners = new Set<(state: WaPublicState) => void>();
  private manualDisconnect = false;
  private retryCount = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private connectingPromise: Promise<WaPublicState> | null = null;

  constructor(authDir = config.AUTH_DIR) {
    this.authDir = authDir;
  }

  hasSavedSession(): boolean {
    return fs.existsSync(path.join(this.authDir, 'creds.json'));
  }

  getState(): WaPublicState {
    return {
      phase: this.phase,
      qrDataUrl: this.phase === 'qr' ? this.qrDataUrl : '',
      user: this.user,
      hasSavedSession: this.hasSavedSession(),
      lastError: this.lastError,
      history: this.history.slice(0, 20),
    };
  }

  onStateChange(listener: (state: WaPublicState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const snapshot = this.getState();
    for (const fn of this.listeners) {
      try {
        fn(snapshot);
      } catch {
        // Ignore SSE listener errors
      }
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearAuthDir(): void {
    try {
      if (fs.existsSync(this.authDir)) {
        fs.rmSync(this.authDir, { recursive: true, force: true });
      }
    } catch {
      // Ignore cleanup error
    }
  }

  async autoConnectIfSaved(): Promise<void> {
    if (this.hasSavedSession()) {
      await this.connect().catch(() => {});
    }
  }

  async connect(): Promise<WaPublicState> {
    if (this.phase === 'connected' && this.sock) {
      return this.getState();
    }
    if (this.connectingPromise) {
      return this.connectingPromise;
    }
    this.connectingPromise = this.startSocket().finally(() => {
      this.connectingPromise = null;
    });
    return this.connectingPromise;
  }

  private async startSocket(): Promise<WaPublicState> {
    this.clearReconnectTimer();
    this.manualDisconnect = false;
    this.lastError = '';
    this.qrDataUrl = '';
    this.phase = 'connecting';
    this.emit();

    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // Ignore close error
      }
      this.sock = null;
    }

    fs.mkdirSync(this.authDir, { recursive: true });
    const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
    this.authState = state;

    let version: [number, number, number] | undefined;
    try {
      const latest = await fetchLatestBaileysVersion();
      if (Array.isArray(latest.version) && latest.version.length === 3) {
        version = [latest.version[0], latest.version[1], latest.version[2]];
      }
    } catch {
      version = undefined;
    }

    const sock = makeWASocket({
      ...(version ? { version } : {}),
      auth: state,
      logger: pino({ level: 'silent' }),
      syncFullHistory: false,
      markOnlineOnConnect: false,
      shouldIgnoreJid: (jid: string) => jid === 'status@broadcast' || jid.endsWith('@broadcast'),
    });

    this.sock = sock;

    // Passive non-bot Linked Device: ONLY creds.update and connection.update (NO messages.upsert listener)
    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update: ConnectionUpdateEvent) => {
      if (this.sock !== sock) return;

      const { connection, lastDisconnect, qr } = update;

      if (qr) {
        try {
          this.qrDataUrl = await QRCode.toDataURL(qr, { width: 260, margin: 2 });
        } catch {
          this.qrDataUrl = '';
        }
        this.phase = 'qr';
        this.lastError = '';
        this.emit();
      }

      if (connection === 'open') {
        this.retryCount = 0;
        this.qrDataUrl = '';
        this.lastError = '';
        const selfJid = sock.user?.id ? jidNormalizedUser(sock.user.id) : '';
        this.user = {
          id: sock.user?.id || '',
          selfJid,
          name: sock.user?.name || '',
        };
        this.phase = 'connected';
        this.emit();
        sock.sendPresenceUpdate('unavailable').catch(() => {});
      }

      if (connection === 'close') {
        const statusCode = lastDisconnect?.error?.output?.statusCode;
        const errMsg = lastDisconnect?.error?.message || '';
        this.sock = null;
        this.qrDataUrl = '';

        if (this.manualDisconnect) {
          this.phase = 'disconnected';
          this.emit();
          return;
        }

        if (statusCode === DisconnectReason.loggedOut) {
          this.clearAuthDir();
          this.user = null;
          this.phase = 'disconnected';
          this.lastError = 'Sesi WhatsApp keluar. Hubungkan ulang jika ingin mengirim langsung.';
          this.emit();
          return;
        }

        if (statusCode === DisconnectReason.connectionReplaced) {
          this.user = null;
          this.phase = 'disconnected';
          this.lastError = 'Sesi digantikan perangkat lain (440).';
          this.emit();
          return;
        }

        if (statusCode === DisconnectReason.restartRequired) {
          this.phase = 'connecting';
          this.lastError = '';
          this.emit();
          this.reconnectTimer = setTimeout(() => {
            this.connect().catch((e) => {
              this.phase = 'disconnected';
              this.lastError = e instanceof Error ? e.message : String(e);
              this.emit();
            });
          }, RESTART_DELAY_MS);
          return;
        }

        if (this.retryCount < MAX_RETRIES) {
          this.retryCount += 1;
          this.phase = 'connecting';
          this.lastError = `Terputus (${statusCode || 'unknown'}). Menghubungkan ulang (${this.retryCount}/${MAX_RETRIES})...`;
          this.emit();
          this.reconnectTimer = setTimeout(() => {
            this.connect().catch((e) => {
              this.phase = 'disconnected';
              this.lastError = e instanceof Error ? e.message : String(e);
              this.emit();
            });
          }, RETRY_DELAY_MS);
          return;
        }

        this.phase = 'disconnected';
        this.lastError = errMsg ? `Koneksi terputus (${statusCode || 'unknown'}): ${errMsg}` : 'Koneksi terputus.';
        this.emit();
      }
    });

    return this.getState();
  }

  async disconnect(): Promise<WaPublicState> {
    this.clearReconnectTimer();
    this.manualDisconnect = true;
    this.qrDataUrl = '';
    if (this.sock) {
      try {
        this.sock.end(undefined);
      } catch {
        // Ignore
      }
      this.sock = null;
    }
    this.phase = 'disconnected';
    this.emit();
    return this.getState();
  }

  async logout(): Promise<WaPublicState> {
    this.clearReconnectTimer();
    this.manualDisconnect = true;
    this.qrDataUrl = '';
    if (this.sock) {
      try {
        if (this.phase === 'connected') {
          await this.sock.logout('Logout dari Sonic Sticker Studio');
        } else {
          this.sock.end(undefined);
        }
      } catch {
        try {
          this.sock.end(undefined);
        } catch {
          // Ignore
        }
      }
      this.sock = null;
    }
    this.clearAuthDir();
    this.user = null;
    this.lastError = '';
    this.phase = 'disconnected';
    this.emit();
    return this.getState();
  }

  async requestPairingCode(phoneNumber: string): Promise<string> {
    let digits = String(phoneNumber || '').replace(/\D/g, '');
    if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
    if (digits.length < 8 || digits.length > 15) {
      throw new AppError(400, 'INVALID_PHONE_NUMBER', 'Nomor HP tidak valid (8–15 digit). Contoh: 6281234567890');
    }
    if (this.phase === 'connected') {
      throw new AppError(400, 'ALREADY_CONNECTED', 'WhatsApp sudah terhubung.');
    }
    if (!this.sock) {
      await this.connect();
    }
    for (let i = 0; i < 20 && (!this.sock || !this.authState); i++) {
      await new Promise((r) => setTimeout(r, 200));
    }
    if (!this.sock) {
      throw new AppError(503, 'SOCKET_NOT_READY', 'Socket WhatsApp belum siap.');
    }
    if (this.authState?.creds?.registered) {
      throw new AppError(400, 'SESSION_REGISTERED', 'Sesi sudah terdaftar. Logout jika ingin tautkan ulang.');
    }
    const rawCode = await this.sock.requestPairingCode(digits);
    return rawCode.length === 8 ? `${rawCode.slice(0, 4)}-${rawCode.slice(4)}` : rawCode;
  }

  async listGroups(): Promise<GroupSummary[]> {
    if (!this.sock || this.phase !== 'connected') {
      throw new AppError(409, 'WA_NOT_CONNECTED', 'Hubungkan WhatsApp dulu sebelum memuat daftar grup.');
    }
    const raw = await this.sock.groupFetchAllParticipating();
    return Object.values(raw || {})
      .map((g) => ({
        jid: g.id,
        name: g.subject || g.id,
        participantsCount: Array.isArray(g.participants) ? g.participants.length : 0,
        announce: Boolean(g.announce),
      }))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));
  }

  async resolveChannel(rawInput: string): Promise<ChannelInfo> {
    if (!this.sock || this.phase !== 'connected') {
      throw new AppError(409, 'WA_NOT_CONNECTED', 'Hubungkan WhatsApp dulu sebelum mengecek saluran.');
    }
    const parsed = parseChannelInput(rawInput);
    if (!parsed) {
      throw new AppError(
        400,
        'INVALID_CHANNEL',
        'Link atau ID Saluran tidak valid. Contoh: https://whatsapp.com/channel/0029Va... atau 120363...@newsletter',
      );
    }

    let meta = (await this.sock.newsletterMetadata(parsed.type, parsed.key)) as Record<string, unknown> & {
      id?: string;
      name?: string;
      subscribers?: number;
      viewer_metadata?: { role?: string };
      thread_metadata?: { name?: { text?: string }; subscribers_count?: number; invite?: string };
    };
    if (!meta?.id) {
      throw new AppError(404, 'CHANNEL_NOT_FOUND', 'Saluran tidak ditemukan.');
    }

    if (parsed.type === 'invite' && !meta.viewer_metadata?.role) {
      try {
        const byJid = (await this.sock.newsletterMetadata('jid', meta.id)) as typeof meta;
        if (byJid?.id) {
          meta = {
            ...meta,
            ...byJid,
            viewer_metadata: byJid.viewer_metadata || meta.viewer_metadata,
            thread_metadata: byJid.thread_metadata || meta.thread_metadata,
          };
        }
      } catch {
        // Ignore secondary JID lookup errors
      }
    }

    const channelId = String(meta.id);
    const name = String(meta.thread_metadata?.name?.text || meta.name || channelId);
    const subscribers = Number(meta.thread_metadata?.subscribers_count ?? meta.subscribers ?? 0);
    const role = meta.viewer_metadata?.role || 'UNKNOWN';
    const invite = meta.thread_metadata?.invite || '';
    const isDeniedRole = role === 'SUBSCRIBER' || role === 'GUEST';

    return {
      jid: channelId,
      name,
      role,
      subscribers,
      invite,
      canPost: !isDeniedRole,
    };
  }

  async sendSoundSticker(params: {
    webpPath: string;
    oggPath: string;
    isAnimated: boolean;
    durationSec: number;
    targetPhone?: string;
    targetJid?: string;
    targetLabel?: string;
  }): Promise<WaSentRecord> {
    if (!this.sock || this.phase !== 'connected' || !this.sock.user?.id) {
      throw new AppError(409, 'WA_NOT_CONNECTED', 'WhatsApp belum terhubung. Klik Hubungkan WA terlebih dahulu.');
    }

    const selfJid = jidNormalizedUser(this.sock.user.id);
    let resolved: { jid: string; targetType: 'self' | 'contact' | 'group' | 'channel' };
    let resolvedLabel = String(params.targetLabel || '').trim();

    if (!params.targetJid && /whatsapp\.com\/channel\//i.test(String(params.targetPhone || ''))) {
      const ch = await this.resolveChannel(params.targetPhone!);
      if (ch.role === 'SUBSCRIBER' || ch.role === 'GUEST') {
        throw new AppError(
          403,
          'CHANNEL_FORBIDDEN',
          `Akun berstatus ${ch.role} di saluran "${ch.name}" — hanya OWNER atau ADMIN yang bisa mengirim.`,
        );
      }
      resolved = { jid: ch.jid, targetType: 'channel' };
      if (!resolvedLabel) resolvedLabel = ch.name;
    } else {
      resolved = normalizeTargetDescriptor({
        targetJid: params.targetJid,
        targetPhone: params.targetPhone,
        selfJid,
      });
    }

    const finalJid = resolved.jid;
    const isNewsletter = finalJid.endsWith('@newsletter');
    const uploadOpts = isNewsletter
      ? { upload: this.sock.waUploadToServer, jid: finalJid }
      : { upload: this.sock.waUploadToServer };

    const stickerMedia = await prepareWAMessageMedia({ sticker: { url: params.webpPath } }, uploadOpts);
    const audioMedia = await prepareWAMessageMedia(
      { audio: { url: params.oggPath }, mimetype: 'audio/ogg; codecs=opus', ptt: false },
      uploadOpts,
    );

    const stickerMsg = stickerMedia.stickerMessage!;
    const audioMsg = audioMedia.audioMessage!;

    stickerMsg.width = 512;
    stickerMsg.height = 512;
    stickerMsg.isAnimated = Boolean(params.isAnimated);
    stickerMsg.stickerSentTs = Date.now();
    stickerMsg.isAvatar = false;
    stickerMsg.isAiSticker = false;
    stickerMsg.isLottie = false;

    if (!audioMsg.seconds) {
      audioMsg.seconds = Math.max(1, Math.round(params.durationSec || 5));
    }

    const key = registerPendingAudioSticker(
      stickerMsg.fileSha256,
      audioMsg as unknown as Record<string, unknown>,
    );

    const messageId = '3EB0' + crypto.randomBytes(9).toString('hex').toUpperCase();
    const relayOpts = isNewsletter
      ? { messageId, additionalAttributes: { mediatype: 'sticker' } }
      : { messageId };

    try {
      await this.sock.relayMessage(finalJid, { stickerMessage: stickerMsg }, relayOpts);
    } finally {
      unregisterPendingAudioSticker(key);
    }

    this.sock.sendPresenceUpdate('unavailable').catch(() => {});

    const record: WaSentRecord = {
      messageId,
      targetJid: finalJid,
      targetType: resolved.targetType,
      targetLabel: resolvedLabel,
      isSelf: finalJid === selfJid,
      isAnimated: Boolean(params.isAnimated),
      durationSec: audioMsg.seconds,
      sentAt: new Date().toISOString(),
    };
    this.history.unshift(record);
    if (this.history.length > 20) this.history.length = 20;
    this.emit();

    return record;
  }
}
