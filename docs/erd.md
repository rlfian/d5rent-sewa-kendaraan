# ERD: DriveFive (Sistem Penyewaan Kendaraan)

Database PostgreSQL, schema `d5rent`, 17 tabel relasional. Sumber kebenaran: [`database/schema.sql`](../database/schema.sql).
Gambar: [`docs/diagrams/erd.png`](diagrams/erd.png).

```mermaid
erDiagram
    USERS ||--o{ RESERVASI : "memesan (pelanggan_id)"
    USERS ||--o{ NOTIFIKASI : menerima
    USERS ||--o{ AUDIT_LOGS : "tercatat"
    USERS ||--o{ FILE_PRIVAT : "memiliki (KTP/SIM)"
    USERS ||--o{ ULASAN : menulis
    USERS ||--o{ JADWAL_PERAWATAN : "membuat (pengelola)"
    USERS ||--o{ CHECKOUT_KENDARAAN : "petugas"
    USERS ||--o{ PENGEMBALIAN : "petugas"
    USERS |o--o{ PENGATURAN_SISTEM : "mengubah"
    KATEGORI_KENDARAAN ||--o{ KENDARAAN : mengelompokkan
    KATEGORI_KENDARAAN |o--o{ ATURAN_TARIF : "berlaku untuk"
    KENDARAAN |o--o{ ATURAN_TARIF : "berlaku untuk"
    KENDARAAN ||--o{ JADWAL_PERAWATAN : dirawat
    KENDARAAN ||--o{ RESERVASI : disewa
    KENDARAAN ||--o{ ULASAN : dinilai
    SUPIR |o--o{ RESERVASI : "ditugaskan"
    KUPON_PROMO |o--o{ RESERVASI : "dipakai"
    RESERVASI ||--o{ PERPANJANGAN_SEWA : diperpanjang
    RESERVASI ||--o{ PEMBAYARAN : dibayar
    PERPANJANGAN_SEWA |o--o{ PEMBAYARAN : "dibayar"
    RESERVASI ||--o| CHECKOUT_KENDARAAN : "serah terima"
    RESERVASI ||--o| PENGEMBALIAN : dikembalikan
    RESERVASI ||--o| ULASAN : "diulas"

    USERS {
        bigint id PK
        varchar nama
        varchar email UK
        text password_hash "hash scrypt"
        varchar role "pelanggan | pengelola"
        varchar status_ktp
        varchar status_sim
        boolean is_blacklisted
    }
    KATEGORI_KENDARAAN {
        bigint id PK
        varchar nama_kategori UK
    }
    KENDARAAN {
        bigint id PK
        bigint kategori_id FK
        varchar plat_nomor UK
        varchar merk
        varchar model
        numeric tarif_harian
        int odometer_terakhir
        varchar status_armada "tersedia | dalam_perawatan | nonaktif"
    }
    ATURAN_TARIF {
        bigint id PK
        bigint kendaraan_id FK
        bigint kategori_id FK
        varchar tipe_aturan
        numeric persentase_penyesuaian
    }
    KUPON_PROMO {
        bigint id PK
        varchar kode_promo UK
        varchar tipe_diskon
        numeric nilai_diskon
        int kuota_maks
    }
    JADWAL_PERAWATAN {
        bigint id PK
        bigint kendaraan_id FK
        timestamptz waktu_mulai
        timestamptz waktu_selesai
        varchar jenis_perawatan
        bigint dibuat_oleh FK
    }
    SUPIR {
        bigint id PK
        varchar nama
        numeric tarif_harian
        varchar status_supir
    }
    RESERVASI {
        bigint id PK
        varchar kode_booking UK
        bigint pelanggan_id FK
        bigint kendaraan_id FK
        bigint supir_id FK
        bigint kupon_id FK
        timestamptz waktu_mulai
        timestamptz waktu_selesai
        numeric total_biaya_sewa
        numeric deposit_jaminan_snapshot
        varchar status_reservasi
    }
    PERPANJANGAN_SEWA {
        bigint id PK
        bigint reservasi_id FK
        int tambahan_hari
        numeric biaya_tambahan
    }
    PEMBAYARAN {
        bigint id PK
        bigint reservasi_id FK
        bigint perpanjangan_id FK
        varchar jenis_tagihan
        varchar metode_simulasi
        numeric jumlah
        varchar status_pembayaran
        varchar idempotency_key UK
    }
    CHECKOUT_KENDARAAN {
        bigint id PK
        bigint reservasi_id FK, UK
        int odometer_awal
        varchar level_bbm_awal
        bigint petugas_id FK
    }
    PENGEMBALIAN {
        bigint id PK
        bigint reservasi_id FK, UK
        int odometer_akhir
        varchar kondisi_akhir
        numeric denda_keterlambatan
        numeric biaya_kerusakan
        bigint petugas_id FK
    }
    ULASAN {
        bigint id PK
        bigint reservasi_id FK, UK
        bigint pelanggan_id FK
        bigint kendaraan_id FK
        int rating "1-5"
    }
    NOTIFIKASI {
        bigint id PK
        bigint user_id FK
        varchar judul
        boolean dibaca
    }
    AUDIT_LOGS {
        bigint id PK
        bigint user_id FK
        varchar aksi
        varchar entitas
        jsonb detail_perubahan_json
    }
    FILE_PRIVAT {
        bigint id PK
        bigint owner_user_id FK
        varchar entitas "ktp | sim | inspeksi"
        bytea data
    }
    PENGATURAN_SISTEM {
        varchar kunci PK
        text nilai
        bigint updated_by FK
    }
```

## Aturan bisnis yang dijaga di level database

| Aturan | Implementasi |
|---|---|
| Tidak boleh double booking | `EXCLUDE USING gist (kendaraan_id WITH =, tstzrange(waktu_mulai, waktu_selesai) WITH &&)` pada `reservasi` untuk status aktif |
| Minimal sewa 24 jam | `CHECK (waktu_selesai >= waktu_mulai + INTERVAL '24 hours')` |
| Satu serah terima / pengembalian / ulasan per reservasi | `UNIQUE (reservasi_id)` pada `checkout_kendaraan`, `pengembalian`, `ulasan` |
| Tidak ada pembayaran ganda | `UNIQUE (idempotency_key)` dan `UNIQUE (kode_referensi)` pada `pembayaran` |
| Nilai status terkontrol | `CHECK (... IN (...))` pada setiap kolom status |
| Kendaraan dalam perawatan tidak tersedia | Pencarian & reservasi menolak kendaraan yang `status_armada = 'dalam_perawatan'` atau beririsan dengan `jadwal_perawatan` (server/engine.js) |
