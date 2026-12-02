# Sonic Sticker — Local WhatsApp Sound Sticker Studio

Web studio lokal (`localhost`) untuk membuat dan mengirim **WhatsApp Sound Sticker** asli (stiker WebP statis/animasi `512×512` dengan audio mono OGG/Opus `48 kHz` yang diputar lewat ikon speaker) menggunakan akun WhatsApp milik pengguna sendiri (Linked Devices).

---

## Arsitektur & Protokol

- **Frontend**: React + TypeScript + Vite (`127.0.0.1:5173`).
- **Backend**: Node.js + Express lokal (`127.0.0.1:3001` — hanya mengikat loopback lokal, tidak terbuka ke jaringan publik).
- **Media Engine**: FFmpeg + FFprobe + Sharp menghasilkan:
  - **Stiker Diam + Audio**: Static WebP (`512×512`) + OGG/Opus mono `48 kHz`.
  - **Stiker Bergerak + Audio**: Animated WebP (`512×512`, profil adaptif `10–30 FPS`, durasi `1–15 dtk`, target batas ukuran default `495 KB`) + OGG/Opus mono `48 kHz`.
  - Tidak menghasilkan MP4 atau fallback pengiriman terpisah.
- **Integrasi WhatsApp (`baileys` + `server/src/services/protoPatch.ts`)**:
  - Hook `installAudioStickerEncodeHook(proto)` membungkus pesan `StickerMessage` + `AudioMessage` sesuai struktur wire `WAProto`:
    `tag 134 (FutureProofMessage) -> tag 1 -> tag 26 ([StickerMessage + 26: AudioMessage])`.
  - Sesi Linked-Device pasif & non-bot (hanya `creds.update` dan `connection.update`; tidak pernah membaca atau membalas pesan masuk).
  - Sesi disimpan lokal di `server/.auth/` (diblokir di `.gitignore`), mendukung **QR Code** dan **Kode Pairing**, serta **Logout & Unlink**.
  - Tujuan pengiriman eksplisit: **Message Yourself**, **Nomor Kontak Lain (`@s.whatsapp.net`)**, **Grup (`@g.us`)**, dan **Saluran (`@newsletter`)**.

---

## Prasyarat & Menjalankan Lokal

1. **Node.js `>= 20.9.0`** dan **FFmpeg / FFprobe** (`libwebp`, `libwebp_anim`, `libopus`) terpasang di `PATH`.
2. Salin `.env`:
   ```bash
   cp .env.example .env
   ```
3. Install dependencies:
   ```bash
   npm --prefix server install
   npm --prefix client install
   ```
4. Jalankan studio lokal:
   ```bash
   npm run dev
   ```
   *(Di PowerShell Windows gunakan `npm.cmd` bila `npm.ps1` dibatasi ExecutionPolicy.)*
5. Buka `http://127.0.0.1:5173`.

---

## Verifikasi Lokal

```bash
npm --prefix server run typecheck
npm --prefix server test
npm --prefix client run build
```

---

## Batasan Teknis & Risiko

- **Protokol Tidak Resmi**: Pustaka `baileys` menggunakan protokol WhatsApp Web multi-device tidak resmi. Gunakan secara wajar untuk akun pengujian/pribadi dan lakukan **Logout** bila selesai.
- **Kompatibilitas Penerima**: Suara stiker saat diketuk dapat diputar pada WhatsApp Android/iOS versi terbaru yang mendukung Sound Sticker; WhatsApp Web/Desktop saat ini hanya menampilkan visual stiker.
- **Batas Ukuran Animasi**: Pertahankan batas default `495 KB` (`15 FPS`) agar stiker animasi bergerak mulus di decoder WhatsApp HP.
