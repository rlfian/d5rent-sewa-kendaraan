import React, { useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CalendarCheck,
  Car,
  Check,
  Clock,
  Fuel,
  IdCard,
  MapPin,
  MessageCircle,
  Scale,
  ShieldCheck,
  Sparkles,
  Star,
  Truck,
  Wallet
} from './Icons';
import { formatRupiah, formatWib, STATUS_LABELS } from '../utils/format';

const SERVICE_TABS = [
  {
    id: 'lepas_kunci',
    label: 'Sewa Lepas Kunci',
    title: 'Kendali Penuh 24 Jam di Tangan Anda',
    desc: 'Cocok untuk mobilitas harian maupun perjalanan keluarga dengan verifikasi KTP dan SIM independen yang cukup dilakukan satu kali.',
    benefits: [
      'Perhitungan durasi per 24 jam penuh tanpa biaya tersembunyi',
      'Jeda inspeksi dan cuci 3 jam sebelum serah terima unit berikutnya',
      'Perpanjangan sewa mandiri langsung dari portal selama jadwal kosong'
    ],
    image: '/images/cat-city.jpg',
    imageAlt: 'Unit city car putih siap sewa lepas kunci di studio DriveFive'
  },
  {
    id: 'dengan_supir',
    label: 'Dengan Supir Profesional',
    title: 'Perjalanan Tenang Tanpa Wajib Punya SIM',
    desc: 'Nikmati perjalanan antar-kota atau agenda padat bersama pengemudi berpengalaman yang hafal rute, tanpa perlu punya SIM.',
    benefits: [
      'Cukup verifikasi KTP tanpa kewajiban mengunggah SIM penyewa',
      'Supir dijamin tersedia sesuai jadwal yang Anda pesan',
      'Tarif supir harian transparan terkunci sejak awal pemesanan'
    ],
    image: '/images/cat-mpv.jpg',
    imageAlt: 'Unit MPV keluarga silver untuk perjalanan nyaman dengan supir'
  },
  {
    id: 'korporat',
    label: 'Armada Bisnis & Tamu',
    title: 'Standar Serah Terima BAST & Invoice Resmi',
    desc: 'Dirancang untuk kebutuhan operasional kantor maupun penjemputan tamu eksekutif dengan laporan transaksi dan audit yang rapi.',
    benefits: [
      'Invoice resmi dan berita acara serah terima digital untuk laporan kantor',
      'Diskon otomatis sewa 3+ hari dan 7+ hari serta dukungan kupon promo',
      'Unit pengganti setara bila armada mendadak servis; tersedia paket bulanan'
    ],
    image: '/images/hero-fleet.jpg',
    imageAlt: 'Unit SUV eksekutif pada latar studio gelap beraksen emerald'
  }
];

