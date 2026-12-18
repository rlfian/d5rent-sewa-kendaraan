<p align="center"><img src="public/images/logo-drivefive.png" alt="DriveFive" width="320" /></p>

# DriveFive: Sistem Penyewaan Kendaraan (Kelompok D5)

Aplikasi web penyewaan kendaraan berbasis blok 24 jam sesuai `PRD_Sistem_Penyewaan_Kendaraan.md`.

- **Frontend:** React 19 + Vite
- **Backend:** Express (berjalan sebagai Vercel Serverless Function di `api/index.js`)
- **Database:** PostgreSQL (Supabase), schema `d5rent` (lihat `database/schema.sql`)

Tugas Besar UAS Pengembangan Aplikasi Website, **Kelas D Kelompok 5**, Teknik Informatika UIN Sunan Gunung Djati Bandung.

| NIM | Nama |
|---|---|
| 1247050025 | Rifa Rusida Sabila |
| 1247050038 | Syahrul Adriansyah |
| 1247050098 | Tubagus Rofiudin |
| 1247050125 | Rifqi Bilal Afriza |
| 1247050145 | Rio Alfian |

## Dokumentasi
- [Proposal (PDF)](docs/Proposal_Kelompok5_DriveFive.pdf) · [proposal.md](docs/proposal.md)
- [Use case diagram](docs/use-case.md) · [ERD](docs/erd.md)
- [Deployment Docker + VPS + HTTPS](docs/deployment.md)
- [Pengujian](docs/testing.md)
- [Cara berkontribusi (anggota kelompok)](CONTRIBUTING.md)

## Menjalankan dengan Docker
```bash
cp .env.example .env    # isi POSTGRES_PASSWORD, D5_SECRET, DOMAIN
docker compose up -d --build
docker compose ps       # db & app healthy, caddy up
```
Tiga container: `db` (PostgreSQL 16, volume persisten, tidak diekspos), `app` (Express + React), `caddy` (reverse proxy + HTTPS otomatis). Detail: [docs/deployment.md](docs/deployment.md).

## Fitur utama
- Pencarian ketersediaan real-time; anti double-booking (transaksi + `EXCLUDE USING gist`) dengan buffer 3 jam
- Kunci pembayaran 30 menit; pembayaran simulasi idempoten
- KYC KTP/SIM independen; foto disimpan privat dengan URL bertanda tangan
- Perpanjangan, reassign, no-show, check-out/check-in (BAST), denda keterlambatan
- Laporan pendapatan bersih, utilisasi, dan ekspor CSV

## Menjalankan lokal
```bash
npm install
npm run dev:db          # PostgreSQL lokal (PGlite) di port 5433
npm run build
DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres DB_POOL_MAX=1 npm start
```
Schema dibuat otomatis pada request pertama dan data demo di-seed bila tabel kosong.

## QA otomatis
```bash
npm run qa:api          # 71 skenario API (double-booking paralel, idempotensi, KYC, denda, RBAC, brute-force)
npm run qa:e2e          # alur sewa lengkap di ukuran HP (browser Chrome headless)
npm run qa:responsive   # screenshot + cek overflow/target sentuh di 360, 390, 768, 1024, 1440 px
node scripts/qa-midtrans.mjs        # 19 skenario Midtrans terhadap mock lokal (lihat header file)
node scripts/qa-production-mode.mjs # database baru mode produksi (SEED_DEMO_DATA=false)
```
Set `QA_BASE` untuk menguji server lain. `qa:api` lokal sengaja memicu batas login gagal (IP terkunci 15 menit; restart server).

## Mode demo vs produksi
- **Lokal / `SEED_DEMO_DATA=true`**: database baru diisi data contoh (pelanggan, reservasi, ulasan) dan tombol akun demo tampil di halaman login.
- **Produksi (Vercel, default)**: database baru hanya berisi katalog armada, pengaturan, dan satu akun Pengelola `admin@d5rent.id`.
  Password awalnya `Admin123!` (atau nilai `SEED_ADMIN_PASSWORD` bila diisi) dan **wajib diganti saat login pertama**; seluruh portal admin terkunci sampai password diganti.

| Peran (mode demo) | Email | Password |
|---|---|---|
| Pengelola | admin@d5rent.id | Admin123! |
| Pelanggan (terverifikasi) | budi@contoh.id | Budi123! |
| Pelanggan (menunggu KYC) | siti@contoh.id | Siti123! |

## Pembayaran (Midtrans)
Tanpa konfigurasi, aplikasi memakai simulasi pembayaran. Untuk pembayaran sungguhan (QRIS, VA bank, e-wallet, kartu):
1. Daftar di dashboard Midtrans, buka **Settings → Access Keys** (mulai dari mode Sandbox).
2. Di Vercel → Project → Settings → Environment Variables, isi:
   - `MIDTRANS_SERVER_KEY` (rahasia), `MIDTRANS_CLIENT_KEY`
   - `MIDTRANS_IS_PRODUCTION` = `true` hanya setelah akun Midtrans production disetujui.
3. Di Midtrans → **Settings → Payment → Notification URL** isi `https://<domain>/api/pembayaran/midtrans/notifikasi`.
4. Redeploy. Saat key aktif, simulasi pembayaran otomatis dimatikan untuk pelanggan.

Keamanan: signature notifikasi diverifikasi (SHA-512 + server key), nominal dicocokkan dengan tagihan, status dikonfirmasi ulang ke API Midtrans, dan pembayaran yang masuk setelah tagihan kedaluwarsa ditandai **perlu refund** untuk Admin.

## Deploy (Vercel + Supabase)
1. Import repo ini ke Vercel.
2. Isi `DATABASE_URL` (Supabase transaction pooler); `D5_SECRET` opsional.
3. Deploy; cek `/api/health`. Skema `d5rent` dan data awal dibuat otomatis pada request pertama.
4. Login sebagai Pengelola dan ganti password awal.

## Logo

Logo DriveFive: angka **5** yang lengkung bawahnya digambar sebagai jalan dengan marka putus-putus, di atas ubin hijau emerald (`#1CD67B`) dengan garis navy (`#0A101D`). Tulisan memakai Poppins Bold, "Five" berwarna emerald.

| File | Kegunaan |
|---|---|
| `public/logo-mark.svg`, `public/favicon.svg` | Ikon (vektor) |
| `public/favicon.ico`, `public/favicon-32.png` | Favicon browser |
| `public/apple-touch-icon.png`, `public/icon-192.png`, `public/icon-512.png`, `public/icon-maskable-512.png` | Ikon layar utama iOS/Android (`site.webmanifest`) |
| `public/images/logo-drivefive.png`, `public/images/logo-drivefive-dark.png` | Logo horizontal untuk latar terang/gelap (laporan, slide) |
| `public/images/og-drivefive.jpg` | Gambar pratinjau tautan (WhatsApp, media sosial) |
| `src/components/BrandLogo.jsx` | Komponen logo di aplikasi (header, footer, invoice) |

