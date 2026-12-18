import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  FileText,
  Lock,
  MessageCircle,
  Printer,
  ShieldCheck,
  Star,
  UserCheck
} from './Icons';
import { apiRequest, serverNow } from '../utils/api';
import { BrandLogo } from './BrandLogo';
import {
  buildWaLink,
  formatRupiah,
  formatWib,
  localWibInputToIso,
  STATUS_LABELS,
  toLocalInputWib,
  isRefund,
  labelMetode,
  labelStatusBayar,
  labelTagihan
} from '../utils/format';
import QrCodeSvg from './QrCodeSvg';

export function AuthView({ mode, onChangeMode, onSuccess, onNotify, resetParams = null, showDemo = false }) {
  const [form, setForm] = useState({ nama: '', email: resetParams?.email || '', password: '', no_hp: '', new_password: '', setuju_privasi: false });
  const hasResetToken = Boolean(resetParams?.token);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Validation runs here (the form is noValidate) so every problem shows as a clear message
  // in Indonesian above the form, and the cursor jumps to the field that needs fixing.
  const validate = () => {
    const email = form.email.trim();
    if (mode === 'register') {
      if (!form.nama.trim()) return ['auth-nama', 'Nama lengkap wajib diisi.'];
      if (form.no_hp.replace(/\D/g, '').length < 10) return ['auth-hp', 'Nomor WhatsApp minimal 10 digit, misalnya 081234567890.'];
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return ['auth-email', 'Format email belum benar, misalnya nama@gmail.com.'];
    if (mode === 'login' && !form.password) return ['auth-pass', 'Password wajib diisi.'];
    if (mode === 'register') {
      if (form.password.length < 8) return ['auth-pass', `Password minimal 8 karakter (sekarang ${form.password.length}).`];
      if (!form.setuju_privasi) return ['auth-privasi', 'Centang persetujuan Syarat & Ketentuan dan Kebijakan Privasi untuk mendaftar.'];
    }
    if (mode === 'reset' && hasResetToken && form.new_password.length < 8) {
      return ['auth-new-pass', `Password baru minimal 8 karakter (sekarang ${form.new_password.length}).`];
    }
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    const invalid = validate();
    if (invalid) {
      setError(invalid[1]);
      document.getElementById(invalid[0])?.focus();
      return;
    }
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await apiRequest('/api/auth/login', {
          method: 'POST',
          body: { email: form.email, password: form.password }
        });
        onSuccess(res);
      } else if (mode === 'register') {
        const res = await apiRequest('/api/auth/register', {
          method: 'POST',
          body: { nama: form.nama, email: form.email, password: form.password, no_hp: form.no_hp, setuju_privasi: form.setuju_privasi }
        });
        onSuccess(res);
      } else if (hasResetToken) {
        const res = await apiRequest('/api/auth/reset-password', {
          method: 'POST',
          body: { email: form.email, token: resetParams.token, new_password: form.new_password }
        });
        onNotify(res.message, 'success');
        window.history.replaceState(null, '', '/');
        onChangeMode('login');
      } else {
        const res = await apiRequest('/api/auth/forgot-password', {
          method: 'POST',
          body: { email: form.email }
        });
        onNotify(res.message, 'success');
        onChangeMode('login');
      }
    } catch (err) {
      setError(err.message);
      if (err.code === 'ACCOUNT_NOT_CLAIMED' || err.code === 'WALKIN_ACCOUNT_EXISTS') {
        onChangeMode('reset');
      }
    } finally {
      setLoading(false);
    }
  };

  // Demo sign-in goes through the server (active only in demo mode); no password lives here.
  const quickLogin = async (akun) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/auth/demo-login', { method: 'POST', body: { akun } });
      onSuccess(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="container section-block" style={{ maxWidth: '540px' }}>
      <div className="panel-card">
        <h1 style={{ fontSize: '1.6rem', marginBottom: '8px' }}>
          {mode === 'login' ? 'Masuk ke Akun DriveFive' : mode === 'register' ? 'Daftar Akun Pelanggan' : 'Atur atau Klaim Password'}
        </h1>
        <p style={{ color: 'var(--color-muted-foreground)', marginBottom: '20px', fontSize: '0.94rem' }}>
          Akses pencarian 24 jam, pemesanan, pembayaran simulasi, dan pengelola armada.
        </p>

        <div className="tabs-row" style={{ justifyContent: 'flex-start', marginBottom: '20px' }}>
          <button type="button" className={`tab-btn ${mode === 'login' ? 'active' : ''}`} onClick={() => onChangeMode('login')}>
            Masuk
          </button>
          <button type="button" className={`tab-btn ${mode === 'register' ? 'active' : ''}`} onClick={() => onChangeMode('register')}>
            Daftar Baru
          </button>
          <button type="button" className={`tab-btn ${mode === 'reset' ? 'active' : ''}`} onClick={() => onChangeMode('reset')}>
            Klaim / Reset Password
          </button>
        </div>

        {error && (
          <div className="alert-banner alert-error" role="alert" aria-live="assertive" style={{ marginBottom: '16px' }}>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {mode === 'register' && (
            <>
              <div className="field-group">
                <label htmlFor="auth-nama" className="field-label">Nama Lengkap</label>
                <input id="auth-nama" className="input-control" value={form.nama} onChange={(e) => setForm({ ...form, nama: e.target.value })} required />
              </div>
              <div className="field-group">
                <label htmlFor="auth-hp" className="field-label">Nomor WhatsApp / HP</label>
                <input id="auth-hp" className="input-control" placeholder="081234567890" value={form.no_hp} onChange={(e) => setForm({ ...form, no_hp: e.target.value })} required />
              </div>
            </>
          )}

          <div className="field-group">
            <label htmlFor="auth-email" className="field-label">Email</label>
            <input id="auth-email" type="email" className="input-control" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </div>

          {mode !== 'reset' && (
            <div className="field-group">
              <label htmlFor="auth-pass" className="field-label">Password{mode === 'register' ? ' (min 8 karakter)' : ''}</label>
              <input id="auth-pass" type="password" autoComplete={mode === 'register' ? 'new-password' : 'current-password'} className="input-control" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required minLength={mode === 'register' ? 8 : undefined} aria-describedby={mode === 'register' ? 'auth-pass-hint' : undefined} />
              {mode === 'register' && (
                <span id="auth-pass-hint" className="muted-sm" style={{ color: form.password && form.password.length < 8 ? 'var(--color-destructive)' : undefined }}>
                  {form.password.length}/8 karakter minimum
                </span>
              )}
            </div>
          )}
          {mode === 'register' && (
            <label htmlFor="auth-privasi" className="check-row">
              <input id="auth-privasi" type="checkbox" required checked={form.setuju_privasi} onChange={(e) => setForm({ ...form, setuju_privasi: e.target.checked })} />
              <span style={{ fontSize: '0.88rem' }}>
                Saya menyetujui <a href="/#syarat" target="_blank" rel="noreferrer">Syarat & Ketentuan</a> dan{' '}
                <a href="/#privasi" target="_blank" rel="noreferrer">Kebijakan Privasi</a>, termasuk pemrosesan foto KTP/SIM untuk verifikasi sewa.
              </span>
            </label>
          )}
          {mode === 'reset' && hasResetToken && (
            <div className="field-group">
              <label htmlFor="auth-new-pass" className="field-label">Password Baru (min 8 karakter)</label>
              <input id="auth-new-pass" type="password" autoComplete="new-password" className="input-control" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} required minLength={8} />
            </div>
          )}
          {mode === 'reset' && !hasResetToken && (
            <div className="alert-banner alert-info" style={{ fontSize: '0.86rem' }}>
              <span>Masukkan email akun Anda. Pengelola akan memverifikasi identitas Anda lalu mengirim tautan atur password sekali pakai ke WhatsApp Anda (berlaku 24 jam). Cara ini juga dipakai untuk mengklaim akun dari transaksi loket.</span>
            </div>
          )}

          <button type="submit" className="btn-emerald-pill" disabled={loading}>
            <span>{loading ? 'Memproses...' : mode === 'login' ? 'Masuk Sekarang' : mode === 'register' ? 'Buat Akun Pelanggan' : hasResetToken ? 'Simpan Password Baru' : 'Minta Tautan Atur Password'}</span>
          </button>
        </form>

        {showDemo && (
        <div style={{ marginTop: '24px', paddingTop: '18px', borderTop: '1px solid var(--color-border)' }}>
          <p style={{ fontSize: '0.85rem', fontWeight: 600, marginBottom: '10px', color: 'var(--color-muted-foreground)' }}>
            Akun Pelanggan Demo:
          </p>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <button type="button" className="btn-outline-pill" onClick={() => quickLogin('budi')} disabled={loading}>
              Demo Verified: Budi
            </button>
            <button type="button" className="btn-outline-pill" onClick={() => quickLogin('siti')} disabled={loading}>
              Demo KYC: Siti
            </button>
          </div>
        </div>
        )}
      </div>
    </main>
  );
}

