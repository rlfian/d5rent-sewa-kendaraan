# Proposal Proyek Tugas Besar UAS
## Pengembangan Aplikasi Website: DriveFive, Sistem Penyewaan Kendaraan

> **Status: DRAF.** Bagian bertanda ⟨…⟩ wajib dilengkapi/diperiksa kelompok sebelum dikumpulkan.

### Identitas Kelompok

| | |
|---|---|
| Mata kuliah | Pengembangan Aplikasi Website |
| Dosen | Muhammad Deden Firdaus, S.T., M.Kom. |
| Kelas | D |
| Nomor kelompok | 5 |
| Judul proyek | DriveFive: Sistem Penyewaan Kendaraan |
| Ketua | ⟨nama ketua⟩ (⟨NIM⟩) |
| Program studi | Teknik Informatika, UIN Sunan Gunung Djati Bandung |

| No | NIM | Nama |
|---|---|---|
| 1 | 1247050025 | Rifa Rusida Sabila |
| 2 | 1247050038 | Syahrul Adriansyah |
| 3 | 1247050098 | Tubagus Rofiudin |
| 4 | 1247050125 | Rifqi Bilal Afriza |
| 5 | 1247050145 | Rio Alfian |

---

## 1. Latar Belakang

Usaha rental mobil skala kecil–menengah masih banyak mengelola pemesanan lewat chat WhatsApp, catatan buku, atau
spreadsheet. Cara ini menimbulkan masalah yang berulang: satu mobil terpesan dua kali untuk jam yang sama
(*double booking*), pelanggan harus menunggu konfirmasi manual untuk tahu mobil mana yang kosong, dokumen KTP/SIM
dikirim lewat chat tanpa pengamanan, kondisi mobil saat serah terima dan pengembalian tidak tercatat sehingga sengketa
denda/kerusakan sulit diselesaikan, serta pemilik tidak punya laporan pendapatan dan utilisasi armada yang akurat.

DriveFive dirancang sebagai aplikasi web full-stack yang menangani seluruh siklus sewa, mulai dari pencarian
ketersediaan, reservasi, pembayaran (simulasi), verifikasi dokumen, serah terima, pengembalian dengan perhitungan
denda, hingga laporan keuangan, dengan aturan bisnis yang dijaga langsung di backend dan database.

## 2. Rumusan Masalah

1. Bagaimana mencegah *double booking* kendaraan, termasuk ketika dua pelanggan memesan pada waktu yang bersamaan?
2. Bagaimana memastikan kendaraan yang sedang dalam perawatan tidak dapat dipesan?
3. Bagaimana memvalidasi tanggal sewa dan tanggal pengembalian, serta menghitung denda keterlambatan secara konsisten?
4. Bagaimana memisahkan hak akses pelanggan dan pengelola, serta melindungi data pribadi (KTP/SIM)?
5. Bagaimana menyajikan aplikasi secara online yang aman (HTTPS) dan mudah dipasang ulang (Docker)?

## 3. Tujuan

1. Membangun aplikasi web penyewaan kendaraan dengan frontend, backend, dan database relasional.
2. Menerapkan dua peran pengguna (pelanggan dan pengelola) dengan pemeriksaan hak akses di server.
3. Menyediakan modul CRUD kendaraan, kategori, tarif, kupon, supir, dan jadwal perawatan.
4. Menerapkan aturan bisnis: tanpa double booking, kendaraan dalam perawatan tidak tersedia, tanggal kembali valid.
5. Mengemas aplikasi dengan Docker Compose dan men-deploy-nya ke VPS dengan domain/subdomain dan HTTPS.

## 4. Ruang Lingkup

**Termasuk:** registrasi/login/logout, dashboard pelanggan dan pengelola, pencarian ketersediaan dengan filter,
reservasi (lepas kunci / dengan supir, antar-jemput, add-on, kupon), **pembayaran simulasi**, unggah dan verifikasi
KTP/SIM, perpanjangan dan pembatalan, serah terima (odometer, BBM, kondisi, deposit), pengembalian (denda keterlambatan,
biaya kerusakan, potong deposit), ulasan, laporan keuangan & ekspor CSV, audit log, notifikasi.

**Tidak termasuk:** transaksi uang sungguhan, integrasi GPS/telematika kendaraan, aplikasi mobile native,
integrasi asuransi.

## 5. Pengguna dan Hak Akses

| Peran | Hak akses utama |
|---|---|
| **Pelanggan** | Mencari & memesan kendaraan, membayar (simulasi), mengunggah KTP/SIM, melihat invoice & riwayat, memperpanjang/membatalkan, memberi ulasan |
| **Pengelola** | CRUD master data (kategori, kendaraan, tarif, kupon, supir), jadwal perawatan, verifikasi KYC, serah terima & pengembalian, reservasi walk-in, laporan, pengaturan sistem, audit log |

Registrasi publik selalu membuat akun **pelanggan**; peran pengelola hanya dibuat oleh pengelola lain.

## 6. Fitur Wajib dan Rancangan Implementasi

| Fitur wajib (spesifikasi Kelompok 5) | Implementasi di DriveFive |
|---|---|
| CRUD kendaraan dan kategori | Panel *Armada & Perawatan*: tambah/ubah/hapus (soft delete), plat unik, foto |
| Tarif sewa | Tarif harian per kendaraan + aturan tarif musiman/durasi + kupon promo |
| Status armada | `tersedia`, `dalam_perawatan`, `nonaktif` + pengingat servis (odometer) & pajak STNK |
| Pencarian ketersediaan | Filter tanggal-jam, kategori, transmisi; hanya unit yang benar-benar kosong yang tampil |
| Reservasi | Minimal 24 jam, kunci slot 30 menit untuk pembayaran, batas 2 reservasi menunggu per pelanggan |
| Pembayaran simulasi | Simulasi berhasil/gagal/kedaluwarsa, idempoten (tidak bisa bayar ganda), invoice ber-QR |
| Pengembalian | Validasi waktu & odometer, denda per jam setelah toleransi 60 menit (maks. 125%/hari), biaya kerusakan, potong deposit |
| Laporan | Pendapatan bersih, utilisasi armada, peringkat armada, ledger transaksi, ekspor CSV |