export default function LandingPage({
  bootstrap,
  searchParams,
  onSearchChange,
  onRunSearch,
  vehicles,
  searchLoading,
  searchError,
  onSelectVehicleForBooking,
  onOpenCalendarModal,
  compareIds,
  onToggleCompare,
  onOpenCompareModal,
  onNavigate
}) {
  const [activeTab, setActiveTab] = useState('lepas_kunci');
  const currentTab = SERVICE_TABS.find((t) => t.id === activeTab) || SERVICE_TABS[0];
  const reviews = bootstrap?.ulasan || [];

  return (
    <main>
      {/* Hero Content Inside Dark Navy Shell */}
      <div className="hero-shell">
        <div className="container hero-main">
          <h1 className="hero-headline">
            Mobilitas <strong>Terpercaya</strong> untuk{' '}
            <strong>Setiap Perjalanan</strong>
          </h1>

          <div className="hero-grid">
            <div className="hero-left-col">
              <p className="hero-subtitle">
                Sewa mobil harian di {bootstrap?.pengaturan?.area_layanan || 'Bandung'}: lepas kunci atau dengan supir, bisa diantar ke alamat Anda, harga jelas sejak awal tanpa biaya tersembunyi.
              </p>
              <a href="#katalog" className="btn-emerald-pill">
                <span>Cari Armada Sekarang</span>
              </a>
              <div className="hero-trust-tag">
                <ShieldCheck size={18} color="var(--color-accent)" aria-hidden="true" />
                <span>
                  {bootstrap?.kategori?.length || 4} kategori dan {bootstrap?.kendaraan?.length || 6} unit armada terkelola
                </span>
              </div>
            </div>

            <div className="hero-center-frame">
              <img
                src="/images/hero-fleet.jpg"
                alt="Armada SUV modern DriveFive dengan pencahayaan studio emerald"
                width={640}
                height={440}
                className="hero-center-img"
              />
            </div>

            <div className="hero-right-col">
              <div className="hero-pillar">
                <span className="hero-pillar-icon" aria-hidden="true">
                  <Sparkles size={17} />
                </span>
                <div>
                  <div className="hero-pillar-title">Unit Bersih & Dicek Tiap Sewa</div>
                  <p className="hero-pillar-desc">Setiap mobil dicuci dan diinspeksi sebelum diserahkan ke penyewa berikutnya.</p>
                </div>
              </div>
              <div className="hero-pillar">
                <span className="hero-pillar-icon" aria-hidden="true">
                  <CalendarCheck size={17} />
                </span>
                <div>
                  <div className="hero-pillar-title">Jadwal Pasti, Tidak Dobel</div>
                  <p className="hero-pillar-desc">Mobil yang Anda pesan langsung dikunci atas nama Anda selama 30 menit untuk pembayaran.</p>
                </div>
              </div>
              <div className="hero-pillar">
                <span className="hero-pillar-icon" aria-hidden="true">
                  <Truck size={17} />
                </span>
                <div>
                  <div className="hero-pillar-title">Diantar ke Rumah, Stasiun, atau Bandara</div>
                  <p className="hero-pillar-desc">Pilih antar-jemput saat checkout; kondisi unit dicatat jelas di berita acara serah terima.</p>
                </div>
              </div>
            </div>
          </div>

          {/* Integrated 24-Hour Availability Search Bar */}
          <form
            className="search-strip"
            onSubmit={(e) => {
              e.preventDefault();
              onRunSearch();
            }}
            aria-label="Pencarian ketersediaan kendaraan 24 jam"
          >
            <div className="search-strip-grid">
              <div className="field-group">
                <label htmlFor="search-mulai" className="field-label-dark">Waktu Mulai (WIB)</label>
                <input
                  id="search-mulai"
                  type="datetime-local"
                  className="input-control input-dark"
                  value={searchParams.mulai}
                  onChange={(e) => onSearchChange({ ...searchParams, mulai: e.target.value })}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="search-selesai" className="field-label-dark">Waktu Selesai (WIB)</label>
                <input
                  id="search-selesai"
                  type="datetime-local"
                  className="input-control input-dark"
                  value={searchParams.selesai}
                  onChange={(e) => onSearchChange({ ...searchParams, selesai: e.target.value })}
                  required
                />
              </div>
              <div className="field-group">
                <label htmlFor="search-kategori" className="field-label-dark">Kategori Armada</label>
                <select
                  id="search-kategori"
                  className="select-control input-dark"
                  value={searchParams.kategori_id}
                  onChange={(e) => onSearchChange({ ...searchParams, kategori_id: e.target.value })}
                >
                  <option value="">Semua Kategori</option>
                  {(bootstrap?.kategori || []).map((k) => (
                    <option key={k.id} value={k.id}>{k.nama_kategori}</option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="search-transmisi" className="field-label-dark">Transmisi</label>
                <select
                  id="search-transmisi"
                  className="select-control input-dark"
                  value={searchParams.transmisi}
                  onChange={(e) => onSearchChange({ ...searchParams, transmisi: e.target.value })}
                >
                  <option value="">Semua Transmisi</option>
                  <option value="matic">Matic</option>
                  <option value="manual">Manual</option>
                </select>
              </div>
              <button type="submit" className="btn-emerald-pill" disabled={searchLoading}>
                <span>{searchLoading ? 'Mencari...' : 'Cek Ketersediaan'}</span>
              </button>
            </div>
            {searchError && (
              <div className="alert-banner alert-error" role="alert" style={{ marginTop: '12px' }}>
                <span>{searchError}</span>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Section 2: Interactive Tabbed Showcase (Matching Reference Layout) */}
      <section className="container section-block" id="layanan">
        <div className="section-header-center">
          <h2 className="section-heading">
            Kebebasan Berkendara{' '}
            dengan <span className="section-heading-accent">DriveFive</span>
          </h2>
          <p className="section-subcopy">
            Pilih skema penyewaan yang paling sesuai dengan kebutuhan rute harian, perjalanan keluarga, hingga tamu operasional.
          </p>
        </div>

        <div className="tabs-row" role="tablist" aria-label="Skema layanan penyewaan">
          {SERVICE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              className={`tab-btn ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="showcase-split" role="tabpanel">
          <div className="showcase-card">
            <div>
              <h3 style={{ fontSize: '1.45rem', marginBottom: '12px' }}>{currentTab.title}</h3>
              <p style={{ color: 'var(--color-muted-foreground)', marginBottom: '20px' }}>{currentTab.desc}</p>
              <p style={{ fontWeight: 600, marginBottom: '12px' }}>Keunggulan Utama:</p>
              <ul className="check-list">
                {currentTab.benefits.map((b) => (
                  <li key={b} className="check-item">
                    <span className="check-badge" aria-hidden="true">
                      <Check size={14} strokeWidth={2.5} />
                    </span>
                    <span>{b}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <a href="#katalog" className="btn-emerald-pill">
                <span>Pilih Unit Tersedia</span>
              </a>
            </div>
          </div>

          <div className="showcase-media">
            <img src={currentTab.image} alt={currentTab.imageAlt} width={640} height={420} />
          </div>
        </div>
      </section>

      {/* Katalog Armada Interaktif (Langsung Terhubung API Pencarian 24 Jam) */}
      <section className="container section-block" id="katalog">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
          <div>
            <h2 className="section-heading">
              Katalog <strong>Armada Tersedia</strong>
            </h2>
            <p className="section-subcopy">
              Unit dalam perawatan disembunyikan saat tanggal dipilih. Centang hingga 3 unit untuk membandingkan spesifikasi.
            </p>
          </div>
          {compareIds.length > 0 && (
            <button type="button" className="btn-dark-pill" onClick={onOpenCompareModal}>
              <Scale size={16} aria-hidden="true" />
              <span>Bandingkan ({compareIds.length}/3 Unit)</span>
            </button>
          )}
        </div>

        {vehicles.length === 0 ? (
          <div className="panel-card" style={{ textAlign: 'center', padding: '48px 24px' }}>
            <h3 style={{ marginBottom: '8px' }}>Tidak Ada Unit Kosong di Rentang Waktu Ini</h3>
            <p style={{ color: 'var(--color-muted-foreground)', marginBottom: '16px' }}>
              Semua kendaraan sedang dipesan, berada dalam jeda inspeksi 3 jam, atau dalam perawatan.
            </p>
            <button
              type="button"
              className="btn-outline-pill"
              onClick={() => onSearchChange({ ...searchParams, kategori_id: '', transmisi: '' })}
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="fleet-grid">
            {vehicles.map((v) => {
              const isMaint = v.status_armada !== 'tersedia';
              const isCompared = compareIds.includes(v.id);
              return (
                <article key={v.id} className="fleet-card">
                  <div className="fleet-thumb-wrap">
                    <img
                      src={v.foto_utama_url || '/images/cat-mpv.jpg'}
                      alt={`${v.merk} ${v.model} warna ${v.warna}`}
                      width={480}
                      height={320}
                      className="fleet-thumb"
                    />
                    <div style={{ position: 'absolute', top: '12px', left: '12px' }}>
                      <span className={`badge ${isMaint ? 'badge-amber' : 'badge-emerald'}`}>
                        {STATUS_LABELS[v.status_armada]}
                      </span>
                    </div>
                  </div>

                  <div className="fleet-body">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                      <div>
                        <span style={{ fontSize: '0.84rem', color: 'var(--color-accent-strong)', fontWeight: 600 }}>
                          {v.nama_kategori}
                        </span>
                        <h3 style={{ fontSize: '1.15rem', marginTop: '2px' }}>{v.merk} {v.model}</h3>
                      </div>
                      <span className="badge badge-slate" title="Penilaian dari ulasan terverifikasi">
                        <Star size={14} fill="currentColor" aria-hidden="true" />
                        <span>{v.rating_rata_rata ? `${v.rating_rata_rata} (${v.jumlah_ulasan})` : 'Belum ada ulasan'}</span>
                      </span>
                    </div>

                    <div className="spec-row">
                      <span className="spec-chip">{v.transmisi === 'matic' ? 'Matic' : 'Manual'}</span>
                      <span className="spec-chip">{v.kapasitas_penumpang} Kursi</span>
                      <span className="spec-chip">{v.bahan_bakar}</span>
                      <span className="spec-chip mono">{v.plat_nomor}</span>
                    </div>

                    <div style={{ paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <span style={{ fontSize: '0.85rem', color: 'var(--color-muted-foreground)' }}>Tarif per 24 jam</span>
                        <strong className="tabular-nums" style={{ fontSize: '1.1rem' }}>{formatRupiah(v.tarif_harian)}</strong>
                      </div>
                      {v.estimasi && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: '4px' }}>
                          <span style={{ fontSize: '0.85rem', color: 'var(--color-accent-strong)', fontWeight: 600 }}>
                            Estimasi {v.estimasi.durasiHari} hari
                          </span>
                          <strong className="tabular-nums" style={{ color: 'var(--color-accent-strong)' }}>
                            {formatRupiah(v.estimasi.totalBiayaSewa)}
                          </strong>
                        </div>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: 'auto', paddingTop: '8px' }}>
                      <button
                        type="button"
                        className="btn-outline-pill"
                        style={{ flex: '1 1 auto' }}
                        onClick={() => onOpenCalendarModal(v)}
                      >
                        <Calendar size={15} aria-hidden="true" />
                        <span>Jadwal</span>
                      </button>
                      <button
                        type="button"
                        className={`btn-outline-pill ${isCompared ? 'badge-emerald' : ''}`}
                        onClick={() => onToggleCompare(v.id)}
                        aria-pressed={isCompared}
                        aria-label={`Bandingkan ${v.merk} ${v.model}`}
                      >
                        <Scale size={15} aria-hidden="true" />
                        <span>{isCompared ? 'Dipilih' : 'Banding'}</span>
                      </button>
                      <button
                        type="button"
                        className="btn-emerald-pill"
                        style={{ width: '100%' }}
                        disabled={isMaint}
                        onClick={() => onSelectVehicleForBooking(v)}
                      >
                        <span>{isMaint ? 'Dalam Perawatan' : 'Pesan Unit Ini'}</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 3: Asymmetric 5-Tile Bento Grid (Matching Reference Layout) */}
      <section className="container section-block" id="keunggulan">
        <div className="bento-band">
          <div className="section-header-center">
            <h2 className="section-heading">
              Sewa Mobil yang <strong>Tenang</strong> <span className="section-heading-accent">dari Awal sampai Kembali</span>
            </h2>
            <p className="section-subcopy">
              Pesan online dalam beberapa menit, bayar dengan cara favorit Anda, dan pantau semuanya dari satu akun.
            </p>
          </div>

          <div className="bento-grid">
            <div className="bento-tile bento-span-7">
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '16px', alignItems: 'center' }}>
                <div>
                  <h3 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>Cek Ketersediaan Langsung</h3>
                  <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.94rem' }}>
                    Lihat kalender setiap mobil sebelum memesan. Yang tampil tersedia benar-benar bisa Anda sewa, tanpa konfirmasi bolak-balik lewat chat.
                  </p>
                </div>
                <img
                  src="/images/cat-mpv.jpg"
                  alt="Ilustrasi armada MPV terawat untuk jadwal sewa"
                  width={480}
                  height={300}
                  className="bento-img-thumb"
                />
              </div>
            </div>

            <div className="bento-tile bento-span-5">
              <div>
                <h3 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>Verifikasi Dokumen Sekali Saja</h3>
                <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.94rem' }}>
                  Unggah KTP dan SIM satu kali; sewa berikutnya tidak perlu kirim ulang. Dokumen disimpan privat dan hanya dilihat petugas verifikasi.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '8px' }}>
                <span className="badge badge-emerald">KTP & SIM Terlindungi</span>
                <IdCard size={32} color="var(--color-accent-strong)" aria-hidden="true" />
              </div>
            </div>

            <div className="bento-tile bento-span-4">
              <div>
                <h3 style={{ fontSize: '1.15rem', marginBottom: '8px' }}>Makin Lama, Makin Hemat</h3>
                <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.92rem' }}>
                  Diskon otomatis untuk sewa 3+ dan 7+ hari, ditambah kode promo untuk penyewa baru.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span className="spec-chip">HEMAT10</span>
                <span className="spec-chip">DRIVEBARU</span>
              </div>
            </div>

            <div className="bento-tile bento-tile-dark bento-span-4">
              <div>
                <h3 style={{ fontSize: '1.15rem', marginBottom: '8px', color: 'var(--color-on-primary)' }}>
                  Deposit Kembali Utuh
                </h3>
                <p style={{ fontSize: '0.92rem' }}>
                  Deposit jaminan {formatRupiah(bootstrap?.pengaturan?.deposit_jaminan ?? 500000)} diserahkan saat ambil unit dan dikembalikan saat mobil kembali tepat waktu tanpa kerusakan.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-accent-on-dark)', fontWeight: 600 }}>
                <Wallet size={22} aria-hidden="true" />
                <span>Rincian potongan selalu tercatat</span>
              </div>
            </div>

            <div className="bento-tile bento-span-4">
              <div>
                <h3 style={{ fontSize: '1.15rem', marginBottom: '8px' }}>Aturan Jelas, Tanpa Kejutan</h3>
                <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.92rem' }}>
                  Kilometer dan BBM dicatat bersama saat serah terima. Ada toleransi telat {bootstrap?.pengaturan?.grace_period_menit ?? 60} menit sebelum denda berlaku.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-accent-strong)', fontWeight: 600 }}>
                <Fuel size={20} aria-hidden="true" />
                <span>Kembalikan BBM seperti semula</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section 4: Verified Customer Reviews */}
      <section className="container section-block" id="ulasan">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
          <div>
            <h2 className="section-heading">
              Pengalaman <span className="section-heading-accent">Penyewa Terverifikasi</span>
            </h2>
            <p className="section-subcopy">
              Ulasan asli dari penyewa dengan status transaksi selesai yang telah dimoderasi.
            </p>
          </div>
          <button type="button" className="btn-outline-pill" onClick={() => onNavigate('reservasi')}>
            <span>Tulis Ulasan Saya</span>
            <ArrowRight size={16} aria-hidden="true" />
          </button>
        </div>

        <div className="reviews-grid">
          {reviews.map((u) => (
            <article key={u.id} className="review-card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="badge badge-emerald">
                  <Star size={14} fill="currentColor" aria-hidden="true" />
                  <span>{u.rating} / 5</span>
                </span>
              </div>
              <p style={{ color: 'var(--color-foreground)' }}>{u.komentar}</p>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', color: 'var(--color-muted-foreground)', paddingTop: '8px', borderTop: '1px solid var(--color-border)' }}>
                <strong>{u.nama_pelanggan}</strong>
                <span>{u.kendaraan_label}</span>
              </div>
            </article>
          ))}
        </div>
      </section>

      {/* Section 5: Dark Rounded Operational Trust Bar (Matching Reference) */}
      <section className="container section-block">
        <div className="dark-trust-banner">
          <div>
            <h2 className="section-heading" style={{ color: 'var(--color-on-primary)' }}>
              Butuh Mobil <strong>Hari Ini?</strong>
            </h2>
            <p style={{ color: 'var(--color-muted-on-dark)', marginTop: '8px', maxWidth: '48ch' }}>
              Tim kami siap membantu {bootstrap?.pengaturan?.jam_buka || '07:00'}–{bootstrap?.pengaturan?.jam_tutup || '21:00'} WIB setiap hari, termasuk untuk sewa rombongan dan kebutuhan kantor.
            </p>
            {bootstrap?.pengaturan?.no_wa_admin && (
              <a
                className="btn-emerald-pill"
                style={{ marginTop: '16px' }}
                href={`https://wa.me/${bootstrap.pengaturan.no_wa_admin}?text=${encodeURIComponent(`Halo Admin ${bootstrap.pengaturan.nama_rental || 'DriveFive'}, saya ingin tanya ketersediaan mobil.`)}`}
                target="_blank"
                rel="noreferrer"
              >
                <span>Chat WhatsApp</span>
              </a>
            )}
          </div>

          <div className="trust-seals">
            <div className="trust-seal">
              <Car size={20} color="var(--color-accent)" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Lepas Kunci & Supir</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-muted-on-dark)' }}>Pilih sesuai kebutuhan</div>
              </div>
            </div>
            <div className="trust-seal">
              <Clock size={20} color="var(--color-accent)" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Hitungan per 24 Jam</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-muted-on-dark)' }}>Ambil jam berapa pun</div>
              </div>
            </div>
            <div className="trust-seal">
              <Wallet size={20} color="var(--color-accent)" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Deposit Dikembalikan</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-muted-on-dark)' }}>Saat unit kembali</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <FaqSection cfg={bootstrap?.pengaturan || {}} />
      <LocationSection cfg={bootstrap?.pengaturan || {}} />
      <LegalSection cfg={bootstrap?.pengaturan || {}} />
    </main>
  );
}

function buildFaq(cfg) {
  const rp = (n) => formatRupiah(n ?? 0);
  return [
    ['Dokumen apa saja yang dibutuhkan untuk menyewa?', 'KTP untuk semua penyewa. Untuk Sewa Lepas Kunci juga dibutuhkan SIM A yang masih berlaku. Cukup unggah sekali di halaman profil; petugas memverifikasi sebelum jadwal ambil.'],
    ['Berapa deposit dan kapan dikembalikan?', `Deposit jaminan ${rp(cfg.deposit_jaminan)} diserahkan saat serah terima unit. Saat mobil kembali, deposit dikembalikan utuh, atau dipotong sesuai denda/kerusakan yang tercatat bersama di berita acara.`],
    ['Apakah mobil bisa diantar ke rumah, stasiun, atau bandara?', `Bisa. Centang "Antar" atau "Jemput" saat checkout: antar ${rp(cfg.biaya_antar)}, jemput ${rp(cfg.biaya_jemput)} untuk area ${cfg.area_layanan || 'dalam kota'}. Di luar area tersebut, hubungi kami lewat WhatsApp.`],
    ['Bagaimana hitungan harinya?', 'Sewa dihitung per 24 jam sejak jam ambil. Contoh: ambil Senin 10.00, kembali Selasa 10.00 dihitung 1 hari. Lebih dari itu dibulatkan ke hari berikutnya.'],
    ['Bagaimana kalau saya terlambat mengembalikan?', `Ada toleransi ${cfg.grace_period_menit ?? 60} menit. Setelahnya dikenakan denda ${cfg.persen_denda_per_jam ?? 15}% tarif harian per jam, maksimal ${cfg.persen_cap_denda_harian ?? 125}% per 24 jam. Butuh lebih lama? Ajukan perpanjangan dari menu Reservasi Saya selama jadwal masih kosong.`],
    ['Bagaimana aturan BBM dan pemakaian ke luar kota?', 'Kembalikan mobil dengan level BBM sama seperti saat diambil. Perjalanan ke luar kota diperbolehkan selama masih di Pulau Jawa; beri tahu kami di catatan pemesanan.'],
    ['Bagaimana jika saya membatalkan pesanan?', cfg.kebijakan_refund_teks || 'Pembatalan mengikuti kebijakan refund yang berlaku.'],
    ['Metode pembayaran apa yang tersedia?', 'QRIS, transfer bank/virtual account, dan tunai di kantor. Unit dikunci atas nama Anda selama 30 menit sambil menunggu pembayaran.']
  ];
}

function FaqSection({ cfg }) {
  return (
    <section className="container section-block" id="faq">
      <div className="section-header-center">
        <h2 className="section-heading">
          Pertanyaan yang <span className="section-heading-accent">Sering Ditanyakan</span>
        </h2>
      </div>
      <div className="faq-list">
        {buildFaq(cfg).map(([q, a]) => (
          <details key={q} className="faq-item">
            <summary>{q}</summary>
            <p>{a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}

function LocationSection({ cfg }) {
  const alamat = cfg.alamat_garasi || 'Kota Bandung, Jawa Barat';
  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(alamat)}`;
  return (
    <section className="container section-block" id="lokasi">
      <div className="location-card">
        <div className="stack-md">
          <h2 className="section-heading">
            Lokasi & <span className="section-heading-accent">Jam Layanan</span>
          </h2>
          <p className="icon-line"><MapPin size={18} /><span><strong>Garasi / kantor:</strong> {alamat}</span></p>
          <p className="icon-line"><Clock size={18} /><span><strong>Jam layanan:</strong> setiap hari {cfg.jam_buka || '07:00'}–{cfg.jam_tutup || '21:00'} WIB</span></p>
          <p className="icon-line"><Truck size={18} /><span><strong>Area antar-jemput:</strong> {cfg.area_layanan || 'dalam kota'}</span></p>
          {cfg.no_wa_admin && <p className="icon-line"><MessageCircle size={18} /><span><strong>WhatsApp:</strong> +{cfg.no_wa_admin}</span></p>}
          <a className="btn-outline-pill" href={mapsUrl} target="_blank" rel="noreferrer">
            <span>Buka di Google Maps</span>
            <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
        <iframe
          title={`Peta lokasi ${cfg.nama_rental || 'DriveFive'}`}
          className="location-map"
          src={`https://www.google.com/maps?q=${encodeURIComponent(alamat)}&output=embed`}
          loading="lazy"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </div>
    </section>
  );
}

function LegalSection({ cfg }) {
  const nama = cfg.nama_rental || 'DriveFive';
  return (
    <section className="container section-block legal-block">
      <article id="syarat" className="panel-card stack-md">
        <h2 style={{ fontSize: '1.35rem' }}>Syarat & Ketentuan Sewa</h2>
        <ol className="legal-list">
          <li>Penyewa minimal berusia 18 tahun, memiliki KTP, dan untuk Lepas Kunci memiliki SIM A yang berlaku. Dokumen asli ditunjukkan saat serah terima.</li>
          <li>Reservasi sah setelah pembayaran diterima dan dokumen terverifikasi. Unit dikunci selama 30 menit menunggu pembayaran.</li>
          <li>Deposit jaminan {formatRupiah(cfg.deposit_jaminan ?? 0)} per sewa diserahkan saat serah terima dan dikembalikan saat unit kembali, dikurangi denda, kekurangan BBM, atau biaya kerusakan yang tercatat di berita acara.</li>
          <li>Durasi dihitung per 24 jam. Keterlambatan melewati toleransi {cfg.grace_period_menit ?? 60} menit dikenakan denda {cfg.persen_denda_per_jam ?? 15}% tarif harian per jam (maks. {cfg.persen_cap_denda_harian ?? 125}% per 24 jam).</li>
          <li>Unit dikembalikan dalam kondisi bersih dan level BBM sama seperti saat diambil.</li>
          <li>Kerusakan, kehilangan, denda tilang, dan biaya derek selama masa sewa menjadi tanggung jawab penyewa, kecuali yang ditanggung add-on Proteksi Ekstra (kerusakan ringan maks. Rp 1.000.000).</li>
          <li>Unit dilarang disewakan ulang, digadaikan, dipakai balapan, mengangkut barang terlarang, atau dikemudikan orang yang tidak terdaftar.</li>
          <li>{nama} berhak menolak atau membatalkan sewa bila dokumen tidak valid atau ada indikasi penyalahgunaan, dengan pengembalian dana penuh.</li>
          <li>Pembatalan & refund: {cfg.kebijakan_refund_teks}</li>
        </ol>
      </article>
      <article id="privasi" className="panel-card stack-md">
        <h2 style={{ fontSize: '1.35rem' }}>Kebijakan Privasi</h2>
        <p>{nama} memproses data pribadi sesuai UU No. 27 Tahun 2022 tentang Pelindungan Data Pribadi.</p>
        <ul className="legal-list">
          <li><strong>Data yang dikumpulkan:</strong> nama, email, nomor WhatsApp, nomor dan foto KTP/SIM, riwayat sewa, serta alamat antar-jemput bila dipilih.</li>
          <li><strong>Tujuan:</strong> verifikasi identitas penyewa, pelaksanaan kontrak sewa, penagihan, keamanan armada, dan menghubungi Anda terkait pesanan.</li>
          <li><strong>Penyimpanan:</strong> foto KTP/SIM disimpan di penyimpanan privat yang hanya dapat diakses petugas verifikasi, tidak dibagikan ke pihak lain kecuali diwajibkan hukum.</li>
          <li><strong>Pembayaran:</strong> data kartu/rekening diproses langsung oleh penyedia pembayaran dan tidak disimpan oleh {nama}.</li>
          <li><strong>Masa simpan:</strong> data disimpan selama akun aktif dan paling lama 5 tahun setelah transaksi terakhir untuk keperluan pembukuan.</li>
          <li><strong>Hak Anda:</strong> mengakses, memperbaiki, atau meminta penghapusan data dengan menghubungi admin melalui WhatsApp{cfg.no_wa_admin ? ` +${cfg.no_wa_admin}` : ''}.</li>
        </ul>
      </article>
    </section>
  );
}
