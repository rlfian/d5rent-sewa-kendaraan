# D5Rent: Sistem Penyewaan Kendaraan (Kelompok D5)

Aplikasi web penyewaan kendaraan berbasis blok 24 jam sesuai `PRD_Sistem_Penyewaan_Kendaraan.md`.

- **Frontend:** React 19 + Vite
- **Backend:** Express (berjalan sebagai Vercel Serverless Function di `api/index.js`)
- **Database:** PostgreSQL (Supabase), schema `d5rent` (lihat `db/schema.sql`)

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
QA_BASE=http://localhost:3000 node scripts/qa-api.js
```
Mencakup 69 skenario dari matriks QA PRD: double-booking paralel, idempotensi pembayaran, KYC, denda, blacklist, reset password, dan RBAC.

## Akun demo
| Peran | Email | Password |
|---|---|---|
| Pengelola | admin@d5rent.id | Admin123! |
| Pelanggan (terverifikasi) | budi@contoh.id | Budi123! |
| Pelanggan (menunggu KYC) | siti@contoh.id | Siti123! |

> Akun demo hanya untuk pengujian. Ganti password admin sebelum dipakai sungguhan.

## Deploy (Vercel + Supabase)
1. Import repo ini ke Vercel.
2. Hubungkan integrasi Supabase agar `POSTGRES_URL` dan `SUPABASE_JWT_SECRET` terisi otomatis.
3. Deploy; cek `/api/health`.
