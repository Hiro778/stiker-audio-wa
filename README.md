# stiker-audio-wa — Sonic Sticker Studio

Aplikasi web untuk membuat **WhatsApp Sound Sticker** (stiker WebP `512×512` + audio mono Ogg/Opus `48 kHz`) dan file video gabungan `.MP4` — **langsung berjalan di browser pada GitHub Pages** tanpa user harus menjalankan server lokal, serta mendukung koneksi backend opsional untuk pengiriman native langsung ke WhatsApp.

- **Web Online (GitHub Pages)**: `https://hiro778.github.io/stiker-audio-wa/`

---

## Cara Kerja Sistem (Arsitektur Dual-Mode)

Sonic Sticker otomatis mendeteksi lingkungan saat dibuka:

### 1. Mode Web Statis GitHub Pages (`ffmpeg.wasm` di Browser)
Saat dibuka lewat domain GitHub Pages (`https://hiro778.github.io/stiker-audio-wa/`), seluruh pemrosesan media dijalankan **100% di browser pengguna** memakai WebAssembly (`@ffmpeg/ffmpeg` + `@ffmpeg/core` single-thread) dan HTML5 Canvas 2D:
- **01 · Visual Stiker**: Crop (`Utuh`, `Penuh`, `Rounded`, `Bulat`), zoom, geser posisi, dan pilih latar belakang kanvas untuk gambar (`PNG`, `JPG`, `WebP`), `GIF`, atau video (`MP4`, `WebM`).
- **02 · Audio & Edit Suara**:
  - Upload audio (`MP3`, `WAV`, `OGG`, `M4A`), rekam langsung lewat mikrofon, atau gunakan audio asli video.
  - Pilih **Full Audio (Utuh)** atau **Potong Audio (Crop)** langsung lewat waveform interaktif & preset cepat, atur volume (`20%–200%`), dan preview putar/pause.
- **03 · Hasil Gabungan, Simpan & Kirim**:
  - Mengonversi & menghasilkan **3 aset sekaligus**: `sticker.webp` (`512×512`), `audio.ogg` (mono `48 kHz` Opus, maks. `15 dtk`), dan `combined.mp4` (`512×512` H.264 + AAC).
  - **Tap Stiker WA**: Ketuk preview stiker untuk mendengar audionya secara sinkron sebelum disimpan.
  - **Simpan ke Perangkat**: Download `.MP4`, `.WebP`, atau `.Ogg` dengan 1 klik (atau **Bagikan File Langsung** di HP yang mendukung Web Share API).
  - **Simpan (.MP4) & Buka Chat WA**: Mengunduh file hasil secara otomatis dan membuka `https://wa.me/<nomor>` langsung ke chat tujuan.

### 2. Mode Backend Node.js + Native WhatsApp Sound Sticker (`WAProto`)
Jika dihubungkan ke backend (`server/` lokal maupun di-host di Render/Railway/VPS dan URL-nya diisi pada **Info Server WA**):
- Backend (`Express + FFmpeg + Sharp`) memproses media dengan profil ukuran adaptif (`≤ 495 KB` untuk kelancaran animasi WebP di WhatsApp HP).
- Modul `server/src/services/protoPatch.ts` memasang hook idempoten pada `proto.Message.encode` (`baileys`) untuk membungkus pesan Sound Sticker sesuai struktur wire `WAProto`:
  `tag 134 (FutureProofMessage) -> tag 1 -> tag 26 ([StickerMessage + 26: AudioMessage])`.
- Sesi Linked-Device (`server/src/services/waClient.ts`) bersifat **pasif & non-bot** (hanya `creds.update` dan `connection.update`, tanpa listener `messages.upsert`), tersambung ulang otomatis dari `server/.auth/`, serta mendukung pengiriman native langsung ke **Nomor (`628...`)**, **Message Yourself**, **Grup (`@g.us`)**, dan **Saluran (`@newsletter`)**.

---

## Cara Pakai

### A. Pakai Langsung via GitHub Pages (Tanpa Install Apa Pun)
1. Pastikan **GitHub Pages** di repo `Hiro778/stiker-audio-wa` aktif pada **Settings → Pages → Source: `GitHub Actions`**.
2. Buka `https://hiro778.github.io/stiker-audio-wa/`.
3. Pilih gambar/GIF/video di **01 Visual Stiker**, lalu pilih/rekam suara dan mode **Full Audio** atau **Potong Audio (Crop)** di **02 Audio & Edit Suara** (atau klik **Coba Contoh**).
4. Klik **Gabungkan Stiker & Audio**, uji ketuk stiker pada panel preview, lalu klik **Simpan .MP4** atau masukkan nomor tujuan dan klik **Simpan (.MP4) & Buka Chat WA**.

### B. Menjalankan Secara Lokal (Full-Stack + Kirim Stiker Asli ke WA)
Prasyarat: **Node.js `>= 20.9.0`** dan **FFmpeg / FFprobe** (`libwebp`, `libopus`) di `PATH`.
```bash
cp .env.example .env
npm --prefix server install
npm --prefix client install
npm run dev
```
*(Di Windows PowerShell, gunakan `npm.cmd` bila `npm.ps1` dibatasi ExecutionPolicy.)*
Buka `http://localhost:5173`, lalu gunakan **Tautkan WA (Opsional)** sekali saja untuk mengirim native Sound Sticker langsung ke chat tujuan.

---

## Verifikasi & Test

```bash
npm --prefix server run typecheck
npm --prefix server test
npm --prefix client run build
```

---

## Batasan Teknis

1. **Keterbatasan Hosting Statis GitHub Pages**: GitHub Pages hanya melayani file statis (`HTML/JS/CSS/WASM`) dan tidak dapat menjalankan proses backend Node.js atau WebSocket `baileys`. Karena itu, mode kirim native langsung ke WhatsApp (`tag 134 -> 1 -> 26`) memerlukan backend Node.js (lokal atau hosting backend terpisah), sedangkan pembuatan, pengeditan, preview, simpan file, dan buka `wa.me` berjalan penuh di GitHub Pages.
2. **Pemutaran Suara Stiker**: Sound Sticker native WhatsApp berbunyi saat diketuk di aplikasi WhatsApp HP (Android/iOS versi terbaru); WhatsApp Web/Desktop hanya menampilkan visual stiker.
3. **Animated WebP di Mode Browser WASM**: Di mode statis browser, gambar statis, GIF, dan video (`MP4`/`WebM`) didukung langsung oleh `ffmpeg.wasm`; pemrosesan input *animated* `.webp` multi-frame didukung penuh oleh mode backend (`sharp`).
