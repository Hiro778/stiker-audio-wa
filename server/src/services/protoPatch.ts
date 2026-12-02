import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const protobuf = require('protobufjs/minimal') as {
  Writer: { create(): ProtoWriter };
};

interface ProtoWriter {
  uint32(value: number): ProtoWriter;
  bytes(value: Uint8Array): ProtoWriter;
  finish(): Uint8Array;
}

export interface ProtoModuleLike {
  Message: {
    encode: ((message: Record<string, unknown>, writer?: ProtoWriter) => ProtoWriter) & {
      [key: symbol]: boolean | undefined;
    };
    StickerMessage: {
      encode(msg: Record<string, unknown>): ProtoWriter;
    };
    AudioMessage: {
      encode(msg: Record<string, unknown>): ProtoWriter;
    };
  };
}

const HOOK_INSTALLED = Symbol('waSoundStickerEncodeHook');
const pendingAudioStickers = new Map<string, Record<string, unknown>>();

function normalizeShaKey(fileSha256: unknown): string | null {
  if (!fileSha256) return null;
  if (typeof fileSha256 === 'string') return fileSha256;
  if (fileSha256 instanceof Uint8Array || Buffer.isBuffer(fileSha256)) {
    return Buffer.from(fileSha256).toString('base64');
  }
  return null;
}

export function registerPendingAudioSticker(fileSha256: unknown, audioMessage: Record<string, unknown>): string {
  const key = normalizeShaKey(fileSha256);
  if (!key) {
    throw new Error('Sticker fileSha256 tidak valid untuk mendaftarkan audio sticker.');
  }
  pendingAudioStickers.set(key, audioMessage);
  return key;
}

export function unregisterPendingAudioSticker(key: string | null | undefined): void {
  if (!key) return;
  pendingAudioStickers.delete(key);
}

/**
 * Installs an idempotent encode hook on Baileys proto.Message.encode so that
 * registered sticker messages are wrapped as WhatsApp Sound Stickers:
 * proto.Message -> tag 134 (FutureProofMessage) -> tag 1 (inner Message) ->
 * tag 26 (StickerMessage bytes + tag 26 AudioMessage bytes).
 */
export function installAudioStickerEncodeHook(protoObj: unknown): void {
  const proto = protoObj as ProtoModuleLike;
  if (!proto?.Message?.encode) {
    throw new Error('proto.Message.encode tidak ditemukan pada modul Baileys.');
  }
  if (proto.Message.encode[HOOK_INSTALLED]) {
    return;
  }

  const origEncode = proto.Message.encode.bind(proto.Message);

  const hookedEncode = function (message: Record<string, unknown>, writer?: ProtoWriter) {
    const stickerMessage = message?.stickerMessage as Record<string, unknown> | undefined;
    const key = normalizeShaKey(stickerMessage?.fileSha256);

    if (key && pendingAudioStickers.has(key)) {
      const audioMsg = pendingAudioStickers.get(key)!;
      const w = writer || protobuf.Writer.create();

      const stickerBuf = proto.Message.StickerMessage.encode(stickerMessage!).finish();
      const audioBuf = proto.Message.AudioMessage.encode(audioMsg).finish();

      const stickerWithAudio = Buffer.concat([
        stickerBuf,
        protobuf.Writer.create().uint32((26 << 3) | 2).bytes(audioBuf).finish(),
      ]);

      const innerMessage = protobuf.Writer.create()
        .uint32((26 << 3) | 2)
        .bytes(stickerWithAudio)
        .finish();

      const futureProof = protobuf.Writer.create()
        .uint32((1 << 3) | 2)
        .bytes(innerMessage)
        .finish();

      w.uint32((134 << 3) | 2).bytes(futureProof);

      const rest = { ...message };
      delete rest.stickerMessage;
      origEncode(rest, w);
      return w;
    }

    return origEncode(message, writer);
  };

  (hookedEncode as unknown as Record<symbol, boolean>)[HOOK_INSTALLED] = true;
  proto.Message.encode = hookedEncode as ProtoModuleLike['Message']['encode'];
}
