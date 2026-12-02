import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { proto } from 'baileys';
import { describe, expect, it } from 'vitest';
import {
  installAudioStickerEncodeHook,
  registerPendingAudioSticker,
  unregisterPendingAudioSticker,
} from '../src/services/protoPatch.js';
import { normalizeTargetDescriptor, parseChannelInput } from '../src/services/waClient.js';

const require = createRequire(import.meta.url);
const protobuf = require('protobufjs/minimal') as {
  Reader: {
    create(buf: Uint8Array): { pos: number; len: number; uint32(): number; bytes(): Uint8Array; skipType(w: number): void };
  };
};

function readProtobufFields(buf: Uint8Array) {
  const fields: Array<{ fieldNo: number; wireType: number; bytes: Buffer | null }> = [];
  const r = protobuf.Reader.create(buf);
  while (r.pos < r.len) {
    const tag = r.uint32();
    const fieldNo = tag >>> 3;
    const wireType = tag & 7;
    if (wireType === 2) {
      fields.push({ fieldNo, wireType, bytes: Buffer.from(r.bytes()) });
    } else {
      r.skipType(wireType);
      fields.push({ fieldNo, wireType, bytes: null });
    }
  }
  return fields;
}

describe('WAProto Sound Sticker hook & strict JID target validation', () => {
  it('wraps StickerMessage + AudioMessage into tag 134 -> 1 -> 26 wire structure and passes plain messages unchanged', () => {
    installAudioStickerEncodeHook(proto);
    installAudioStickerEncodeHook(proto);

    const fakeSha = crypto.randomBytes(32);
    const fakeAudioSha = crypto.randomBytes(32);

    const stickerMsg = proto.Message.StickerMessage.create({
      url: 'https://mmg.whatsapp.net/d/f/sticker.enc',
      fileSha256: fakeSha,
      mimetype: 'image/webp',
      width: 512,
      height: 512,
      isAnimated: true,
    });

    const audioMsg = proto.Message.AudioMessage.create({
      url: 'https://mmg.whatsapp.net/d/f/audio.enc',
      fileSha256: fakeAudioSha,
      mimetype: 'audio/ogg; codecs=opus',
      seconds: 4,
      ptt: false,
    });

    const key = registerPendingAudioSticker(fakeSha, audioMsg as unknown as Record<string, unknown>);
    let encoded: Buffer;
    try {
      encoded = Buffer.from(proto.Message.encode({ stickerMessage: stickerMsg }).finish());
    } finally {
      unregisterPendingAudioSticker(key);
    }

    const topFields = readProtobufFields(encoded);
    const tag134 = topFields.find((f) => f.fieldNo === 134 && f.wireType === 2);
    expect(tag134).toBeDefined();
    expect(topFields.some((f) => f.fieldNo === 26)).toBe(false);

    const fpFields = readProtobufFields(tag134!.bytes!);
    const tag1 = fpFields.find((f) => f.fieldNo === 1 && f.wireType === 2);
    expect(tag1).toBeDefined();

    const innerFields = readProtobufFields(tag1!.bytes!);
    const tag26 = innerFields.find((f) => f.fieldNo === 26 && f.wireType === 2);
    expect(tag26).toBeDefined();

    const decodedSticker = proto.Message.StickerMessage.decode(tag26!.bytes!);
    expect(decodedSticker.width).toBe(512);
    expect(decodedSticker.height).toBe(512);
    expect(decodedSticker.isAnimated).toBe(true);

    const stickerSubFields = readProtobufFields(tag26!.bytes!);
    const nestedAudio = stickerSubFields.find((f) => f.fieldNo === 26 && f.wireType === 2);
    expect(nestedAudio).toBeDefined();

    const decodedAudio = proto.Message.AudioMessage.decode(nestedAudio!.bytes!);
    expect(decodedAudio.mimetype).toBe('audio/ogg; codecs=opus');
    expect(decodedAudio.seconds).toBe(4);
    expect(decodedAudio.ptt).toBe(false);

    const plainBuf = proto.Message.encode({ conversation: 'halo lokal' }).finish();
    expect(proto.Message.decode(plainBuf).conversation).toBe('halo lokal');
  });

  it('enforces distinct JID formats per targetType (self, contact, group, channel)', () => {
    expect(parseChannelInput('https://whatsapp.com/channel/0029VaAbCdEfGhIjKlMnOp?utm=1')).toEqual({
      type: 'invite',
      key: '0029VaAbCdEfGhIjKlMnOp',
    });
    expect(parseChannelInput('120363123456789012@newsletter')).toEqual({
      type: 'jid',
      key: '120363123456789012@newsletter',
    });
    expect(parseChannelInput('invalid')).toBeNull();

    const selfJid = '6281234567890@s.whatsapp.net';
    expect(normalizeTargetDescriptor({ targetType: 'self', selfJid })).toEqual({ jid: selfJid, targetType: 'self' });
    expect(normalizeTargetDescriptor({ targetType: 'group', targetJid: '120363012345678901@g.us' })).toEqual({
      jid: '120363012345678901@g.us',
      targetType: 'group',
    });
    expect(normalizeTargetDescriptor({ targetType: 'channel', targetJid: '120363999999999999@newsletter' })).toEqual({
      jid: '120363999999999999@newsletter',
      targetType: 'channel',
    });
    expect(normalizeTargetDescriptor({ targetType: 'contact', targetPhone: '0811-2233-4455' })).toEqual({
      jid: '6281122334455@s.whatsapp.net',
      targetType: 'contact',
    });

    // Never conflate phone numbers, group JIDs, or channel JIDs
    expect(() => normalizeTargetDescriptor({ targetType: 'group', targetJid: '6281122334455@s.whatsapp.net' })).toThrow();
    expect(() => normalizeTargetDescriptor({ targetType: 'channel', targetJid: '120363012345678901@g.us' })).toThrow();
    expect(() => normalizeTargetDescriptor({ targetType: 'contact', targetPhone: '123' })).toThrow();
  });
});
