import crypto from 'node:crypto';

// scrypt (memory-hard KDF, setara bcrypt/argon2) dengan salt acak per password.
const SCRYPT_PREFIX = 'scrypt' + String.fromCharCode(36);

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('base64url');
  const hash = crypto.scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 }).toString('base64url');
  return [SCRYPT_PREFIX + salt, hash].join(String.fromCharCode(36));
}

export function verifyPassword(password, stored) {
  if (!stored) return false;
  if (stored.startsWith(SCRYPT_PREFIX)) {
    const [, salt, hash] = stored.split(String.fromCharCode(36));
    const calc = crypto.scryptSync(String(password), salt, 32, { N: 16384, r: 8, p: 1 });
    const expected = Buffer.from(hash || '', 'base64url');
    return expected.length === calc.length && crypto.timingSafeEqual(calc, expected);
  }
  // Legacy SHA-256 hashes from the JSON prototype.
  const legacy = crypto.createHash('sha256').update(`d5salt:${password}`).digest('hex');
  return legacy.length === stored.length && crypto.timingSafeEqual(Buffer.from(legacy), Buffer.from(stored));
}

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

// Demo data (sample customers, bookings, reviews) is seeded only outside
// production, or when SEED_DEMO_DATA=true. Production starts clean: catalog,
// settings and one admin who must change the initial password on first login.
export function isDemoMode() {
  if (process.env.SEED_DEMO_DATA) return process.env.SEED_DEMO_DATA === 'true';
  return process.env.NODE_ENV !== 'production' && process.env.VERCEL_ENV !== 'production';
}

export function buildSeedData() {
  const data = buildFullSeedData();
  if (isDemoMode()) {
    data.pengaturan_sistem.mode_demo = true;
    // A demo database on a public production server must not keep the admin password that
    // is printed in the README: use SEED_ADMIN_PASSWORD, or force a change on first login.
    const isProduction = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
    if (isProduction) {
      const admin = data.users.find((u) => u.id === 1);
      if (process.env.SEED_ADMIN_PASSWORD) admin.password_hash = hashPassword(process.env.SEED_ADMIN_PASSWORD);
      else admin.wajib_ganti_password = true;
    }
    return data;
  }
  const admin = data.users.find((u) => u.id === 1);
  const envPassword = process.env.SEED_ADMIN_PASSWORD;
  Object.assign(admin, {
    password_hash: hashPassword(envPassword || 'Admin123!'),
    wajib_ganti_password: !envPassword,
    no_ktp: null, no_sim: null, foto_ktp_path: null, foto_sim_path: null,
    status_ktp: 'belum_lengkap', status_sim: 'belum_lengkap', catatan_kyc: null
  });
  data.pengaturan_sistem.mode_demo = false;
  data.users = [admin];
  for (const t of ['reservasi', 'perpanjangan_sewa', 'pembayaran', 'checkout_kendaraan', 'pengembalian', 'ulasan', 'notifikasi']) data[t] = [];
  data.audit_logs = data.audit_logs.filter((a) => a.aksi === 'INIT_SYSTEM_SEED');
  data.jadwal_perawatan = [];
  data.kendaraan = data.kendaraan.map((v) => ({ ...v, status_armada: 'tersedia' }));
  return data;
}