| Aturan bisnis | Cara menjamin |
|---|---|
| Tidak boleh double booking | Constraint PostgreSQL `EXCLUDE USING gist` pada rentang waktu per kendaraan + jeda inspeksi 3 jam; diuji dengan dua pemesanan bersamaan |
| Kendaraan dalam perawatan tidak tersedia | Pencarian & reservasi menolak unit berstatus perawatan atau beririsan dengan jadwal perawatan |
| Tanggal pengembalian harus valid | Server menolak waktu kembali sebelum waktu serah terima dan odometer akhir di bawah odometer awal |

## 7. Arsitektur dan Teknologi

| Lapisan | Teknologi |
|---|---|
| Frontend | React 19 + Vite, HTML5, CSS3 (desain responsif), ikon Lucide |
| Backend | Node.js 22 + Express (REST API JSON) |
| Database | PostgreSQL 16, 17 tabel relasional (schema `d5rent`) |
| Keamanan | Password scrypt + salt, cookie sesi HttpOnly/SameSite, rate limit login, file KTP/SIM privat bertanda tangan |
| Kontainer | Docker (Dockerfile 2 tahap) + Docker Compose (`db`, `app`, `caddy`) |
| Server | VPS Linux, reverse proxy Caddy, HTTPS Let's Encrypt, subdomain dari dosen |
| Kolaborasi | Git + GitHub: https://github.com/rlfian/d5rent-sewa-kendaraan |

```
Browser ──HTTPS──▶ Caddy (reverse proxy, TLS) ──▶ app (Express + React build) ──▶ PostgreSQL (jaringan internal)
```

## 8. Rancangan Sistem

### 8.1 Use Case Diagram

![Use case diagram](diagrams/use-case.png)

Rincian setiap use case: [`docs/use-case.md`](use-case.md).

### 8.2 Entity Relationship Diagram

![ERD](diagrams/erd.png)

Tabel: `users`, `kategori_kendaraan`, `kendaraan`, `aturan_tarif`, `kupon_promo`, `jadwal_perawatan`, `supir`,
`reservasi`, `perpanjangan_sewa`, `pembayaran`, `checkout_kendaraan`, `pengembalian`, `ulasan`, `notifikasi`,
`audit_logs`, `file_privat`, `pengaturan_sistem`. Rincian: [`docs/erd.md`](erd.md).

### 8.3 Alur proses bisnis utama

1. Pelanggan mencari kendaraan berdasarkan tanggal → memilih unit → checkout (setuju S&K) → reservasi
   *menunggu pembayaran* (slot dikunci 30 menit).
2. Pelanggan membayar (simulasi) → jika KTP/SIM belum terverifikasi, status *menunggu verifikasi KYC*; jika sudah,
   *dikonfirmasi*.
3. Pengelola memverifikasi KTP & SIM → reservasi *dikonfirmasi*.
4. Hari H: pengelola melakukan serah terima (odometer, BBM, kondisi, deposit diterima) → *sedang disewa*.
5. Pengembalian: pengelola mencatat waktu, odometer, kondisi → sistem menghitung denda & biaya → deposit dipotong atau
   dikembalikan → *selesai*. Unit kembali tersedia setelah jeda inspeksi 3 jam.
6. Pelanggan memberi ulasan; pengelola memantau laporan.

## 9. Jadwal Pengerjaan (10 minggu)

| Minggu | Kegiatan | Keluaran |
|---|---|---|
| 1 | Analisis kebutuhan, pembagian tugas | Proposal, PRD |
| 2 | Perancangan | Use case, ERD, rancangan UI |
| 3–4 | Database & backend inti | Schema, autentikasi, CRUD master data |
| 5–6 | Reservasi, pembayaran simulasi, KYC | Alur pelanggan lengkap |
| 7 | Serah terima, pengembalian, laporan | Alur pengelola lengkap |
| 8 | Docker & Docker Compose | Dockerfile, compose.yaml, uji lokal |
| 9 | Deployment VPS, domain, HTTPS; pengujian | Aplikasi online, testing.md |
| 10 | Dokumentasi & presentasi | Laporan akhir, slide, video demo |

## 10. Usulan Pembagian Tugas

> ⟨Usulan awal: sesuaikan dengan kesepakatan kelompok. Setiap anggota wajib punya commit sendiri di GitHub.⟩

| Anggota | Tanggung jawab utama |
|---|---|
| Rio Alfian | Backend & database (API, aturan bisnis, schema), integrasi |
| Rifa Rusida Sabila | Frontend portal pelanggan & UI/UX responsif |
| Syahrul Adriansyah | Frontend panel pengelola & laporan |
| Tubagus Rofiudin | Docker, deployment VPS, domain & HTTPS (docs/deployment.md) |
| Rifqi Bilal Afriza | Pengujian & dokumentasi (docs/testing.md, laporan, slide, video demo) |

## 11. Luaran

1. Aplikasi web online di subdomain kelompok dengan HTTPS.
2. Repository GitHub berisi kode, `Dockerfile`, `compose.yaml`, dan dokumentasi.
3. Dokumen: proposal, laporan akhir BAB I–V, dokumen pengujian, slide presentasi.
4. Video demonstrasi (maksimal 10 menit) dan akun uji yang dikirim secara privat melalui LMS.
