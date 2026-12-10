# Product Requirements Document (PRD) & Blueprint Arsitektur Sistem
## Sistem Penyewaan Kendaraan — Kelompok D5

**Versi Dokumen:** 6.3 (Final Siap Eksekusi)  
**Status:** Siap Implementasi (Migrasi PostgreSQL DDL, Backend API, & Frontend UI)  
**Target Pengujian:** Aplikasi Web Terhubung Penuh ke Database & Dapat Diuji melalui Domain/Subdomain Online

---

## 1. Ringkasan Eksekutif & Tujuan Sistem
Platform web **Sistem Penyewaan Kendaraan (Kelompok D5)** mengelola siklus lengkap penyewaan kendaraan berbasis **durasi per 24 jam**—mencakup manajemen master kategori & armada, pencarian ketersediaan *real-time* & perbandingan unit, reservasi atomik anti *double-booking* (baik mandiri pelanggan maupun *walk-in* oleh pengelola), verifikasi identitas pelanggan (KYC foto KTP & SIM terkunci pasca-verifikasi & anti-duplikasi KTP), pencegahan tunggakan denda & *blacklist*, pembayaran simulasi multi-skenario, serah terima BAST + QR Code, hingga laporan profitabilitas (pendapatan kotor, refund, pendapatan bersih, biaya servis, laba operasional, & utilisasi realisasi).

