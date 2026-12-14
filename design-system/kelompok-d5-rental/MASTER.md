# Design System Master File — DriveFive (Kelompok D5)

> **Visual Truth:** Diselaraskan dengan referensi desain pilihan pengguna (Hero gelap *deep-navy* berujung membulat + aksen *emerald green* cerah + tubuh halaman terang bersih dengan *tabbed switcher* dan *bento grid*) serta seluruh kebutuhan **PRD v6.3**.

---

## 1. Palet Warna & Kontras (WCAG AA/AAA)

| Peran | Hex | Token CSS | Catatan Kontras |
| :--- | :--- | :--- | :--- |
| **Hero / Contrast Dark Surface** | `#0A101D` | `--color-hero-bg` | Dasar Hero, kartu keamanan Bento, & banner jaminan bawah |
| **Hero Card Surface** | `#121C2F` | `--color-hero-surface` | Permukaan elevasi di atas latar gelap |
| **Hero Emerald Backdrop** | `#0D8A50` | `--color-hero-emerald` | Latar panel foto armada utama di Hero |
| **Primary CTA Accent** | `#1CD67B` | `--color-accent` | Tombol pill utama dengan teks gelap `#062014` (rasio >10:1) |
| **Strong Emerald (Light Bg)** | `#047857` | `--color-accent-strong` | Teks sorotan hijau, ikon centang, & link di latar putih (rasio >5.1:1) |
| **Emerald on Dark** | `#34D399` | `--color-accent-on-dark` | Teks & garis penghubung aksen di latar `#0A101D` |
| **Page Canvas** | `#FFFFFF` | `--color-background` | Latar utama konten |
| **Subtle Section / Bento** | `#F4F6F9` | `--color-surface-subtle` | Kontainer *Bento Grid* & latar kartu studio kendaraan |
| **Foreground Text** | `#0F172A` | `--color-foreground` | Teks judul & isi utama |
| **Muted Text (Light)** | `#475569` | `--color-muted-foreground` | Deskripsi & label bantu (rasio >7:1 di putih) |
| **Border Hairline** | `#E2E8F0` | `--color-border` | Garis tepi kartu, input, & tabel |

---

## 2. Tipografi & Ikonografi
* **Heading Font:** `"Plus Jakarta Sans", "Inter", sans-serif` — gaya khas *mixed-weight* (misal reguler `400` dipadukan tebal `700` pada kata kunci utama) + lencana ikon persegi membulat *emerald* sebaris judul.
* **Body & UI Font:** `"Inter", "Plus Jakarta Sans", sans-serif` — minimal `16px` pada paragraf, angka tabular (`font-variant-numeric: tabular-nums`) untuk harga, denda, odometer, dan timer.
* **Ikon:** `lucide-react` (konsisten stroke `1.8px`, tanpa emoji struktural).

---

## 3. Aturan Komposisi & Hallmark Floor
1. Hero gelap `#0A101D` berujung bawah membulat (`border-radius: 0 0 36px 36px`), memuat headline, satu kalimat ringkas, CTA pill utama, serta bar pencarian ketersediaan **24 jam** di dalam *viewport* `1280×800`.
2. Bagian tab kategori interaktif (gaya *split card*: info & daftar centang kiri + visual armada kanan) dan *Bento Grid* 5 kartu asimetris dengan satu kartu kontras gelap `#0A101D` untuk privasi & anti double-booking.
3. Tidak ada metrik palsu (*fake numbers*), tidak ada *card-in-card* bertumpuk, semua elemen interaktif memakai `:focus-visible`, animasi menghormati `prefers-reduced-motion: reduce`, serta `overflow-x: clip` pada `html, body`.
