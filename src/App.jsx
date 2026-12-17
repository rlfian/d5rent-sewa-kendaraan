import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Calendar,
  Car,
  LogOut,
  Menu,
  MessageCircle,
  Scale,
  ShieldCheck,
  UserCheck,
  X
} from './components/Icons';
import LandingPage from './components/LandingPage';
import {
  AuthView,
  ChangePasswordCard,
  CheckoutView,
  CustomerHistoryAndProfileView,
  PaymentAndInvoiceView
} from './components/CustomerPortal';
import AdminPortal from './components/AdminPortal';
import { apiRequest, getToken, logoutSession, setToken } from './utils/api';
import { useRevealOnScroll } from './utils/motion';
import {
  buildWaLink,
  formatRupiah,
  formatWib,
  localWibInputToIso,
  toLocalInputWib
} from './utils/format';

export default function App() {
  const [view, setView] = useState('landing');
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [view]);
  const [authMode, setAuthMode] = useState('login');
  // Deep links: /reset-password?email=&token= (tautan dari Pengelola) and
  // /admin/reservasi?search=<kode_booking> (QR pada invoice/BAST).
  const [resetParams] = useState(() => {
    if (window.location.pathname !== '/reset-password') return null;
    const q = new URLSearchParams(window.location.search);
    return { email: q.get('email') || '', token: q.get('token') || '' };
  });
  const [adminSearch] = useState(() => {
    if (!window.location.pathname.startsWith('/admin')) return '';
    return new URLSearchParams(window.location.search).get('search') || '';
  });
  useEffect(() => {
    if (resetParams) {
      setAuthMode('reset');
      setView('auth');
    }
  }, [resetParams]);
  // Escape closes the top-most dialog through its own close button, so each modal keeps
  // its existing close logic (every dialog marks that button with data-modal-close).
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Escape') return;
      const dialogs = document.querySelectorAll('.modal-backdrop[role="dialog"]');
      const top = dialogs[dialogs.length - 1];
      const close = top?.querySelector('[data-modal-close]');
      if (close) {
        e.preventDefault();
        close.click();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  const [bootstrap, setBootstrap] = useState(null);
  const [user, setUser] = useState(null);
  const [notifications, setNotifications] = useState([]);

  const [searchParams, setSearchParams] = useState(() => ({
    mulai: toLocalInputWib(new Date(Date.now() + 2 * 3600_000)),
    selesai: toLocalInputWib(new Date(Date.now() + 26 * 3600_000)),
    kategori_id: '',
    transmisi: ''
  }));
  const [vehicles, setVehicles] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');

  const [selectedVehicle, setSelectedVehicle] = useState(null);
  const [selectedReservation, setSelectedReservation] = useState(null);

  const [calendarModal, setCalendarModal] = useState(null);
  const [compareIds, setCompareIds] = useState([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toasts, setToasts] = useState([]);

  const addToast = useCallback((message, type = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const loadBootstrap = useCallback(async () => {
    try {
      const res = await apiRequest('/api/public/bootstrap');
      setBootstrap(res);
    } catch (err) {
      addToast(err.message, 'error');
    }
  }, [addToast]);

  const refreshUser = useCallback(async () => {
    if (!getToken()) {
      setUser(null);
      setNotifications([]);
      return null;
    }
    try {
      const res = await apiRequest('/api/me');
      setUser(res.user);
      setNotifications(res.notifikasi || []);
      return res.user;
    } catch {
      setToken(null);
      setUser(null);
      setNotifications([]);
      return null;
    }
  }, []);

  const runSearch = useCallback(async (overrideParams = null) => {
    const p = overrideParams || searchParams;
    setSearchError('');
    setSearchLoading(true);
    try {
      const qs = new URLSearchParams();
      if (p.mulai && p.selesai) {
        qs.set('mulai', localWibInputToIso(p.mulai));
        qs.set('selesai', localWibInputToIso(p.selesai));
      }
      if (p.kategori_id) qs.set('kategori_id', p.kategori_id);
      if (p.transmisi) qs.set('transmisi', p.transmisi);
      const res = await apiRequest(`/api/kendaraan/tersedia?${qs.toString()}`);
      setVehicles(res.items || []);
    } catch (err) {
      setSearchError(err.message);
    } finally {
      setSearchLoading(false);
    }
  }, [searchParams]);

  useEffect(() => {
    loadBootstrap();
    refreshUser();
  }, [loadBootstrap, refreshUser]);

  useEffect(() => {
    runSearch();
  }, []);

  // Return from the Duitku payment page: /?pembayaran=duitku&merchantOrderId=...&resultCode=..&reference=..
  // The status is always re-checked on the server; the query string is never trusted.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const orderId = q.get('merchantOrderId');
    if (q.get('pembayaran') !== 'duitku' || !orderId || !user) return;
    window.history.replaceState(null, '', '/');
    (async () => {
      try {
        const res = await apiRequest('/api/pembayaran/duitku/cek', { method: 'POST', body: { order_id: orderId } });
        if (res.state === 'lunas') addToast(`Pembayaran ${orderId} berhasil diterima.`, 'success');
        else if (res.state === 'perlu_refund') addToast('Pembayaran diterima, tetapi tagihan sudah tidak berlaku. Admin akan memproses refund.', 'warning');
        else if (res.state === 'gagal') addToast('Pembayaran gagal atau dibatalkan. Silakan coba lagi.', 'error');
        else addToast('Pembayaran belum diterima. Selesaikan pembayaran lalu cek kembali di Reservasi Saya.', 'warning');
      } catch (err) {
        addToast(err.message, 'error');
      }
      setView('reservasi');
    })();
  }, [Boolean(user)]);

  // Deep links such as /#syarat (from the sign-up consent) land on the right section
  // once the landing page has rendered.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!bootstrap || !id) return;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }), 120);
    return () => clearTimeout(t);
  }, [Boolean(bootstrap)]);

  const handleNavSection = (anchorId) => {
    if (view !== 'landing') {
      setView('landing');
      setTimeout(() => {
        document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
      }, 60);
    } else {
      document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const handleSelectVehicleForBooking = (vehicle) => {
    if (!user) {
      setSelectedVehicle(vehicle);
      setAuthMode('login');
      setView('auth');
      addToast('Silakan masuk atau daftar terlebih dahulu untuk melanjutkan pemesanan.', 'info');
      return;
    }
    setSelectedVehicle(vehicle);
    setView('checkout');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenCalendarModal = async (vehicle) => {
    try {
      const data = await apiRequest(`/api/kendaraan/${vehicle.id}/kalender-ketersediaan`);
      setCalendarModal(data);
    } catch (err) {
      addToast(err.message, 'error');
    }
  };

  const handleToggleCompare = (vehicleId) => {
    setCompareIds((prev) => {
      if (prev.includes(vehicleId)) return prev.filter((id) => id !== vehicleId);
      if (prev.length >= 3) {
        addToast('Maksimal 3 kendaraan untuk perbandingan.', 'warning');
        return prev;
      }
      return [...prev, vehicleId];
    });
  };

  const handleLogout = () => {
    logoutSession();
    setUser(null);
    setNotifications([]);
    setSelectedVehicle(null);
    setSelectedReservation(null);
    setView('landing');
    addToast('Anda telah keluar dari sesi.', 'info');
  };

  useRevealOnScroll(view);
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [view]);
  // Section links (/#katalog, /#faq, …) also work from the login or portal views:
  // return to the landing page first, then scroll to the section once it is rendered.
  useEffect(() => {
    const onHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id || id === 'top') return;
      setView((v) => (v === 'auth' || v === 'reservasi' ? 'landing' : v));
      setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (!adminSearch) return;
    if (user?.role === 'pengelola') setView('admin');
  }, [adminSearch, user]);

  const unreadNotifCount = notifications.filter((n) => !n.dibaca).length;

  const calendarDays30 = useMemo(() => {
    if (!calendarModal) return [];
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    return Array.from({ length: 30 }, (_, idx) => {
      const d = new Date(base);
      d.setDate(d.getDate() + idx);
      const startMs = d.getTime();
      const endMs = startMs + 86400_000;
      const hitting = (calendarModal.blocks || []).filter((b) => {
        const bs = new Date(b.mulai).getTime();
        const be = new Date(b.buffer_selesai || b.selesai).getTime();
        return bs < endMs && be > startMs;
      });
      return {
        date: d,
        label: new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: 'short' }).format(d),
        busyCount: hitting.length,
        blocks: hitting
      };
    });
  }, [calendarModal]);

  const compareVehicles = useMemo(() => {
    const pool = vehicles.length > 0 ? vehicles : bootstrap?.kendaraan || [];
    return pool.filter((v) => compareIds.includes(v.id));
  }, [bootstrap, compareIds, vehicles]);

  const rentalCfg = bootstrap?.pengaturan || {};
  const waAdminHref = buildWaLink(rentalCfg.no_wa_admin, 'Halo Admin DriveFive, saya ingin bertanya seputar ketersediaan armada.');

  return (
    <div id="top">
      {/* Persistent Top Header Matching Dark Hero Aesthetic */}
      <header className="site-header no-print">
        <div className="container top-nav">
          <a
            href="#top"
            className="brand-link"
            onClick={(e) => {
              e.preventDefault();
              setView('landing');
            }}
          >
            <span className="brand-mark brand-mark-text" aria-hidden="true">D5</span>
            <span>{rentalCfg.nama_rental || 'DriveFive'}</span>
          </a>

          <button
            type="button"
            className="icon-btn-dark nav-menu-toggle"
            aria-label={menuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
            <span className="nav-menu-label">Menu</span>
          </button>

          <nav
            id="main-nav"
            className={`nav-links ${menuOpen ? 'is-open' : ''}`}
            aria-label="Navigasi Utama"
            onClick={(e) => { if (e.target.closest('button')) setMenuOpen(false); }}
          >
            <button
              type="button"
              className={`nav-link-item ${view === 'landing' ? 'active' : ''}`}
              onClick={() => setView('landing')}
            >
              Beranda
            </button>
            <button type="button" className="nav-link-item" onClick={() => handleNavSection('layanan')}>
              Layanan
            </button>
            <button type="button" className="nav-link-item" onClick={() => handleNavSection('katalog')}>
              Armada
            </button>
            <button type="button" className="nav-link-item" onClick={() => handleNavSection('faq')}>
              FAQ
            </button>
            <button type="button" className="nav-link-item" onClick={() => handleNavSection('lokasi')}>
              Lokasi
            </button>
            {user && (
              <button
                type="button"
                className={`nav-link-item ${view === 'reservasi' ? 'active' : ''}`}
                onClick={() => setView('reservasi')}
              >
                Reservasi & KYC
              </button>
            )}
            {user?.role === 'pengelola' && (
              <button
                type="button"
                className={`nav-link-item ${view === 'admin' ? 'active' : ''}`}
                onClick={() => setView('admin')}
              >
                Portal Admin
              </button>
            )}
            {user && (
              <button type="button" className="nav-link-item nav-mobile-only" onClick={handleLogout}>
                <LogOut size={18} />
                Keluar ({user.nama.split(' ')[0]})
              </button>
            )}
          </nav>

          <div className="nav-actions">
            {user ? (
              <>
                <button
                  type="button"
                  className="icon-btn-dark"
                  aria-label="Buka daftar notifikasi"
                  onClick={() => setNotifOpen(true)}
                >
                  <Bell size={18} />
                  {unreadNotifCount > 0 && <span className="notif-count">{unreadNotifCount}</span>}
                </button>
                <button
                  type="button"
                  className="btn-emerald-pill nav-account"
                  onClick={() => setView(user.role === 'pengelola' ? 'admin' : 'reservasi')}
                >
                  <span>{user.nama.split(' ').slice(0, 2).join(' ')}</span>
                </button>
                <button
                  type="button"
                  className="icon-btn-dark nav-logout"
                  aria-label="Keluar dari akun"
                  onClick={handleLogout}
                >
                  <LogOut size={18} />
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn-emerald-pill"
                onClick={() => {
                  setAuthMode('login');
                  setView('auth');
                }}
              >
                <span>Masuk / Daftar</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Accounts still on their initial password must change it first. */}
      {user?.wajib_ganti_password ? (
        <main className="container section-block" style={{ maxWidth: '760px' }}>
          <ChangePasswordCard
            onNotify={addToast}
            onDone={refreshUser}
            title="Ganti Password Awal (Wajib)"
            intro="Akun ini masih memakai password bawaan yang tercantum di dokumentasi publik. Buat password baru (minimal 8 karakter) sebelum memakai portal."
          />
        </main>
      ) : (
      <div key={view} className="view-enter">
      {view === 'landing' && (
        <LandingPage
          bootstrap={bootstrap}
          searchParams={searchParams}
          onSearchChange={(patch) => setSearchParams((prev) => ({ ...prev, ...patch }))}
          onRunSearch={() => runSearch()}
          vehicles={vehicles}
          searchLoading={searchLoading}
          searchError={searchError}
          onSelectVehicleForBooking={handleSelectVehicleForBooking}
          onOpenCalendarModal={handleOpenCalendarModal}
          compareIds={compareIds}
          onToggleCompare={handleToggleCompare}
          onOpenCompareModal={() => setCompareOpen(true)}
          onNavigate={setView}
        />
      )}

      {view === 'auth' && (
        <AuthView
          mode={authMode}
          onChangeMode={setAuthMode}
          onNotify={addToast}
          resetParams={resetParams}
          showDemo={Boolean(bootstrap?.pengaturan?.mode_demo)}
          onSuccess={(res) => {
            const loggedUser = res.user || res;
            setToken(res.token || '1');
            setUser(loggedUser);
            refreshUser();
            if (selectedVehicle && loggedUser.role === 'pelanggan') {
              setView('checkout');
            } else if (loggedUser.role === 'pengelola') {
              setView('admin');
            } else {
              setView('reservasi');
            }
          }}
        />
      )}

      {view === 'checkout' && selectedVehicle && user && (
        <CheckoutView
          vehicle={selectedVehicle}
          initialStart={searchParams.mulai}
          initialEnd={searchParams.selesai}
          user={user}
          bootstrap={bootstrap}
          onBack={() => setView('landing')}
          onCreated={(resv) => {
            setSelectedReservation(resv);
            setView('pembayaran');
            runSearch();
            addToast(`Reservasi ${resv.kode_booking} dibuat. Silakan selesaikan pembayaran.`, 'success');
          }}
          onGoProfile={() => setView('reservasi')}
        />
      )}

      {view === 'pembayaran' && selectedReservation && (
        <PaymentAndInvoiceView
          reservation={selectedReservation}
          bootstrap={bootstrap}
          onUpdated={(updated) => {
            setSelectedReservation(updated);
            refreshUser();
            runSearch();
            addToast(`Status tagihan ${updated.kode_booking} diperbarui.`, 'info');
          }}
          onBack={() => setView(user?.role === 'pengelola' ? 'admin' : 'reservasi')}
        />
      )}

      {view === 'reservasi' && user && (
        <CustomerHistoryAndProfileView
          user={user}
          bootstrap={bootstrap}
          onRefreshUser={refreshUser}
          onOpenPayment={(resv) => {
            setSelectedReservation(resv);
            setView('pembayaran');
          }}
          onNotify={addToast}
        />
      )}

      {view === 'admin' && user?.role === 'pengelola' && (
        <AdminPortal
          user={user}
          bootstrap={bootstrap}
          onRefreshBootstrap={loadBootstrap}
          onOpenReservation={(resv) => {
            setSelectedReservation(resv);
            setView('pembayaran');
          }}
          onNotify={addToast}
          initialSearch={adminSearch}
        />
      )}

      {/* Fallback Guard if accessing protected views logged out or unauthorized */}
      {((['checkout', 'reservasi'].includes(view) && !user) || (view === 'admin' && user?.role !== 'pengelola')) && (
        <main className="container section-block">
          <div className="panel-card stack-md">
            <h1 className="section-heading">Sesi Login Diperlukan</h1>
            <p className="muted-sm">Silakan masuk dengan akun Anda untuk mengakses halaman ini.</p>
            <button type="button" className="btn-emerald-pill" onClick={() => setView('auth')}>
              Masuk Sekarang
            </button>
          </div>
        </main>
      )}

      </div>
      )}

      {/* Footer */}
      <footer className="site-footer no-print">
        <div className="container footer-grid">
          <div className="stack-sm">
            <div className="row-wrap">
              <span className="brand-mark brand-mark-text" aria-hidden="true">D5</span>
              <strong>{rentalCfg.nama_rental || 'DriveFive'}</strong>
            </div>
            <p className="muted-sm">
              Layanan setiap hari {rentalCfg.jam_buka || '07:00'}–{rentalCfg.jam_tutup || '21:00'} WIB. {rentalCfg.alamat_garasi}
            </p>
            <p className="muted-sm">{rentalCfg.kebijakan_refund_teks}</p>
            <p className="muted-sm footer-legal">
              <a href="/#syarat" onClick={(e) => { e.preventDefault(); handleNavSection('syarat'); }}>Syarat & Ketentuan</a>
              {' · '}
              <a href="/#privasi" onClick={(e) => { e.preventDefault(); handleNavSection('privasi'); }}>Kebijakan Privasi</a>
              {' · '}
              <a href="/#faq" onClick={(e) => { e.preventDefault(); handleNavSection('faq'); }}>FAQ</a>
            </p>
          </div>
          <div className="row-wrap">
            <a href={waAdminHref} target="_blank" rel="noreferrer" className="btn-outline-pill">
              <MessageCircle size={16} />
              <span>Hubungi Admin WhatsApp</span>
            </a>
          </div>
        </div>
      </footer>

      {/* MODAL: 30-DAY UNIT CALENDAR */}
      {calendarModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ucal-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <div>
                <h2 id="ucal-title">
                  Kalender 30 Hari: {calendarModal.kendaraan.merk} {calendarModal.kendaraan.model}
                </h2>
                <p className="muted-sm mono">
                  Plat {calendarModal.kendaraan.plat_nomor} | Buffer {calendarModal.buffer_menit} menit
                </p>
              </div>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup kalender unit" onClick={() => setCalendarModal(null)}>
                <X size={18} />
              </button>
            </div>

            <div className="unit-cal-grid">
              {calendarDays30.map((d) => (
                <div key={d.date.toISOString()} className={`unit-cal-day ${d.busyCount > 0 ? 'busy' : ''}`}>
                  <strong>{d.label}</strong>
                  <div className="muted-sm">
                    {d.busyCount > 0 ? `${d.busyCount} slot terisi` : 'Tersedia penuh'}
                  </div>
                </div>
              ))}
            </div>

            {calendarModal.blocks?.length > 0 && (
              <div className="stack-sm">
                <strong>Rincian Slot Terisi & Perawatan Mendatang</strong>
                {calendarModal.blocks.map((b, idx) => (
                  <div key={idx} className="alert-banner alert-warning">
                    <span>
                      {b.tipe === 'perawatan' ? 'Jadwal Perawatan' : 'Reservasi Aktif'}: {formatWib(b.mulai)} sampai {formatWib(b.buffer_selesai || b.selesai)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="row-between">
              <button type="button" className="btn-outline-pill" onClick={() => setCalendarModal(null)}>
                Tutup
              </button>
              <button
                type="button"
                className="btn-emerald-pill"
                onClick={() => {
                  const target = calendarModal.kendaraan;
                  setCalendarModal(null);
                  handleSelectVehicleForBooking(target);
                }}
              >
                <Calendar size={16} />
                <span>Pesan Unit Ini</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: COMPARE 2-3 UNITS */}
      {compareOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cmp-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="cmp-title">Perbandingan Armada Pilihan ({compareVehicles.length})</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup perbandingan" onClick={() => setCompareOpen(false)}>
                <X size={18} />
              </button>
            </div>

            {compareVehicles.length === 0 ? (
              <p className="muted-sm">Belum ada kendaraan yang dipilih untuk dibandingkan.</p>
            ) : (
              <div className="compare-grid">
                {compareVehicles.map((v) => (
                  <div key={v.id} className="panel-card stack-sm">
                    <img
                      src={v.foto_utama_url || '/images/cat-mpv.jpg'}
                      alt={`${v.merk} ${v.model}`}
                      width={300}
                      height={180}
                      className="fleet-thumb"
                    />
                    <strong>{v.merk} {v.model}</strong>
                    <div className="muted-sm mono">{v.plat_nomor}</div>
                    <div>Tarif / 24 jam: <strong className="tabular-nums">{formatRupiah(v.tarif_harian)}</strong></div>
                    <div>Transmisi: {v.transmisi}</div>
                    <div>Kapasitas: {v.kapasitas_penumpang} kursi</div>
                    <div>Bahan Bakar: {v.bahan_bakar}</div>
                    <div>Tahun: {v.tahun}</div>
                    <button
                      type="button"
                      className="btn-emerald-pill"
                      onClick={() => {
                        setCompareOpen(false);
                        handleSelectVehicleForBooking(v);
                      }}
                    >
                      Sewa Unit Ini
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* MODAL: NOTIFICATIONS */}
      {notifOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ntf-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="ntf-title">Notifikasi Sistem ({unreadNotifCount} belum dibaca)</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup notifikasi" onClick={() => setNotifOpen(false)}>
                <X size={18} />
              </button>
            </div>
            {notifications.length === 0 ? (
              <p className="muted-sm">Belum ada notifikasi baru.</p>
            ) : (
              <div className="stack-sm">
                {notifications.map((n) => (
                  <div key={n.id} className={`alert-banner ${n.dibaca ? 'alert-info' : 'alert-warning'}`}>
                    <div>
                      <strong>{n.judul}</strong>
                      <div>{n.pesan}</div>
                      <div className="muted-sm">{formatWib(n.created_at)}</div>
                    </div>
                    {!n.dibaca && (
                      <button
                        type="button"
                        className="btn-outline-pill"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/notifikasi/${n.id}/baca`, { method: 'PATCH' });
                            refreshUser();
                          } catch (err) {
                            addToast(err.message, 'error');
                          }
                        }}
                      >
                        Tandai Dibaca
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TOAST ALERTS */}
      {toasts.length > 0 && (
        <div className="toast-container no-print" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className="toast-item">
              <span>{t.message}</span>
              <button
                type="button"
                className="icon-btn-dark"
                aria-label="Tutup pesan"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
              >
                <X size={16} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
