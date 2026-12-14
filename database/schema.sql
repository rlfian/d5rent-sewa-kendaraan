-- =====================================================================
-- PostgreSQL DDL Schema: Sistem Penyewaan Kendaraan (Kelompok D5)
-- Mengacu penuh pada PRD v6.3 (16 Tabel Inti + Constraints + Indexes)
-- =====================================================================

-- Seluruh tabel ditempatkan di schema terpisah "d5rent" agar terisolasi dari tabel lain di project yang sama.
CREATE SCHEMA IF NOT EXISTS d5rent;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;
SET search_path TO d5rent, extensions, public;

-- 1. pengaturan_sistem
CREATE TABLE IF NOT EXISTS pengaturan_sistem (
  kunci VARCHAR(100) PRIMARY KEY,
  nilai TEXT NOT NULL,
  deskripsi TEXT,
  updated_by BIGINT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. users
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  nama VARCHAR(150) NOT NULL,
  email VARCHAR(180) NOT NULL,
  password_hash TEXT,
  no_hp VARCHAR(30) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('pelanggan', 'pengelola')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  token_version INT NOT NULL DEFAULT 1,
  is_blacklisted BOOLEAN NOT NULL DEFAULT FALSE,
  alasan_blacklist TEXT,
  diblacklist_oleh BIGINT REFERENCES users(id),
  diblacklist_pada TIMESTAMPTZ,
  no_ktp VARCHAR(32),
  no_sim VARCHAR(32),
  foto_ktp_path TEXT,
  foto_sim_path TEXT,
  status_ktp VARCHAR(24) NOT NULL DEFAULT 'belum_lengkap' CHECK (status_ktp IN ('belum_lengkap', 'menunggu_verifikasi', 'terverifikasi', 'ditolak')),
  status_sim VARCHAR(24) NOT NULL DEFAULT 'belum_lengkap' CHECK (status_sim IN ('belum_lengkap', 'menunggu_verifikasi', 'terverifikasi', 'ditolak')),
  catatan_kyc TEXT,
  diverifikasi_oleh BIGINT REFERENCES users(id),
  diverifikasi_pada TIMESTAMPTZ,
  reset_token_hash TEXT,
  reset_token_expires_at TIMESTAMPTZ,
  wajib_ganti_password BOOLEAN NOT NULL DEFAULT FALSE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_active ON users (email) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_users_ktp_verified ON users (no_ktp) WHERE status_ktp = 'terverifikasi' AND no_ktp IS NOT NULL AND deleted_at IS NULL;

ALTER TABLE pengaturan_sistem
  DROP CONSTRAINT IF EXISTS fk_pengaturan_updated_by,
  ADD CONSTRAINT fk_pengaturan_updated_by FOREIGN KEY (updated_by) REFERENCES users(id);

-- 3. kategori_kendaraan
CREATE TABLE IF NOT EXISTS kategori_kendaraan (
  id BIGSERIAL PRIMARY KEY,
  nama_kategori VARCHAR(100) NOT NULL,
  deskripsi TEXT,
  ikon VARCHAR(60),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kategori_nama_active ON kategori_kendaraan (nama_kategori) WHERE deleted_at IS NULL;

-- 4. kendaraan
CREATE TABLE IF NOT EXISTS kendaraan (
  id BIGSERIAL PRIMARY KEY,
  kategori_id BIGINT NOT NULL REFERENCES kategori_kendaraan(id),
  plat_nomor VARCHAR(30) NOT NULL,
  merk VARCHAR(80) NOT NULL,
  model VARCHAR(100) NOT NULL,
  warna VARCHAR(50),
  tahun INT NOT NULL CHECK (tahun >= 1980 AND tahun <= 2100),
  transmisi VARCHAR(16) NOT NULL CHECK (transmisi IN ('manual', 'matic')),
  bahan_bakar VARCHAR(40) NOT NULL,
  kapasitas_penumpang INT NOT NULL CHECK (kapasitas_penumpang >= 1),
  tarif_harian NUMERIC(12,2) NOT NULL CHECK (tarif_harian >= 0),
  odometer_terakhir INT NOT NULL DEFAULT 0 CHECK (odometer_terakhir >= 0),
  batas_servis_berikutnya_km INT NOT NULL DEFAULT 10000 CHECK (batas_servis_berikutnya_km >= 0),
  tanggal_jatuh_tempo_pajak DATE,
  status_armada VARCHAR(24) NOT NULL DEFAULT 'tersedia' CHECK (status_armada IN ('tersedia', 'dalam_perawatan', 'nonaktif')),
  foto_utama_url TEXT NOT NULL,
  galeri_foto_json JSONB,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kendaraan_plat_active ON kendaraan (plat_nomor) WHERE deleted_at IS NULL;

-- 5. aturan_tarif
CREATE TABLE IF NOT EXISTS aturan_tarif (
  id BIGSERIAL PRIMARY KEY,
  kendaraan_id BIGINT REFERENCES kendaraan(id),
  kategori_id BIGINT REFERENCES kategori_kendaraan(id),
  nama_aturan VARCHAR(120) NOT NULL,
  tipe_aturan VARCHAR(24) NOT NULL CHECK (tipe_aturan IN ('peak_multiplier', 'diskon_durasi')),
  waktu_mulai TIMESTAMPTZ,
  waktu_selesai TIMESTAMPTZ,
  min_hari INT,
  persentase_penyesuaian NUMERIC(5,2) NOT NULL,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (NOT (kendaraan_id IS NOT NULL AND kategori_id IS NOT NULL))
);

-- 6. kupon_promo
CREATE TABLE IF NOT EXISTS kupon_promo (
  id BIGSERIAL PRIMARY KEY,
  kode_promo VARCHAR(40) NOT NULL,
  nama_promo VARCHAR(120) NOT NULL,
  tipe_diskon VARCHAR(16) NOT NULL CHECK (tipe_diskon IN ('persen', 'nominal')),
  nilai_diskon NUMERIC(12,2) NOT NULL CHECK (nilai_diskon > 0),
  maks_potongan NUMERIC(12,2),
  min_durasi_hari INT NOT NULL DEFAULT 1 CHECK (min_durasi_hari >= 1),
  kuota_maks INT,
  kuota_terpakai INT NOT NULL DEFAULT 0 CHECK (kuota_terpakai >= 0),
  batas_per_user INT NOT NULL DEFAULT 1 CHECK (batas_per_user >= 1),
  berlaku_mulai TIMESTAMPTZ NOT NULL,
  berlaku_selesai TIMESTAMPTZ NOT NULL,
  aktif BOOLEAN NOT NULL DEFAULT TRUE,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (berlaku_selesai > berlaku_mulai),
  CHECK (tipe_diskon != 'persen' OR nilai_diskon <= 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_kupon_kode_active ON kupon_promo (kode_promo) WHERE deleted_at IS NULL;

-- 7. jadwal_perawatan
CREATE TABLE IF NOT EXISTS jadwal_perawatan (
  id BIGSERIAL PRIMARY KEY,
  kendaraan_id BIGINT NOT NULL REFERENCES kendaraan(id),
  waktu_mulai TIMESTAMPTZ NOT NULL,
  waktu_selesai TIMESTAMPTZ NOT NULL,
  jenis_perawatan VARCHAR(120) NOT NULL,
  reset_siklus_servis BOOLEAN NOT NULL DEFAULT FALSE,
  odometer_saat_servis INT CHECK (odometer_saat_servis IS NULL OR odometer_saat_servis >= 0),
  biaya_servis NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (biaya_servis >= 0),
  catatan TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'terjadwal' CHECK (status IN ('terjadwal', 'berlangsung', 'selesai', 'dibatalkan')),
  dibuat_oleh BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (waktu_selesai > waktu_mulai)
);

-- 8. supir
CREATE TABLE IF NOT EXISTS supir (
  id BIGSERIAL PRIMARY KEY,
  nama VARCHAR(150) NOT NULL,
  no_hp VARCHAR(30) NOT NULL,
  no_sim VARCHAR(32) NOT NULL,
  tarif_harian NUMERIC(12,2) NOT NULL CHECK (tarif_harian >= 0),
  status_supir VARCHAR(20) NOT NULL DEFAULT 'tersedia' CHECK (status_supir IN ('tersedia', 'cuti', 'nonaktif')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. reservasi
CREATE TABLE IF NOT EXISTS reservasi (
  id BIGSERIAL PRIMARY KEY,
  kode_booking VARCHAR(32) NOT NULL UNIQUE,
  pelanggan_id BIGINT NOT NULL REFERENCES users(id),
  kendaraan_id BIGINT NOT NULL REFERENCES kendaraan(id),
  kendaraan_awal_id BIGINT REFERENCES kendaraan(id),
  alasan_reassign TEXT,
  supir_id BIGINT REFERENCES supir(id),
  dengan_supir BOOLEAN NOT NULL DEFAULT FALSE,
  kupon_id BIGINT REFERENCES kupon_promo(id),
  dibuat_oleh_admin_id BIGINT REFERENCES users(id),
  waktu_mulai TIMESTAMPTZ NOT NULL,
  waktu_selesai_awal TIMESTAMPTZ NOT NULL,
  waktu_selesai TIMESTAMPTZ NOT NULL,
  durasi_hari INT NOT NULL CHECK (durasi_hari >= 1),
  tarif_harian_snapshot NUMERIC(12,2) NOT NULL,
  tarif_supir_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0,
  penyesuaian_tarif_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0,
  diskon_kupon_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0,
  grace_period_menit_snapshot INT NOT NULL,
  persen_denda_per_jam_snapshot NUMERIC(5,2) NOT NULL,
  persen_cap_denda_snapshot NUMERIC(5,2) NOT NULL,
  total_biaya_sewa NUMERIC(12,2) NOT NULL CHECK (total_biaya_sewa >= 0),
  status_reservasi VARCHAR(30) NOT NULL CHECK (status_reservasi IN ('menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi', 'sedang_disewa', 'selesai', 'dibatalkan')),
  jenis_pembatalan VARCHAR(24) CHECK (jenis_pembatalan IN ('expired', 'batal_pelanggan', 'batal_pengelola', 'kyc_ditolak', 'no_show')),
  alasan_batal TEXT,
  dibatalkan_oleh BIGINT REFERENCES users(id),
  batas_bayar TIMESTAMPTZ NOT NULL,
  catatan_pelanggan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (waktu_selesai >= waktu_mulai + INTERVAL '24 hours'),
  EXCLUDE USING gist (
    kendaraan_id WITH =,
    tstzrange(waktu_mulai, waktu_selesai, '[)') WITH &&
  ) WHERE (status_reservasi IN ('menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi', 'sedang_disewa'))
);
CREATE INDEX IF NOT EXISTS idx_reservasi_kendaraan_waktu ON reservasi (kendaraan_id, waktu_mulai, waktu_selesai) WHERE status_reservasi != 'dibatalkan';

-- 10. perpanjangan_sewa
CREATE TABLE IF NOT EXISTS perpanjangan_sewa (
  id BIGSERIAL PRIMARY KEY,
  reservasi_id BIGINT NOT NULL REFERENCES reservasi(id),
  waktu_selesai_lama TIMESTAMPTZ NOT NULL,
  waktu_selesai_baru TIMESTAMPTZ NOT NULL,
  tambahan_hari INT NOT NULL CHECK (tambahan_hari >= 1),
  biaya_tambahan NUMERIC(12,2) NOT NULL CHECK (biaya_tambahan >= 0),
  status_perpanjangan VARCHAR(24) NOT NULL DEFAULT 'menunggu_pembayaran' CHECK (status_perpanjangan IN ('menunggu_pembayaran', 'disetujui_lunas', 'dibatalkan')),
  batas_bayar TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (waktu_selesai_baru > waktu_selesai_lama)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_perpanjangan_pending ON perpanjangan_sewa (reservasi_id) WHERE status_perpanjangan = 'menunggu_pembayaran';

-- 11. pembayaran
CREATE TABLE IF NOT EXISTS pembayaran (
  id BIGSERIAL PRIMARY KEY,
  reservasi_id BIGINT NOT NULL REFERENCES reservasi(id),
  perpanjangan_id BIGINT REFERENCES perpanjangan_sewa(id),
  jenis_tagihan VARCHAR(30) NOT NULL CHECK (jenis_tagihan IN ('sewa_awal', 'perpanjangan_sewa', 'denda_pengembalian', 'refund_pembatalan', 'refund_penyesuaian')),
  metode_simulasi VARCHAR(30) NOT NULL CONSTRAINT pembayaran_metode_simulasi_check CHECK (metode_simulasi IN ('qris', 'virtual_account', 'transfer_bank', 'tunai_simulasi', 'simulasi_refund', 'midtrans', 'duitku')),
  jumlah NUMERIC(12,2) NOT NULL CHECK (jumlah >= 0),
  status_pembayaran VARCHAR(20) NOT NULL CHECK (status_pembayaran IN ('pending', 'lunas', 'gagal')),
  kode_referensi VARCHAR(80) NOT NULL UNIQUE,
  idempotency_key VARCHAR(100),
  waktu_bayar TIMESTAMPTZ,
  catatan TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_idempotency ON pembayaran (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_sewa_lunas ON pembayaran (reservasi_id) WHERE jenis_tagihan = 'sewa_awal' AND status_pembayaran = 'lunas';
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_denda_lunas ON pembayaran (reservasi_id) WHERE jenis_tagihan = 'denda_pengembalian' AND status_pembayaran = 'lunas';
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_refund_lunas ON pembayaran (reservasi_id) WHERE jenis_tagihan = 'refund_pembatalan' AND status_pembayaran = 'lunas';
CREATE UNIQUE INDEX IF NOT EXISTS uq_pembayaran_extend_lunas ON pembayaran (perpanjangan_id) WHERE perpanjangan_id IS NOT NULL AND status_pembayaran = 'lunas';

-- 12. checkout_kendaraan
CREATE TABLE IF NOT EXISTS checkout_kendaraan (
  id BIGSERIAL PRIMARY KEY,
  reservasi_id BIGINT NOT NULL UNIQUE REFERENCES reservasi(id),
  waktu_ambil_aktual TIMESTAMPTZ NOT NULL,
  odometer_awal INT NOT NULL CHECK (odometer_awal >= 0),
  level_bbm_awal VARCHAR(20) NOT NULL CHECK (level_bbm_awal IN ('penuh', '3/4', '1/2', '1/4', 'hampir_habis')),
  kondisi_awal TEXT NOT NULL,
  foto_kondisi_awal_json JSONB,
  petugas_id BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 13. pengembalian
CREATE TABLE IF NOT EXISTS pengembalian (
  id BIGSERIAL PRIMARY KEY,
  reservasi_id BIGINT NOT NULL UNIQUE REFERENCES reservasi(id),
  waktu_kembali_aktual TIMESTAMPTZ NOT NULL,
  odometer_akhir INT NOT NULL CHECK (odometer_akhir >= 0),
  level_bbm_akhir VARCHAR(20) NOT NULL CHECK (level_bbm_akhir IN ('penuh', '3/4', '1/2', '1/4', 'hampir_habis')),
  kondisi_akhir VARCHAR(24) NOT NULL CHECK (kondisi_akhir IN ('baik', 'perlu_perawatan', 'rusak')),
  catatan_kerusakan TEXT,
  foto_kondisi_akhir_json JSONB,
  menit_terlambat INT NOT NULL DEFAULT 0 CHECK (menit_terlambat >= 0),
  denda_keterlambatan NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (denda_keterlambatan >= 0),
  biaya_kerusakan NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (biaya_kerusakan >= 0),
  total_tagihan_tambahan NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (total_tagihan_tambahan >= 0),
  status_pelunasan_tambahan VARCHAR(20) NOT NULL DEFAULT 'tidak_ada' CHECK (status_pelunasan_tambahan IN ('tidak_ada', 'belum_lunas', 'lunas')),
  petugas_id BIGINT NOT NULL REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK ((biaya_kerusakan = 0 AND kondisi_akhir = 'baik') OR LENGTH(TRIM(COALESCE(catatan_kerusakan, ''))) >= 5)
);
CREATE INDEX IF NOT EXISTS idx_pengembalian_waktu_kembali ON pengembalian (waktu_kembali_aktual);

-- 14. ulasan
CREATE TABLE IF NOT EXISTS ulasan (
  id BIGSERIAL PRIMARY KEY,
  reservasi_id BIGINT NOT NULL UNIQUE REFERENCES reservasi(id),
  pelanggan_id BIGINT NOT NULL REFERENCES users(id),
  kendaraan_id BIGINT NOT NULL REFERENCES kendaraan(id),
  rating INT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  komentar TEXT,
  is_visible BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 15. notifikasi
CREATE TABLE IF NOT EXISTS notifikasi (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  judul VARCHAR(160) NOT NULL,
  pesan TEXT NOT NULL,
  tipe VARCHAR(40) NOT NULL,
  referensi_id BIGINT,
  action_url TEXT,
  dedup_key VARCHAR(120),
  dibaca BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_notifikasi_dedup ON notifikasi (user_id, dedup_key) WHERE dedup_key IS NOT NULL;

-- 16. audit_logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id),
  aksi VARCHAR(80) NOT NULL,
  entitas VARCHAR(60) NOT NULL,
  entitas_id BIGINT,
  detail_perubahan_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 17. file_privat (penyimpanan privat foto KTP/SIM & inspeksi; diakses hanya via endpoint terotorisasi)
CREATE TABLE IF NOT EXISTS file_privat (
  id BIGSERIAL PRIMARY KEY,
  owner_user_id BIGINT NOT NULL REFERENCES users(id),
  entitas VARCHAR(20) NOT NULL CHECK (entitas IN ('ktp', 'sim', 'inspeksi')),
  mime_type VARCHAR(40) NOT NULL,
  data BYTEA NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_file_privat_owner ON file_privat (owner_user_id);

-- Supabase: blokir akses langsung via Data API (anon/authenticated). Aplikasi mengakses lewat koneksi server.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON SCHEMA d5rent FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON ALL TABLES IN SCHEMA d5rent FROM anon, authenticated';
  END IF;
END $$;

-- Upgrades for a database created by an older version (idempotent): npm run db:migrate
ALTER TABLE users ADD COLUMN IF NOT EXISTS wajib_ganti_password BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE pembayaran DROP CONSTRAINT IF EXISTS pembayaran_metode_simulasi_check;
ALTER TABLE pembayaran ADD CONSTRAINT pembayaran_metode_simulasi_check CHECK (metode_simulasi IN ('qris', 'virtual_account', 'transfer_bank', 'tunai_simulasi', 'simulasi_refund', 'midtrans', 'duitku'));

-- 18. DriveFive v2: layanan antar-jemput, add-on, deposit jaminan, persetujuan S&K / privasi.
--     Idempoten; dijalankan ulang otomatis bila kolom belum ada (lihat schemaReady di server/db.js).
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS layanan_antar BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS alamat_antar TEXT;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS layanan_jemput BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS alamat_jemput TEXT;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS biaya_antar_jemput_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (biaya_antar_jemput_snapshot >= 0);
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS addon_snapshot JSONB NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS biaya_addon_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (biaya_addon_snapshot >= 0);
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS biaya_addon_harian_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (biaya_addon_harian_snapshot >= 0);
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS deposit_jaminan_snapshot NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_jaminan_snapshot >= 0);
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS status_deposit VARCHAR(20) NOT NULL DEFAULT 'belum_diterima'
  CHECK (status_deposit IN ('belum_diterima', 'diterima', 'dikembalikan'));
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS deposit_dipotong NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (deposit_dipotong >= 0);
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS catatan_deposit TEXT;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS deposit_diterima_at TIMESTAMPTZ;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS deposit_dikembalikan_at TIMESTAMPTZ;
ALTER TABLE reservasi ADD COLUMN IF NOT EXISTS setuju_sk_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS setuju_privasi_at TIMESTAMPTZ;