function buildFullSeedData() {
  const now = Date.now();
  const h = (hrs) => new Date(now + hrs * 3600_000).toISOString();
  const d = (days) => new Date(now + days * 86400_000).toISOString().slice(0, 10);

  return {
    seq: {
      users: 4,
      kategori: 5,
      kendaraan: 7,
      aturan_tarif: 4,
      kupon_promo: 3,
      jadwal_perawatan: 3,
      supir: 4,
      reservasi: 5,
      perpanjangan_sewa: 1,
      pembayaran: 5,
      checkout_kendaraan: 3,
      pengembalian: 2,
      ulasan: 3,
      notifikasi: 2,
      audit_logs: 4
    },
    pengaturan_sistem: {
      zona_waktu_operasional: 'Asia/Jakarta',
      min_durasi_jam: 24,
      toleransi_submit_menit: 30,
      buffer_time_menit: 180,
      batas_bayar_menit: 30,
      grace_period_menit: 60,
      persen_denda_per_jam: 15,
      persen_cap_denda_harian: 125,
      interval_servis_km: 10000,
      peringatan_pajak_hari: 30,
      max_pending_per_user: 2,
      batas_batal_mandiri_jam: 24,
      no_wa_admin: '6281234567890',
      nama_rental: 'DriveFive',
      jam_buka: '07:00',
      jam_tutup: '21:00',
      tarif_supir_per_hari: 150000,
      kebijakan_refund_teks: 'Pembatalan mandiri gratis hingga 24 jam sebelum jadwal ambil (refund penuh). Kurang dari 24 jam, pembatalan diproses Admin sesuai kebijakan.'
    },
    users: [
      {
        id: 1,
        nama: 'Raka Pratama (Pengelola)',
        email: 'admin@d5rent.id',
        password_hash: hashPassword('Admin123!'),
        no_hp: '6281234567890',
        role: 'pengelola',
        is_active: true,
        token_version: 1,
        is_blacklisted: false,
        alasan_blacklist: null,
        no_ktp: '3273010101900001',
        no_sim: '900101000111',
        foto_ktp_path: '/images/kyc-demo-ktp.svg',
        foto_sim_path: '/images/kyc-demo-sim.svg',
        status_ktp: 'terverifikasi',
        status_sim: 'terverifikasi',
        catatan_kyc: 'Akun pengelola utama',
        deleted_at: null,
        created_at: h(-720),
        updated_at: h(-720)
      },
      {
        id: 2,
        nama: 'Budi Santoso',
        email: 'budi@contoh.id',
        password_hash: hashPassword('Budi123!'),
        no_hp: '6281298765432',
        role: 'pelanggan',
        is_active: true,
        token_version: 1,
        is_blacklisted: false,
        alasan_blacklist: null,
        no_ktp: '3273011205950001',
        no_sim: '950512000123',
        foto_ktp_path: '/images/kyc-demo-ktp.svg',
        foto_sim_path: '/images/kyc-demo-sim.svg',
        status_ktp: 'terverifikasi',
        status_sim: 'terverifikasi',
        catatan_kyc: 'Dokumen jelas dan sesuai',
        deleted_at: null,
        created_at: h(-400),
        updated_at: h(-300)
      },
      {
        id: 3,
        nama: 'Siti Rahmawati',
        email: 'siti@contoh.id',
        password_hash: hashPassword('Siti123!'),
        no_hp: '6285611223344',
        role: 'pelanggan',
        is_active: true,
        token_version: 1,
        is_blacklisted: false,
        alasan_blacklist: null,
        no_ktp: '3174024508980003',
        no_sim: null,
        foto_ktp_path: '/images/kyc-demo-ktp.svg',
        foto_sim_path: null,
        status_ktp: 'menunggu_verifikasi',
        status_sim: 'belum_lengkap',
        catatan_kyc: 'Menunggu pengecekan admin',
        deleted_at: null,
        created_at: h(-120),
        updated_at: h(-12)
      }
    ],
    kategori_kendaraan: [
      { id: 1, nama_kategori: 'City Car', deskripsi: 'Lincah untuk rute dalam kota dan hemat bahan bakar.', ikon: 'car', deleted_at: null, created_at: h(-700) },
      { id: 2, nama_kategori: 'MPV Keluarga', deskripsi: 'Kabin luas 7 penumpang untuk perjalanan keluarga dan bisnis.', ikon: 'users', deleted_at: null, created_at: h(-700) },
      { id: 3, nama_kategori: 'SUV Eksekutif', deskripsi: 'Ground clearance tinggi dan nyaman di segala medan.', ikon: 'shield', deleted_at: null, created_at: h(-700) },
      { id: 4, nama_kategori: 'Minibus & Van', deskripsi: 'Kapasitas rombongan wisata dan antar-jemput tim.', ikon: 'truck', deleted_at: null, created_at: h(-700) }
    ],
    kendaraan: [
      {
        id: 1, kategori_id: 1, plat_nomor: 'B 1421 K5A', merk: 'Honda', model: 'Brio RS Urban', warna: 'Putih Mutiara',
        tahun: 2024, transmisi: 'matic', bahan_bakar: 'Bensin', kapasitas_penumpang: 5,
        tarif_harian: 320000, odometer_terakhir: 18400, batas_servis_berikutnya_km: 20000,
        tanggal_jatuh_tempo_pajak: d(15), status_armada: 'tersedia', foto_utama_url: '/images/cat-city.jpg',
        deleted_at: null, created_at: h(-700)
      },
      {
        id: 2, kategori_id: 1, plat_nomor: 'B 2089 K5B', merk: 'Toyota', model: 'Raize Turbo Sport', warna: 'Putih Metalik',
        tahun: 2024, transmisi: 'matic', bahan_bakar: 'Bensin', kapasitas_penumpang: 5,
        tarif_harian: 390000, odometer_terakhir: 9650, batas_servis_berikutnya_km: 10000,
        tanggal_jatuh_tempo_pajak: d(95), status_armada: 'tersedia', foto_utama_url: '/images/cat-city.jpg',
        deleted_at: null, created_at: h(-700)
      },
      {
        id: 3, kategori_id: 2, plat_nomor: 'B 1882 K5C', merk: 'Toyota', model: 'Veloz Q Family', warna: 'Silver Metalik',
        tahun: 2024, transmisi: 'matic', bahan_bakar: 'Bensin', kapasitas_penumpang: 7,
        tarif_harian: 450000, odometer_terakhir: 24100, batas_servis_berikutnya_km: 30000,
        tanggal_jatuh_tempo_pajak: d(140), status_armada: 'tersedia', foto_utama_url: '/images/cat-mpv.jpg',
        deleted_at: null, created_at: h(-700)
      },
      {
        id: 4, kategori_id: 2, plat_nomor: 'B 1990 K5D', merk: 'Toyota', model: 'Innova Zenix Hybrid', warna: 'Silver Platinum',
        tahun: 2025, transmisi: 'matic', bahan_bakar: 'Hybrid', kapasitas_penumpang: 7,
        tarif_harian: 650000, odometer_terakhir: 14200, batas_servis_berikutnya_km: 20000,
        tanggal_jatuh_tempo_pajak: d(210), status_armada: 'tersedia', foto_utama_url: '/images/cat-mpv.jpg',
        deleted_at: null, created_at: h(-700)
      },
      {
        id: 5, kategori_id: 3, plat_nomor: 'B 1005 K5E', merk: 'Toyota', model: 'Fortuner GR Executive', warna: 'Silver Abu',
        tahun: 2025, transmisi: 'matic', bahan_bakar: 'Diesel', kapasitas_penumpang: 7,
        tarif_harian: 850000, odometer_terakhir: 31500, batas_servis_berikutnya_km: 40000,
        tanggal_jatuh_tempo_pajak: d(180), status_armada: 'tersedia', foto_utama_url: '/images/hero-fleet.jpg',
        deleted_at: null, created_at: h(-700)
      },
      {
        id: 6, kategori_id: 4, plat_nomor: 'B 1773 K5F', merk: 'Mitsubishi', model: 'Xpander Tourer MT', warna: 'Silver Metalik',
        tahun: 2023, transmisi: 'manual', bahan_bakar: 'Bensin', kapasitas_penumpang: 7,
        tarif_harian: 420000, odometer_terakhir: 49800, batas_servis_berikutnya_km: 50000,
        tanggal_jatuh_tempo_pajak: d(65), status_armada: 'dalam_perawatan', foto_utama_url: '/images/hero-fleet.jpg',
        deleted_at: null, created_at: h(-700)
      }
    ],
    aturan_tarif: [
      { id: 1, kendaraan_id: null, kategori_id: null, nama_aturan: 'Diskon Sewa 3+ Hari', tipe_aturan: 'diskon_durasi', waktu_mulai: null, waktu_selesai: null, min_hari: 3, persentase_penyesuaian: -5, aktif: true, created_at: h(-600) },
      { id: 2, kendaraan_id: null, kategori_id: null, nama_aturan: 'Diskon Mingguan 7+ Hari', tipe_aturan: 'diskon_durasi', waktu_mulai: null, waktu_selesai: null, min_hari: 7, persentase_penyesuaian: -10, aktif: true, created_at: h(-600) },
      { id: 3, kendaraan_id: null, kategori_id: null, nama_aturan: 'Tarif Libur Akhir Pekan', tipe_aturan: 'peak_multiplier', waktu_mulai: h(96), waktu_selesai: h(168), min_hari: null, persentase_penyesuaian: 20, aktif: true, created_at: h(-300) }
    ],
    kupon_promo: [
      { id: 1, kode_promo: 'HEMAT10', nama_promo: 'Potongan 10% Semua Unit', tipe_diskon: 'persen', nilai_diskon: 10, maks_potongan: 150000, min_durasi_hari: 1, kuota_maks: 50, kuota_terpakai: 2, batas_per_user: 2, berlaku_mulai: h(-720), berlaku_selesai: h(720), aktif: true, deleted_at: null, created_at: h(-700) },
      { id: 2, kode_promo: 'DRIVEBARU', nama_promo: 'Potongan Langsung Rp 50.000', tipe_diskon: 'nominal', nilai_diskon: 50000, maks_potongan: null, min_durasi_hari: 2, kuota_maks: 20, kuota_terpakai: 0, batas_per_user: 1, berlaku_mulai: h(-720), berlaku_selesai: h(720), aktif: true, deleted_at: null, created_at: h(-700) }
    ],
    supir: [
      { id: 1, nama: 'Hendra Wijaya', no_hp: '6281311112222', no_sim: '880102000441', tarif_harian: 150000, status_supir: 'tersedia', deleted_at: null, created_at: h(-700) },
      { id: 2, nama: 'Agus Santoso', no_hp: '6281333334444', no_sim: '890504000552', tarif_harian: 150000, status_supir: 'tersedia', deleted_at: null, created_at: h(-700) },
      { id: 3, nama: 'Darmawan Putra', no_hp: '6281355556666', no_sim: '910708000663', tarif_harian: 175000, status_supir: 'cuti', deleted_at: null, created_at: h(-700) }
    ],
    jadwal_perawatan: [
      { id: 1, kendaraan_id: 3, waktu_mulai: h(-180), waktu_selesai: h(-172), jenis_perawatan: 'Servis Berkala 20.000 Km', reset_siklus_servis: true, odometer_saat_servis: 20100, biaya_servis: 650000, catatan: 'Ganti oli mesin, filter udara, dan pengecekan rem.', status: 'selesai', dibuat_oleh: 1, created_at: h(-190), updated_at: h(-172) },
      { id: 2, kendaraan_id: 6, waktu_mulai: h(-12), waktu_selesai: h(12), jenis_perawatan: 'Servis Rutin 50.000 Km', reset_siklus_servis: true, odometer_saat_servis: 49800, biaya_servis: 0, catatan: 'Unit sedang dikerjakan mekanik.', status: 'berlangsung', dibuat_oleh: 1, created_at: h(-24), updated_at: h(-12) }
    ],
    reservasi: [
      {
        id: 1, kode_booking: 'D5-2026-0001', pelanggan_id: 2, kendaraan_id: 3, kendaraan_awal_id: null, alasan_reassign: null,
        supir_id: null, dengan_supir: false, kupon_id: 1, dibuat_oleh_admin_id: null,
        waktu_mulai: h(-120), waktu_selesai_awal: h(-72), waktu_selesai: h(-72), durasi_hari: 2,
        tarif_harian_snapshot: 450000, tarif_supir_snapshot: 0, penyesuaian_tarif_snapshot: 0, diskon_kupon_snapshot: 90000,
        grace_period_menit_snapshot: 60, persen_denda_per_jam_snapshot: 15, persen_cap_denda_snapshot: 125,
        total_biaya_sewa: 810000, status_reservasi: 'selesai', jenis_pembatalan: null, alasan_batal: null, dibatalkan_oleh: null,
        batas_bayar: h(-119), catatan_pelanggan: 'Perjalanan keluarga ke Bandung', created_at: h(-130), updated_at: h(-72)
      },
      {
        id: 2, kode_booking: 'D5-2026-0002', pelanggan_id: 2, kendaraan_id: 1, kendaraan_awal_id: null, alasan_reassign: null,
        supir_id: null, dengan_supir: false, kupon_id: null, dibuat_oleh_admin_id: null,
        waktu_mulai: h(-52), waktu_selesai_awal: h(-4), waktu_selesai: h(-4), durasi_hari: 2,
        tarif_harian_snapshot: 320000, tarif_supir_snapshot: 0, penyesuaian_tarif_snapshot: 0, diskon_kupon_snapshot: 0,
        grace_period_menit_snapshot: 60, persen_denda_per_jam_snapshot: 15, persen_cap_denda_snapshot: 125,
        total_biaya_sewa: 640000, status_reservasi: 'sedang_disewa', jenis_pembatalan: null, alasan_batal: null, dibatalkan_oleh: null,
        batas_bayar: h(-51), catatan_pelanggan: 'Agenda kerja dalam kota', created_at: h(-60), updated_at: h(-52)
      },
      {
        id: 3, kode_booking: 'D5-2026-0003', pelanggan_id: 2, kendaraan_id: 4, kendaraan_awal_id: null, alasan_reassign: null,
        supir_id: null, dengan_supir: false, kupon_id: null, dibuat_oleh_admin_id: null,
        waktu_mulai: h(24), waktu_selesai_awal: h(72), waktu_selesai: h(72), durasi_hari: 2,
        tarif_harian_snapshot: 650000, tarif_supir_snapshot: 0, penyesuaian_tarif_snapshot: 0, diskon_kupon_snapshot: 0,
        grace_period_menit_snapshot: 60, persen_denda_per_jam_snapshot: 15, persen_cap_denda_snapshot: 125,
        total_biaya_sewa: 1300000, status_reservasi: 'dikonfirmasi', jenis_pembatalan: null, alasan_batal: null, dibatalkan_oleh: null,
        batas_bayar: h(1), catatan_pelanggan: 'Jemput tamu kantor', created_at: h(-5), updated_at: h(-4)
      },
      {
        id: 4, kode_booking: 'D5-2026-0004', pelanggan_id: 2, kendaraan_id: 5, kendaraan_awal_id: null, alasan_reassign: null,
        supir_id: null, dengan_supir: false, kupon_id: 1, dibuat_oleh_admin_id: null,
        waktu_mulai: h(-240), waktu_selesai_awal: h(-192), waktu_selesai: h(-192), durasi_hari: 2,
        tarif_harian_snapshot: 850000, tarif_supir_snapshot: 0, penyesuaian_tarif_snapshot: 0, diskon_kupon_snapshot: 150000,
        grace_period_menit_snapshot: 60, persen_denda_per_jam_snapshot: 15, persen_cap_denda_snapshot: 125,
        total_biaya_sewa: 1550000, status_reservasi: 'selesai', jenis_pembatalan: null, alasan_batal: null, dibatalkan_oleh: null,
        batas_bayar: h(-239), catatan_pelanggan: 'Kunjungan proyek luar kota', created_at: h(-250), updated_at: h(-190)
      }
    ],
    perpanjangan_sewa: [],
    pembayaran: [
      { id: 1, reservasi_id: 1, perpanjangan_id: null, jenis_tagihan: 'sewa_awal', metode_simulasi: 'qris', jumlah: 810000, status_pembayaran: 'lunas', kode_referensi: 'REF-D5-0001-A', idempotency_key: 'seed-1', waktu_bayar: h(-129), catatan: 'Pembayaran simulasi QRIS', created_at: h(-129) },
      { id: 2, reservasi_id: 2, perpanjangan_id: null, jenis_tagihan: 'sewa_awal', metode_simulasi: 'virtual_account', jumlah: 640000, status_pembayaran: 'lunas', kode_referensi: 'REF-D5-0002-A', idempotency_key: 'seed-2', waktu_bayar: h(-59), catatan: 'Pembayaran simulasi VA', created_at: h(-59) },
      { id: 3, reservasi_id: 3, perpanjangan_id: null, jenis_tagihan: 'sewa_awal', metode_simulasi: 'transfer_bank', jumlah: 1300000, status_pembayaran: 'lunas', kode_referensi: 'REF-D5-0003-A', idempotency_key: 'seed-3', waktu_bayar: h(-4), catatan: 'Pembayaran simulasi transfer', created_at: h(-4) },
      { id: 4, reservasi_id: 4, perpanjangan_id: null, jenis_tagihan: 'sewa_awal', metode_simulasi: 'qris', jumlah: 1550000, status_pembayaran: 'lunas', kode_referensi: 'REF-D5-0004-A', idempotency_key: 'seed-4', waktu_bayar: h(-249), catatan: 'Pembayaran simulasi QRIS', created_at: h(-249) }
    ],
    checkout_kendaraan: [
      { id: 1, reservasi_id: 1, waktu_ambil_aktual: h(-120), odometer_awal: 23650, level_bbm_awal: 'penuh', kondisi_awal: 'Eksterior dan interior bersih, ban prima', petugas_id: 1, created_at: h(-120) },
      { id: 2, reservasi_id: 2, waktu_ambil_aktual: h(-52), odometer_awal: 18400, level_bbm_awal: 'penuh', kondisi_awal: 'Kondisi lengkap dengan STNK dan toolkit', petugas_id: 1, created_at: h(-52) },
      { id: 3, reservasi_id: 4, waktu_ambil_aktual: h(-240), odometer_awal: 30900, level_bbm_awal: 'penuh', kondisi_awal: 'Unit eksekutif siap jalan', petugas_id: 1, created_at: h(-240) }
    ],
    pengembalian: [
      { id: 1, reservasi_id: 1, waktu_kembali_aktual: h(-72), odometer_akhir: 24100, level_bbm_akhir: 'penuh', kondisi_akhir: 'baik', catatan_kerusakan: null, menit_terlambat: 0, denda_keterlambatan: 0, biaya_kerusakan: 0, total_tagihan_tambahan: 0, status_pelunasan_tambahan: 'tidak_ada', petugas_id: 1, created_at: h(-72) },
      { id: 2, reservasi_id: 4, waktu_kembali_aktual: h(-190), odometer_akhir: 31500, level_bbm_akhir: '3/4', kondisi_akhir: 'baik', catatan_kerusakan: null, menit_terlambat: 120, denda_keterlambatan: 255000, biaya_kerusakan: 0, total_tagihan_tambahan: 255000, status_pelunasan_tambahan: 'belum_lunas', petugas_id: 1, created_at: h(-190) }
    ],
    ulasan: [
      { id: 1, reservasi_id: 1, pelanggan_id: 2, kendaraan_id: 3, rating: 5, komentar: 'Unit bersih, serah terima BAST cepat, dan perhitungan durasi 24 jam sangat jelas.', is_visible: true, created_at: h(-70) },
      { id: 2, reservasi_id: 4, pelanggan_id: 2, kendaraan_id: 5, rating: 5, komentar: 'Fortuner sangat nyaman untuk perjalanan luar kota dan kabinnya senyap.', is_visible: true, created_at: h(-185) }
    ],
    notifikasi: [
      { id: 1, user_id: 1, judul: 'Dokumen KYC Menunggu Verifikasi', pesan: 'Siti Rahmawati mengunggah foto KTP untuk ditinjau.', tipe: 'kyc_pending', referensi_id: 3, action_url: '/admin/kyc', dedup_key: 'kyc-3', dibaca: false, created_at: h(-12) }
    ],
    audit_logs: [
      { id: 1, user_id: 1, aksi: 'INIT_SYSTEM_SEED', entitas: 'pengaturan_sistem', entitas_id: null, detail_perubahan_json: { sumber: 'seeder_awal' }, created_at: h(-720) },
      { id: 2, user_id: 1, aksi: 'CHECKOUT_UNIT', entitas: 'reservasi', entitas_id: 2, detail_perubahan_json: { kode_booking: 'D5-2026-0002', odometer_awal: 18400 }, created_at: h(-52) },
      { id: 3, user_id: 1, aksi: 'RETURN_UNIT', entitas: 'reservasi', entitas_id: 1, detail_perubahan_json: { kode_booking: 'D5-2026-0001', denda: 0 }, created_at: h(-72) }
    ]
  };
}
