# Cara Berkontribusi (Anggota Kelompok 5)

Ketentuan tugas: **setiap anggota wajib berkontribusi lewat GitHub** dan commit harus mencerminkan pekerjaan sendiri.

## 1. Persiapan (sekali saja)

1. Buat akun GitHub, lalu kirim username ke pemilik repo agar diundang sebagai *collaborator*.
2. Terima undangan dari email/notifikasi GitHub.
3. Atur identitas Git di laptop masing-masing (nama & email sesuai akun GitHub):
   ```bash
   git config --global user.name "Nama Lengkap"
   git config --global user.email "email-github@contoh.com"
   ```
4. Clone dan jalankan:
   ```bash
   git clone https://github.com/rlfian/d5rent-sewa-kendaraan.git
   cd d5rent-sewa-kendaraan
   npm install
   npm run dev:db      # terminal 1
   npm run build && DATABASE_URL=postgres://postgres@127.0.0.1:5433/postgres DB_POOL_MAX=1 npm start   # terminal 2
   ```
   Buka http://localhost:3000 (atau pakai Docker, lihat `docs/deployment.md`).

## 2. Alur kerja setiap tugas

```bash
git checkout main && git pull                 # ambil versi terbaru
git checkout -b nama/fitur-singkat            # contoh: rifa/perbaiki-form-checkout
# ... kerjakan ...
git add <file yang diubah>
git commit -m "Perbaiki validasi form checkout"
git push -u origin nama/fitur-singkat
```

Lalu buka GitHub → **Compare & pull request** → minta satu anggota lain me-review → *Merge*.
Jangan push langsung ke `main` dan jangan menggabungkan pekerjaan orang lain atas nama sendiri.

## 3. Aturan

- **Jangan pernah commit** file `.env`, password, API key, atau data pribadi nyata (KTP/SIM asli).
- Pesan commit dalam bahasa Indonesia, singkat, menjelaskan *apa* yang diubah.
- Sebelum membuat pull request: `npm run build` harus berhasil; untuk perubahan backend jalankan `npm run qa:api` (lihat `docs/testing.md`).
- Satu pull request = satu topik.

## 4. Pembagian area (usulan, lihat docs/proposal.md §10)

| Area | Folder / file |
|---|---|
| Backend & database | `server/`, `database/schema.sql` |
| Frontend pelanggan | `src/components/CustomerPortal.jsx`, `src/components/LandingPage.jsx` |
| Frontend pengelola | `src/components/AdminPortal.jsx` |
| Docker & deployment | `Dockerfile`, `compose.yaml`, `Caddyfile`, `docs/deployment.md` |
| Pengujian & dokumentasi | `scripts/qa-*.js`, `docs/testing.md`, laporan & slide |