export function CheckoutView({ vehicle, initialStart, initialEnd, user, bootstrap, onBack, onCreated, onGoProfile }) {
  const [mulai, setMulai] = useState(initialStart);
  const [selesai, setSelesai] = useState(initialEnd);
  const [denganSupir, setDenganSupir] = useState(false);
  const [kodePromo, setKodePromo] = useState('');
  const [catatan, setCatatan] = useState('');
  const [antar, setAntar] = useState(false);
  const [alamatAntar, setAlamatAntar] = useState('');
  const [jemput, setJemput] = useState(false);
  const [alamatJemput, setAlamatJemput] = useState('');
  const [addons, setAddons] = useState([]);
  const [setujuSk, setSetujuSk] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const addonKatalog = bootstrap?.addon_katalog || [];
  const cfg = bootstrap?.pengaturan || {};
  const toggleAddon = (kode) => setAddons((list) => (list.includes(kode) ? list.filter((k) => k !== kode) : [...list, kode]));
  const [estimate, setEstimate] = useState(null);
  const [error, setError] = useState('');
  const [errorCode, setErrorCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const TIME_ERRORS = ['INVALID_DATE', 'MIN_DURATION', 'START_IN_PAST', 'PAST_START', 'INVALID_START', 'OUTSIDE_HOURS', 'MAX_ADVANCE', 'SCHEDULE_CONFLICT'];

  const loadEstimate = async () => {
    setError('');
    try {
      const data = await apiRequest('/api/reservasi/estimasi-harga', {
        method: 'POST',
        body: {
          kendaraan_id: vehicle.id,
          waktu_mulai: localWibInputToIso(mulai),
          waktu_selesai: localWibInputToIso(selesai),
          dengan_supir: denganSupir,
          kode_promo: kodePromo,
          layanan_antar: antar,
          layanan_jemput: jemput,
          addons
        }
      });
      setEstimate(data);
    } catch (err) {
      setError(err.message);
      setErrorCode(err.code || '');
      setEstimate(null);
    }
  };

  useEffect(() => {
    if (vehicle && mulai && selesai) loadEstimate();
  }, [vehicle?.id, mulai, selesai, denganSupir, antar, jemput, addons.join(',')]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiRequest('/api/reservasi', {
        method: 'POST',
        body: {
          kendaraan_id: vehicle.id,
          waktu_mulai: localWibInputToIso(mulai),
          waktu_selesai: localWibInputToIso(selesai),
          dengan_supir: denganSupir,
          kode_promo: kodePromo,
          catatan_pelanggan: catatan,
          layanan_antar: antar,
          alamat_antar: alamatAntar,
          layanan_jemput: jemput,
          alamat_jemput: alamatJemput,
          addons,
          setuju_sk: setujuSk
        }
      });
      onCreated(res.reservasi);
    } catch (err) {
      setError(err.message);
      setErrorCode(err.code || '');
    } finally {
      setSubmitting(false);
    }
  };

  const resetNow = () => {
    const now = new Date();
    const tomorrow = new Date(now.getTime() + 24 * 3600_000);
    setMulai(toLocalInputWib(now));
    setSelesai(toLocalInputWib(tomorrow));
  };

  const simMissing = !denganSupir && user && user.status_sim !== 'terverifikasi';
  const ktpMissing = user && user.status_ktp !== 'terverifikasi';

  return (
    <main className="container section-block">
      <div style={{ marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <h1 style={{ fontSize: '1.75rem' }}>Konfirmasi Checkout Sewa</h1>
        <button type="button" className="btn-outline-pill" onClick={onBack}>Kembali ke Katalog</button>
      </div>

      <div className="showcase-split">
        <form className="panel-card" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', gap: '16px', alignItems: 'center' }}>
            <img src={vehicle.foto_utama_url} alt={`${vehicle.merk} ${vehicle.model}`} width={140} height={94} style={{ borderRadius: '12px', objectFit: 'cover' }} />
            <div>
              <span className="badge badge-emerald">{vehicle.nama_kategori}</span>
              <h2 style={{ fontSize: '1.25rem', marginTop: '6px' }}>{vehicle.merk} {vehicle.model}</h2>
              <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.88rem' }}>{vehicle.plat_nomor} / {vehicle.transmisi === 'matic' ? 'Matic' : 'Manual'}</p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '12px' }}>
            <div className="field-group">
              <label htmlFor="co-mulai" className="field-label">Waktu Mulai (WIB)</label>
              <input id="co-mulai" type="datetime-local" className="input-control" value={mulai} onChange={(e) => setMulai(e.target.value)} required />
            </div>
            <div className="field-group">
              <label htmlFor="co-selesai" className="field-label">Waktu Selesai (WIB)</label>
              <input id="co-selesai" type="datetime-local" className="input-control" value={selesai} onChange={(e) => setSelesai(e.target.value)} required />
            </div>
          </div>

          {estimate && !estimate.isKelipatan24 && (
            <div className="alert-banner alert-warning">
              <span>Durasi bukan kelipatan pas 24 jam, sehingga dibulatkan menjadi {estimate.durasiHari} hari sewa.</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <button type="button" className={`tab-btn ${!denganSupir ? 'active' : ''}`} onClick={() => setDenganSupir(false)}>
              Lepas Kunci
            </button>
            <button type="button" className={`tab-btn ${denganSupir ? 'active' : ''}`} onClick={() => setDenganSupir(true)}>
              Dengan Supir ({bootstrap?.supir_tersedia_count || 0} siap)
            </button>
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'flex-end' }}>
            <div className="field-group" style={{ flex: 1 }}>
              <label htmlFor="co-promo" className="field-label">Kode Kupon Promo (Opsional, misalnya HEMAT10 / DRIVEBARU)</label>
              <input id="co-promo" className="input-control" value={kodePromo} onChange={(e) => setKodePromo(e.target.value)} placeholder="Masukkan kode promo" />
            </div>
            <button type="button" className="btn-outline-pill" onClick={loadEstimate}>Terapkan</button>
          </div>

          <fieldset className="field-group" style={{ border: 0, padding: 0, margin: 0, gap: '10px' }}>
            <legend className="field-label">Antar-Jemput Unit (area {cfg.area_layanan || 'dalam kota'})</legend>
            <label htmlFor="co-antar" className="check-row">
              <input id="co-antar" type="checkbox" checked={antar} onChange={(e) => setAntar(e.target.checked)} />
              <span>Antar unit ke alamat saya (+{formatRupiah(cfg.biaya_antar ?? 0)})</span>
            </label>
            {antar && (
              <input aria-label="Alamat antar" className="input-control" value={alamatAntar} onChange={(e) => setAlamatAntar(e.target.value)} placeholder="Alamat lengkap, patokan, atau nama stasiun/bandara" required minLength={10} maxLength={300} />
            )}
            <label htmlFor="co-jemput" className="check-row">
              <input id="co-jemput" type="checkbox" checked={jemput} onChange={(e) => setJemput(e.target.checked)} />
              <span>Jemput unit dari alamat saya saat selesai (+{formatRupiah(cfg.biaya_jemput ?? 0)})</span>
            </label>
            {jemput && (
              <input aria-label="Alamat jemput" className="input-control" value={alamatJemput} onChange={(e) => setAlamatJemput(e.target.value)} placeholder="Alamat pengembalian unit" required minLength={10} maxLength={300} />
            )}
            {!antar && !jemput && <span className="muted-sm">Tanpa antar-jemput, unit diambil dan dikembalikan di garasi: {cfg.alamat_garasi}.</span>}
          </fieldset>

          {addonKatalog.length > 0 && (
            <fieldset className="field-group" style={{ border: 0, padding: 0, margin: 0, gap: '10px' }}>
              <legend className="field-label">Layanan Tambahan (Opsional)</legend>
              {addonKatalog.map((a) => (
                <label key={a.kode} htmlFor={`co-addon-${a.kode}`} className="check-row">
                  <input id={`co-addon-${a.kode}`} type="checkbox" checked={addons.includes(a.kode)} onChange={() => toggleAddon(a.kode)} />
                  <span>{a.nama} (+{formatRupiah(a.harga)}{a.per_hari ? ' / hari' : ''})</span>
                </label>
              ))}
            </fieldset>
          )}

          <div className="field-group">
            <label htmlFor="co-note" className="field-label">Catatan Perjalanan (Opsional)</label>
            <input id="co-note" className="input-control" value={catatan} onChange={(e) => setCatatan(e.target.value)} placeholder="Misal: penjemputan di stasiun atau kebutuhan bagasi" />
          </div>

          {(ktpMissing || simMissing) && (
            <div className="alert-banner alert-info">
              <span>
                Status dokumen Anda saat ini ({ktpMissing ? 'KTP belum terverifikasi' : 'KTP terverifikasi'}{!denganSupir && simMissing ? ', SIM belum terverifikasi untuk Lepas Kunci' : ''}). Anda tetap dapat memesan dan mengunci unit; status menjadi Menunggu Verifikasi KYC setelah bayar.
              </span>
              <button type="button" className="btn-outline-pill" onClick={onGoProfile}>Lengkapi KYC</button>
            </div>
          )}

          {error && (
            <div className="alert-banner alert-error" role="alert">
              <span>{error}</span>
              {['UNPAID_FINE_EXISTS', 'UNPAID_FINE', 'MAX_PENDING', 'MAX_PENDING_EXCEEDED', 'HOARDING_LIMIT'].includes(errorCode) || /tagihan|menunggu pembayaran/i.test(error) ? (
                <button type="button" className="btn-outline-pill" onClick={onGoProfile}>Lihat Reservasi Saya</button>
              ) : errorCode === 'SCHEDULE_CONFLICT' || /bertabrakan|bentrok/i.test(error) ? (
                <button type="button" className="btn-outline-pill" onClick={onBack}>Pilih Unit Lain</button>
              ) : TIME_ERRORS.includes(errorCode) || /waktu|tanggal|durasi|jadwal/i.test(error) ? (
                <button type="button" className="btn-outline-pill" onClick={resetNow}>Reset ke Sekarang</button>
              ) : null}
            </div>
          )}

          <label htmlFor="co-sk" className="check-row">
            <input id="co-sk" type="checkbox" checked={setujuSk} onChange={(e) => setSetujuSk(e.target.checked)} required />
            <span>
              Saya telah membaca dan menyetujui{' '}
              <button type="button" className="link-btn" onClick={() => setShowTerms((v) => !v)} aria-expanded={showTerms}>Syarat & Ketentuan Sewa</button>
              , termasuk deposit jaminan, denda keterlambatan, dan tanggung jawab atas kerusakan.
            </span>
          </label>
          {showTerms && <RentalTermsSummary cfg={cfg} />}

          <button type="submit" className="btn-emerald-pill" disabled={submitting || !estimate || !setujuSk}>
            <span>{submitting ? 'Mengunci Unit & Membuat Reservasi...' : 'Buat Reservasi & Kunci Unit 30 Menit'}</span>
          </button>
        </form>

        <aside className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <h2 style={{ fontSize: '1.25rem' }}>Rincian Biaya & Aturan Kontrak</h2>
          {estimate ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', fontSize: '0.95rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Tarif Dasar ({estimate.durasiHari} hari x {formatRupiah(estimate.tarifHarian)})</span>
                <strong className="tabular-nums">{formatRupiah(estimate.biayaDasar)}</strong>
              </div>
              {estimate.peakPenyesuaian > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-warning)' }}>
                  <span>Penyesuaian Musim Puncak (blok 12+ jam)</span>
                  <strong className="tabular-nums">+{formatRupiah(estimate.peakPenyesuaian)}</strong>
                </div>
              )}
              {estimate.diskonDurasiNilai < 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-accent-strong)' }}>
                  <span>{estimate.diskonDurasiNama}</span>
                  <strong className="tabular-nums">{formatRupiah(estimate.diskonDurasiNilai)}</strong>
                </div>
              )}
              {estimate.biayaSupir > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Layanan Supir ({estimate.durasiHari} hari)</span>
                  <strong className="tabular-nums">+{formatRupiah(estimate.biayaSupir)}</strong>
                </div>
              )}
              {estimate.diskonKupon > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--color-accent-strong)' }}>
                  <span>Potongan Promo ({estimate.kupon?.kode_promo})</span>
                  <strong className="tabular-nums">-{formatRupiah(estimate.diskonKupon)}</strong>
                </div>
              )}
              {estimate.kuponError && <div className="alert-banner alert-warning">{estimate.kuponError}</div>}
              {estimate.biayaAntar > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Antar Unit</span>
                  <strong className="tabular-nums">+{formatRupiah(estimate.biayaAntar)}</strong>
                </div>
              )}
              {estimate.biayaJemput > 0 && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Jemput Unit</span>
                  <strong className="tabular-nums">+{formatRupiah(estimate.biayaJemput)}</strong>
                </div>
              )}
              {(estimate.addonLines || []).map((a) => (
                <div key={a.kode} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{a.nama}{a.per_hari ? ` (${estimate.durasiHari} hari)` : ''}</span>
                  <strong className="tabular-nums">+{formatRupiah(a.subtotal)}</strong>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', paddingTop: '12px', borderTop: '2px solid var(--color-border)', fontSize: '1.15rem' }}>
                <strong>Total Dibayar Sekarang</strong>
                <strong className="tabular-nums" style={{ color: 'var(--color-accent-strong)' }}>{formatRupiah(estimate.totalBiayaSewa)}</strong>
              </div>
              {estimate.depositJaminan > 0 && (
                <div className="alert-banner alert-info">
                  <span>
                    <strong>Deposit jaminan {formatRupiah(estimate.depositJaminan)}</strong> dibayar terpisah saat serah terima unit dan
                    dikembalikan utuh saat unit kembali tanpa denda atau kerusakan.
                  </span>
                </div>
              )}
            </div>
          ) : (
            <p style={{ color: 'var(--color-muted-foreground)' }}>Pilih waktu mulai dan selesai minimal 24 jam untuk melihat rincian harga.</p>
          )}

          <div style={{ backgroundColor: 'var(--color-surface-subtle)', borderRadius: '12px', padding: '16px', fontSize: '0.88rem', color: 'var(--color-muted-foreground)' }}>
            <strong style={{ color: 'var(--color-foreground)', display: 'block', marginBottom: '6px' }}>Ketentuan Keterlambatan & Penguncian:</strong>
            <p>Toleransi keterlambatan {bootstrap?.pengaturan?.grace_period_menit || 60} menit. Melewati toleransi dikenakan denda {bootstrap?.pengaturan?.persen_denda_per_jam || 15}% per jam (maks {bootstrap?.pengaturan?.persen_cap_denda_harian || 125}% per 24 jam) dari tarif kontrak.</p>
          </div>
        </aside>
      </div>
    </main>
  );
}