### Jenis Pengguna & Hak Akses (RBAC)
1. **Pelanggan (Penyewa):**
   * Registrasi (terkunci otomatis sebagai `pelanggan` di server), login, ubah/reset password (invalidasi sesi via `token_version`), serta melengkapi profil KYC (No. KTP, No. SIM, unggah foto KTP & SIM).
   * Melihat kalender mini ketersediaan unit, membandingkan 2–3 kendaraan berdampingan, mencari ketersediaan berbasis `tanggal + jam` (`24 jam`), menerapkan kupon promo, dan membuat reservasi (*Lepas Kunci* atau opsional *Dengan Supir*).
   * Menjalankan pembayaran simulasi, memantau jatuh tempo/*overdue*, mengajukan **perpanjangan sewa (*extend rental*)**, membatalkan reservasi sesuai aturan, mencetak *invoice* & BAST ber-QR Code, serta memberi ulasan setelah sewa selesai.
2. **Pengelola (Admin/Operator):**
   * Mengelola CRUD kategori, armada (termasuk pengingat servis odometer & jatuh tempo pajak STNK), tarif harian, aturan diskon/tarif musiman, kupon promo, pengaturan konstanta sistem, dan akun operator/pengelola lain.
   * Mengelola status armada (`tersedia`, `dalam_perawatan`, `nonaktif`) dan jadwal perawatan (rutin vs non-rutin).
   * Memverifikasi KYC (`Approve`/`Reject` + deteksi KTP ganda), mengelola *blacklist* pelanggan, membuat reservasi manual (*walk-in*), memantau kalender *timeline* armada, menyalin briefing harian, memproses *Check-out* (BAST), *Reassign Unit/Supir*, *No-Show*, dan *Check-in* pengembalian beserta denda/kerusakan.
   * Mengakses pusat peringatan operasional, moderasi ulasan, *audit trail*, serta laporan keuangan & utilisasi dengan ekspor CSV/cetak.

---

## 2. Parameter Global, Zona Waktu, & Aturan Bisnis Baku

Seluruh aturan di bawah ini **wajib dieksekusi di Backend & Database**. Konstanta disimpan pada tabel `pengaturan_sistem` agar dapat diubah Pengelola tanpa menyentuh kode.

### 2.1. Parameter Awal (`pengaturan_sistem`) & Standar Zona Waktu
| Kunci Parameter | Nilai Default | Keterangan |
| :--- | :--- | :--- |
| `zona_waktu_operasional` | **`Asia/Jakarta` (WIB / UTC+7)** | Database wajib `TIMESTAMPTZ` (UTC); API wajib memakai **ISO-8601 ber-offset** (`+07:00`/`Z`); UI menampilkan zona waktu eksplisit. |
| `min_durasi_jam` | **24 Jam (1 Hari)** | `waktu_selesai` minimal 24 jam setelah `waktu_mulai`. |
| `toleransi_submit_menit` | **30 Menit** | Toleransi batas mundur `waktu_mulai` saat submit form checkout (`NOW() - 30 menit`). |
| `buffer_time_menit` | **180 Menit (3 Jam)** | Jeda cuci & inspeksi wajib setelah waktu kembali efektif. |
| `batas_bayar_menit` | **30 Menit** | Durasi penguncian sementara saat `menunggu_pembayaran` & perpanjangan. |
| `grace_period_menit` | **60 Menit (1 Jam)** | Toleransi keterlambatan pengembalian tanpa denda. |
| `persen_denda_per_jam` | **15%** | Persentase dari `tarif_harian_snapshot` per jam terlambat (pembulatan ke atas). |
| `persen_cap_denda_harian` | **125%** | Batas maksimal denda per blok 24 jam keterlambatan. |
| `interval_servis_km` | **10.000 Km** | Interval pengingat servis rutin berdasarkan odometer. |
| `peringatan_pajak_hari` | **30 Hari** | Ambang batas peringatan jatuh tempo pajak/STNK unit. |
| `max_pending_per_user` | **2 Reservasi** | Batas maksimal reservasi `menunggu_pembayaran` aktif per akun (anti *inventory hoarding*). |
| `batas_batal_mandiri_jam` | **24 Jam** | Minimal jarak sebelum `waktu_mulai` agar pelanggan boleh batal mandiri untuk status `dikonfirmasi`. |

### 2.2. Rumus Harga, Preseden Aturan Tarif, & Anti-Bentrok

1. **Rumus Durasi, Tarif Dasar, & Kontrak *Snapshot*:**
   * `total_menit = (waktu_selesai - waktu_mulai)` dalam menit; `durasi_hari = CEIL(total_menit / 1440)` (minimal `1`).
   * *Transparansi UI:* Jika durasi bukan kelipatan 24 jam (misal 26 jam $\rightarrow$ dihitung 2 hari), UI memberi pemberitahuan agar user bisa menyesuaikan jam kembali.
   * **Snapshot Kontrak Lengkap:** Saat reservasi dibuat, server mengunci `tarif_harian_snapshot`, `tarif_supir_snapshot`, `penyesuaian_tarif_snapshot`, `diskon_kupon_snapshot`, `waktu_selesai_awal` (`= waktu_selesai`), serta **3 snapshot aturan denda** (`grace_period_menit_snapshot`, `persen_denda_per_jam_snapshot`, `persen_cap_denda_snapshot`) agar perubahan pengaturan admin tidak berlaku surut pada sewa berjalan.
   * **Server-Side Trust:** Backend selalu menghitung ulang seluruh komponen biaya dari database dan mengabaikan nominal dari payload Frontend.

2. **Aturan Preseden, Peak Pro-Rata ($\ge 12$ Jam), `kupon_promo`, & Biaya Perpanjangan:**
   * **Urutan Prioritas Cakupan (`aturan_tarif`):** Aturan spesifik `kendaraan_id` mengalahkan `kategori_id`, dan `kategori_id` mengalahkan aturan global (`NULL`).
   * **Peak Multiplier (`peak_multiplier`):** Sewa dibagi menjadi blok 24 jam ke-$k$ (`[waktu_mulai + (k-1)*24 jam, waktu_mulai + k*24 jam)`). Sebuah blok ke-$k$ dikenakan tarif *peak* penuh untuk blok tersebut **jika dan hanya jika beririsan $\ge 12$ jam** dengan rentang `[aturan.waktu_mulai, aturan.waktu_selesai]` (menghasilkan nominal bulat tanpa pecahan). Jika lebih dari satu aturan *peak* aktif di level prioritas yang sama, ambil persentase tertinggi.
   * **Diskon Durasi (`diskon_durasi`):** Tidak bertumpuk; pilih **1 aturan** aktif dengan `min_hari` terbesar yang memenuhi `durasi_hari >= min_hari`.
   * **Kupon Promo (`kupon_promo`):** Diterapkan setelah penyesuaian tarif (`biaya_setelah_aturan - potongan_kupon`), hasil akhir minimal `0`. Kuota (`kuota_terpakai`) ditambah atomik saat checkout dan **dipulihkan (`-1`)** untuk seluruh pembatalan sebelum *Check-out* (`expired`, `batal_pelanggan`, `batal_pengelola`, `kyc_ditolak`); untuk `no_show`, kuota tetap terpakai.
   * **Biaya Perpanjangan Sewa (`perpanjangan_sewa`):** Dihitung **khusus untuk `tambahan_hari = CEIL((waktu_selesai_baru - waktu_selesai_lama) / 1440)`** menggunakan `tarif_harian_snapshot + tarif_supir_snapshot` ditambah `peak_multiplier` (aturan blok $\ge 12$ jam) pada rentang perpanjangan `[waktu_selesai_lama, waktu_selesai_baru)`, tanpa mengubah diskon durasi kontrak awal.

3. **Rumus Anti Double-Booking, Buffer 3 Jam, & Protokol Penguncian Transaksi Seragam:**
   * **Definisi `waktu_selesai_efektif` untuk Reservasi Eksisting:**
     * `status_reservasi == 'selesai'` $\rightarrow$ **`pengembalian.waktu_kembali_aktual`** (buffer 3 jam dihitung dari saat mobil benar-benar kembali).
     * `status_reservasi == 'sedang_disewa'` $\rightarrow$ **`GREATEST(reservasi.waktu_selesai, NOW())`** (memanjang otomatis jika *overdue*).
     * `status_reservasi IN ('menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi')` $\rightarrow$ **`reservasi.waktu_selesai`**.
   * **Kunci Perpanjangan Sementara (`perpanjangan_sewa`):** Jika reservasi memiliki pengajuan perpanjangan `menunggu_pembayaran` dengan `batas_bayar > NOW()`, akhir blokir sementara memakai `perpanjangan_sewa.waktu_selesai_baru`.
   * **Syarat Bebas Bentrok Kendaraan:** Unit tersedia untuk `[req_mulai, req_selesai]` jika:
     1. `kendaraan.status_armada = 'tersedia' AND kendaraan.deleted_at IS NULL`.
     2. Tidak ada `reservasi` aktif (`menunggu_verifikasi_kyc`, `dikonfirmasi`, `sedang_disewa`, `selesai` dalam masa buffer, atau `menunggu_pembayaran` dengan `batas_bayar > NOW()`) yang memenuhi:
        `existing.waktu_mulai < (req_selesai + buffer_time) AND (waktu_selesai_efektif + buffer_time) > req_mulai`.
     3. Tidak ada `jadwal_perawatan` (`terjadwal`, atau `berlangsung` dengan akhir efektif `GREATEST(waktu_selesai, NOW())`) yang beririsan dengan `[req_mulai, req_selesai + buffer_time]`.
   * **Protokol Penguncian Wajib di Seluruh Endpoint Mutasi Jadwal** (`POST /api/reservasi`, `POST /api/admin/reservasi`, `POST /api/reservasi/:id/perpanjangan`, `PATCH /api/admin/reservasi/:id/reassign`, dan `POST /api/admin/perawatan`):
     1. Kunci baris target `kendaraan` dengan `SELECT ... FOR UPDATE` (urutkan `ORDER BY id ASC` bila melibatkan 2 kendaraan seperti *Reassign* untuk mencegah *deadlock*; kunci juga baris `kupon_promo` bila memakai kupon).
     2. **Bersihkan Kedaluwarsa Lintas Entitas di DB:** Ubah semua `reservasi` `menunggu_pembayaran` dengan `batas_bayar <= NOW()` yang terkait **`kendaraan_id = :id` ATAU `pelanggan_id = :uid` ATAU `kupon_id = :kid`** menjadi `dibatalkan` (`jenis_pembatalan = 'expired'`), pulihkan `kuota_terpakai`, serta batalkan `perpanjangan_sewa` yang melewati `batas_bayar`.
     3. Untuk pembuatan reservasi baru: cek **pelanggan tidak berstatus `is_blacklisted`** (`403`), **tidak memiliki tagihan `pengembalian.status_pelunasan_tambahan == 'belum_lunas'`** (`422`), cek `max_pending_per_user`, kuota promo, bentrok dengan pesanan aktif lain milik pelanggan yang sama, lalu cek ulang overlap dengan `buffer_time` dinamis.
     4. Pengaman fisik **PostgreSQL `EXCLUDE USING gist`** pada `reservasi` untuk `[waktu_mulai, waktu_selesai)` dengan status aktif (`menunggu_pembayaran`, `menunggu_verifikasi_kyc`, `dikonfirmasi`, `sedang_disewa`).
   * **Validasi Supir (`dengan_supir = true`, *Tahap 3*):** Pencarian dan transaksi mengecek minimal 1 `supir` berstatus `tersedia` (`deleted_at IS NULL`) yang bebas overlap `[waktu_mulai, waktu_selesai_efektif + buffer_time]` lalu menugaskannya atomik (`SELECT ... FOR UPDATE SKIP LOCKED`); tolak `409 Conflict` jika semua supir penuh.

4. **Proteksi Hapus, Konflik Perawatan, & Siklus Servis:**
   * **Proteksi *Soft Delete*:** Kategori **tidak boleh dihapus** jika masih memiliki `kendaraan` aktif (`deleted_at IS NULL`); kendaraan **tidak boleh dihapus atau diubah ke `nonaktif`** jika masih memiliki `reservasi` atau `jadwal_perawatan` aktif.
   * **Validasi Pembuatan `jadwal_perawatan`:** Sistem **menolak** jadwal perawatan yang beririsan dengan reservasi **`sedang_disewa`** (harus Check-in dulu), pengajuan **`perpanjangan_sewa` pending** (`batas_bayar > NOW()`), atau **`jadwal_perawatan` aktif lain** di unit yang sama. Jika beririsan dengan `dikonfirmasi` / `menunggu_verifikasi_kyc` / `menunggu_pembayaran` mendatang, sistem menampilkan daftar konflik dan mewajibkan Pengelola melakukan **Reassign Unit** atau **Batal + Refund 100%**.
   * **Sinkronisasi Otomatis & Siklus Servis:** Saat `jadwal_perawatan` berstatus `berlangsung`, `kendaraan.status_armada` diset ke `dalam_perawatan`; saat `selesai`, kembali ke `tersedia` (jika tidak ada perawatan lain `berlangsung`), validasi `odometer_saat_servis >= kendaraan.odometer_terakhir`, perbarui `odometer_terakhir = GREATEST(odometer_terakhir, odometer_saat_servis)`, dan **hanya jika `reset_siklus_servis == true`** (servis berkala, bukan tambal ban/perbaikan bodi) perbarui `batas_servis_berikutnya_km = odometer_saat_servis + interval_servis_km`.

5. **Validasi Pencarian, *Check-out*, Pengembalian, & Rumus Denda:**
   * **Validasi Pencarian (`GET /api/kendaraan/tersedia`):** Validasi `mulai` & `selesai` ISO-8601 dan `selesai >= mulai + 24 jam`; kembalikan `400 Bad Request` bila tidak valid.
   * **Validasi *Check-out*:** Wajib `waktu_mulai >= NOW() - toleransi_submit_menit` saat pembuatan reservasi. Aksi Check-out ditolak jika `NOW() >= reservasi.waktu_selesai` (arahkan ke *No-Show*) atau jika `odometer_awal < kendaraan.odometer_terakhir`; setelah Check-out, `kendaraan.odometer_terakhir` diperbarui ke `odometer_awal`. Keterlambatan pengambilan (`waktu_ambil_aktual > waktu_mulai`) **tidak menggeser `waktu_selesai`** kontrak.
   * **Validasi Pengembalian:** `waktu_kembali_aktual >= checkout_kendaraan.waktu_ambil_aktual`, `odometer_akhir >= checkout_kendaraan.odometer_awal`, `level_bbm` mengikuti enum baku (`'penuh' | '3/4' | '1/2' | '1/4' | 'hampir_habis'`), dan **`catatan_kerusakan` wajib diisi (min 5 karakter) jika `biaya_kerusakan > 0` atau `kondisi_akhir != 'baik'`**. `waktu_kembali_aktual` default `NOW()` namun dapat diedit Pengelola untuk pencatatan maupun pengujian skenario telat.
   * **Rumus Denda Keterlambatan (Memakai Snapshot Kontrak):**
     * `telat_menit = MAX(0, FLOOR(EXTRACT(EPOCH FROM (waktu_kembali_aktual - waktu_selesai)) / 60))`
     * Jika `telat_menit <= grace_period_menit_snapshot`: `denda_keterlambatan = 0`.
     * Jika `telat_menit > grace_period_menit_snapshot`:
       * `blok_hari = FLOOR(telat_menit / 1440)`
       * `sisa_jam = CEIL((telat_menit % 1440) / 60.0)`
       * `cap_harian = (persen_cap_denda_snapshot / 100.0) × tarif_harian_snapshot`
       * `denda_per_jam = (persen_denda_per_jam_snapshot / 100.0) × tarif_harian_snapshot`
       * `denda_keterlambatan = ROUND((blok_hari × cap_harian) + LEAST(sisa_jam × denda_per_jam, cap_harian))`
     * *Contoh Teruji (`tarif = Rp 400.000`, `15%/jam`, `cap 125%`):* Telat 45 menit = `Rp 0`; Telat 2 jam 15 menit (3 jam) = `Rp 180.000`; Telat 10 jam = `Rp 500.000`; Telat 26 jam = `Rp 620.000`.

---

## 3. State Machine, Keamanan KYC, & Idempotency Transaksi

### 3.1. Penguncian KYC Independen (KTP vs SIM), Anti-Duplikasi KTP, & Kebijakan Blacklist
* **Upload KYC & Pembersihan Storage:** Pelanggan melengkapi `no_ktp` dan `foto_ktp` (wajib untuk semua layanan), sedangkan **`no_sim` dan `foto_sim` wajib untuk sewa *Lepas Kunci* (`dengan_supir = false`) dan opsional untuk sewa *Dengan Supir*** (JPG/PNG/WEBP, maks 2 MB) ke bucket privat. Penggantian file wajib menghapus objek lama di storage setelah path baru tersimpan.
* **Verifikasi Independen & Penguncian Identitas (Anti-Bypass):**
  * Status KTP (`status_ktp`) dan status SIM (`status_sim`) dikelola **terpisah** (`'belum_lengkap' | 'menunggu_verifikasi' | 'terverifikasi' | 'ditolak'`).
  * Field KTP dan SIM masing-masing **terkunci (*read-only*)** saat berstatus `'terverifikasi'`. Mengunggah atau memperbarui SIM (misal pindah dari *Dengan Supir* ke *Lepas Kunci*) **hanya mereset `status_sim`** tanpa mencabut `status_ktp = 'terverifikasi'` yang sudah sah.
  * *Partial Unique Index* **`UNIQUE (no_ktp) WHERE status_ktp = 'terverifikasi' AND no_ktp IS NOT NULL AND deleted_at IS NULL`** mencegah satu KTP terverifikasi dipakai pada banyak akun. Panel review KYC Pengelola menampilkan peringatan bila `no_ktp` yang diajukan pernah tercatat pada akun berstatus `ditolak` atau `is_blacklisted = true`.
* **Kebijakan *Blacklist* & Tunggakan Denda:** Akun berstatus `is_blacklisted = true` atau yang masih memiliki tunggakan `pengembalian.status_pelunasan_tambahan = 'belum_lunas'` **tetap dapat login** untuk melihat riwayat dan melunasi tagihan denda, namun **diblokir** dari membuat reservasi baru atau memperpanjang sewa.
* **Alur Pasca-Pembayaran Lunas (`sewa_awal`):**
  * Untuk *Lepas Kunci*: langsung **`dikonfirmasi`** bila `status_ktp == 'terverifikasi' AND status_sim == 'terverifikasi'`. Untuk *Dengan Supir*: langsung **`dikonfirmasi`** bila `status_ktp == 'terverifikasi'`. Jika syarat dokumen layanan belum terpenuhi $\rightarrow$ masuk **`menunggu_verifikasi_kyc`**.
    * *Approve Dokumen:* Pengelola menyetujui KTP dan/atau SIM secara terpisah; reservasi `menunggu_verifikasi_kyc` yang syarat dokumennya terpenuhi otomatis menjadi **`dikonfirmasi`**.
    * *Reject Dokumen (alasan wajib):* Jika KTP ditolak (pada semua layanan) atau SIM ditolak (pada layanan *Lepas Kunci*), reservasi terkait yang berstatus `menunggu_verifikasi_kyc` dibatalkan (`jenis_pembatalan = 'kyc_ditolak'`), kuota promo dipulihkan, dan sistem membuat baris `pembayaran` bertipe **`refund_pembatalan`** sebesar 100%. (Penolakan SIM tidak membatalkan reservasi *Dengan Supir* selama `status_ktp == 'terverifikasi'`).

### 3.2. Siklus Baris Pembayaran, Idempotency, & Pelunasan Denda
* **Siklus Percobaan Pembayaran (`pembayaran`):** `POST /api/reservasi` tidak menyisipkan baris `pembayaran` kosong. Setiap eksekusi `POST /api/pembayaran/simulasi` maupun `refund_penyesuaian` menyisipkan 1 baris percobaan transaksi (`status_pembayaran = 'lunas'` atau `'gagal'`) dengan `kode_referensi` unik (`REF-<kode_booking>-<attempt/uuid>`) serta `idempotency_key` opsional, mengunci baris `reservasi` dengan `SELECT ... FOR UPDATE`, dan dilindungi *Partial Unique Index* anti *double-payment* maupun anti *double-refund*.
* **Perpanjangan vs Check-in:** Pembayaran `perpanjangan_sewa` wajib memastikan `reservasi.status_reservasi == 'sedang_disewa'`, `perpanjangan.status_perpanjangan == 'menunggu_pembayaran'`, dan `perpanjangan.batas_bayar > NOW()`. Saat `Check-in Pengembalian` dijalankan, seluruh `perpanjangan_sewa` yang masih `menunggu_pembayaran` otomatis dibatalkan.
* **Konsistensi Denda Pengembalian:**
  * Jika `total_tagihan_tambahan > 0` dan Pengelola memilih **`Tunai di Tempat`**, endpoint Check-in **wajib sekaligus mencatat baris `pembayaran` (`jenis_tagihan = 'denda_pengembalian'`, `metode_simulasi = 'tunai_simulasi'`, `status_pembayaran = 'lunas'`)** dalam transaksi yang sama.
  * Jika memilih **`Tagih via Portal`**, tagihan bersifat *immutable*, `status_pelunasan_tambahan = 'belum_lunas'`, dan dilunasi pelanggan lewat `/pembayaran/:kode_booking` (mengirim notifikasi ke Pengelola saat lunas).
* **Kebijakan Pembatalan & Refund:**
  * `menunggu_pembayaran`: Batal mandiri / kedaluwarsa $\rightarrow$ tidak ada refund.
  * `dikonfirmasi`: Batal mandiri pelanggan hanya boleh $\ge 24$ jam sebelum `waktu_mulai` (refund 100%). Jika $< 24$ jam atau **No-Show**, ditangani Pengelola (refund `0%` atau parsial). Pembatalan karena kendala armada wajib refund 100%.
  * **Aturan Baris Refund:** Baris `pembayaran` bertipe `refund_pembatalan` atau `refund_penyesuaian` hanya dicatat jika `nominal_refund > 0` (jika `0%`, cukup simpan `jenis_pembatalan` & `alasan_batal` pada `reservasi`).

### 3.3. Diagram Transisi Status Reservasi
```mermaid
stateDiagram-v2
    [*] --> menunggu_pembayaran: Buat Reservasi (Lock 30 Menit)
    menunggu_pembayaran --> menunggu_verifikasi_kyc: Bayar Lunas (KYC Belum Verified)
    menunggu_pembayaran --> dikonfirmasi: Bayar Lunas (KYC Verified)
    menunggu_pembayaran --> dibatalkan: Expired (>30m) / Batal Mandiri
    menunggu_verifikasi_kyc --> dikonfirmasi: KYC Disetujui Pengelola
    menunggu_verifikasi_kyc --> dibatalkan: KYC Ditolak (Refund 100%)
    dikonfirmasi --> sedang_disewa: Check-out (BAST + QR Code)
    dikonfirmasi --> dibatalkan: Batal / No-Show (Refund jika > 0)
    sedang_disewa --> sedang_disewa: Perpanjangan Sewa Lunas (Update waktu_selesai)
    sedang_disewa --> selesai: Check-in Pengembalian (+ Denda)
```
*Catatan:* **Overdue** adalah status turunan (*computed badge*) ketika `status_reservasi == 'sedang_disewa' AND NOW() > waktu_selesai`.

---

## 4. Spesifikasi Fitur Lengkap & Teroptimasi

### 4.1. Portal Pelanggan
1. **Autentikasi, Reset Password, & Profil KYC:** Daftar/login aman, ubah/reset password (menaikkan `token_version`), normalisasi `no_hp` ke `628xx`, serta kelola KYC dengan penguncian pasca-verifikasi. Pada `/login`, jika akun *walk-in* belum diklaim (`password_hash IS NULL`), kembalikan respons terstruktur agar user diarahkan ke **Atur/Reset Password** (mencegah error `bcrypt`); pada `/register`, beri petunjuk klaim akun bila email sudah tercatat dari loket.
2. **Katalog, Pencarian 24 Jam, Kalender Mini, Rating Akurat, & Perbandingan Unit:**
   * Filter `waktu_mulai` s/d `waktu_selesai`, kategori, transmisi, kapasitas, harga, dan rating ulasan (agregasi `AVG(rating)` **wajib memfilter `WHERE is_visible = true`**; tampilkan *"Belum ada ulasan"* bila jumlah 0).
   * **Perbandingan 2–3 Unit (*Compare Vehicles*):** Bandingkan hingga 3 kendaraan berdampingan.
   * Halaman `/kendaraan/:id` menampilkan **kalender mini ketersediaan 30 hari ke depan** dan kalkulator harga instan.
3. **Checkout Transparan, Kupon Promo, & Opsi Supir:**
   * Rincian biaya item demi item (*Tarif Dasar ± Peak Pro-Rata (blok $\ge 12$ jam) - Diskon Durasi - Kupon + Supir*), informasi tarif denda per jam & toleransi keterlambatan, pengecekan tunggakan denda/*blacklist*, serta tombol cepat *"Perbarui ke waktu sekarang"* bila lewat toleransi.
4. **Pembayaran Simulasi Multi-Tagihan, Invoice Ber-QR, & Direct WA:**
   * Mendukung `sewa_awal`, `perpanjangan_sewa`, dan `denda_pengembalian` dengan countdown *live*, **Simulasi Bayar Berhasil**, **Simulasi Bayar Gagal + Coba Ulang**, dan **Batalkan / Simulasi Kedaluwarsa**.
   * **Invoice Digital Detail (Cetak/PDF)** yang memisahkan `sewa_awal`, daftar `perpanjangan_sewa` lunas, `denda_pengembalian`, serta `refund`, dilengkapi **QR Code `kode_booking`** (mengarah ke `/admin/reservasi?search=<kode_booking>`) dan tombol **Direct WhatsApp (`https://wa.me/62...`)**.
5. **Riwayat, *Extend Rental*, *Live Overdue Warning*, & Ulasan:**
   * Countdown jatuh tempo & estimasi denda berjalan bila `Overdue`.
   * **Ajukan Perpanjangan (`perpanjangan_sewa`):** Untuk `sedang_disewa` saat `NOW() <= waktu_selesai`, belum ada pending lain, dan akun tidak terblokir blacklist/tunggakan lain. Cek bentrok kendaraan & `supir_id` (serta pastikan `supir.status_supir == 'tersedia'`) dengan `SELECT ... FOR UPDATE`.
   * **Beri Ulasan & Rating (1–5):** Terbuka setelah `selesai` (1 ulasan per reservasi).

### 4.2. Panel Pengelola
1. **Dashboard, Briefing Harian, & Pusat Peringatan (*On-Demand Alerts*):**
   * KPI harian (Disewa, Tersedia, Perawatan, Jatuh Tempo Hari Ini, **Overdue**, serta **Total Piutang Denda Belum Lunas**), antrean KYC, pengingat servis ($\le 500$ km sebelum `batas_servis_berikutnya_km`), **pengingat Pajak/STNK H-30 (`tanggal_jatuh_tempo_pajak`)**, **perawatan jatuh tempo belum dimulai/diselesaikan**, dan tombol **1-Klik Salin Briefing Harian**.
   * **Evaluasi Notifikasi *On-Demand* + Deduplikasi:** Peringatan H-0, *Overdue*, pajak/servis, perawatan terlambat, dan pelunasan denda portal dievaluasi/dipicu dengan `dedup_key` unik.
2. **Kalender / Timeline Jadwal Armada (*Availability Matrix*):** Gantt horizontal (unit vs hari/jam) untuk `Dikonfirmasi`, `Sedang Disewa`, `Overdue`, `Menunggu Pembayaran`, `Buffer 3 Jam`, dan `Perawatan`.
3. **CRUD Master Data, Promo, Pengaturan, & Operator:**
   * Kategori, Kendaraan (galeri, warna, pajak STNK, penghapusan file lama otomatis), Aturan Tarif (aturan blok $\ge 12$ jam), Kupon Promo, `/admin/pengaturan`, dan `/admin/operator` (guard melarang penonaktifan operator aktif terakhir; deaktivasi menaikkan `token_version`).
   * Seluruh daftar tabel & endpoint list mendukung **Pagination, Search, dan Sorting**.
4. **Manajemen Perawatan & Log Odometer:** Validasi konflik (`sedang_disewa`, `perpanjangan` pending, `jadwal_perawatan` lain, serta `dikonfirmasi` mendatang), sinkronisasi `status_armada`, pencatatan `biaya_servis`, dan pembaruan `batas_servis_berikutnya_km` khusus saat `reset_siklus_servis = true`.
5. **Manajemen Pelanggan, KYC, Reservasi Walk-In, *Reassign*, & *No-Show*:**
   * Verifikasi KYC (KTP & SIM independen dengan deteksi KTP duplikat/blacklist) + fitur **Blacklist/Suspend Pelanggan** (`alasan_blacklist` wajib).
   * **Buat Reservasi Manual (*Walk-In*):** Pengelola dapat membuat reservasi untuk pelanggan terdaftar/baru langsung dari panel admin; mendukung **Walk-In Direct Confirm** (verifikasi KTP/SIM fisik di lokasi dengan catatan di `catatan_kyc` atau unggah foto + lunas tunai sekaligus menuju `dikonfirmasi`). Akun *walk-in* baru dibuat dengan `password_hash = NULL` sehingga pelanggan dapat mengklaim akunnya nanti via alur atur/reset password.
   * **Reassign Unit (Pra-Ambil):** Mengunci kedua unit (`ORDER BY id ASC`), membersihkan kedaluwarsa unit tujuan, mempertahankan `kendaraan_awal_id` pertama (`COALESCE`), serta **menampilkan peringatan ketidakcocokan transmisi/kapasitas** (misal `matic` $\rightarrow$ `manual` atau kapasitas berkurang). Pada *free upgrade*, `tarif_harian_snapshot` kontrak tidak diubah; pada *forced downgrade* akibat kerusakan unit, Pengelola dapat mencatat **Simulasi Refund Selisih Tarif (`refund_penyesuaian`)** dan sistem memperbarui `tarif_harian_snapshot = LEAST(tarif_lama, tarif_unit_baru)`.
   * **Reassign Supir & Validasi Konflik Supir** *(Tahap 3)* + **Tandai No-Show**.
6. **Serah Terima Check-out (BAST + QR) & Check-in Pengembalian:**
   * **Check-out:** Validasi `odometer_awal >= kendaraan.odometer_terakhir`, catat `waktu_ambil_aktual`, `odometer_awal`, `level_bbm_awal` (enum baku), kondisi awal, foto opsional, sinkronkan `kendaraan.odometer_terakhir = odometer_awal`, dan terbitkan **BAST Digital ber-QR Code** siap cetak.
   * **Check-in Pengembalian:** Membatalkan `perpanjangan_sewa` pending bila ada, membandingkan data Check-out, validasi waktu/odometer, wajib `catatan_kerusakan` bila ada kerusakan/biaya, kalkulasi denda snapshot otomatis, pelunasan **`Tunai di Tempat`** (langsung insert `pembayaran` lunas) atau **`Tagih via Portal`**, update odometer unit, serta opsi cepat alih ke `dalam_perawatan` (disertai **peringatan konflik reservasi mendatang** + opsi buat langsung record `jadwal_perawatan`).
7. **Laporan Keuangan, Utilisasi Akurat, Moderasi Ulasan, & Audit Log:**
   * **Arus Kas & Profitabilitas:** Menampilkan **Pendapatan Sewa Awal**, **Pendapatan Perpanjangan**, **Pendapatan Denda & Kerusakan**, **Total Refund Simulasi** (`refund_pembatalan` + `refund_penyesuaian`), **Pendapatan Bersih (Net Revenue)**, **Total Biaya Perawatan** (`SUM(jadwal_perawatan.biaya_servis)` status `'selesai'` dengan `waktu_selesai` dalam rentang periode), **Laba Operasional (`Net Revenue - Biaya Perawatan`)**, serta kartu terpisah **Total Piutang Denda Belum Lunas** (`SUM(total_tagihan_tambahan)` status `belum_lunas`)—mendukung nilai negatif, filter periode (**`waktu_bayar` = Basis Arus Kas aktual saat uang masuk/keluar** atau **`waktu_mulai` = Basis Periode Jadwal Sewa**), filter kategori, ekspor **CSV**, dan **Cetak Laporan**.
   * **Utilisasi Realisasi Lintas Periode (`periode_akhir_efektif = LEAST(periode_selesai, NOW())`):**
     * Pembilang: `SUM(GREATEST(0, EXTRACT(EPOCH FROM (LEAST(waktu_selesai_efektif, periode_akhir_efektif) - GREATEST(waktu_mulai, periode_mulai)))))` dengan `WHERE waktu_mulai < periode_akhir_efektif AND waktu_selesai_efektif > periode_mulai`.
     * Penyebut: `SUM(GREATEST(0, EXTRACT(EPOCH FROM (LEAST(COALESCE(deleted_at, periode_akhir_efektif), periode_akhir_efektif) - GREATEST(created_at, periode_mulai)))))` untuk unit aktif (`status_armada != 'nonaktif'`).
   * **Moderasi Ulasan (`is_visible`) & Audit Logs (`audit_logs`)**.

---

## 5. Rancangan Basis Data Lengkap (16 Tabel PostgreSQL-Ready)

```mermaid
erDiagram
    users ||--o{ reservasi : "membuat"
    kategori_kendaraan ||--o{ kendaraan : "mengelompokkan"
    kendaraan ||--o{ reservasi : "dipesan_pada"
    kendaraan ||--o{ jadwal_perawatan : "memiliki"
    supir ||--o{ reservasi : "ditugaskan_opsional"
    kupon_promo ||--o{ reservasi : "diterapkan_pada"
    reservasi ||--o{ perpanjangan_sewa : "memperpanjang"
    reservasi ||--o{ pembayaran : "memiliki"
    perpanjangan_sewa ||--o{ pembayaran : "dibayar_via"
    reservasi ||--o| checkout_kendaraan : "serah_terima_awal"
    reservasi ||--o| pengembalian : "serah_terima_akhir"
    reservasi ||--o| ulasan : "diulas_via"
    users ||--o{ notifikasi : "menerima"
    users ||--o{ audit_logs : "melakukan"
```

### Spesifikasi Tabel & Constraint Kritis

1. **`pengaturan_sistem`**
   * `kunci` (PK, VARCHAR), `nilai` (TEXT), `deskripsi` (TEXT), `updated_by` (FK $\rightarrow$ `users.id`, nullable), `updated_at` (TIMESTAMPTZ).
2. **`users`**
   * `id` (PK), `nama`, `email`, `password_hash` (nullable untuk akun *walk-in* sebelum diklaim), `no_hp` (ternormalisasi `628xx`), `role` (`'pelanggan' | 'pengelola'`), `is_active` (BOOLEAN, DEFAULT true), `token_version` (INT, NOT NULL DEFAULT 1), `is_blacklisted` (BOOLEAN, NOT NULL DEFAULT false), `alasan_blacklist` (TEXT, nullable), `diblacklist_oleh` (FK $\rightarrow$ `users.id`, nullable), `diblacklist_pada` (TIMESTAMPTZ, nullable), `no_ktp` (nullable), `no_sim` (nullable), `foto_ktp_path` (nullable), `foto_sim_path` (nullable), `status_ktp` (`'belum_lengkap' | 'menunggu_verifikasi' | 'terverifikasi' | 'ditolak'`), `status_sim` (`'belum_lengkap' | 'menunggu_verifikasi' | 'terverifikasi' | 'ditolak'`), `catatan_kyc` (nullable), `diverifikasi_oleh` (FK $\rightarrow$ `users.id`, nullable), `diverifikasi_pada` (TIMESTAMPTZ, nullable), `reset_token_hash` (nullable), `reset_token_expires_at` (TIMESTAMPTZ, nullable), `deleted_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
   * *Partial Unique Indexes:*
     * `UNIQUE (email) WHERE deleted_at IS NULL`
     * `UNIQUE (no_ktp) WHERE status_ktp = 'terverifikasi' AND no_ktp IS NOT NULL AND deleted_at IS NULL`
3. **`kategori_kendaraan`**
   * `id` (PK), `nama_kategori`, `deskripsi`, `ikon` (nullable), `deleted_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
   * *Partial Unique Index:* `UNIQUE (nama_kategori) WHERE deleted_at IS NULL`.
4. **`kendaraan`**
   * `id` (PK), `kategori_id` (FK $\rightarrow$ `kategori_kendaraan.id`), `plat_nomor`, `merk`, `model`, `warna` (VARCHAR, nullable), `tahun` (INT), `transmisi` (`'manual' | 'matic'`), `bahan_bakar`, `kapasitas_penumpang` (INT), `tarif_harian` (NUMERIC(12,2), CHECK `>= 0`), `odometer_terakhir` (INT, DEFAULT 0), `batas_servis_berikutnya_km` (INT, DEFAULT 10000), `tanggal_jatuh_tempo_pajak` (DATE, nullable), `status_armada` (`'tersedia' | 'dalam_perawatan' | 'nonaktif'`), `foto_utama_url` (TEXT), `galeri_foto_json` (JSONB, nullable), `deleted_at` (TIMESTAMPTZ, nullable), `created_at`, `updated_at`.
   * *Partial Unique Index:* `UNIQUE (plat_nomor) WHERE deleted_at IS NULL`.
5. **`aturan_tarif`**
   * `id` (PK), `kendaraan_id` (FK nullable), `kategori_id` (FK nullable), `nama_aturan`, `tipe_aturan` (`'peak_multiplier' | 'diskon_durasi'`), `waktu_mulai` (TIMESTAMPTZ, nullable), `waktu_selesai` (TIMESTAMPTZ, nullable), `min_hari` (INT, nullable), `persentase_penyesuaian` (NUMERIC(5,2)), `aktif` (BOOLEAN, DEFAULT true), `created_at`.
   * *Constraint Cakupan Tunggal:* `CHECK (NOT (kendaraan_id IS NOT NULL AND kategori_id IS NOT NULL))`.
6. **`kupon_promo`**
   * `id` (PK), `kode_promo`, `nama_promo`, `tipe_diskon` (`'persen' | 'nominal'`), `nilai_diskon` (NUMERIC(12,2), CHECK `> 0`), `maks_potongan` (NUMERIC(12,2), nullable), `min_durasi_hari` (INT, DEFAULT 1), `kuota_maks` (INT, nullable), `kuota_terpakai` (INT, DEFAULT 0), `batas_per_user` (INT, DEFAULT 1), `berlaku_mulai` (TIMESTAMPTZ), `berlaku_selesai` (TIMESTAMPTZ), `aktif` (BOOLEAN), `deleted_at` (TIMESTAMPTZ, nullable), `created_at`.
   * *Constraints & Index:* `CHECK (berlaku_selesai > berlaku_mulai)`, `CHECK (tipe_diskon != 'persen' OR nilai_diskon <= 100)`, `UNIQUE (kode_promo) WHERE deleted_at IS NULL`.
7. **`jadwal_perawatan`**
   * `id` (PK), `kendaraan_id` (FK $\rightarrow$ `kendaraan.id`), `waktu_mulai` (TIMESTAMPTZ), `waktu_selesai` (TIMESTAMPTZ, CHECK `> waktu_mulai`), `jenis_perawatan`, `reset_siklus_servis` (BOOLEAN, NOT NULL DEFAULT false), `odometer_saat_servis` (INT, nullable), `biaya_servis` (NUMERIC(12,2), DEFAULT 0, CHECK `>= 0`), `catatan`, `status` (`'terjadwal' | 'berlangsung' | 'selesai' | 'dibatalkan'`), `dibuat_oleh` (FK $\rightarrow$ `users.id`), `created_at`, `updated_at`.
8. **`supir`** *(Modul Opsional Tahap 3)*
   * `id` (PK), `nama`, `no_hp`, `no_sim`, `tarif_harian` (NUMERIC(12,2), CHECK `>= 0`), `status_supir` (`'tersedia' | 'cuti' | 'nonaktif'`), `deleted_at` (TIMESTAMPTZ, nullable), `created_at`.
9. **`reservasi`**
   * `id` (PK), `kode_booking` (UNIQUE), `pelanggan_id` (FK $\rightarrow$ `users.id`), `kendaraan_id` (FK $\rightarrow$ `kendaraan.id`), `kendaraan_awal_id` (FK $\rightarrow$ `kendaraan.id`, nullable), `alasan_reassign` (TEXT, nullable), `supir_id` (FK $\rightarrow$ `supir.id`, nullable), `dengan_supir` (BOOLEAN, DEFAULT false), `kupon_id` (FK $\rightarrow$ `kupon_promo.id`, nullable), `dibuat_oleh_admin_id` (FK $\rightarrow$ `users.id`, nullable), `waktu_mulai` (TIMESTAMPTZ), `waktu_selesai_awal` (TIMESTAMPTZ), `waktu_selesai` (TIMESTAMPTZ), `durasi_hari` (INT, CHECK `>= 1`), `tarif_harian_snapshot` (NUMERIC(12,2)), `tarif_supir_snapshot` (NUMERIC(12,2), DEFAULT 0), `penyesuaian_tarif_snapshot` (NUMERIC(12,2), DEFAULT 0), `diskon_kupon_snapshot` (NUMERIC(12,2), DEFAULT 0), `grace_period_menit_snapshot` (INT), `persen_denda_per_jam_snapshot` (NUMERIC(5,2)), `persen_cap_denda_snapshot` (NUMERIC(5,2)), `total_biaya_sewa` (NUMERIC(12,2), CHECK `>= 0`), `status_reservasi` (`'menunggu_pembayaran' | 'menunggu_verifikasi_kyc' | 'dikonfirmasi' | 'sedang_disewa' | 'selesai' | 'dibatalkan'`), `jenis_pembatalan` (`'expired' | 'batal_pelanggan' | 'batal_pengelola' | 'kyc_ditolak' | 'no_show'`, nullable), `alasan_batal` (TEXT, nullable), `dibatalkan_oleh` (FK $\rightarrow$ `users.id`, nullable), `batas_bayar` (TIMESTAMPTZ), `catatan_pelanggan` (TEXT, nullable), `created_at`, `updated_at`.
   * *Check & Exclusion Constraint:*
     * `CHECK (waktu_selesai >= waktu_mulai + INTERVAL '24 hours')`
     * `EXCLUDE USING gist (kendaraan_id WITH =, tstzrange(waktu_mulai, waktu_selesai, '[)') WITH &&) WHERE (status_reservasi IN ('menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi', 'sedang_disewa'))`
10. **`perpanjangan_sewa`**
    * `id` (PK), `reservasi_id` (FK $\rightarrow$ `reservasi.id`), `waktu_selesai_lama` (TIMESTAMPTZ), `waktu_selesai_baru` (TIMESTAMPTZ, CHECK `> waktu_selesai_lama`), `tambahan_hari` (INT, CHECK `>= 1`), `biaya_tambahan` (NUMERIC(12,2), CHECK `>= 0`), `status_perpanjangan` (`'menunggu_pembayaran' | 'disetujui_lunas' | 'dibatalkan'`), `batas_bayar` (TIMESTAMPTZ), `created_at`.
    * *Partial Unique Index:* `UNIQUE (reservasi_id) WHERE status_perpanjangan = 'menunggu_pembayaran'`.
11. **`pembayaran`**
    * `id` (PK), `reservasi_id` (FK $\rightarrow$ `reservasi.id`), `perpanjangan_id` (FK $\rightarrow$ `perpanjangan_sewa.id`, nullable), `jenis_tagihan` (`'sewa_awal' | 'perpanjangan_sewa' | 'denda_pengembalian' | 'refund_pembatalan' | 'refund_penyesuaian'`), `metode_simulasi` (`'qris' | 'virtual_account' | 'transfer_bank' | 'tunai_simulasi' | 'simulasi_refund'`), `jumlah` (NUMERIC(12,2), CHECK `>= 0`), `status_pembayaran` (`'pending' | 'lunas' | 'gagal'`), `kode_referensi` (UNIQUE per percobaan), `idempotency_key` (VARCHAR, nullable), `waktu_bayar` (TIMESTAMPTZ, nullable), `catatan` (TEXT, nullable), `created_at`.
    * *Partial Unique Indexes (Idempotency Anti Double-Payment & Anti Double-Refund):*
      * `UNIQUE (idempotency_key) WHERE idempotency_key IS NOT NULL`
      * `UNIQUE (reservasi_id) WHERE jenis_tagihan = 'sewa_awal' AND status_pembayaran = 'lunas'`
      * `UNIQUE (reservasi_id) WHERE jenis_tagihan = 'denda_pengembalian' AND status_pembayaran = 'lunas'`
      * `UNIQUE (reservasi_id) WHERE jenis_tagihan = 'refund_pembatalan' AND status_pembayaran = 'lunas'`
      * `UNIQUE (perpanjangan_id) WHERE perpanjangan_id IS NOT NULL AND status_pembayaran = 'lunas'`
12. **`checkout_kendaraan`**
    * `id` (PK), `reservasi_id` (UNIQUE FK $\rightarrow$ `reservasi.id`), `waktu_ambil_aktual` (TIMESTAMPTZ), `odometer_awal` (INT, CHECK `>= 0`), `level_bbm_awal` (`'penuh' | '3/4' | '1/2' | '1/4' | 'hampir_habis'`), `kondisi_awal` (TEXT), `foto_kondisi_awal_json` (JSONB, nullable), `petugas_id` (FK $\rightarrow$ `users.id`), `created_at`.
13. **`pengembalian`**
    * `id` (PK), `reservasi_id` (UNIQUE FK $\rightarrow$ `reservasi.id`), `waktu_kembali_aktual` (TIMESTAMPTZ), `odometer_akhir` (INT, CHECK `>= 0`), `level_bbm_akhir` (`'penuh' | '3/4' | '1/2' | '1/4' | 'hampir_habis'`), `kondisi_akhir` (`'baik' | 'perlu_perawatan' | 'rusak'`), `catatan_kerusakan` (TEXT, nullable), `foto_kondisi_akhir_json` (JSONB, nullable), `menit_terlambat` (INT, DEFAULT 0), `denda_keterlambatan` (NUMERIC(12,2), DEFAULT 0), `biaya_kerusakan` (NUMERIC(12,2), DEFAULT 0), `total_tagihan_tambahan` (NUMERIC(12,2), DEFAULT 0), `status_pelunasan_tambahan` (`'tidak_ada' | 'belum_lunas' | 'lunas'`), `petugas_id` (FK $\rightarrow$ `users.id`), `created_at`.
    * *Constraint & Index:* `CHECK ((biaya_kerusakan = 0 AND kondisi_akhir = 'baik') OR LENGTH(TRIM(COALESCE(catatan_kerusakan, ''))) >= 5)`, `INDEX idx_pengembalian_waktu_kembali ON pengembalian (waktu_kembali_aktual)`.
14. **`ulasan`**
    * `id` (PK), `reservasi_id` (UNIQUE FK $\rightarrow$ `reservasi.id`), `pelanggan_id` (FK $\rightarrow$ `users.id`), `kendaraan_id` (FK $\rightarrow$ `kendaraan.id`), `rating` (INT, CHECK `BETWEEN 1 AND 5`), `komentar` (TEXT, nullable), `is_visible` (BOOLEAN, DEFAULT true), `created_at`.
15. **`notifikasi`**
    * `id` (PK), `user_id` (FK $\rightarrow$ `users.id`), `judul`, `pesan`, `tipe`, `referensi_id`, `action_url` (nullable), `dedup_key` (VARCHAR, nullable), `dibaca` (BOOLEAN, DEFAULT false), `created_at`.
    * *Partial Unique Index:* `UNIQUE (user_id, dedup_key) WHERE dedup_key IS NOT NULL`.
16. **`audit_logs`**
    * `id` (PK), `user_id` (FK $\rightarrow$ `users.id`), `aksi`, `entitas`, `entitas_id`, `detail_perubahan_json` (JSONB), `created_at`.

---

## 6. Sitemap Antarmuka, Standar Error API, & Kontrak Endpoint

### 6.1. Peta Halaman UI
* **Portal Pelanggan:** `/` (Cari, Katalog, & Compare 2–3 Unit), `/kendaraan/:id` (Detail, Kalender Mini 30 Hari, Kalkulator Harga, & Ulasan `is_visible`), `/login`, `/register`, `/lupa-password`, `/profil` (Profil & KYC Terkunci Pasca-Verified), `/checkout` (Rincian Harga Item-by-Item & Info Denda), `/pembayaran/:kode_booking` (Sewa Awal / Perpanjangan / Denda + Simulasi Kedaluwarsa + Invoice ber-QR), `/reservasi-saya` (Countdown/Overdue Banner, Batal, Ajukan Extend, Cetak BAST/Invoice ber-QR, Direct WA, & Ulasan).
* **Panel Pengelola (`/admin`):** `/admin/dashboard` (KPI, Alert On-Demand + Pajak STNK, & Salin Briefing Harian), `/admin/kalender` (Timeline Matrix), `/admin/kategori`, `/admin/kendaraan` (CRUD + Log Servis + Pajak STNK), `/admin/tarif` (Aturan Tarif & Kupon Promo), `/admin/supir` *(Tahap 3)*, `/admin/pelanggan` (Daftar Pelanggan & Blacklist), `/admin/kyc` (Antrean Verifikasi + Deteksi KTP Ganda), `/admin/reservasi` (Buat Walk-In, Check-out + BAST QR, Reassign Unit/Supir + Refund Downgrade, No-Show, Check-in Pengembalian Tunai/Portal), `/admin/ulasan` (Moderasi), `/admin/laporan` (Arus Kas, Biaya Servis, Laba Operasional, Utilisasi Realisasi, CSV/Cetak), `/admin/operator`, `/admin/pengaturan`, `/admin/audit-log`.

### 6.2. Standar Format Error & Kontrak Endpoint API
* **Format Error Terstandar:** `{ "code": "SCHEDULE_CONFLICT", "message": "...", "details": {...} }` — `400` (format query salah), `401`/`403` (auth/RBAC/token_version/`is_blacklisted`), `404` (tidak ada), **`409 Conflict`** (bentrok jadwal/perawatan, kuota habis, pembayaran ganda), `422 Unprocessable Entity` (aturan bisnis / tunggakan denda `belum_lunas`).
* **Sistem & Kesehatan:** `GET /api/health` (API + `SELECT 1` PostgreSQL).
* **Auth & KYC:** `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `PUT /api/me/password`, `PUT /api/me/kyc`, `GET /api/files/privat/:entity/:id` (terotorisasi).
* **Pencarian & Transaksi Pelanggan *(list mendukung `page`, `limit`, `search`, `sort`)*:** `GET /api/kendaraan/tersedia?mulai=...&selesai=...`, `GET /api/kendaraan/:id/kalender-ketersediaan`, `POST /api/reservasi/estimasi-harga`, `POST /api/reservasi`, `GET /api/reservasi/saya`, `POST /api/reservasi/:id/batal`, `POST /api/reservasi/:id/perpanjangan`, `POST /api/pembayaran/simulasi`, `GET /api/reservasi/:id/invoice`, `GET /api/reservasi/:id/bast`, `POST /api/reservasi/:id/ulasan`.
* **Operasional Pengelola:** CRUD `/api/admin/kategori`, `/api/admin/kendaraan`, `PATCH /api/admin/kendaraan/:id/status`, CRUD `/api/admin/perawatan`, CRUD `/api/admin/aturan-tarif`, CRUD `/api/admin/kupon`, CRUD `/api/admin/supir` *(Tahap 3)*, `PATCH /api/admin/pelanggan/:userId/blacklist`, `PATCH /api/admin/kyc/:userId`, `GET /api/admin/kalender`, `POST /api/admin/reservasi` (*walk-in*), `PATCH /api/admin/reservasi/:id/reassign`, `PATCH /api/admin/reservasi/:id/reassign-supir`, `POST /api/admin/reservasi/:id/no-show`, `POST /api/admin/reservasi/:id/checkout`, `POST /api/admin/reservasi/:id/pengembalian`, `PATCH /api/admin/ulasan/:id/visibilitas`, `GET /api/admin/laporan`, `GET /api/admin/laporan/export-csv`, `/api/admin/operator`, `/api/admin/pengaturan`, `/api/notifikasi`, `/api/admin/audit-logs`.

---

## 7. Keamanan, Penyimpanan Aset Cloud, & Deployment Online

1. **Object Storage Persisten & Pembersihan Otomatis:** Foto kendaraan di bucket **Publik** (S3 / Cloudflare R2 / Supabase Storage), foto KTP/SIM & inspeksi di bucket **Privat** (*signed URL* / endpoint terotorisasi + audit log). Penggantian file menghapus objek lama di storage.
2. **Keamanan Aplikasi & Sesi:** Password (`bcrypt`/`argon2`), reset token (`SHA-256`), JWT/Cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) dengan validasi `token_version` & `is_active` di setiap request, *rate-limiting* auth/reservasi, parameterized query/ORM, dan normalisasi WhatsApp (`628xx`).
3. **Deployment & Seeder Idempoten:** Deploy ke domain/subdomain HTTPS disertai `/api/health` dan skrip *seeder idempoten* (`ON CONFLICT DO NOTHING`) yang mengisi akun contoh, `pengaturan_sistem`, kategori, armada (termasuk `dalam_perawatan`), serta sampel reservasi lintas status (`selesai`, `sedang_disewa`, `overdue`, `dikonfirmasi`) agar seluruh fitur siap diuji segera setelah deploy.

---

## 8. Roadmap Pembangunan Bertahap & Matriks Pengujian QA

### Urutan Pembangunan
* **Tahap 1 — Inti Wajib Kelompok D5:** `/api/health`, Autentikasi (`token_version`), RBAC, `pengaturan_sistem`, CRUD Kategori & Kendaraan (proteksi *soft delete* & pajak STNK), Status Armada, Pencarian Ketersediaan `24 jam + buffer + TIMESTAMPTZ` (validasi `400`), Reservasi Atomik (*snapshot* tarif/denda + *Lazy Expiration* lintas entitas + blokir tunggakan/*blacklist* + *EXCLUDE*), Pembayaran Simulasi idempoten, Check-out & Pengembalian (`level_bbm` enum, wajib catatan rusak, tunai langsung masuk `pembayaran`), Laporan lengkap + Seeder Idempoten & Deployment Domain Online.
* **Tahap 2 — Pengayaan Sistem:** Upload KYC KTP/SIM Independen (`status_ktp` & `status_sim`) + Anti-Duplikasi KTP, Reservasi Walk-In (*Direct Confirm* + klaim akun), Blacklist Pelanggan, *Perpanjangan Sewa (Extend)* dengan lock seragam, Kalender Mini Unit, Perbandingan 2–3 Unit, Timeline Matrix, Briefing Harian, *Reassign Unit* (peringatan mismatch + refund & snapshot *downgrade*), *No-Show*, Jadwal Perawatan (`reset_siklus_servis`) + `biaya_servis` + Alert Odometer/STNK/Perawatan Jatuh Tempo, Piutang Denda Belum Lunas, Aturan Tarif ($\ge 12$ jam peak) + Kupon Promo, BAST & Invoice ber-QR Code, Direct WA (`wa.me/62...`), Ulasan (`is_visible`), Operator & Reset Password, Notifikasi *On-Demand* (`dedup_key`), serta `audit_logs`.
* **Tahap 3 — Opsional Lanjutan:** Modul `supir` (`SKIP LOCKED`, status cuti/konflik jadwal, *Reassign Supir*, validasi supir saat *Extend*, serta pengecualian wajib SIM bagi penyewa *Dengan Supir*).

### Matriks Pengujian End-to-End (QA Wajib Lulus di Domain Online)
1. **Uji Anti Double-Booking, Konkurensi Extend/Perawatan, & Buffer:** Dua request reservasi bersamaan, Extend bersamaan dengan booking lain, atau pesan $< 3$ jam setelah `waktu_kembali_aktual` $\rightarrow$ tepat 1 berhasil, 1 ditolak `409 Conflict`; `POST /api/admin/perawatan` bentrok `sedang_disewa` / `perpanjangan` pending $\rightarrow$ ditolak.
2. **Uji Idempotency Pembayaran & Anti Double-Refund:** Kirim 2 request `POST /api/pembayaran/simulasi` atau 2 aksi refund (`refund_pembatalan` / `refund_penyesuaian` dengan `idempotency_key`) paralel $\rightarrow$ masing-masing hanya tercipta 1 baris `lunas`; klik Gagal lalu Bayar Ulang $\rightarrow$ `kode_referensi` unik; denda **Tunai di Tempat** otomatis tercatat di `pembayaran` dan Laporan.
3. **Uji Tunggakan Denda, Blacklist, KYC Independen, & Walk-In:** Pelanggan dengan denda `belum_lunas` atau `is_blacklisted` tetap bisa login bayar denda tapi ditolak membuat reservasi baru; 2 akun aktif memakai `no_ktp` terverifikasi yang sama $\rightarrow$ ditolak; unggah SIM baru tidak menghapus `status_ktp = 'terverifikasi'`; Walk-In Direct Confirm langsung `dikonfirmasi` dan akun bisa diklaim via reset password; penyewa *Dengan Supir* ber-KTP verified dapat memesan tanpa SIM.
4. **Uji Lazy Expiration Lintas Mobil & Hoarding:** Pesanan kupon terakhir di Mobil 1 dibiarkan lewat 30 menit, lalu user lain memesan Mobil 2 memakai kupon sama $\rightarrow$ kupon otomatis pulih; booking ke-3 `menunggu_pembayaran` dari 1 akun $\rightarrow$ ditolak.
5. **Uji Siklus Servis, Proteksi Hapus, & Check-out/in:** Perawatan non-rutin (`reset_siklus_servis = false`) tidak menggeser `batas_servis_berikutnya_km`; `odometer_awal < odometer_terakhir` saat Check-out atau `biaya_kerusakan > 0` tanpa catatan saat Check-in $\rightarrow$ ditolak; Check-out lewat `waktu_selesai` $\rightarrow$ ditolak.
6. **Uji Tarif Peak $\ge 12$ Jam, *Downgrade*, Denda, & *Extend*:** Blok 24 jam dengan irisan peak 14 jam kena multiplier penuh, irisan 6 jam tidak kena; *Reassign* beda transmisi/kapasitas memunculkan peringatan & *downgrade* menurunkan `tarif_harian_snapshot`; telat 45 menit (`Rp 0`), 3 jam (`45%`), 10 jam (`125%`); Check-in membatalkan Extend pending.
7. **Uji Zona Waktu, QR/WA Link, Rating Moderasi, & Laporan Realisasi:** Input WIB tetap akurat di UTC; `wa.me` memformat `08xx` $\rightarrow$ `628xx`; ulasan `is_visible = false` tidak masuk rata-rata rating; verifikasi `/api/health`, filter `waktu_bayar` vs `waktu_mulai`, Total Piutang Denda Belum Lunas, Net Revenue, Biaya Servis, Laba Operasional, Utilisasi Realisasi, dan CSV.
