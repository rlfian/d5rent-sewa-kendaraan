import React, { useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Check,
  Clock,
  Fuel,
  Gauge,
  Lock,
  Quote,
  Scale,
  ShieldCheck,
  Star,
  Users,
  X
} from 'lucide-react';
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
    imageAlt: 'Unit city car putih siap sewa lepas kunci di studio D5Rent'
  },
  {
    id: 'dengan_supir',
    label: 'Dengan Supir Profesional',
    title: 'Perjalanan Tenang Tanpa Wajib Punya SIM',
    desc: 'Nikmati perjalanan antar-kota atau agenda padat bersama pengemudi berpengalaman yang dijadwalkan secara atomik bebas bentrok.',
    benefits: [
      'Cukup verifikasi KTP tanpa kewajiban mengunggah SIM penyewa',
      'Penugasan supir tervalidasi bebas bentrok jadwal dan buffer',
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
      'Dokumen Invoice Digital dan Berita Acara Serah Terima ber-QR Code',
      'Diskon otomatis sewa 3+ hari dan 7+ hari serta dukungan kupon promo',
      'Jaminan pengalihan unit setara apabila armada mendadak servis'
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
            <span className="inline-emerald-badge" aria-hidden="true">
              <ArrowUpRight size={20} strokeWidth={2.2} />
            </span>{' '}
            <strong>Setiap Perjalanan</strong>
          </h1>

          <div className="hero-grid">
            <div className="hero-left-col">
              <p className="hero-subtitle">
                Platform sewa kendaraan berbasis 24 jam dengan pencarian ketersediaan akurat, anti double-booking, dan pembayaran simulasi instan.
              </p>
              <a href="#katalog" className="btn-emerald-pill">
                <span>Cari Armada Sekarang</span>
                <span className="cta-arrow-chip" aria-hidden="true">
                  <ArrowRight size={16} strokeWidth={2.2} />
                </span>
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
                alt="Armada SUV modern D5Rent dengan pencahayaan studio emerald"
                width={640}
                height={440}
                className="hero-center-img"
              />
            </div>

            <div className="hero-right-col">
              <div className="hero-pillar">
                <span className="hero-pillar-icon" aria-hidden="true">
                  <Clock size={17} />
                </span>
                <div>
                  <div className="hero-pillar-title">Hitungan 24 Jam & Buffer 3 Jam</div>
                  <p className="hero-pillar-desc">Jeda inspeksi serta cuci otomatis antar-penyewa agar unit selalu prima.</p>
                </div>
              </div>
              <div className="hero-pillar">
                <span className="hero-pillar-icon" aria-hidden="true">
                  <Lock size={17} />
                </span>
                <div>
                  <div className="hero-pillar-title">Kunci Jadwal Anti Double-Booking</div>
                  <p className="hero-pillar-desc">Validasi transaksi atomik database serta penguncian pembayaran 30 menit.</p>
                </div>
              </div>
              <div className="hero-pillar">
                <span className="hero-pillar-icon" aria-hidden="true">
                  <Check size={17} />
                </span>
                <div>
                  <div className="hero-pillar-title">BAST Digital & Invoice QR Code</div>
                  <p className="hero-pillar-desc">Serah terima odometer tercatat jelas beserta simulasi pembayaran lengkap.</p>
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
                <span className="cta-arrow-chip" aria-hidden="true">
                  <ArrowRight size={16} strokeWidth={2.2} />
                </span>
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
            <span className="inline-emerald-badge" aria-hidden="true">
              <ArrowUpRight size={18} />
            </span>{' '}
            dengan <span className="section-heading-accent">D5Rent</span>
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
                <span className="cta-arrow-chip" aria-hidden="true">
                  <ArrowRight size={16} strokeWidth={2.2} />
                </span>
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
                        <span className="cta-arrow-chip" aria-hidden="true">
                          <ArrowRight size={15} strokeWidth={2.2} />
                        </span>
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
              Sistem Andal untuk <strong>Operasional</strong> <span className="section-heading-accent">Tanpa Celah</span>
            </h2>
            <p className="section-subcopy">
              Setiap fitur dirancang sesuai aturan bisnis rental: pencegahan bentrok, verifikasi dokumen aman, dan laporan akurat.
            </p>
          </div>

          <div className="bento-grid">
            <div className="bento-tile bento-span-7">
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '16px', alignItems: 'center' }}>
                <div>
                  <h3 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>Kalender Jadwal & Buffer 3 Jam</h3>
                  <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.94rem' }}>
                    Visualisasi blok waktu setiap armada memastikan jeda cuci dan inspeksi 180 menit terjaga sebelum penyewa berikutnya.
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
                <h3 style={{ fontSize: '1.2rem', marginBottom: '8px' }}>Verifikasi KYC Independen</h3>
                <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.94rem' }}>
                  Pemisahan status KTP dan SIM mencegah pembaruan SIM merusak verifikasi KTP yang sudah sah.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: '8px' }}>
                <span className="badge badge-emerald">KTP & SIM Terlindungi</span>
                <Gauge size={36} color="var(--color-accent-strong)" aria-hidden="true" />
              </div>
            </div>

            <div className="bento-tile bento-span-4">
              <div>
                <h3 style={{ fontSize: '1.15rem', marginBottom: '8px' }}>Tarif Pro-Rata & Kupon</h3>
                <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.92rem' }}>
                  Diskon durasi 3+ atau 7+ hari otomatis terhitung tanpa tumpuk, ditambah kupon promo seperti HEMAT10.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <span className="spec-chip">HEMAT10</span>
                <span className="spec-chip">D5BARU</span>
              </div>
            </div>

            <div className="bento-tile bento-tile-dark bento-span-4">
              <div>
                <h3 style={{ fontSize: '1.15rem', marginBottom: '8px', color: 'var(--color-on-primary)' }}>
                  Privasi & Anti Double-Booking
                </h3>
                <p style={{ fontSize: '0.92rem' }}>
                  Transaksi dikunci secara atomik di database disertai proteksi akses dokumen KTP/SIM privat dan audit log lengkap.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--color-accent-on-dark)', fontWeight: 600 }}>
                <Lock size={22} aria-hidden="true" />
                <span>Database Transactional Lock</span>
              </div>
            </div>

            <div className="bento-tile bento-span-4">
              <div>
                <h3 style={{ fontSize: '1.15rem', marginBottom: '8px' }}>BAST & Pengembalian Presisi</h3>
                <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.92rem' }}>
                  Pencatatan odometer, level BBM baku, toleransi keterlambatan 60 menit, dan denda otomatis 15% per jam.
                </p>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--color-accent-strong)', fontWeight: 600 }}>
                <Fuel size={20} aria-hidden="true" />
                <span>Check-out & Check-in Terukur</span>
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
                <span className="check-badge" aria-hidden="true">
                  <Quote size={14} />
                </span>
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
              Standar <strong>Operasional</strong>{' '}
              <span className="inline-emerald-badge" aria-hidden="true">
                <ShieldCheck size={18} />
              </span>{' '}
              Kelompok D5
            </h2>
            <p style={{ color: 'var(--color-muted-on-dark)', marginTop: '8px', maxWidth: '48ch' }}>
              Seluruh fitur wajib terhubung langsung ke basis data transaksi serta siap diuji melalui panel pelanggan dan pengelola.
            </p>
          </div>

          <div className="trust-seals">
            <div className="trust-seal">
              <Users size={20} color="var(--color-accent)" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>2 Peran RBAC</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-muted-on-dark)' }}>Pelanggan & Pengelola</div>
              </div>
            </div>
            <div className="trust-seal">
              <Clock size={20} color="var(--color-accent)" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Model 24 Jam</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-muted-on-dark)' }}>Plus Buffer 180 Menit</div>
              </div>
            </div>
            <div className="trust-seal">
              <ShieldCheck size={20} color="var(--color-accent)" aria-hidden="true" />
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.95rem' }}>Validasi Ketat</div>
                <div style={{ fontSize: '0.8rem', color: 'var(--color-muted-on-dark)' }}>Tanggal & Odometer</div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
