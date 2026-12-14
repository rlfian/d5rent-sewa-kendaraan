# Dokumentasi Deployment: DriveFive (Kelas D, Kelompok 5)

Aplikasi dijalankan dengan **Docker Compose** di VPS Linux, terdiri dari 3 container:

| Container | Image | Fungsi | Port ke luar |
|---|---|---|---|
| `db` | `postgres:16-alpine` | Database PostgreSQL, data di volume `pgdata` | **tidak ada** (hanya jaringan internal) |
| `app` | dibangun dari `Dockerfile` | Frontend React (hasil build) + backend Express | `127.0.0.1:3000` (lokal saja) |
| `caddy` | `caddy:2-alpine` | Reverse proxy + HTTPS otomatis (Let's Encrypt) | `80`, `443` |

```
Internet ──HTTPS 443──▶ caddy ──HTTP──▶ app:3000 ──▶ db:5432 (jaringan internal)
```

Semua container memakai `restart: unless-stopped`. Data database dan sertifikat TLS disimpan di volume bernama
(`pgdata`, `caddy_data`, `caddy_config`), sehingga tetap ada walau container dihapus dan dibuat ulang.

## 1. Prasyarat di VPS

- VPS Linux dengan Docker Engine dan plugin Docker Compose v2 (`docker compose version`).
- Akses sesuai arahan administrator (tanpa root jika VPS bersama; user masuk grup yang diizinkan).
- Subdomain kelompok dari dosen, misalnya `d5.praktikum-web.example.com`, dengan **DNS record A/AAAA** mengarah ke IP VPS.
  Cek: `dig +short d5.praktikum-web.example.com` harus menampilkan IP VPS.
- Port 80 dan 443 terbuka di firewall (dibutuhkan Let's Encrypt untuk menerbitkan sertifikat).

## 2. Ambil kode

```bash
git clone https://github.com/rlfian/d5rent-sewa-kendaraan.git drivefive
cd drivefive
```

## 3. Konfigurasi environment dan secrets

```bash
cp .env.example .env
openssl rand -hex 24   # salin ke POSTGRES_PASSWORD
openssl rand -hex 32   # salin ke D5_SECRET
nano .env
```

Isi minimal:

| Variabel | Contoh | Keterangan |
|---|---|---|
| `DOMAIN` | `d5.praktikum-web.example.com` | Subdomain kelompok; Caddy menerbitkan sertifikat untuk nama ini |
| `POSTGRES_PASSWORD` | (acak) | Wajib, password database |
| `D5_SECRET` | (acak) | Wajib, kunci tanda tangan sesi login |
| `SEED_DEMO_DATA` | `false` | `true` hanya untuk demo (mengisi pelanggan & reservasi contoh) |
| `SEED_ADMIN_PASSWORD` | (pilih sendiri) | Password admin awal saat database pertama kali dibuat |

File `.env` **tidak** di-commit (ada di `.gitignore`). Pembayaran berjalan dalam **mode simulasi** selama variabel
`MIDTRANS_*` / `DUITKU_*` dikosongkan, sesuai ketentuan tugas.

## 4. Build dan jalankan

```bash
docker compose up -d --build
docker compose ps            # app & db harus "healthy", caddy "Up"
docker compose logs -f app   # tunggu "Skema database d5rent siap." dan "DriveFive server running"
```

Saat pertama jalan, `app` otomatis membuat schema dan tabel (`DB_AUTO_MIGRATE=true`, file `database/schema.sql`) dan
membuat akun admin awal. Caddy otomatis meminta sertifikat TLS; lihat `docker compose logs caddy`.

## 5. Verifikasi

```bash
curl -s https://$DOMAIN/api/health          # {"status":"ok","database":"postgresql connected (SELECT 1)", ...}
curl -sI http://$DOMAIN | head -3           # 308 redirect ke https
curl -sI https://$DOMAIN | grep -i strict   # header HSTS ada
docker compose exec db psql -U drivefive -d drivefive -c "\dt d5rent.*"   # 17 tabel
```

Dari luar VPS, port 5432 tidak boleh bisa diakses (`nc -zv <ip-vps> 5432` harus gagal).

Segera setelah online: login sebagai admin dan **ganti password** di Profil → Ubah Password.

## 6. Operasional sehari-hari

| Perintah | Fungsi |
|---|---|
| `docker compose ps` | Status container |
| `docker compose logs -f app` | Log aplikasi (juga `db`, `caddy`) |
| `docker compose exec app sh` | Masuk ke container aplikasi |
| `docker compose exec db psql -U drivefive -d drivefive` | Konsol database |
| `docker stats` | Pemakaian CPU/RAM per container |
| `docker images` / `docker ps` | Daftar image / container |
| `docker compose down` | Hentikan container (**data tetap ada** di volume) |
| `docker compose down -v` | Hentikan **dan hapus data** (hati-hati) |

### Update aplikasi

```bash
git pull
docker compose up -d --build app
```

### Backup dan restore database

```bash
docker compose exec -T db pg_dump -U drivefive -d drivefive > backup_$(date +%F).sql
docker compose exec -T db psql -U drivefive -d drivefive < backup_2026-12-20.sql
```

## 7. VPS bersama (port 80/443 sudah dipakai)

Jika administrator sudah menyediakan reverse proxy bersama (Caddy/Nginx milik server), jalankan tanpa container Caddy
dan arahkan proxy server ke `127.0.0.1:${APP_PORT}`:

```bash
docker compose up -d --build db app
```

Contoh blok Nginx (diatur administrator):

```nginx
server {
    server_name d5.praktikum-web.example.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
    listen 443 ssl; # sertifikat dari certbot
}
```

Bila `APP_PORT` 3000 bentrok dengan kelompok lain, ubah `APP_PORT` di `.env`.

## 8. Uji di komputer sendiri

```bash
cp .env.example .env      # isi POSTGRES_PASSWORD dan D5_SECRET, DOMAIN=localhost
# Opsional bila 80/443 terpakai: HTTP_PORT=8080 HTTPS_PORT=8443
docker compose up -d --build
```

Buka `https://localhost` (atau `https://localhost:8443`). Caddy memakai sertifikat lokal sendiri, jadi browser akan
menampilkan peringatan sertifikat: wajar untuk uji lokal.

## 9. Struktur file terkait deployment

```
├── Dockerfile          # build 2 tahap: build frontend → image runtime (user non-root, healthcheck)
├── compose.yaml        # db + app + caddy, volume persisten, restart policy, jaringan internal
├── Caddyfile           # reverse proxy + HTTPS + security headers
├── .dockerignore
├── .env.example        # daftar variabel (tanpa nilai rahasia)
├── database/schema.sql # DDL PostgreSQL (dijalankan otomatis)
└── docs/
    ├── deployment.md   # dokumen ini
    └── testing.md
```

## 10. Hasil uji deployment lokal (15 Desember 2026)

Docker 29.8.2, `docker compose up -d --build` dengan `DOMAIN=localhost`:

| Pemeriksaan | Hasil |
|---|---|
| Status container | `db` healthy, `app` healthy, `caddy` up |
| `GET /api/health` lewat Caddy (HTTPS) | 200, `postgresql connected (SELECT 1)` |
| HTTP → HTTPS | 308 redirect |
| Header keamanan | HSTS, `X-Frame-Options: DENY`, `nosniff` ada |
| Login pelanggan demo lewat HTTPS | 200 |
| Persistensi: `docker compose down` lalu `up` | Data tetap (3 user, 4 reservasi sebelum = sesudah) |
| Port 5432 dari host | Tertutup (connection refused) |
| User proses di container `app` | `node` (bukan root) |

Deployment ke VPS dan subdomain resmi menunggu akses dari dosen; versi sementara berjalan di https://d5rent.vercel.app.
