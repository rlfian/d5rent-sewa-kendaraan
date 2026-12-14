# Use Case Diagram: DriveFive

Dua aktor (role) sesuai ketentuan: **Pelanggan** dan **Pengelola**. Sistem eksternal: **Payment Gateway** (mode simulasi bawaan; sandbox opsional).
Gambar: [`docs/diagrams/use-case.png`](diagrams/use-case.png).

```mermaid
flowchart LR
    P(["Pelanggan"])

    subgraph S["Sistem DriveFive"]
        direction LR
        subgraph SP["Layanan Pelanggan"]
            direction TB
            UC1(["Registrasi & login/logout"])
            UC2(["Cari ketersediaan kendaraan"])
            UC3(["Lihat katalog, tarif & ulasan"])
            UC4(["Buat reservasi<br/>(antar-jemput, add-on, kupon)"])
            UC5(["Bayar sewa (simulasi)"])
            UC6(["Unggah KTP & SIM"])
            UC7(["Lihat invoice & riwayat"])
            UC8(["Perpanjang / batalkan sewa"])
            UC9(["Beri ulasan"])
        end
        subgraph SA["Operasional Pengelola"]
            direction TB
            UC0(["Login/logout"])
            UC10(["Kelola kategori & kendaraan (CRUD)"])
            UC11(["Kelola tarif, kupon & supir (CRUD)"])
            UC12(["Jadwalkan perawatan armada"])
            UC13(["Verifikasi KTP & SIM"])
            UC14(["Serah terima unit + deposit"])
            UC15(["Proses pengembalian, denda & deposit"])
            UC16(["Kelola reservasi & walk-in"])
            UC17(["Laporan keuangan & ekspor CSV"])
            UC18(["Pengaturan sistem & audit log"])
        end
    end

    A(["Pengelola"])
    G(["Payment Gateway<br/>(simulasi)"])

    P --- UC1 & UC2 & UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC9
    UC0 & UC10 & UC11 & UC12 & UC13 & UC14 & UC15 & UC16 & UC17 & UC18 --- A
    UC5 --- G
```

Relasi «include»: *Buat reservasi* meng-include *Cari ketersediaan*; *Bayar sewa* meng-include *Lihat invoice*.

## Ringkasan use case

| ID | Use case | Aktor | Keterangan |
|---|---|---|---|
| UC0/UC1 | Login/logout; registrasi | Pengelola, Pelanggan | Registrasi hanya untuk pelanggan; wajib setuju kebijakan privasi |
| UC2 | Cari ketersediaan | Pelanggan | Filter tanggal, kategori, transmisi; unit dalam perawatan/terpesan disembunyikan |
| UC3 | Lihat katalog | Pelanggan | Spesifikasi, tarif, rating |
| UC4 | Buat reservasi | Pelanggan | Validasi tanggal (min. 24 jam), cegah double booking, setuju S&K |
| UC5 | Bayar sewa | Pelanggan, Gateway | Pembayaran **simulasi** (berhasil/gagal/kedaluwarsa), idempoten |
| UC6 | Unggah KTP & SIM | Pelanggan | File divalidasi (hanya gambar), disimpan privat |
| UC7 | Invoice & riwayat | Pelanggan | Invoice ber-QR, cetak PDF |
| UC8 | Perpanjang / batalkan | Pelanggan | Perpanjangan dicek bentrok; pembatalan gratis ≥ 24 jam sebelum ambil |
| UC9 | Ulasan | Pelanggan | Setelah sewa selesai, satu ulasan per reservasi |
| UC10 | CRUD kategori & kendaraan | Pengelola | Soft delete, plat unik |
| UC11 | CRUD tarif, kupon, supir | Pengelola | Aturan tarif musiman/durasi, kuota kupon |
| UC12 | Jadwal perawatan | Pengelola | Unit tidak bisa dipesan selama perawatan |
| UC13 | Verifikasi KYC | Pengelola | Setujui/tolak KTP dan SIM secara terpisah |
| UC14 | Serah terima | Pengelola | Odometer, BBM, kondisi; deposit wajib diterima |
| UC15 | Pengembalian | Pengelola | Tanggal kembali harus valid; denda telat & kerusakan; potong deposit |
| UC16 | Reservasi & walk-in | Pengelola | Reassign unit, no-show, input pelanggan datang langsung |
| UC17 | Laporan | Pengelola | Pendapatan, utilisasi armada, ekspor CSV |
| UC18 | Pengaturan & audit | Pengelola | Deposit, biaya antar, add-on, jejak aktivitas |