// Short, plain-language rental terms shown at checkout. The full text lives on the landing page.
function RentalTermsSummary({ cfg }) {
  return (
    <div className="panel-card" style={{ fontSize: '0.88rem', background: 'var(--color-surface-subtle)' }}>
      <ol style={{ paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <li>Penyewa wajib menunjukkan KTP asli; untuk Lepas Kunci juga SIM A aktif. Data dipakai hanya untuk verifikasi sewa.</li>
        <li>Deposit jaminan {formatRupiah(cfg.deposit_jaminan ?? 0)} diserahkan saat serah terima dan dikembalikan saat unit kembali, dikurangi denda atau biaya kerusakan bila ada.</li>
        <li>Keterlambatan melewati {cfg.grace_period_menit ?? 60} menit dikenakan denda {cfg.persen_denda_per_jam ?? 15}% tarif harian per jam (maks. {cfg.persen_cap_denda_harian ?? 125}% per 24 jam).</li>
        <li>Unit dikembalikan dengan level BBM sama seperti saat diambil; kekurangan BBM ditagihkan.</li>
        <li>Kerusakan, kehilangan, atau tilang selama masa sewa menjadi tanggung jawab penyewa. Add-on Proteksi Ekstra menanggung kerusakan ringan maks. Rp 1 jt.</li>
        <li>Unit dilarang dipindahtangankan, disewakan ulang, dipakai balap, atau membawa muatan terlarang.</li>
        <li>{cfg.kebijakan_refund_teks}</li>
      </ol>
    </div>
  );
}

// Loads Midtrans snap.js once per page.
let snapLoader = null;
function loadSnap(src, clientKey) {
  if (window.snap) return Promise.resolve(window.snap);
  if (!snapLoader) {
    snapLoader = new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.setAttribute('data-client-key', clientKey);
      el.onload = () => resolve(window.snap);
      el.onerror = () => {
        snapLoader = null;
        reject(new Error('Gagal memuat halaman pembayaran Midtrans. Periksa koneksi internet.'));
      };
      document.head.appendChild(el);
    });
  }
  return snapLoader;
}

