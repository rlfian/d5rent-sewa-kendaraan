# Dokumen Pengujian: DriveFive (Kelas D, Kelompok 5)

Pengujian terdiri dari tiga bagian:
1. **Pengujian otomatis API** (`scripts/qa-api.js`, 71 kasus): keamanan, aturan bisnis, pembayaran simulasi, KYC, laporan.
2. **Pengujian black-box end-to-end**: alur lengkap pelanggan dan pengelola lewat browser (direkam sebagai video demo).
3. **Pengujian deployment Docker**: lihat [deployment.md §10](deployment.md#10-hasil-uji-deployment-lokal-15-desember-2026).

Lingkungan uji: Windows 11, Node.js 24, Chrome, PostgreSQL (PGlite in-memory untuk uji API; PostgreSQL 16 untuk uji Docker).
Data uji memakai identitas fiktif. Tidak ada data pribadi nyata.

## 1. Menjalankan pengujian

```bash
npm install
npm run dev:db                                   # terminal 1: PostgreSQL lokal (in-memory) di :5433
# terminal 2:
DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres DB_POOL_MAX=1 SEED_DEMO_DATA=true PORT=3055 npm start
# terminal 3:
QA_BASE=http://localhost:3055 npm run qa:api
```

> Jangan menjalankan `qa:api` ke server produksi: skrip ini membuat reservasi dan akun uji.

## 2. Hasil pengujian otomatis API

Dijalankan 15 Desember 2026, commit setelah `c238c50`. **Hasil: 71 lulus, 0 gagal.**

| No | Kelompok uji | Kasus | Hasil |
|---|---|---|---|
| 1 | Health & header | `GET /api/health` 200 + `SELECT 1`; header `nosniff`; tanpa `x-powered-by`; bootstrap menampilkan kendaraan; hash password tidak bocor | 5/5 lulus |
| 2 | Autentikasi & sesi | Password salah → 401; login admin 200; cookie `HttpOnly` + `SameSite=Lax`; `/api/me` tanpa `password_hash`; token palsu → 401; endpoint admin tanpa sesi → 401; password lemah ditolak; registrasi tidak bisa memilih role pengelola; pelanggan diblokir dari API admin (403); nomor HP dinormalisasi; endpoint reset lama sudah dihapus; lupa password memberi balasan generik; token reset tidak valid ditolak; password admin tidak berubah setelah serangan | 16/16 lulus |
| 3 | Validasi pencarian & harga | Tanggal tidak valid → 400; sewa < 24 jam → 400; estimasi dengan tanggal tidak valid → 400 | 3/3 lulus |
| 4 | Anti double booking | Dua pemesanan **bersamaan** untuk unit & jam yang sama → tepat satu 201 dan satu 409; snapshot tarif & denda tersimpan; pemesanan di dalam jeda inspeksi 3 jam → 409; waktu mulai di luar toleransi 30 menit ditolak | 4/4 lulus |
| 5 | Pembayaran simulasi | Pembayaran gagal tercatat; dua permintaan bayar paralel dijawab aman; pembayaran kedua ditolak (tidak bayar ganda); tepat satu baris lunas; `kode_referensi` unik; KYC belum terverifikasi → status menunggu verifikasi; tidak bisa membayar/melihat/membatalkan reservasi milik orang lain (403) | 8/8 lulus |
| 6 | Batas penimbunan | Dua reservasi menunggu bayar diizinkan; reservasi ketiga ditolak | 2/2 lulus |
| 7 | KYC & file privat | Unggah KYC diterima; foto disimpan sebagai URL privat bertanda tangan; URL bertanda tangan bisa diakses; URL tanpa tanda tangan → 403; file bukan gambar ditolak; tidak bisa memakai file privat milik orang lain; admin menyetujui KTP & SIM; reservasi otomatis dikonfirmasi setelah KYC disetujui; SIM baru tidak mengubah status KTP | 9/9 lulus |
| 8 | Serah terima & pengembalian | Odometer serah terima di bawah catatan terakhir ditolak; kerusakan tanpa catatan ditolak; odometer kembali di bawah odometer serah terima ditolak; telat 2 jam 15 menit → denda 3 jam × 15%; denda tunai tercatat di pembayaran | 5/5 lulus |
| 9 | Laporan & admin | Laporan 200 dengan pendapatan bersih; ekspor CSV; CSV hanya untuk admin; admin membuat tautan reset; reset dengan token valid berhasil; token reset sekali pakai; sesi lama tidak berlaku setelah reset; JSON rusak → 400; API tidak dikenal → 404 JSON | 9/9 lulus |
| 10 | Pembatasan login | Reservasi kedaluwarsa melepas slot; login sukses tidak dibatasi; gagal login ke-11 → 429 | 3/3 lulus |
| | **Total** | | **71/71** |

## 3. Pengujian black-box end-to-end

Dijalankan otomatis di browser Chrome (Playwright) pada database baru, 15 Desember 2026. Seluruh langkah direkam
menjadi video demo.

| ID | Skenario | Langkah | Hasil yang diharapkan | Hasil |
|---|---|---|---|---|
| E1 | Jelajahi beranda | Buka halaman utama, gulir ke layanan, FAQ, lokasi, S&K | Konten tampil, peta lokasi termuat | Lulus |
| E2 | Cari kendaraan | Isi tanggal mulai/selesai, klik *Cek Ketersediaan* | Hanya unit yang tersedia tampil | Lulus |
| E3 | Registrasi | Isi nama, email, HP, password, centang kebijakan privasi | Akun pelanggan dibuat dan langsung login | Lulus |
| E4 | Checkout | Pilih unit, antar ke alamat, add-on, centang S&K | Rincian biaya + deposit tampil, reservasi dibuat | Lulus |
| E5 | Pembayaran simulasi | *Simulasi Bayar Berhasil* | Status lunas, invoice ber-QR tampil | Lulus |
| E6 | Unggah KYC | Isi NIK & no. SIM, unggah foto KTP & SIM (gambar contoh bertanda SIMULASI) | Status *menunggu verifikasi* | Lulus |
| E7 | Dashboard pengelola | Login admin, buka Portal Admin | Ringkasan armada, antrean KYC, peringatan tampil | Lulus |
| E8 | Verifikasi KYC | Tab KYC, setujui KTP lalu SIM | Pelanggan terverifikasi, reservasi *dikonfirmasi* | Lulus |
| E9 | Serah terima | *Check-Out*, isi odometer/BBM, centang deposit diterima | Status *sedang disewa*, deposit *diterima* | Lulus |
| E10 | Pengembalian | *Proses Kembali*, kondisi lecet, biaya Rp150.000, potong deposit | Reservasi *selesai*, deposit dikembalikan Rp350.000 | Lulus |
| E11 | Laporan | Tab *Laporan & CSV* | Pendapatan, utilisasi, ledger tampil | Lulus |

### Temuan dan perbaikan selama pengujian

| Temuan | Dampak | Perbaikan |
|---|---|---|
| Pilihan kondisi pengembalian (`lecet_ringan`, `rusak_sedang`, ...) tidak sesuai constraint database | Pengembalian berstatus lecet selalu gagal | Pilihan disesuaikan (`baik`, `perlu_perawatan`, `rusak`) + validasi di server |
| Pengembalian dengan jam yang sama (menit) dengan serah terima ditolak | Admin tidak bisa memproses pengembalian cepat | Toleransi 1 menit, waktu disamakan dengan waktu serah terima |
| Seeder gagal pada database kosong (`Cannot redefine property`) | Deploy baru gagal mengisi data awal | Properti dibuat `configurable` |
| Menu navigasi terlipat dua baris saat admin login | Tampilan berantakan | Item menu dirampingkan |

## 4. Pemeriksaan keamanan (checklist ketentuan)

| Ketentuan | Bukti |
|---|---|
| Password di-hash aman | scrypt + salt acak per password (`server/seed.js`) |
| Validasi input di backend | Uji no. 3, 7, 8 dan kode `INVALID_*` di `server/index.js` |
| Hak akses diperiksa di server | Uji no. 2 (403 untuk pelanggan di API admin), no. 5 (403 untuk data orang lain) |
| Query aman | Semua nilai dikirim sebagai parameter `pg` (`$1, $2, ...`); nama tabel/kolom hanya dari daftar internal yang dicocokkan dengan `information_schema` (`server/db.js`) |
| Rahasia tidak di repository | `.env` di `.gitignore`; hanya `.env.example` tanpa nilai |
| Upload divalidasi | Uji no. 7 (file bukan gambar ditolak, file privat bertanda tangan) |
| Tidak memakai data pribadi nyata | Data seed dan uji fiktif; dokumen contoh bertanda SIMULASI |
| Pembayaran simulasi | Mode bawaan `simulasi`; gateway hanya aktif bila kunci diisi |
| HTTPS | Caddy + Let's Encrypt, HSTS (lihat deployment.md) |
| Database tidak diekspos | `db` tanpa `ports`, jaringan `internal` |