export function PaymentAndInvoiceView({ reservation, bootstrap, onUpdated, onBack }) {
  const payCfg = bootstrap?.pembayaran || { mode: 'simulasi' };
  const isGateway = payCfg.mode === 'midtrans' || payCfg.mode === 'duitku';
  const isDuitku = payCfg.mode === 'duitku';
  const gatewayName = isDuitku ? 'Duitku' : 'Midtrans';
  const [orderId, setOrderId] = useState('');
  const [info, setInfo] = useState('');
  const [metode, setMetode] = useState('qris');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [nowMs, setNowMs] = useState(serverNow());

  const pendingExt = reservation.perpanjangan?.find((e) => e.status_perpanjangan === 'menunggu_pembayaran');
  const unpaidFine = reservation.pengembalian?.status_pelunasan_tambahan === 'belum_lunas';
  const jenisTagihan = unpaidFine ? 'denda_pengembalian' : pendingExt ? 'perpanjangan_sewa' : 'sewa_awal';
  const amountDue = unpaidFine ? reservation.pengembalian.total_tagihan_tambahan : pendingExt ? pendingExt.biaya_tambahan : reservation.total_biaya_sewa;
  const isWaitingPay = reservation.status_reservasi === 'menunggu_pembayaran' || Boolean(pendingExt) || unpaidFine;

  useEffect(() => {
    const id = setInterval(() => setNowMs(serverNow()), 1000);
    return () => clearInterval(id);
  }, []);

  const deadlineIso = pendingExt ? pendingExt.batas_bayar : reservation.batas_bayar;
  const remSec = Math.max(0, Math.floor((new Date(deadlineIso).getTime() - nowMs) / 1000));
  const remLabel = `${String(Math.floor(remSec / 60)).padStart(2, '0')}:${String(remSec % 60).padStart(2, '0')}`;

  const simulate = async (hasil) => {
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/pembayaran/simulasi', {
        method: 'POST',
        body: {
          reservasi_id: reservation.id,
          perpanjangan_id: pendingExt ? pendingExt.id : null,
          jenis_tagihan: jenisTagihan,
          metode_simulasi: metode,
          hasil,
          idempotency_key: hasil === 'lunas' ? `ui-${jenisTagihan}-${reservation.id}-${pendingExt?.id || 0}` : null
        }
      });
      onUpdated(res.reservasi);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const checkStatus = async (id = orderId, { quiet = false } = {}) => {
    if (!id) return;
    setLoading(true);
    try {
      const res = await apiRequest(isDuitku ? '/api/pembayaran/duitku/cek' : '/api/pembayaran/midtrans/cek', { method: 'POST', body: { order_id: id } });
      if (res.state === 'lunas' && res.reservasi) {
        setInfo('');
        onUpdated(res.reservasi);
      } else if (res.state === 'perlu_refund') {
        setInfo('Pembayaran diterima, tetapi tagihan sudah tidak berlaku. Admin akan memproses refund; hubungi Admin via WhatsApp.');
      } else if (res.state === 'gagal') {
        setInfo('Pembayaran gagal atau dibatalkan. Silakan coba lagi.');
      } else if (!quiet) {
        setInfo('Pembayaran belum diterima. Jika memilih Virtual Account/transfer, selesaikan pembayaran lalu tekan Cek Status.');
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  // Duitku: create the invoice, then go to Duitku's hosted payment page. Duitku sends the
  // customer back to /?pembayaran=duitku&merchantOrderId=..., where App re-checks the status.
  const payWithDuitku = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/pembayaran/duitku/invoice', {
        method: 'POST',
        body: { reservasi_id: reservation.id, jenis_tagihan: jenisTagihan, perpanjangan_id: pendingExt ? pendingExt.id : null }
      });
      setOrderId(res.order_id);
      window.location.assign(res.payment_url);
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const payWithMidtrans = async () => {
    setError('');
    setInfo('');
    setLoading(true);
    try {
      const res = await apiRequest('/api/pembayaran/midtrans/token', {
        method: 'POST',
        body: { reservasi_id: reservation.id, jenis_tagihan: jenisTagihan, perpanjangan_id: pendingExt ? pendingExt.id : null }
      });
      setOrderId(res.order_id);
      const snap = await loadSnap(payCfg.snap_js, payCfg.client_key);
      setLoading(false);
      snap.pay(res.token, {
        onSuccess: () => checkStatus(res.order_id),
        onPending: () => checkStatus(res.order_id),
        onError: () => setInfo('Pembayaran gagal diproses Midtrans. Silakan coba lagi.'),
        onClose: () => checkStatus(res.order_id, { quiet: true })
      });
    } catch (err) {
      setError(err.message);
      setLoading(false);
    }
  };

  const waUrl = buildWaLink(
    bootstrap?.pengaturan?.no_wa_admin,
    `Halo Admin DriveFive, saya ingin konfirmasi reservasi kode ${reservation.kode_booking} untuk unit ${reservation.kendaraan?.merk} ${reservation.kendaraan?.model}.`
  );

  return (
    <main className="container section-block">
      <div className="no-print" style={{ marginBottom: '20px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <h1 style={{ fontSize: '1.75rem' }}>{isGateway ? 'Pembayaran & Invoice Digital' : 'Pembayaran Simulasi & Invoice Digital'}</h1>
        <button type="button" className="btn-outline-pill" onClick={onBack}>Kembali ke Riwayat</button>
      </div>

      {error && <div className="alert-banner alert-error" role="alert" style={{ marginBottom: '16px' }}>{error}</div>}

      <div className="showcase-split">
        {isWaitingPay && (
          <section className="panel-card no-print" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ fontSize: '1.25rem' }}>{isGateway ? 'Pembayaran' : 'Simulator Pembayaran'} ({jenisTagihan.replace('_', ' ')})</h2>
              {!unpaidFine && <span className="badge badge-amber tabular-nums">Batas Waktu {remLabel}</span>}
            </div>

            <div style={{ padding: '16px', borderRadius: '12px', backgroundColor: 'var(--color-surface-subtle)' }}>
              <div style={{ fontSize: '0.88rem', color: 'var(--color-muted-foreground)' }}>Total Tagihan</div>
              <div className="tabular-nums" style={{ fontSize: '1.85rem', fontWeight: 700, color: 'var(--color-foreground)' }}>
                {formatRupiah(amountDue)}
              </div>
            </div>

            {isGateway ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {info && <div className="alert-banner alert-warning" role="status"><span>{info}</span></div>}
                <button type="button" className="btn-emerald-pill" disabled={loading || (!unpaidFine && remSec === 0)} onClick={isDuitku ? payWithDuitku : payWithMidtrans}>
                  <span>{loading ? 'Memproses...' : 'Bayar Sekarang'}</span>
                </button>
                {orderId && (
                  <button type="button" className="btn-outline-pill" disabled={loading} onClick={() => checkStatus()}>
                    Cek Status Pembayaran
                  </button>
                )}
                <p className="muted-sm">
                  QRIS, Virtual Account bank, e-wallet, dan kartu diproses aman oleh {gatewayName}
                  {payCfg.is_production ? '.' : ` (mode sandbox: gunakan data uji ${gatewayName}, tidak ada uang sungguhan).`}
                </p>
              </div>
            ) : (
              <>
            <div className="field-group">
                  <label htmlFor="sim-metode" className="field-label">Pilih Metode Simulasi</label>
                  <select id="sim-metode" className="select-control" value={metode} onChange={(e) => setMetode(e.target.value)}>
                    <option value="qris">QRIS Instan</option>
                    <option value="virtual_account">Virtual Account Bank</option>
                    <option value="transfer_bank">Transfer Bank Manual</option>
                  </select>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <button type="button" className="btn-emerald-pill" disabled={loading} onClick={() => simulate('lunas')}>
                    <span>Simulasi Bayar Berhasil</span>
                  </button>
                  <button type="button" className="btn-outline-pill" disabled={loading} onClick={() => simulate('gagal')}>
                    Simulasi Bayar Gagal
                  </button>
                  {jenisTagihan === 'sewa_awal' && (
                    <button type="button" className="btn-danger-pill" disabled={loading} onClick={() => simulate('expired')}>
                      Simulasi Kedaluwarsa
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* Printable Digital Invoice + QR */}
        <section className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="invoice-brand">
            <BrandLogo name={bootstrap?.pengaturan?.nama_rental || 'DriveFive'} size={30} />
            <span className="muted-sm">Invoice Digital</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
            <div>
              <span className="badge badge-emerald">{STATUS_LABELS[reservation.status_reservasi]}</span>
              <h2 style={{ fontSize: '1.3rem', marginTop: '8px' }} className="mono">{reservation.kode_booking}</h2>
              <p style={{ color: 'var(--color-muted-foreground)', fontSize: '0.88rem' }}>
                {reservation.kendaraan?.merk} {reservation.kendaraan?.model} ({reservation.kendaraan?.plat_nomor})
              </p>
            </div>
            <QrCodeSvg value={`DRIVEFIVE:${reservation.kode_booking}`} size={96} />
          </div>

          <div style={{ fontSize: '0.92rem', display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '12px', borderTop: '1px solid var(--color-border)' }}>
            <div><strong>Penyewa:</strong> {reservation.pelanggan?.nama} ({reservation.pelanggan?.no_hp})</div>
            <div><strong>Jadwal Ambil:</strong> {formatWib(reservation.waktu_mulai)}</div>
            <div><strong>Jadwal Kembali:</strong> {formatWib(reservation.waktu_selesai)}</div>
            <div><strong>Layanan:</strong> {reservation.dengan_supir ? `Dengan Supir (${reservation.supir?.nama || 'Ditugaskan'})` : 'Lepas Kunci'}</div>
            <div><strong>Total Sewa Kontrak:</strong> <span className="tabular-nums">{formatRupiah(reservation.total_biaya_sewa)}</span></div>
            {reservation.layanan_antar && <div><strong>Antar ke:</strong> {reservation.alamat_antar}</div>}
            {reservation.layanan_jemput && <div><strong>Jemput dari:</strong> {reservation.alamat_jemput}</div>}
            {reservation.addon_snapshot?.length > 0 && <div><strong>Layanan Tambahan:</strong> {reservation.addon_snapshot.map((a) => a.nama).join(', ')}</div>}
            {Number(reservation.deposit_jaminan_snapshot) > 0 && (
              <div>
                <strong>Deposit Jaminan:</strong> <span className="tabular-nums">{formatRupiah(reservation.deposit_jaminan_snapshot)}</span>{' '}
                ({{ belum_diterima: 'dibayar saat serah terima', diterima: 'ditahan selama sewa', dikembalikan: reservation.catatan_deposit || 'dikembalikan' }[reservation.status_deposit] || '-'})
              </div>
            )}
            {reservation.pengembalian && (
              <div><strong>Tagihan Denda/Kerusakan:</strong> <span className="tabular-nums">{formatRupiah(reservation.pengembalian.total_tagihan_tambahan)} ({reservation.pengembalian.status_pelunasan_tambahan})</span></div>
            )}
          </div>

          <div>
            <strong style={{ fontSize: '0.9rem' }}>Riwayat Transaksi Pembayaran:</strong>
            <ul style={{ margin: '8px 0 0 0', paddingLeft: '18px', fontSize: '0.86rem', color: 'var(--color-muted-foreground)' }}>
              {(reservation.pembayaran || []).length === 0 && <li>Belum ada percobaan pembayaran.</li>}
              {(reservation.pembayaran || []).map((p) => (
                <li key={p.id}>
                  <span className="mono">{p.kode_referensi}</span>: {labelTagihan(p.jenis_tagihan)} ({labelMetode(p.metode_simulasi)}), <strong>{labelStatusBayar(p)}</strong> {isRefund(p) ? '−' : ''}{formatRupiah(p.jumlah)}
                </li>
              ))}
            </ul>
          </div>

          <div className="no-print" style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', paddingTop: '8px' }}>
            <button type="button" className="btn-outline-pill" onClick={() => window.print()}>
              <Printer size={16} aria-hidden="true" />
              <span>Cetak / Simpan PDF</span>
            </button>
            <a href={waUrl} target="_blank" rel="noreferrer" className="btn-dark-pill">
              <MessageCircle size={16} aria-hidden="true" />
              <span>Chat Admin WA</span>
            </a>
          </div>
        </section>
      </div>
    </main>
  );
}

export function CustomerHistoryAndProfileView({ user, bootstrap, onRefreshUser, onOpenPayment, onNotify }) {
  const [reservations, setReservations] = useState([]);
  const [tab, setTab] = useState('reservasi');
  const [extendTarget, setExtendTarget] = useState(null);
  const [extendEnd, setExtendEnd] = useState('');
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewForm, setReviewForm] = useState({ rating: 5, komentar: '' });
  const [bastTarget, setBastTarget] = useState(null);
  const [kycForm, setKycForm] = useState({
    no_ktp: user?.no_ktp || '',
    no_sim: user?.no_sim || '',
    foto_ktp_path: user?.foto_ktp_path || '/images/kyc-demo-ktp.svg',
    foto_sim_path: user?.foto_sim_path || '/images/kyc-demo-sim.svg',
    force_update_ktp: false,
    force_update_sim: false
  });
  const [error, setError] = useState('');

  const loadReservations = async () => {
    try {
      const res = await apiRequest('/api/reservasi/saya');
      setReservations(res.items || []);
    } catch (err) {
      setError(err.message);
    }
  };

  useEffect(() => {
    loadReservations();
  }, []);

  const handleCancel = async (r) => {
    setError('');
    try {
      await apiRequest(`/api/reservasi/${r.id}/batal`, { method: 'POST', body: { alasan: 'Dibatalkan mandiri oleh pelanggan' } });
      onNotify(`Reservasi ${r.kode_booking} berhasil dibatalkan.`, 'success');
      loadReservations();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExtend = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await apiRequest(`/api/reservasi/${extendTarget.id}/perpanjangan`, {
        method: 'POST',
        body: { waktu_selesai_baru: localWibInputToIso(extendEnd) }
      });
      setExtendTarget(null);
      onNotify('Pengajuan perpanjangan dibuat. Silakan selesaikan pembayaran simulasi.', 'success');
      onOpenPayment(res.reservasi);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleReview = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest(`/api/reservasi/${reviewTarget.id}/ulasan`, { method: 'POST', body: reviewForm });
      setReviewTarget(null);
      onNotify('Terima kasih! Ulasan terverifikasi Anda telah diterbitkan.', 'success');
      loadReservations();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleKycSave = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await apiRequest('/api/me/kyc', { method: 'PUT', body: kycForm });
      onNotify('Dokumen KYC berhasil dikirim ke antrean verifikasi Pengelola.', 'success');
      onRefreshUser();
    } catch (err) {
      setError(err.message);
    }
  };

  // Compress photos client-side (max 1600px, JPEG) so uploads stay well under
  // the 2 MB server limit and the serverless request-size limit.
  const handleFilePick = (field, file) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setError('Format foto harus JPG, PNG, atau WEBP.');
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
      setKycForm((prev) => ({ ...prev, [field]: dataUrl }));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      setError('Foto tidak dapat dibaca. Coba file lain.');
    };
    img.src = url;
  };

  return (
    <main className="container section-block">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
        <h1 style={{ fontSize: '1.75rem' }}>Area Pelanggan: {user.nama}</h1>
        <div className="tabs-row" style={{ marginBottom: 0 }}>
          <button type="button" className={`tab-btn ${tab === 'reservasi' ? 'active' : ''}`} onClick={() => setTab('reservasi')}>
            Reservasi Saya ({reservations.length})
          </button>
          <button type="button" className={`tab-btn ${tab === 'profil' ? 'active' : ''}`} onClick={() => setTab('profil')}>
            Profil & KYC Independen
          </button>
        </div>
      </div>

      {user.is_blacklisted && (
        <div className="alert-banner alert-error" role="alert" style={{ marginBottom: '16px' }}>
          <span>Akun ditangguhkan: {user.alasan_blacklist}. Anda masih dapat melihat riwayat dan melunasi tagihan denda.</span>
        </div>
      )}

      {error && <div className="alert-banner alert-error" role="alert" style={{ marginBottom: '16px' }}>{error}</div>}

      {tab === 'reservasi' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {reservations.length === 0 && (
            <div className="panel-card">Belum ada riwayat reservasi. Cari kendaraan di beranda untuk memulai pemesanan.</div>
          )}
          {reservations.map((r) => {
            const hasPendingExtend = r.perpanjangan?.some((e) => e.status_perpanjangan === 'menunggu_pembayaran');
            const hasUnpaidFine = r.pengembalian?.status_pelunasan_tambahan === 'belum_lunas';
            return (
              <article key={r.id} className="panel-card" style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '12px' }}>
                  <div>
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                      <strong className="mono" style={{ fontSize: '1.1rem' }}>{r.kode_booking}</strong>
                      <span className={`badge ${r.is_overdue ? 'badge-red' : r.status_reservasi === 'dikonfirmasi' || r.status_reservasi === 'selesai' ? 'badge-emerald' : 'badge-amber'}`}>
                        {r.is_overdue ? 'Terlambat (Overdue)' : STATUS_LABELS[r.status_reservasi]}
                      </span>
                      {hasUnpaidFine && <span className="badge badge-red">Denda Belum Lunas: {formatRupiah(r.pengembalian.total_tagihan_tambahan)}</span>}
                    </div>
                    <h2 style={{ fontSize: '1.2rem', marginTop: '6px' }}>{r.kendaraan?.merk} {r.kendaraan?.model} ({r.kendaraan?.plat_nomor})</h2>
                    <p style={{ fontSize: '0.9rem', color: 'var(--color-muted-foreground)' }}>
                      {formatWib(r.waktu_mulai)} sampai {formatWib(r.waktu_selesai)} ({r.durasi_hari} hari)
                    </p>
                  </div>
                  <div className="price-block">
                    <div style={{ fontSize: '0.85rem', color: 'var(--color-muted-foreground)' }}>Total Sewa</div>
                    <strong className="tabular-nums" style={{ fontSize: '1.25rem' }}>{formatRupiah(r.total_biaya_sewa)}</strong>
                  </div>
                </div>

                {r.is_overdue && (
                  <div className="alert-banner alert-error">
                    <span>
                      <AlertTriangle size={16} style={{ verticalAlign: 'middle', marginRight: '6px' }} aria-hidden="true" />
                      Batas pengembalian telah lewat! Estimasi denda berjalan hingga saat ini: <strong>{formatRupiah(r.live_fine_estimate)}</strong>.
                    </span>
                  </div>
                )}

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
                  {(r.status_reservasi === 'menunggu_pembayaran' || hasPendingExtend || hasUnpaidFine) && (
                    <button type="button" className="btn-emerald-pill" onClick={() => onOpenPayment(r)}>
                      <span>{hasUnpaidFine ? 'Lunasi Denda Portal' : hasPendingExtend ? 'Bayar Perpanjangan' : 'Bayar Sekarang'}</span>
                    </button>
                  )}
                  <button type="button" className="btn-outline-pill" onClick={() => onOpenPayment(r)}>
                    <FileText size={15} aria-hidden="true" />
                    <span>Invoice & QR</span>
                  </button>
                  {r.checkout && (
                    <button type="button" className="btn-outline-pill" onClick={() => setBastTarget(r)}>
                      <ShieldCheck size={15} aria-hidden="true" />
                      <span>Lihat BAST</span>
                    </button>
                  )}
                  {r.status_reservasi === 'sedang_disewa' && !r.is_overdue && !hasPendingExtend && (
                    <button
                      type="button"
                      className="btn-dark-pill"
                      onClick={() => {
                        setExtendTarget(r);
                        const nextDay = new Date(new Date(r.waktu_selesai).getTime() + 86400_000);
                        setExtendEnd(toLocalInputWib(nextDay));
                      }}
                    >
                      <CalendarClock size={15} aria-hidden="true" />
                      <span>Ajukan Perpanjangan</span>
                    </button>
                  )}
                  {['menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi'].includes(r.status_reservasi) && (
                    <button type="button" className="btn-outline-pill" onClick={() => handleCancel(r)}>
                      Batalkan Pesanan
                    </button>
                  )}
                  {r.status_reservasi === 'selesai' && !r.ulasan && (
                    <button type="button" className="btn-outline-pill" onClick={() => setReviewTarget(r)}>
                      <Star size={15} aria-hidden="true" />
                      <span>Beri Ulasan</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === 'profil' && (
        <form className="panel-card" onSubmit={handleKycSave} style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
            <UserCheck size={22} color="var(--color-accent-strong)" aria-hidden="true" />
            <h2 style={{ fontSize: '1.25rem' }}>Verifikasi Identitas Independen (KTP & SIM)</h2>
            <span className={`badge ${user.status_ktp === 'terverifikasi' ? 'badge-emerald' : 'badge-amber'}`}>
              KTP: {STATUS_LABELS[user.status_ktp]}
            </span>
            <span className={`badge ${user.status_sim === 'terverifikasi' ? 'badge-emerald' : 'badge-amber'}`}>
              SIM: {STATUS_LABELS[user.status_sim]}
            </span>
          </div>

          <p style={{ fontSize: '0.92rem', color: 'var(--color-muted-foreground)' }}>
            KTP wajib untuk semua jenis sewa. SIM wajib untuk Lepas Kunci dan opsional jika menyewa Dengan Supir. Dokumen yang telah terverifikasi dikunci aman dan pembaruan SIM tidak membatalkan verifikasi KTP Anda.
          </p>

          <div className="showcase-split">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="field-group">
                <label htmlFor="kyc-ktp" className="field-label">Nomor KTP (NIK)</label>
                <input
                  id="kyc-ktp"
                  className="input-control"
                  value={kycForm.no_ktp}
                  readOnly={user.status_ktp === 'terverifikasi' && !kycForm.force_update_ktp}
                  onChange={(e) => setKycForm({ ...kycForm, no_ktp: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label htmlFor="kyc-ktp-file" className="field-label">Unggah Foto KTP (Privat)</label>
                <input
                  id="kyc-ktp-file"
                  type="file"
                  accept="image/*"
                  disabled={user.status_ktp === 'terverifikasi' && !kycForm.force_update_ktp}
                  onChange={(e) => handleFilePick('foto_ktp_path', e.target.files?.[0])}
                />
              </div>
              {user.status_ktp === 'terverifikasi' && (
                <label style={{ fontSize: '0.86rem', display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={kycForm.force_update_ktp}
                    onChange={(e) => setKycForm({ ...kycForm, force_update_ktp: e.target.checked })}
                  />
                  <span>Ajukan pembaruan KTP (mereset status KTP ke Menunggu Verifikasi)</span>
                </label>
              )}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div className="field-group">
                <label htmlFor="kyc-sim" className="field-label">Nomor SIM A / C (Wajib Lepas Kunci)</label>
                <input
                  id="kyc-sim"
                  className="input-control"
                  value={kycForm.no_sim}
                  readOnly={user.status_sim === 'terverifikasi' && !kycForm.force_update_sim}
                  onChange={(e) => setKycForm({ ...kycForm, no_sim: e.target.value })}
                />
              </div>
              <div className="field-group">
                <label htmlFor="kyc-sim-file" className="field-label">Unggah Foto SIM (Privat)</label>
                <input
                  id="kyc-sim-file"
                  type="file"
                  accept="image/*"
                  disabled={user.status_sim === 'terverifikasi' && !kycForm.force_update_sim}
                  onChange={(e) => handleFilePick('foto_sim_path', e.target.files?.[0])}
                />
              </div>
              {user.status_sim === 'terverifikasi' && (
                <label style={{ fontSize: '0.86rem', display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={kycForm.force_update_sim}
                    onChange={(e) => setKycForm({ ...kycForm, force_update_sim: e.target.checked })}
                  />
                  <span>Ajukan pembaruan SIM (tidak membatalkan KTP)</span>
                </label>
              )}
            </div>
          </div>

          <button type="submit" className="btn-emerald-pill" style={{ alignSelf: 'flex-start' }}>
            <span>Simpan Dokumen KYC</span>
          </button>
        </form>
      )}

      {tab === 'profil' && <ChangePasswordCard onNotify={onNotify} />}

      {/* Extend Modal */}
      {extendTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Perpanjangan sewa">
          <form className="modal-box" onSubmit={handleExtend}>
            <h2 style={{ fontSize: '1.3rem', marginBottom: '8px' }}>Perpanjang Sewa {extendTarget.kode_booking}</h2>
            <p style={{ color: 'var(--color-muted-foreground)', marginBottom: '16px', fontSize: '0.92rem' }}>
              Jadwal kembali saat ini: {formatWib(extendTarget.waktu_selesai)}. Sistem mengecek bentrok dengan penyewa dan jadwal perawatan berikutnya.
            </p>
            <div className="field-group" style={{ marginBottom: '20px' }}>
              <label htmlFor="ext-end" className="field-label">Waktu Selesai Baru (WIB)</label>
              <input id="ext-end" type="datetime-local" className="input-control" value={extendEnd} onChange={(e) => setExtendEnd(e.target.value)} required />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button data-modal-close type="button" className="btn-outline-pill" onClick={() => setExtendTarget(null)}>Tutup</button>
              <button type="submit" className="btn-emerald-pill">
                <span>Cek & Lanjut Bayar</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Review Modal */}
      {reviewTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Beri ulasan">
          <form className="modal-box" onSubmit={handleReview}>
            <h2 style={{ fontSize: '1.3rem', marginBottom: '12px' }}>Ulasan untuk {reviewTarget.kendaraan?.merk} {reviewTarget.kendaraan?.model}</h2>
            <div className="field-group" style={{ marginBottom: '12px' }}>
              <label htmlFor="rev-rating" className="field-label">Rating (1 sampai 5)</label>
              <select id="rev-rating" className="select-control" value={reviewForm.rating} onChange={(e) => setReviewForm({ ...reviewForm, rating: Number(e.target.value) })}>
                <option value={5}>5: Sangat Memuaskan</option>
                <option value={4}>4: Baik</option>
                <option value={3}>3: Cukup</option>
                <option value={2}>2: Kurang</option>
                <option value={1}>1: Buruk</option>
              </select>
            </div>
            <div className="field-group" style={{ marginBottom: '18px' }}>
              <label htmlFor="rev-comment" className="field-label">Komentar</label>
              <textarea id="rev-comment" rows={3} className="input-control" value={reviewForm.komentar} onChange={(e) => setReviewForm({ ...reviewForm, komentar: e.target.value })} placeholder="Bagikan pengalaman kondisi kendaraan dan pelayanan..." />
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button data-modal-close type="button" className="btn-outline-pill" onClick={() => setReviewTarget(null)}>Batal</button>
              <button type="submit" className="btn-emerald-pill">
                <span>Kirim Ulasan</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* BAST Digital Modal */}
      {bastTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Berita Acara Serah Terima">
          <div className="modal-box">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '16px' }}>
              <div>
                <h2 style={{ fontSize: '1.3rem' }}>Berita Acara Serah Terima (BAST)</h2>
                <p className="mono" style={{ color: 'var(--color-muted-foreground)' }}>{bastTarget.kode_booking}</p>
              </div>
              <QrCodeSvg value={`BAST:${bastTarget.kode_booking}`} size={84} />
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '0.94rem', marginBottom: '20px' }}>
              <div><strong>Kendaraan:</strong> {bastTarget.kendaraan?.merk} {bastTarget.kendaraan?.model} ({bastTarget.kendaraan?.plat_nomor})</div>
              <div><strong>Waktu Ambil Aktual:</strong> {formatWib(bastTarget.checkout.waktu_ambil_aktual)}</div>
              <div><strong>Odometer Awal:</strong> {bastTarget.checkout.odometer_awal.toLocaleString('id-ID')} km</div>
              <div><strong>Level BBM Awal:</strong> {bastTarget.checkout.level_bbm_awal}</div>
              <div><strong>Catatan Kondisi Awal:</strong> {bastTarget.checkout.kondisi_awal}</div>
              <div><strong>Batas Kembali Kontrak:</strong> {formatWib(bastTarget.waktu_selesai)}</div>
            </div>
            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-outline-pill" onClick={() => window.print()}>Cetak BAST</button>
              <button data-modal-close type="button" className="btn-dark-pill" onClick={() => setBastTarget(null)}>Tutup</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}

// Ubah password: menaikkan token_version sehingga sesi lain otomatis keluar.
export function ChangePasswordCard({ onNotify, onDone, title = 'Keamanan Akun: Ubah Password', intro = null }) {
  const [form, setForm] = useState({ password_lama: '', password_baru: '', konfirmasi: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password_baru !== form.konfirmasi) {
      setError('Konfirmasi password baru tidak sama.');
      return;
    }
    setSaving(true);
    try {
      const res = await apiRequest('/api/me/password', {
        method: 'PUT',
        body: { password_lama: form.password_lama, password_baru: form.password_baru }
      });
      setForm({ password_lama: '', password_baru: '', konfirmasi: '' });
      onNotify(res.message, 'success');
      if (onDone) await onDone();
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="panel-card reveal-up" onSubmit={submit} style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
      <h2 style={{ fontSize: '1.2rem' }}>{title}</h2>
      {intro && <p className="muted-sm">{intro}</p>}
      {error && (
        <div className="alert-banner alert-error" role="alert"><span>{error}</span></div>
      )}
      <div className="form-grid-3">
        <div className="field-group">
          <label htmlFor="pw-lama" className="field-label">Password Lama</label>
          <input id="pw-lama" type="password" autoComplete="current-password" className="input-control" value={form.password_lama} onChange={(e) => setForm({ ...form, password_lama: e.target.value })} required />
        </div>
        <div className="field-group">
          <label htmlFor="pw-baru" className="field-label">Password Baru (min 8)</label>
          <input id="pw-baru" type="password" autoComplete="new-password" minLength={8} className="input-control" value={form.password_baru} onChange={(e) => setForm({ ...form, password_baru: e.target.value })} required />
        </div>
        <div className="field-group">
          <label htmlFor="pw-konf" className="field-label">Ulangi Password Baru</label>
          <input id="pw-konf" type="password" autoComplete="new-password" minLength={8} className="input-control" value={form.konfirmasi} onChange={(e) => setForm({ ...form, konfirmasi: e.target.value })} required />
        </div>
      </div>
      <button type="submit" className="btn-dark-pill" style={{ alignSelf: 'flex-start' }} disabled={saving}>
        {saving ? 'Menyimpan...' : 'Simpan Password Baru'}
      </button>
    </form>
  );
}
