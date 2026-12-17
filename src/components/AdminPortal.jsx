import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Car,
  Check,
  ClipboardCopy,
  Download,
  FileSpreadsheet,
  KeyRound,
  LogOut,
  Plus,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  Wrench,
  X
} from './Icons';
import { apiRequest } from '../utils/api';
import {
  buildWaLink,
  formatRupiah,
  formatWib,
  localWibInputToIso,
  toLocalInputWib,
  STATUS_LABELS,
  isRefund,
  labelTagihan,
  maskNik
} from '../utils/format';

const ADMIN_TABS = [
  { id: 'dashboard', label: 'Ringkasan & Briefing' },
  { id: 'kalender', label: 'Kalender Matrix' },
  { id: 'reservasi', label: 'Reservasi & Loket' },
  { id: 'armada', label: 'Armada & Perawatan' },
  { id: 'pelanggan', label: 'KYC & Pelanggan' },
  { id: 'operasional', label: 'Tarif, Kupon & Ulasan' },
  { id: 'laporan', label: 'Laporan & CSV' },
  { id: 'pengaturan', label: 'Pengaturan & Audit' }
];

function badgeClassFor(status) {
  if (['tersedia', 'dikonfirmasi', 'selesai', 'terverifikasi', 'lunas'].includes(status)) {
    return 'badge badge-emerald';
  }
  if (['sedang_disewa', 'berlangsung'].includes(status)) {
    return 'badge badge-blue';
  }
  if (['menunggu_pembayaran', 'menunggu_verifikasi', 'menunggu_verifikasi_kyc', 'terjadwal', 'dalam_perawatan'].includes(status)) {
    return 'badge badge-amber';
  }
  if (['overdue', 'ditolak', 'dibatalkan', 'nonaktif', 'belum_lunas'].includes(status)) {
    return 'badge badge-red';
  }
  return 'badge badge-slate';
}

function labelFor(status) {
  if (status === 'kedaluwarsa') return 'Kedaluwarsa';
  return STATUS_LABELS[status] || status;
}

export default function AdminPortal({ user, bootstrap, onRefreshBootstrap, onOpenReservation, onNotify, initialSearch = '' }) {
  const [activeTab, setActiveTab] = useState(initialSearch ? 'reservasi' : 'dashboard');
  // Keep the active tab visible when the tab bar scrolls sideways on small screens.
  useEffect(() => {
    const el = document.querySelector('.admin-tab-btn.active');
    const bar = el?.parentElement;
    if (el && bar && bar.scrollWidth > bar.clientWidth) bar.scrollTo({ left: el.getBoundingClientRect().left - bar.getBoundingClientRect().left + bar.scrollLeft - 16, behavior: 'smooth' });
  }, [activeTab]);
  const [loading, setLoading] = useState(false);

  // State per domain
  const [dashboard, setDashboard] = useState(null);
  const [kalender, setKalender] = useState({ vehicles: [], buffer_menit: 180 });
  const [calOffsetDays, setCalOffsetDays] = useState(0);

  const [reservasiList, setReservasiList] = useState([]);
  const [resFilterStatus, setResFilterStatus] = useState('');
  const [resSearch, setResSearch] = useState(initialSearch || '');

  const [kategoriList, setKategoriList] = useState([]);
  const [perawatanList, setPerawatanList] = useState([]);
  const [pelangganList, setPelangganList] = useState([]);
  const [operasionalData, setOperasionalData] = useState({ aturan_tarif: [], kupon_promo: [], supir: [], operators: [] });
  const [ulasanList, setUlasanList] = useState([]);

  const [laporan, setLaporan] = useState(null);
  const [lapFilter, setLapFilter] = useState(() => {
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    const end = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
    return { dari: start, sampai: end, basis: 'waktu_bayar', kategori_id: '' };
  });

  const [pengaturan, setPengaturan] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);

  // Modals state
  const [walkInOpen, setWalkInOpen] = useState(false);
  const [walkInForm, setWalkInForm] = useState({
    pelanggan_id: '',
    nama_baru: '',
    email_baru: '',
    no_hp_baru: '',
    no_ktp_baru: '',
    no_sim_baru: '',
    kendaraan_id: '',
    waktu_mulai: toLocalInputWib(new Date(Date.now() + 3600_000)),
    waktu_selesai: toLocalInputWib(new Date(Date.now() + 25 * 3600_000)),
    dengan_supir: false,
    direct_confirm: true
  });

  const [checkoutTarget, setCheckoutTarget] = useState(null);
  const [checkoutForm, setCheckoutForm] = useState({ odometer_awal: '', level_bbm_awal: 'penuh', kondisi_awal: 'Kondisi baik dan lengkap', deposit_diterima: false });

  const [returnTarget, setReturnTarget] = useState(null);
  const [returnForm, setReturnForm] = useState({
    waktu_kembali_aktual: toLocalInputWib(new Date()),
    odometer_akhir: '',
    level_bbm_akhir: 'penuh',
    kondisi_akhir: 'baik',
    catatan_kerusakan: '',
    biaya_kerusakan: '0',
    metode_pelunasan: 'tunai',
    alihkan_ke_perawatan: false
  });

  const [reassignTarget, setReassignTarget] = useState(null);
  const [reassignForm, setReassignForm] = useState({ kendaraan_baru_id: '', alasan: 'Kendaraan sebelumnya memerlukan pengecekan teknis', refund_downgrade: true });

  const [vehicleModalOpen, setVehicleModalOpen] = useState(false);
  const [editingVehicleId, setEditingVehicleId] = useState(null);
  const [vehicleForm, setVehicleForm] = useState({
    kategori_id: '1',
    plat_nomor: '',
    merk: '',
    model: '',
    warna: 'Hitam',
    tahun: '2025',
    transmisi: 'matic',
    bahan_bakar: 'Bensin',
    kapasitas_penumpang: '5',
    tarif_harian: '450000',
    odometer_terakhir: '1000',
    tanggal_jatuh_tempo_pajak: new Date(Date.now() + 180 * 86400_000).toISOString().slice(0, 10),
    foto_utama_url: '/images/cat-mpv.jpg'
  });

  const [maintForm, setMaintForm] = useState({
    kendaraan_id: '',
    waktu_mulai: toLocalInputWib(new Date(Date.now() + 7200_000)),
    waktu_selesai: toLocalInputWib(new Date(Date.now() + 21600_000)),
    jenis_perawatan: 'Servis berkala & cek rem',
    reset_siklus_servis: true,
    biaya_servis: '450000',
    catatan: '',
    status: 'terjadwal'
  });

  const [completeMaintTarget, setCompleteMaintTarget] = useState(null);
  const [completeMaintForm, setCompleteMaintForm] = useState({ odometer_saat_servis: '', biaya_servis: '0', reset_siklus_servis: true });

  const [kategoriBaru, setKategoriBaru] = useState({ nama_kategori: '', deskripsi: '' });
  const [kycModalUser, setKycModalUser] = useState(null);
  const [kycRejectForm, setKycRejectForm] = useState({ open: false, userId: null, dokumen: 'ktp', catatan: '' });
  const [blacklistModal, setBlacklistModal] = useState({ open: false, user: null, alasan: '' });
  const [forceMaintModal, setForceMaintModal] = useState(null);

  // Forms on Operasional tab
  const [tarifForm, setTarifForm] = useState({
    nama_aturan: '',
    tipe_aturan: 'peak_multiplier',
    kategori_id: '',
    kendaraan_id: '',
    waktu_mulai: '',
    waktu_selesai: '',
    min_hari: '',
    persentase_penyesuaian: '20'
  });
  const [kuponForm, setKuponForm] = useState({
    kode_promo: '',
    nama_promo: '',
    tipe_diskon: 'persen',
    nilai_diskon: '10',
    maks_potongan: '150000',
    min_durasi_hari: '1',
    kuota_maks: '25'
  });
  const [operatorForm, setOperatorForm] = useState({ nama: '', email: '', password: '', no_hp: '' });

  const vehiclesAll = kalender.vehicles.length > 0 ? kalender.vehicles : bootstrap?.kendaraan || [];

  const loadTabData = useCallback(async (tab = activeTab) => {
    setLoading(true);
    try {
      if (tab === 'dashboard') {
        const res = await apiRequest('/api/admin/dashboard');
        setDashboard(res);
      } else if (tab === 'kalender') {
        const res = await apiRequest('/api/admin/kalender');
        setKalender(res);
      } else if (tab === 'reservasi') {
        const qs = new URLSearchParams();
        if (resFilterStatus) qs.set('status', resFilterStatus);
        if (resSearch) qs.set('search', resSearch);
        const [rRes, pRes, kRes] = await Promise.all([
          apiRequest(`/api/admin/reservasi?${qs.toString()}`),
          apiRequest('/api/admin/pelanggan'),
          apiRequest('/api/admin/kalender')
        ]);
        setReservasiList(rRes.items || []);
        setPelangganList(pRes.items || []);
        setKalender(kRes);
      } else if (tab === 'armada') {
        const [kRes, catRes, mRes] = await Promise.all([
          apiRequest('/api/admin/kalender'),
          apiRequest('/api/admin/kategori'),
          apiRequest('/api/admin/perawatan')
        ]);
        setKalender(kRes);
        setKategoriList(catRes.items || []);
        setPerawatanList(mRes.items || []);
      } else if (tab === 'pelanggan') {
        const res = await apiRequest('/api/admin/pelanggan');
        setPelangganList(res.items || []);
      } else if (tab === 'operasional') {
        const [tRes, uRes, catRes, kRes] = await Promise.all([
          apiRequest('/api/admin/tarif-kupon-supir'),
          apiRequest('/api/admin/ulasan'),
          apiRequest('/api/admin/kategori'),
          apiRequest('/api/admin/kalender')
        ]);
        setOperasionalData(tRes);
        setUlasanList(uRes.items || []);
        setKategoriList(catRes.items || []);
        setKalender(kRes);
      } else if (tab === 'laporan') {
        const qs = new URLSearchParams();
        if (lapFilter.dari) qs.set('dari', lapFilter.dari);
        if (lapFilter.sampai) qs.set('sampai', lapFilter.sampai);
        if (lapFilter.basis) qs.set('basis', lapFilter.basis);
        if (lapFilter.kategori_id) qs.set('kategori_id', lapFilter.kategori_id);
        const [lRes, catRes] = await Promise.all([
          apiRequest(`/api/admin/laporan?${qs.toString()}`),
          apiRequest('/api/admin/kategori')
        ]);
        setLaporan(lRes);
        setKategoriList(catRes.items || []);
      } else if (tab === 'pengaturan') {
        const [sRes, aRes] = await Promise.all([
          apiRequest('/api/admin/pengaturan'),
          apiRequest('/api/admin/audit-logs')
        ]);
        setPengaturan(sRes.pengaturan);
        setAuditLogs(aRes.items || []);
      }
    } catch (err) {
      onNotify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [activeTab, lapFilter, onNotify, resFilterStatus, resSearch]);

  useEffect(() => {
    loadTabData(activeTab);
  }, [activeTab, loadTabData]);

  // Morning Briefing Copy
  const handleCopyBriefing = async () => {
    if (!dashboard) return;
    const { kpi, alerts } = dashboard;
    const lines = [
      `BRIEFING HARIAN ${bootstrap?.pengaturan?.nama_rental || 'DriveFive'}`,
      `Tanggal: ${formatWib(new Date().toISOString())}`,
      `Armada Tersedia: ${kpi.tersedia}/${kpi.total_armada} (Perawatan: ${kpi.dalam_perawatan})`,
      `Sedang Disewa: ${kpi.sedang_disewa} | Overdue: ${kpi.overdue_count}`,
      `Antrean Verifikasi KYC: ${kpi.kyc_pending_count}`,
      `Piutang Denda Belum Lunas: ${formatRupiah(kpi.piutang_denda_belum_lunas)}`,
      '',
      `Pengambilan Hari Ini (${alerts.pickups_today.length}):`,
      ...(alerts.pickups_today.length ? alerts.pickups_today.map((r) => `- ${r.kode_booking}: ${r.pelanggan?.nama} (${r.kendaraan?.merk} ${r.kendaraan?.model})`) : ['- Tidak ada']),
      '',
      `Pengembalian Hari Ini (${alerts.returns_today.length}):`,
      ...(alerts.returns_today.length ? alerts.returns_today.map((r) => `- ${r.kode_booking}: ${r.pelanggan?.nama} (${r.kendaraan?.plat_nomor})`) : ['- Tidak ada']),
      '',
      `Overdue (${alerts.overdue.length}) & Servis (${alerts.servis.length}):`,
      ...alerts.overdue.map((r) => `- OVERDUE ${r.kode_booking} (${r.pelanggan?.nama})`),
      ...alerts.servis.map((v) => `- SERVIS ${v.plat_nomor} (${v.merk} ${v.model}, sisa ${v.batas_servis_berikutnya_km - v.odometer_terakhir} km)`)
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      onNotify('Briefing harian berhasil disalin ke clipboard.', 'success');
    } catch {
      onNotify('Gagal menyalin otomatis. Salin manual dari daftar ringkasan.', 'warning');
    }
  };

  // Calendar days array (7 days window)
  const calendarDays = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    base.setDate(base.getDate() + calOffsetDays);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [calOffsetDays]);

  // Late fine live preview for Pengembalian modal (aligned strictly with PRD v6.3 & engine.js)
  const returnFinePreview = useMemo(() => {
    if (!returnTarget || !returnForm.waktu_kembali_aktual) return { lateMinutes: 0, dendaTelat: 0, totalTambahan: 0 };
    const cfg = bootstrap?.pengaturan || {};
    const graceMin = Number(returnTarget.grace_period_menit_snapshot ?? cfg.grace_period_menit ?? 60);
    const pctHour = Number(returnTarget.persen_denda_per_jam_snapshot ?? cfg.persen_denda_per_jam ?? 15);
    const capDailyPct = Number(returnTarget.persen_cap_denda_snapshot ?? cfg.persen_cap_denda_harian ?? 125);
    const dueMs = new Date(returnTarget.waktu_selesai).getTime();
    const actualMs = new Date(localWibInputToIso(returnForm.waktu_kembali_aktual)).getTime();
    const lateMinutes = Math.max(0, Math.floor((actualMs - dueMs) / 60_000));
    const tarifHarian = Number(returnTarget.tarif_harian_snapshot || returnTarget.kendaraan?.tarif_harian || 400000);
    let dendaTelat = 0;
    if (lateMinutes > graceMin) {
      const blokHari = Math.floor(lateMinutes / 1440);
      const sisaJam = Math.ceil((lateMinutes % 1440) / 60);
      const capHarian = (capDailyPct / 100) * tarifHarian;
      const dendaPerJam = (pctHour / 100) * tarifHarian;
      dendaTelat = Math.round(blokHari * capHarian + Math.min(sisaJam * dendaPerJam, capHarian));
    }
    const kerusakan = Number(returnForm.biaya_kerusakan || 0);
    return { lateMinutes, dendaTelat, totalTambahan: dendaTelat + kerusakan };
  }, [bootstrap, returnForm, returnTarget]);

  // Submit handlers
  const handleWalkInSubmit = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        ...walkInForm,
        pelanggan_id: walkInForm.pelanggan_id ? Number(walkInForm.pelanggan_id) : null,
        kendaraan_id: Number(walkInForm.kendaraan_id),
        waktu_mulai: localWibInputToIso(walkInForm.waktu_mulai),
        waktu_selesai: localWibInputToIso(walkInForm.waktu_selesai)
      };
      const res = await apiRequest('/api/admin/reservasi', { method: 'POST', body: payload });
      onNotify(`Reservasi loket ${res.reservasi.kode_booking} dibuat.`, 'success');
      setWalkInOpen(false);
      await loadTabData('reservasi');
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleCheckoutSubmit = async (e) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/admin/reservasi/${checkoutTarget.id}/checkout`, {
        method: 'POST',
        body: {
          odometer_awal: Number(checkoutForm.odometer_awal),
          level_bbm_awal: checkoutForm.level_bbm_awal,
          kondisi_awal: checkoutForm.kondisi_awal,
          deposit_diterima: Boolean(checkoutForm.deposit_diterima)
        }
      });
      onNotify(`Unit untuk ${checkoutTarget.kode_booking} resmi diserahkan.`, 'success');
      setCheckoutTarget(null);
      await loadTabData();
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleReturnSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest(`/api/admin/reservasi/${returnTarget.id}/pengembalian`, {
        method: 'POST',
        body: {
          waktu_kembali_aktual: localWibInputToIso(returnForm.waktu_kembali_aktual),
          odometer_akhir: Number(returnForm.odometer_akhir),
          level_bbm_akhir: returnForm.level_bbm_akhir,
          kondisi_akhir: returnForm.kondisi_akhir,
          catatan_kerusakan: returnForm.catatan_kerusakan,
          biaya_kerusakan: Number(returnForm.biaya_kerusakan || 0),
          metode_pelunasan: returnForm.metode_pelunasan,
          alihkan_ke_perawatan: Boolean(returnForm.alihkan_ke_perawatan)
        }
      });
      const addedCharge = res.reservasi?.pengembalian?.total_tagihan_tambahan || 0;
      const conflictNote = res.future_conflicts?.length ? ` (${res.future_conflicts.length} booking mendatang perlu Reassign)` : '';
      onNotify(
        `Pengembalian ${returnTarget.kode_booking} selesai. Tagihan tambahan: ${formatRupiah(addedCharge)}.${conflictNote}`,
        res.future_conflicts?.length ? 'warning' : 'success'
      );
      setReturnTarget(null);
      await loadTabData();
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleReassignSubmit = async (e) => {
    e.preventDefault();
    try {
      await apiRequest(`/api/admin/reservasi/${reassignTarget.id}/reassign`, {
        method: 'PATCH',
        body: {
          kendaraan_baru_id: Number(reassignForm.kendaraan_baru_id),
          alasan: reassignForm.alasan,
          refund_downgrade: Boolean(reassignForm.refund_downgrade)
        }
      });
      onNotify(`Unit untuk ${reassignTarget.kode_booking} berhasil dialihkan.`, 'success');
      setReassignTarget(null);
      await loadTabData();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleMarkNoShow = async (resv) => {
    try {
      await apiRequest(`/api/admin/reservasi/${resv.id}/no-show`, { method: 'POST', body: {} });
      onNotify(`Reservasi ${resv.kode_booking} ditandai No-Show.`, 'warning');
      await loadTabData();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleSaveVehicle = async (e) => {
    e.preventDefault();
    try {
      if (editingVehicleId) {
        await apiRequest(`/api/admin/kendaraan/${editingVehicleId}`, { method: 'PUT', body: vehicleForm });
        onNotify('Data kendaraan berhasil diperbarui.', 'success');
      } else {
        await apiRequest('/api/admin/kendaraan', { method: 'POST', body: vehicleForm });
        onNotify('Unit kendaraan baru ditambahkan.', 'success');
      }
      setVehicleModalOpen(false);
      setEditingVehicleId(null);
      await loadTabData('armada');
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleChangeVehicleStatus = async (vehicleId, newStatus, forceConfirm = false) => {
    try {
      await apiRequest(`/api/admin/kendaraan/${vehicleId}/status`, {
        method: 'PATCH',
        body: { status_armada: newStatus, force_confirm: forceConfirm }
      });
      setForceMaintModal(null);
      onNotify(`Status unit diubah menjadi ${labelFor(newStatus)}.`, 'success');
      await loadTabData('armada');
      onRefreshBootstrap();
    } catch (err) {
      if (err.code === 'MAINTENANCE_CONFLICT') {
        setForceMaintModal({ vehicleId, newStatus, message: err.message, conflicts: err.details?.conflicts || [] });
      } else {
        onNotify(err.message, 'error');
      }
    }
  };

  const handleDeleteVehicle = async (vehicleId) => {
    try {
      await apiRequest(`/api/admin/kendaraan/${vehicleId}`, { method: 'DELETE' });
      onNotify('Unit kendaraan dinonaktifkan (soft delete).', 'success');
      await loadTabData('armada');
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleCreateKategori = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/kategori', { method: 'POST', body: kategoriBaru });
      setKategoriBaru({ nama_kategori: '', deskripsi: '' });
      onNotify('Kategori ditambahkan.', 'success');
      await loadTabData('armada');
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleCreateMaint = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/perawatan', {
        method: 'POST',
        body: {
          ...maintForm,
          kendaraan_id: Number(maintForm.kendaraan_id),
          waktu_mulai: localWibInputToIso(maintForm.waktu_mulai),
          waktu_selesai: localWibInputToIso(maintForm.waktu_selesai),
          biaya_servis: Number(maintForm.biaya_servis || 0)
        }
      });
      onNotify('Jadwal perawatan tercatat.', 'success');
      await loadTabData('armada');
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleMaintStatusUpdate = async (maintId, status, extra = {}) => {
    try {
      await apiRequest(`/api/admin/perawatan/${maintId}/status`, {
        method: 'PATCH',
        body: { status, ...extra }
      });
      setCompleteMaintTarget(null);
      onNotify('Status jadwal perawatan diperbarui.', 'success');
      await loadTabData('armada');
      onRefreshBootstrap();
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleApproveKyc = async (userId, dokumen) => {
    try {
      const res = await apiRequest(`/api/admin/kyc/${userId}`, {
        method: 'PATCH',
        body: { dokumen, aksi: 'approve', catatan: `${dokumen.toUpperCase()} valid dan terverifikasi` }
      });
      onNotify(`${dokumen.toUpperCase()} atas nama ${res.user.nama} disetujui.`, 'success');
      setKycModalUser(res.user);
      await loadTabData('pelanggan');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleRejectKycSubmit = async (e) => {
    e.preventDefault();
    try {
      const res = await apiRequest(`/api/admin/kyc/${kycRejectForm.userId}`, {
        method: 'PATCH',
        body: { dokumen: kycRejectForm.dokumen, aksi: 'reject', catatan: kycRejectForm.catatan }
      });
      onNotify(`${kycRejectForm.dokumen.toUpperCase()} ditolak dan reservasi tertunda diproses refund otomatis.`, 'warning');
      setKycRejectForm({ open: false, userId: null, dokumen: 'ktp', catatan: '' });
      setKycModalUser(res.user);
      await loadTabData('pelanggan');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  // Terbitkan tautan atur password sekali pakai lalu kirim via WhatsApp pelanggan.
  const handleIssueResetLink = async (p) => {
    try {
      const res = await apiRequest(`/api/admin/pelanggan/${p.id}/reset-link`, { method: 'POST' });
      const pesan = `Halo ${p.nama}, berikut tautan untuk mengatur password akun DriveFive Anda (berlaku 24 jam, sekali pakai): ${res.url}`;
      window.open(buildWaLink(res.no_hp || p.no_hp, pesan), '_blank', 'noopener');
      onNotify('Tautan atur password diterbitkan dan dibuka di WhatsApp.', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleToggleBlacklist = async (e) => {
    e.preventDefault();
    try {
      const target = blacklistModal.user;
      const nextState = !target.is_blacklisted;
      await apiRequest(`/api/admin/pelanggan/${target.id}/blacklist`, {
        method: 'PATCH',
        body: { is_blacklisted: nextState, alasan: blacklistModal.alasan || 'Pelanggaran kebijakan sewa' }
      });
      setBlacklistModal({ open: false, user: null, alasan: '' });
      onNotify(`Status blacklist ${target.nama} diperbarui.`, 'success');
      await loadTabData('pelanggan');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleDownloadCsv = async () => {
    try {
      const qs = new URLSearchParams();
      if (lapFilter.dari) qs.set('dari', lapFilter.dari);
      if (lapFilter.sampai) qs.set('sampai', lapFilter.sampai);
      if (lapFilter.basis) qs.set('basis', lapFilter.basis);
      if (lapFilter.kategori_id) qs.set('kategori_id', lapFilter.kategori_id);
      const res = await fetch(`/api/admin/laporan/export-csv?${qs.toString()}`, {
        credentials: 'same-origin'
      });
      if (!res.ok) throw new Error('Gagal mengunduh berkas CSV laporan.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `laporan-keuangan-${lapFilter.dari}-${lapFilter.sampai}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onNotify('CSV laporan berhasil diunduh.', 'success');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  const handleSavePengaturan = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/pengaturan', { method: 'PUT', body: pengaturan });
      onNotify('Pengaturan sistem berhasil disimpan.', 'success');
      onRefreshBootstrap();
      await loadTabData('pengaturan');
    } catch (err) {
      onNotify(err.message, 'error');
    }
  };

  return (
    <main className="container section-block">
      <div className="stack-md">
        <div className="row-between">
          <div>
            <h1 className="section-heading">
              Portal <strong>Operasional</strong> Pengelola
            </h1>
            <p className="section-subcopy">
              Operator aktif: {user.nama} ({user.email})
            </p>
          </div>
          <button type="button" className="btn-outline-pill" onClick={() => loadTabData(activeTab)} disabled={loading}>
            <RefreshCw size={16} />
            <span>{loading ? 'Memuat...' : 'Segarkan Data'}</span>
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="admin-tabs" role="tablist" aria-label="Menu Portal Pengelola">
          {ADMIN_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              className={`admin-tab-btn ${activeTab === t.id ? 'active' : ''}`}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* TAB 1: DASHBOARD */}
        {activeTab === 'dashboard' && dashboard && (
          <div className="stack-lg">
            <div className="row-between">
              <h2 className="section-heading">Ringkasan Armada Harian</h2>
              <button type="button" className="btn-emerald-pill" onClick={handleCopyBriefing}>
                <ClipboardCopy size={16} />
                <span>Salin Briefing Pagi</span>
              </button>
            </div>

            <div className="kpi-grid">
              <div className="kpi-tile">
                <p className="muted-sm">Unit Tersedia</p>
                <p className="kpi-val tabular-nums">
                  {dashboard.kpi.tersedia} / {dashboard.kpi.total_armada}
                </p>
                <span className="badge badge-slate">Perawatan: {dashboard.kpi.dalam_perawatan}</span>
              </div>
              <div className="kpi-tile">
                <p className="muted-sm">Sedang Disewa</p>
                <p className="kpi-val tabular-nums">{dashboard.kpi.sedang_disewa}</p>
                <span className={dashboard.kpi.overdue_count > 0 ? 'badge badge-red' : 'badge badge-emerald'}>
                  Overdue: {dashboard.kpi.overdue_count}
                </span>
              </div>
              <div className="kpi-tile">
                <p className="muted-sm">Antrean KYC</p>
                <p className="kpi-val tabular-nums">{dashboard.kpi.kyc_pending_count}</p>
                <button
                  type="button"
                  className="btn-outline-pill"
                  onClick={() => setActiveTab('pelanggan')}
                >
                  Tinjau Dokumen
                </button>
              </div>
              <div className="kpi-tile">
                <p className="muted-sm">Piutang Denda</p>
                <p className="kpi-val tabular-nums">{formatRupiah(dashboard.kpi.piutang_denda_belum_lunas)}</p>
                <span className="badge badge-amber">Menunggu Pelunasan</span>
              </div>
            </div>

            <div className="form-grid-2">
              <section className="panel-card stack-md">
                <h3>Pengambilan & Pengembalian Hari Ini</h3>
                <p className="muted-sm">Agenda serah terima terjadwal untuk tanggal hari ini.</p>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Tipe</th>
                        <th>Booking</th>
                        <th>Unit</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dashboard.alerts.pickups_today.map((r) => (
                        <tr key={`pk-${r.id}`}>
                          <td><span className="badge badge-emerald">Ambil</span></td>
                          <td className="mono">{r.kode_booking}</td>
                          <td>{r.kendaraan?.merk} {r.kendaraan?.model}</td>
                          <td>
                            <button type="button" className="btn-outline-pill" onClick={() => setActiveTab('reservasi')}>
                              Proses
                            </button>
                          </td>
                        </tr>
                      ))}
                      {dashboard.alerts.returns_today.map((r) => (
                        <tr key={`rt-${r.id}`}>
                          <td><span className="badge badge-blue">Kembali</span></td>
                          <td className="mono">{r.kode_booking}</td>
                          <td>{r.kendaraan?.merk} {r.kendaraan?.model}</td>
                          <td>
                            <button type="button" className="btn-outline-pill" onClick={() => setActiveTab('reservasi')}>
                              Cek
                            </button>
                          </td>
                        </tr>
                      ))}
                      {dashboard.alerts.pickups_today.length === 0 && dashboard.alerts.returns_today.length === 0 && (
                        <tr>
                          <td colSpan={4}>Tidak ada jadwal serah terima hari ini.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel-card stack-md">
                <h3>Peringatan Overdue, Servis & Pajak</h3>
                <p className="muted-sm">Tindakan segera untuk menjaga kelayakan armada.</p>
                {dashboard.alerts.overdue.map((r) => (
                  <div key={`ov-${r.id}`} className="alert-banner alert-error">
                    <div>
                      <strong>Overdue {r.kode_booking}</strong> ({r.pelanggan?.nama}), berakhir {formatWib(r.waktu_selesai)}
                    </div>
                    <a
                      href={buildWaLink(r.pelanggan?.no_hp, `Halo ${r.pelanggan?.nama}, jadwal sewa ${r.kode_booking} telah melewati batas kembali. Mohon konfirmasi pengembalian unit.`)}
                      target="_blank"
                      rel="noreferrer"
                      className="btn-danger-pill"
                    >
                      Hubungi WA
                    </a>
                  </div>
                ))}
                {dashboard.alerts.servis.map((v) => (
                  <div key={`srv-${v.id}`} className="alert-banner alert-warning">
                    <span>
                      Servis Segera: {v.merk} {v.model} ({v.plat_nomor}), sisa {v.batas_servis_berikutnya_km - v.odometer_terakhir} km
                    </span>
                    <button type="button" className="btn-outline-pill" onClick={() => setActiveTab('armada')}>
                      Jadwalkan
                    </button>
                  </div>
                ))}
                {dashboard.alerts.stnk.map((v) => (
                  <div key={`stnk-${v.id}`} className="alert-banner alert-info">
                    <span>
                      STNK / Pajak Mendekati Tempo: {v.plat_nomor} ({v.tanggal_jatuh_tempo_pajak})
                    </span>
                  </div>
                ))}
                {dashboard.alerts.overdue.length === 0 && dashboard.alerts.servis.length === 0 && dashboard.alerts.stnk.length === 0 && (
                  <div className="alert-banner alert-success">
                    <span>Seluruh unit dalam batas aman servis, pajak, dan ketepatan waktu.</span>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* TAB 2: KALENDER MATRIX */}
        {activeTab === 'kalender' && (
          <section className="panel-card stack-md">
            <div className="row-between">
              <div>
                <h2>Kalender Ketersediaan Lintas Unit (7 Hari)</h2>
                <p className="muted-sm">Jeda inspeksi & cuci otomatis: {kalender.buffer_menit} menit setelah jadwal kembali.</p>
              </div>
              <div className="row-wrap">
                <button type="button" className="btn-outline-pill" onClick={() => setCalOffsetDays((d) => d - 7)}>
                  7 Hari Sebelumnya
                </button>
                <button type="button" className="btn-outline-pill" onClick={() => setCalOffsetDays(0)}>
                  Hari Ini
                </button>
                <button type="button" className="btn-outline-pill" onClick={() => setCalOffsetDays((d) => d + 7)}>
                  7 Hari Berikutnya
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Armada</th>
                    {calendarDays.map((d) => (
                      <th key={d.toISOString()}>
                        {new Intl.DateTimeFormat('id-ID', { weekday: 'short', day: '2-digit', month: 'short' }).format(d)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {kalender.vehicles.map((v) => (
                    <tr key={v.id}>
                      <td>
                        <strong>{v.merk} {v.model}</strong>
                        <div className="muted-sm mono">{v.plat_nomor}</div>
                      </td>
                      {calendarDays.map((dayDate) => {
                        const dayStart = dayDate.getTime();
                        const dayEnd = dayStart + 86400_000;
                        const dayEvents = (v.events || []).filter((ev) => {
                          const s = new Date(ev.mulai).getTime();
                          const e = new Date(ev.buffer_selesai || ev.selesai).getTime();
                          return s < dayEnd && e > dayStart;
                        });
                        return (
                          <td key={`${v.id}-${dayStart}`}>
                            {dayEvents.length === 0 ? (
                              <span className="badge badge-emerald">Kosong</span>
                            ) : (
                              <div className="stack-sm">
                                {dayEvents.map((ev) => (
                                  <span key={ev.id} className={badgeClassFor(ev.status)} title={`${ev.label} (${formatWib(ev.mulai)} - ${formatWib(ev.selesai)})`}>
                                    {ev.label}
                                  </span>
                                ))}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 3: RESERVASI & SERAH TERIMA */}
        {activeTab === 'reservasi' && (
          <div className="stack-lg">
            <section className="panel-card stack-md">
              <h2>Reservasi & Transaksi Loket</h2>
              <div className="row-between">
                <div className="row-wrap">
                  <div className="field-group">
                    <label htmlFor="admin-res-search" className="field-label">Cari Booking / Plat / Nama</label>
                    <input
                      id="admin-res-search"
                      className="input-control"
                      placeholder="Contoh: D5-2026 atau B 1928"
                      value={resSearch}
                      onChange={(e) => setResSearch(e.target.value)}
                    />
                  </div>
                  <div className="field-group">
                    <label htmlFor="admin-res-status" className="field-label">Filter Status</label>
                    <select
                      id="admin-res-status"
                      className="select-control"
                      value={resFilterStatus}
                      onChange={(e) => setResFilterStatus(e.target.value)}
                    >
                      <option value="">Semua Status</option>
                      <option value="menunggu_pembayaran">Menunggu Pembayaran</option>
                      <option value="menunggu_verifikasi_kyc">Menunggu KYC</option>
                      <option value="dikonfirmasi">Dikonfirmasi</option>
                      <option value="sedang_disewa">Sedang Disewa</option>
                      <option value="overdue">Overdue</option>
                      <option value="selesai">Selesai</option>
                      <option value="dibatalkan">Dibatalkan</option>
                    </select>
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-emerald-pill"
                  onClick={() => {
                    setWalkInForm((prev) => ({
                      ...prev,
                      kendaraan_id: String(vehiclesAll[0]?.id || '')
                    }));
                    setWalkInOpen(true);
                  }}
                >
                  <Plus size={16} />
                  <span>Input Walk-In Baru</span>
                </button>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Kode & Pelanggan</th>
                      <th>Unit</th>
                      <th>Jadwal Sewa</th>
                      <th>Total & Status</th>
                      <th>Aksi Operasional</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reservasiList.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <strong className="mono">{r.kode_booking}</strong>
                          <div>{r.pelanggan?.nama}</div>
                          <div className="muted-sm">{r.dengan_supir ? `Supir: ${r.supir?.nama || 'Ditugaskan'}` : 'Lepas Kunci'}</div>
                        </td>
                        <td>
                          <div>{r.kendaraan?.merk} {r.kendaraan?.model}</div>
                          <div className="muted-sm mono">{r.kendaraan?.plat_nomor}</div>
                        </td>
                        <td>
                          <div>Ambil: {formatWib(r.waktu_mulai)}</div>
                          <div>Kembali: {formatWib(r.waktu_selesai)}</div>
                        </td>
                        <td>
                          <div className="tabular-nums"><strong>{formatRupiah(r.total_biaya_sewa)}</strong></div>
                          {Number(r.deposit_jaminan_snapshot) > 0 && (
                            <div className="muted-sm">Deposit {formatRupiah(r.deposit_jaminan_snapshot)}: {{ belum_diterima: 'belum diterima', diterima: 'ditahan', dikembalikan: 'dikembalikan' }[r.status_deposit] || '-'}</div>
                          )}
                          {(r.layanan_antar || r.layanan_jemput) && <div className="muted-sm">{[r.layanan_antar && 'Antar', r.layanan_jemput && 'Jemput'].filter(Boolean).join(' + ')}</div>}
                          <span className={badgeClassFor(r.is_overdue ? 'overdue' : r.status_reservasi)}>
                            {r.is_overdue ? 'Overdue' : labelFor(r.status_reservasi)}
                          </span>
                        </td>
                        <td>
                          <div className="row-wrap">
                            <button type="button" className="btn-outline-pill" onClick={() => onOpenReservation(r)}>
                              BAST & Tagihan
                            </button>
                            {r.status_reservasi === 'dikonfirmasi' && (
                              <>
                                <button
                                  type="button"
                                  className="btn-emerald-pill"
                                  onClick={() => {
                                    setCheckoutTarget(r);
                                    setCheckoutForm({
                                      odometer_awal: String(r.kendaraan?.odometer_terakhir || 0),
                                      level_bbm_awal: 'penuh',
                                      kondisi_awal: 'Kondisi baik dan lengkap',
                                      deposit_diterima: false
                                    });
                                  }}
                                >
                                  Check-Out
                                </button>
                                <button
                                  type="button"
                                  className="btn-dark-pill"
                                  onClick={() => {
                                    const alt = vehiclesAll.find((v) => v.id !== r.kendaraan_id && v.status_armada === 'tersedia');
                                    setReassignTarget(r);
                                    setReassignForm({
                                      kendaraan_baru_id: String(alt?.id || ''),
                                      alasan: 'Penyesuaian unit operasional siap jalan',
                                      refund_downgrade: true
                                    });
                                  }}
                                >
                                  Reassign Unit
                                </button>
                                <button type="button" className="btn-danger-pill" onClick={() => handleMarkNoShow(r)}>
                                  No-Show
                                </button>
                              </>
                            )}
                            {r.status_reservasi === 'sedang_disewa' && (
                              <button
                                type="button"
                                className="btn-emerald-pill"
                                onClick={() => {
                                  setReturnTarget(r);
                                  setReturnForm({
                                    waktu_kembali_aktual: toLocalInputWib(new Date()),
                                    odometer_akhir: String((r.kendaraan?.odometer_terakhir || 0) + 120),
                                    level_bbm_akhir: 'penuh',
                                    kondisi_akhir: 'baik',
                                    catatan_kerusakan: '',
                                    biaya_kerusakan: '0',
                                    metode_pelunasan: r.status_deposit === 'diterima' && Number(r.deposit_jaminan_snapshot) > 0 ? 'potong_deposit' : 'tunai',
                                    alihkan_ke_perawatan: false
                                  });
                                }}
                              >
                                Proses Kembali
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {reservasiList.length === 0 && (
                      <tr>
                        <td colSpan={5}>Tidak ada reservasi sesuai filter pencarian.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 4: ARMADA & PERAWATAN */}
        {activeTab === 'armada' && (
          <div className="stack-lg">
            <section className="panel-card stack-md">
              <div className="row-between">
                <h2>Daftar Unit Kendaraan ({kalender.vehicles.length})</h2>
                <button
                  type="button"
                  className="btn-emerald-pill"
                  onClick={() => {
                    setEditingVehicleId(null);
                    setVehicleForm({
                      kategori_id: String(kategoriList[0]?.id || '1'),
                      plat_nomor: '',
                      merk: '',
                      model: '',
                      warna: 'Hitam',
                      tahun: '2025',
                      transmisi: 'matic',
                      bahan_bakar: 'Bensin',
                      kapasitas_penumpang: '5',
                      tarif_harian: '450000',
                      odometer_terakhir: '1000',
                      tanggal_jatuh_tempo_pajak: new Date(Date.now() + 180 * 86400_000).toISOString().slice(0, 10),
                      foto_utama_url: '/images/cat-mpv.jpg'
                    });
                    setVehicleModalOpen(true);
                  }}
                >
                  <Plus size={16} />
                  <span>Tambah Unit Baru</span>
                </button>
              </div>

              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Unit & Plat</th>
                      <th>Tarif / 24 Jam</th>
                      <th>Odometer & Batas Servis</th>
                      <th>Status Armada</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kalender.vehicles.map((v) => (
                      <tr key={v.id}>
                        <td>
                          <strong>{v.merk} {v.model} ({v.tahun})</strong>
                          <div className="muted-sm mono">{v.plat_nomor} ({v.transmisi}, {v.kapasitas_penumpang} kursi)</div>
                        </td>
                        <td className="tabular-nums">{formatRupiah(v.tarif_harian)}</td>
                        <td className="tabular-nums">
                          <div>{v.odometer_terakhir.toLocaleString('id-ID')} km</div>
                          <div className="muted-sm">Batas servis: {v.batas_servis_berikutnya_km.toLocaleString('id-ID')} km</div>
                        </td>
                        <td>
                          <span className={badgeClassFor(v.status_armada)}>{labelFor(v.status_armada)}</span>
                        </td>
                        <td>
                          <div className="row-wrap">
                            <button
                              type="button"
                              className="btn-outline-pill"
                              onClick={() => {
                                setEditingVehicleId(v.id);
                                setVehicleForm({
                                  kategori_id: String(v.kategori_id),
                                  plat_nomor: v.plat_nomor,
                                  merk: v.merk,
                                  model: v.model,
                                  warna: v.warna,
                                  tahun: String(v.tahun),
                                  transmisi: v.transmisi,
                                  bahan_bakar: v.bahan_bakar,
                                  kapasitas_penumpang: String(v.kapasitas_penumpang),
                                  tarif_harian: String(v.tarif_harian),
                                  odometer_terakhir: String(v.odometer_terakhir),
                                  tanggal_jatuh_tempo_pajak: v.tanggal_jatuh_tempo_pajak || '',
                                  foto_utama_url: v.foto_utama_url || '/images/cat-mpv.jpg'
                                });
                                setVehicleModalOpen(true);
                              }}
                            >
                              Edit
                            </button>
                            {v.status_armada !== 'tersedia' && (
                              <button type="button" className="btn-emerald-pill" onClick={() => handleChangeVehicleStatus(v.id, 'tersedia')}>
                                Aktifkan
                              </button>
                            )}
                            {v.status_armada === 'tersedia' && (
                              <button type="button" className="btn-outline-pill" onClick={() => handleChangeVehicleStatus(v.id, 'dalam_perawatan')}>
                                Set Bengkel
                              </button>
                            )}
                            <button type="button" className="btn-danger-pill" onClick={() => handleDeleteVehicle(v.id)}>
                              Hapus
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Kategori & Jadwal Perawatan */}
            <div className="form-grid-2">
              <section className="panel-card stack-md">
                <h3>Kategori Kendaraan</h3>
                <form onSubmit={handleCreateKategori} className="stack-sm">
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="kat-nama" className="field-label">Nama Kategori</label>
                      <input
                        id="kat-nama"
                        className="input-control"
                        required
                        value={kategoriBaru.nama_kategori}
                        onChange={(e) => setKategoriBaru((p) => ({ ...p, nama_kategori: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="kat-desc" className="field-label">Deskripsi Singkat</label>
                      <input
                        id="kat-desc"
                        className="input-control"
                        value={kategoriBaru.deskripsi}
                        onChange={(e) => setKategoriBaru((p) => ({ ...p, deskripsi: e.target.value }))}
                      />
                    </div>
                  </div>
                  <button type="submit" className="btn-dark-pill">Tambah Kategori</button>
                </form>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Nama</th>
                        <th>Deskripsi</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {kategoriList.map((k) => (
                        <tr key={k.id}>
                          <td><strong>{k.nama_kategori}</strong></td>
                          <td>{k.deskripsi || '-'}</td>
                          <td>
                            <button
                              type="button"
                              className="btn-outline-pill"
                              onClick={async () => {
                                try {
                                  await apiRequest(`/api/admin/kategori/${k.id}`, { method: 'DELETE' });
                                  await loadTabData('armada');
                                  onRefreshBootstrap();
                                } catch (err) {
                                  onNotify(err.message, 'error');
                                }
                              }}
                            >
                              Hapus
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel-card stack-md">
                <h3>Jadwal & Riwayat Perawatan</h3>
                <form onSubmit={handleCreateMaint} className="stack-sm">
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="mnt-unit" className="field-label">Pilih Unit</label>
                      <select
                        id="mnt-unit"
                        className="select-control"
                        required
                        value={maintForm.kendaraan_id || String(kalender.vehicles[0]?.id || '')}
                        onChange={(e) => setMaintForm((p) => ({ ...p, kendaraan_id: e.target.value }))}
                      >
                        {kalender.vehicles.map((v) => (
                          <option key={v.id} value={v.id}>{v.merk} {v.model} ({v.plat_nomor})</option>
                        ))}
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor="mnt-jenis" className="field-label">Jenis Perawatan</label>
                      <input
                        id="mnt-jenis"
                        className="input-control"
                        required
                        value={maintForm.jenis_perawatan}
                        onChange={(e) => setMaintForm((p) => ({ ...p, jenis_perawatan: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="mnt-mulai" className="field-label">Mulai Servis (WIB)</label>
                      <input
                        id="mnt-mulai"
                        type="datetime-local"
                        className="input-control"
                        required
                        value={maintForm.waktu_mulai}
                        onChange={(e) => setMaintForm((p) => ({ ...p, waktu_mulai: e.target.value }))}
                      />
                    </div>
                    <div className="field-group">
                      <label htmlFor="mnt-selesai" className="field-label">Estimasi Selesai (WIB)</label>
                      <input
                        id="mnt-selesai"
                        type="datetime-local"
                        className="input-control"
                        required
                        value={maintForm.waktu_selesai}
                        onChange={(e) => setMaintForm((p) => ({ ...p, waktu_selesai: e.target.value }))}
                      />
                    </div>
                  </div>
                  <div className="row-wrap">
                    <label htmlFor="mnt-reset" className="row-wrap">
                      <input
                        id="mnt-reset"
                        type="checkbox"
                        checked={maintForm.reset_siklus_servis}
                        onChange={(e) => setMaintForm((p) => ({ ...p, reset_siklus_servis: e.target.checked }))}
                      />
                      <span>Reset siklus batas servis berikutnya saat selesai</span>
                    </label>
                  </div>
                  <button
                    type="submit"
                    className="btn-dark-pill"
                    onClick={() => {
                      if (!maintForm.kendaraan_id && kalender.vehicles[0]) {
                        setMaintForm((p) => ({ ...p, kendaraan_id: String(kalender.vehicles[0].id) }));
                      }
                    }}
                  >
                    <Wrench size={16} />
                    <span>Simpan Jadwal Perawatan</span>
                  </button>
                </form>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Unit</th>
                        <th>Jenis & Jadwal</th>
                        <th>Status</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {perawatanList.map((m) => (
                        <tr key={m.id}>
                          <td>{m.kendaraan?.merk} {m.kendaraan?.model}</td>
                          <td>
                            <div><strong>{m.jenis_perawatan}</strong></div>
                            <div className="muted-sm">{formatWib(m.waktu_mulai)}</div>
                          </td>
                          <td><span className={badgeClassFor(m.status)}>{labelFor(m.status)}</span></td>
                          <td>
                            <div className="row-wrap">
                              {m.status === 'terjadwal' && (
                                <button type="button" className="btn-outline-pill" onClick={() => handleMaintStatusUpdate(m.id, 'berlangsung')}>
                                  Mulai
                                </button>
                              )}
                              {['terjadwal', 'berlangsung'].includes(m.status) && (
                                <button
                                  type="button"
                                  className="btn-emerald-pill"
                                  onClick={() => {
                                    setCompleteMaintTarget(m);
                                    setCompleteMaintForm({
                                      odometer_saat_servis: String(m.kendaraan?.odometer_terakhir || 0),
                                      biaya_servis: String(m.biaya_servis || 450000),
                                      reset_siklus_servis: m.reset_siklus_servis
                                    });
                                  }}
                                >
                                  Selesai
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        )}

        {/* TAB 5: KYC & PELANGGAN */}
        {activeTab === 'pelanggan' && (
          <section className="panel-card stack-md">
            <h2>Verifikasi Dokumen KYC & Status Pelanggan</h2>
            <p className="muted-sm">
              KTP dan SIM diverifikasi secara terpisah. Pelanggan dengan supir cukup memenuhi status KTP terverifikasi.
            </p>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Pelanggan</th>
                    <th>Status KTP</th>
                    <th>Status SIM</th>
                    <th>Blacklist</th>
                    <th>Aksi Verifikasi</th>
                  </tr>
                </thead>
                <tbody>
                  {pelangganList.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.nama}</strong>
                        <div className="muted-sm">{p.email}</div>
                        <a href={buildWaLink(p.no_hp, `Halo ${p.nama}, admin DriveFive menghubungi terkait verifikasi akun Anda.`)} target="_blank" rel="noreferrer" className="muted-sm wa-link">
                          WA: {p.no_hp}
                        </a>
                      </td>
                      <td>
                        <span className={badgeClassFor(p.status_ktp)}>{labelFor(p.status_ktp)}</span>
                        {p.no_ktp && <div className="muted-sm mono" title="NIK lengkap ada di Periksa Dokumen">{maskNik(p.no_ktp)}</div>}
                      </td>
                      <td>
                        <span className={badgeClassFor(p.status_sim)}>{labelFor(p.status_sim)}</span>
                        {p.no_sim && <div className="muted-sm mono">{p.no_sim}</div>}
                      </td>
                      <td>
                        {p.is_blacklisted ? (
                          <span className="badge badge-red">Diblokir</span>
                        ) : (
                          <span className="badge badge-emerald">Bersih</span>
                        )}
                      </td>
                      <td>
                        <div className="row-wrap">
                          <button type="button" className="btn-outline-pill" onClick={() => setKycModalUser(p)}>
                            Periksa Dokumen
                          </button>
                          <button
                            type="button"
                            className={p.is_blacklisted ? 'btn-emerald-pill' : 'btn-danger-pill'}
                            onClick={() => setBlacklistModal({ open: true, user: p, alasan: p.alasan_blacklist || '' })}
                          >
                            {p.is_blacklisted ? 'Pulihkan' : 'Blacklist'}
                          </button>
                          <button type="button" className="btn-outline-pill" onClick={() => handleIssueResetLink(p)}>
                            {p.has_password ? 'Tautan Reset Password' : 'Tautan Klaim Akun'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* TAB 6: TARIF, KUPON, SUPIR, ULASAN, OPERATOR */}
        {activeTab === 'operasional' && (
          <div className="stack-lg">
            <div className="form-grid-2">
              {/* Aturan Tarif */}
              <section className="panel-card stack-md">
                <h3>Aturan Tarif Musiman & Diskon Durasi</h3>
                <form
                  className="stack-sm"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiRequest('/api/admin/aturan-tarif', {
                        method: 'POST',
                        body: {
                          ...tarifForm,
                          waktu_mulai: tarifForm.waktu_mulai ? localWibInputToIso(tarifForm.waktu_mulai) : null,
                          waktu_selesai: tarifForm.waktu_selesai ? localWibInputToIso(tarifForm.waktu_selesai) : null
                        }
                      });
                      onNotify('Aturan tarif baru aktif.', 'success');
                      setTarifForm({ nama_aturan: '', tipe_aturan: 'peak_multiplier', kategori_id: '', kendaraan_id: '', waktu_mulai: '', waktu_selesai: '', min_hari: '', persentase_penyesuaian: '20' });
                      await loadTabData('operasional');
                    } catch (err) {
                      onNotify(err.message, 'error');
                    }
                  }}
                >
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="trf-nama" className="field-label">Nama Aturan</label>
                      <input id="trf-nama" className="input-control" required value={tarifForm.nama_aturan} onChange={(e) => setTarifForm((p) => ({ ...p, nama_aturan: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="trf-tipe" className="field-label">Tipe</label>
                      <select id="trf-tipe" className="select-control" value={tarifForm.tipe_aturan} onChange={(e) => setTarifForm((p) => ({ ...p, tipe_aturan: e.target.value }))}>
                        <option value="peak_multiplier">Kenaikan Musiman (+%)</option>
                        <option value="diskon_durasi">Diskon Durasi (-%)</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor="trf-pct" className="field-label">Persentase (%)</label>
                      <input id="trf-pct" type="number" className="input-control" required value={tarifForm.persentase_penyesuaian} onChange={(e) => setTarifForm((p) => ({ ...p, persentase_penyesuaian: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="trf-min" className="field-label">Min Hari (jika diskon durasi)</label>
                      <input id="trf-min" type="number" className="input-control" value={tarifForm.min_hari} onChange={(e) => setTarifForm((p) => ({ ...p, min_hari: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="trf-mulai" className="field-label">Mulai Periode (opsional)</label>
                      <input id="trf-mulai" type="datetime-local" className="input-control" value={tarifForm.waktu_mulai} onChange={(e) => setTarifForm((p) => ({ ...p, waktu_mulai: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="trf-selesai" className="field-label">Akhir Periode (opsional)</label>
                      <input id="trf-selesai" type="datetime-local" className="input-control" value={tarifForm.waktu_selesai} onChange={(e) => setTarifForm((p) => ({ ...p, waktu_selesai: e.target.value }))} />
                    </div>
                  </div>
                  <button type="submit" className="btn-dark-pill">Simpan Aturan Tarif</button>
                </form>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Aturan</th>
                        <th>Tipe</th>
                        <th>Nilai</th>
                      </tr>
                    </thead>
                    <tbody>
                      {operasionalData.aturan_tarif.map((a) => (
                        <tr key={a.id}>
                          <td>{a.nama_aturan}</td>
                          <td>{a.tipe_aturan}</td>
                          <td className="tabular-nums">{a.persentase_penyesuaian}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              {/* Kupon Promo */}
              <section className="panel-card stack-md">
                <h3>Kupon Promo</h3>
                <form
                  className="stack-sm"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiRequest('/api/admin/kupon', { method: 'POST', body: kuponForm });
                      onNotify('Kupon promo dibuat.', 'success');
                      setKuponForm({ kode_promo: '', nama_promo: '', tipe_diskon: 'persen', nilai_diskon: '10', maks_potongan: '150000', min_durasi_hari: '1', kuota_maks: '25' });
                      await loadTabData('operasional');
                    } catch (err) {
                      onNotify(err.message, 'error');
                    }
                  }}
                >
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="kup-kode" className="field-label">Kode Promo</label>
                      <input id="kup-kode" className="input-control" required value={kuponForm.kode_promo} onChange={(e) => setKuponForm((p) => ({ ...p, kode_promo: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="kup-nama" className="field-label">Nama Promo</label>
                      <input id="kup-nama" className="input-control" required value={kuponForm.nama_promo} onChange={(e) => setKuponForm((p) => ({ ...p, nama_promo: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="kup-tipe" className="field-label">Tipe Diskon</label>
                      <select id="kup-tipe" className="select-control" value={kuponForm.tipe_diskon} onChange={(e) => setKuponForm((p) => ({ ...p, tipe_diskon: e.target.value }))}>
                        <option value="persen">Persentase (%)</option>
                        <option value="nominal">Nominal (Rp)</option>
                      </select>
                    </div>
                    <div className="field-group">
                      <label htmlFor="kup-nilai" className="field-label">Nilai Diskon</label>
                      <input id="kup-nilai" type="number" className="input-control" required value={kuponForm.nilai_diskon} onChange={(e) => setKuponForm((p) => ({ ...p, nilai_diskon: e.target.value }))} />
                    </div>
                  </div>
                  <button type="submit" className="btn-dark-pill">Buat Kupon</button>
                </form>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Kode</th>
                        <th>Potongan</th>
                        <th>Kuota</th>
                      </tr>
                    </thead>
                    <tbody>
                      {operasionalData.kupon_promo.map((k) => (
                        <tr key={k.id}>
                          <td className="mono"><strong>{k.kode_promo}</strong></td>
                          <td className="tabular-nums">
                            {k.tipe_diskon === 'persen' ? `${k.nilai_diskon}%` : formatRupiah(k.nilai_diskon)}
                          </td>
                          <td className="tabular-nums">{k.kuota_terpakai} / {k.kuota_maks ?? 'Tanpa Batas'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            {/* Supir, Ulasan, Operator */}
            <div className="form-grid-2">
              <section className="panel-card stack-md">
                <h3>Manajemen Supir</h3>
                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Supir</th>
                        <th>No. SIM</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {operasionalData.supir.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <strong>{s.nama}</strong>
                            <div className="muted-sm">{s.no_hp}</div>
                          </td>
                          <td className="mono">{s.no_sim}</td>
                          <td>
                            <select
                              aria-label={`Status supir ${s.nama}`}
                              className="select-control"
                              value={s.status_supir}
                              onChange={async (e) => {
                                try {
                                  await apiRequest(`/api/admin/supir/${s.id}/status`, { method: 'PATCH', body: { status_supir: e.target.value } });
                                  await loadTabData('operasional');
                                } catch (err) {
                                  onNotify(err.message, 'error');
                                }
                              }}
                            >
                              <option value="tersedia">Tersedia</option>
                              <option value="cuti">Cuti</option>
                              <option value="nonaktif">Nonaktif</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="panel-card stack-md">
                <h3>Akun Pengelola / Operator</h3>
                <form
                  className="stack-sm"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    try {
                      await apiRequest('/api/admin/operator', { method: 'POST', body: operatorForm });
                      onNotify('Akun pengelola baru berhasil dibuat.', 'success');
                      setOperatorForm({ nama: '', email: '', password: '', no_hp: '' });
                      await loadTabData('operasional');
                    } catch (err) {
                      onNotify(err.message, 'error');
                    }
                  }}
                >
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="op-nama" className="field-label">Nama Operator</label>
                      <input id="op-nama" className="input-control" required value={operatorForm.nama} onChange={(e) => setOperatorForm((p) => ({ ...p, nama: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="op-email" className="field-label">Email</label>
                      <input id="op-email" type="email" className="input-control" required value={operatorForm.email} onChange={(e) => setOperatorForm((p) => ({ ...p, email: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="op-pass" className="field-label">Kata Sandi</label>
                      <input id="op-pass" type="password" className="input-control" required value={operatorForm.password} onChange={(e) => setOperatorForm((p) => ({ ...p, password: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="op-hp" className="field-label">No. WhatsApp</label>
                      <input id="op-hp" className="input-control" value={operatorForm.no_hp} onChange={(e) => setOperatorForm((p) => ({ ...p, no_hp: e.target.value }))} />
                    </div>
                  </div>
                  <button type="submit" className="btn-dark-pill">Tambah Operator</button>
                </form>

                <div className="table-wrap">
                  <table className="data-table">
                    <thead>
                      <tr>
                        <th>Nama</th>
                        <th>Status</th>
                        <th>Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {operasionalData.operators.map((op) => (
                        <tr key={op.id}>
                          <td>
                            <strong>{op.nama}</strong>
                            <div className="muted-sm">{op.email}</div>
                          </td>
                          <td>
                            <span className={op.is_active ? 'badge badge-emerald' : 'badge badge-red'}>
                              {op.is_active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-outline-pill"
                              onClick={async () => {
                                try {
                                  await apiRequest(`/api/admin/operator/${op.id}/active`, {
                                    method: 'PATCH',
                                    body: { is_active: !op.is_active }
                                  });
                                  await loadTabData('operasional');
                                } catch (err) {
                                  onNotify(err.message, 'error');
                                }
                              }}
                            >
                              {op.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>

            <section className="panel-card stack-md">
              <h3>Moderasi Ulasan Pelanggan</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Booking & Pelanggan</th>
                      <th>Rating & Komentar</th>
                      <th>Publikasi</th>
                      <th>Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ulasanList.map((u) => (
                      <tr key={u.id}>
                        <td>
                          <strong className="mono">{u.kode_booking}</strong>
                          <div>{u.pelanggan_nama}</div>
                          <div className="muted-sm">{u.kendaraan_nama}</div>
                        </td>
                        <td>
                          <strong>{u.rating} / 5</strong>
                          <p className="muted-sm">{u.komentar}</p>
                        </td>
                        <td>
                          <span className={u.is_visible ? 'badge badge-emerald' : 'badge badge-slate'}>
                            {u.is_visible ? 'Ditampilkan' : 'Disembunyikan'}
                          </span>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="btn-outline-pill"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/admin/ulasan/${u.id}/visibilitas`, {
                                  method: 'PATCH',
                                  body: { is_visible: !u.is_visible }
                                });
                                await loadTabData('operasional');
                                onRefreshBootstrap();
                              } catch (err) {
                                onNotify(err.message, 'error');
                              }
                            }}
                          >
                            {u.is_visible ? 'Sembunyikan' : 'Tampilkan'}
                          </button>
                        </td>
                      </tr>
                    ))}
                    {ulasanList.length === 0 && (
                      <tr>
                        <td colSpan={4}>Belum ada ulasan masuk.</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* TAB 7: LAPORAN & CSV */}
        {activeTab === 'laporan' && (
          <div className="stack-lg">
            <section className="panel-card stack-md">
              <div className="row-between">
                <h2>Laporan Keuangan & Utilisasi Armada</h2>
                <button type="button" className="btn-emerald-pill" onClick={handleDownloadCsv}>
                  <Download size={16} />
                  <span>Ekspor CSV</span>
                </button>
              </div>
              <div className="form-grid-3">
                <div className="field-group">
                  <label htmlFor="lap-dari" className="field-label">Dari Tanggal</label>
                  <input id="lap-dari" type="date" className="input-control" value={lapFilter.dari} onChange={(e) => setLapFilter((p) => ({ ...p, dari: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="lap-sampai" className="field-label">Sampai Tanggal</label>
                  <input id="lap-sampai" type="date" className="input-control" value={lapFilter.sampai} onChange={(e) => setLapFilter((p) => ({ ...p, sampai: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="lap-basis" className="field-label">Basis Pengakuan</label>
                  <select id="lap-basis" className="select-control" value={lapFilter.basis} onChange={(e) => setLapFilter((p) => ({ ...p, basis: e.target.value }))}>
                    <option value="waktu_bayar">Waktu Pembayaran Lunas</option>
                    <option value="waktu_mulai">Waktu Mulai Sewa</option>
                  </select>
                </div>
              </div>
            </section>

            {laporan && (
              <>
                <div className="kpi-grid">
                  <div className="kpi-tile">
                    <p className="muted-sm">Pendapatan Bersih (Net)</p>
                    <p className="kpi-val tabular-nums">{formatRupiah(laporan.ringkasan.net_revenue)}</p>
                    <span className="muted-sm">Gross: {formatRupiah(laporan.ringkasan.gross_revenue)}</span>
                  </div>
                  <div className="kpi-tile">
                    <p className="muted-sm">Laba Operasional</p>
                    <p className="kpi-val tabular-nums">{formatRupiah(laporan.ringkasan.laba_operasional)}</p>
                    <span className="muted-sm">Biaya Servis: {formatRupiah(laporan.ringkasan.biaya_perawatan)}</span>
                  </div>
                  <div className="kpi-tile">
                    <p className="muted-sm">Utilisasi Armada Realisasi</p>
                    <p className="kpi-val tabular-nums">{laporan.ringkasan.utilisasi_persen}%</p>
                    <span className="badge badge-emerald">Rentang Lintas Periode</span>
                  </div>
                  <div className="kpi-tile">
                    <p className="muted-sm">Total Refund & Denda</p>
                    <p className="kpi-val tabular-nums">{formatRupiah(laporan.ringkasan.pendapatan_denda)}</p>
                    <span className="muted-sm">Refund keluar: {formatRupiah(laporan.ringkasan.total_refund)}</span>
                  </div>
                </div>

                <div className="form-grid-2">
                  <section className="panel-card stack-md">
                    <h3>Peringkat Armada Terlaris</h3>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Unit</th>
                            <th>Sewa</th>
                            <th>Nilai</th>
                          </tr>
                        </thead>
                        <tbody>
                          {laporan.top_kendaraan.map((t) => (
                            <tr key={t.id}>
                              <td>
                                <strong>{t.nama}</strong>
                                <div className="muted-sm mono">{t.plat_nomor}</div>
                              </td>
                              <td className="tabular-nums">{t.jumlah_sewa}x</td>
                              <td className="tabular-nums">{formatRupiah(t.total_nilai)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="panel-card stack-md">
                    <h3>Ledger Transaksi Lunas</h3>
                    <div className="table-wrap">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Referensi & Booking</th>
                            <th>Jenis</th>
                            <th>Jumlah</th>
                          </tr>
                        </thead>
                        <tbody>
                          {laporan.transaksi.map((tx) => (
                            <tr key={tx.id}>
                              <td>
                                <strong className="mono">{tx.kode_referensi}</strong>
                                <div className="muted-sm">{tx.kode_booking} ({tx.kendaraan_label})</div>
                              </td>
                              <td>{labelTagihan(tx.jenis_tagihan)}</td>
                              <td className="tabular-nums">{isRefund(tx) ? '−' : ''}{formatRupiah(tx.jumlah)}</td>
                            </tr>
                          ))}
                          {laporan.transaksi.length === 0 && (
                            <tr>
                              <td colSpan={3}>Belum ada transaksi lunas pada rentang ini.</td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    </div>
                  </section>
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 8: PENGATURAN & AUDIT */}
        {activeTab === 'pengaturan' && (
          <div className="stack-lg">
            {pengaturan && (
              <section className="panel-card stack-md">
                <h2>Pengaturan Kebijakan & Parameter Sewa</h2>
                <form onSubmit={handleSavePengaturan} className="stack-md">
                  <div className="form-grid-3">
                    <div className="field-group">
                      <label htmlFor="cfg-nama" className="field-label">Nama Rental</label>
                      <input id="cfg-nama" className="input-control" value={pengaturan.nama_rental || ''} onChange={(e) => setPengaturan((p) => ({ ...p, nama_rental: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-wa" className="field-label">Nomor WhatsApp Admin</label>
                      <input id="cfg-wa" className="input-control" value={pengaturan.no_wa_admin || ''} onChange={(e) => setPengaturan((p) => ({ ...p, no_wa_admin: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-buf" className="field-label">Buffer Jeda (Menit)</label>
                      <input id="cfg-buf" type="number" min="0" max="1440" required className="input-control" value={pengaturan.buffer_time_menit ?? 180} onChange={(e) => setPengaturan((p) => ({ ...p, buffer_time_menit: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-supir" className="field-label">Tarif Supir / Hari (Rp)</label>
                      <input id="cfg-supir" type="number" min="0" max="10000000" required className="input-control" value={pengaturan.tarif_supir_per_hari ?? 150000} onChange={(e) => setPengaturan((p) => ({ ...p, tarif_supir_per_hari: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-grace" className="field-label">Toleransi Keterlambatan (Menit)</label>
                      <input id="cfg-grace" type="number" min="0" max="600" required className="input-control" value={pengaturan.grace_period_menit ?? 60} onChange={(e) => setPengaturan((p) => ({ ...p, grace_period_menit: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-denda" className="field-label">Denda per Jam (%)</label>
                      <input id="cfg-denda" type="number" min="0" max="100" required className="input-control" value={pengaturan.persen_denda_per_jam ?? 15} onChange={(e) => setPengaturan((p) => ({ ...p, persen_denda_per_jam: Number(e.target.value) }))} />
                    </div>
                  </div>
                  <h4 style={{ marginTop: '8px' }}>Deposit, Antar-Jemput & Layanan Tambahan</h4>
                  <div className="form-grid-3">
                    <div className="field-group">
                      <label htmlFor="cfg-deposit" className="field-label">Deposit Jaminan per Sewa (Rp)</label>
                      <input id="cfg-deposit" type="number" min="0" max="10000000" required className="input-control" value={pengaturan.deposit_jaminan ?? 500000} onChange={(e) => setPengaturan((p) => ({ ...p, deposit_jaminan: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-antar" className="field-label">Biaya Antar Unit (Rp)</label>
                      <input id="cfg-antar" type="number" min="0" max="2000000" required className="input-control" value={pengaturan.biaya_antar ?? 75000} onChange={(e) => setPengaturan((p) => ({ ...p, biaya_antar: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-jemput" className="field-label">Biaya Jemput Unit (Rp)</label>
                      <input id="cfg-jemput" type="number" min="0" max="2000000" required className="input-control" value={pengaturan.biaya_jemput ?? 75000} onChange={(e) => setPengaturan((p) => ({ ...p, biaya_jemput: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-addon-kursi" className="field-label">Add-on Kursi Anak / Hari (Rp)</label>
                      <input id="cfg-addon-kursi" type="number" min="0" max="1000000" required className="input-control" value={pengaturan.harga_addon_kursi_anak ?? 35000} onChange={(e) => setPengaturan((p) => ({ ...p, harga_addon_kursi_anak: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-addon-proteksi" className="field-label">Add-on Proteksi Ekstra / Hari (Rp)</label>
                      <input id="cfg-addon-proteksi" type="number" min="0" max="1000000" required className="input-control" value={pengaturan.harga_addon_proteksi ?? 50000} onChange={(e) => setPengaturan((p) => ({ ...p, harga_addon_proteksi: Number(e.target.value) }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-addon-etoll" className="field-label">Add-on Kartu e-Toll (Rp)</label>
                      <input id="cfg-addon-etoll" type="number" min="0" max="2000000" required className="input-control" value={pengaturan.harga_addon_etoll ?? 100000} onChange={(e) => setPengaturan((p) => ({ ...p, harga_addon_etoll: Number(e.target.value) }))} />
                    </div>
                  </div>
                  <div className="form-grid-2">
                    <div className="field-group">
                      <label htmlFor="cfg-alamat" className="field-label">Alamat Garasi / Kantor (tampil di halaman depan)</label>
                      <input id="cfg-alamat" className="input-control" maxLength={200} value={pengaturan.alamat_garasi || ''} onChange={(e) => setPengaturan((p) => ({ ...p, alamat_garasi: e.target.value }))} />
                    </div>
                    <div className="field-group">
                      <label htmlFor="cfg-area" className="field-label">Area Layanan Antar-Jemput</label>
                      <input id="cfg-area" className="input-control" maxLength={200} value={pengaturan.area_layanan || ''} onChange={(e) => setPengaturan((p) => ({ ...p, area_layanan: e.target.value }))} />
                    </div>
                  </div>
                  <div className="field-group">
                    <label htmlFor="cfg-refund" className="field-label">Teks Kebijakan Pembatalan & Refund</label>
                    <textarea id="cfg-refund" className="input-control" rows={2} value={pengaturan.kebijakan_refund_teks || ''} onChange={(e) => setPengaturan((p) => ({ ...p, kebijakan_refund_teks: e.target.value }))} />
                  </div>
                  <button type="submit" className="btn-emerald-pill">Simpan Pengaturan Sistem</button>
                </form>
              </section>
            )}

            <section className="panel-card stack-md">
              <h3>Log Audit Operasional</h3>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Waktu</th>
                      <th>Aktor</th>
                      <th>Aksi</th>
                      <th>Entitas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditLogs.map((a) => (
                      <tr key={a.id}>
                        <td>{formatWib(a.created_at)}</td>
                        <td>{a.actor_nama}</td>
                        <td className="mono">{a.aksi}</td>
                        <td>{a.entitas} {a.entitas_id ? `#${a.entitas_id}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* MODAL: WALK-IN */}
      {walkInOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="walkin-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="walkin-title">Input Reservasi Walk-In / Loket</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal walk-in" onClick={() => setWalkInOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleWalkInSubmit} className="stack-md">
              <div className="field-group">
                <label htmlFor="wi-pelanggan" className="field-label">Pilih Pelanggan Terdaftar (atau kosongkan untuk tamu baru)</label>
                <select
                  id="wi-pelanggan"
                  className="select-control"
                  value={walkInForm.pelanggan_id}
                  onChange={(e) => setWalkInForm((p) => ({ ...p, pelanggan_id: e.target.value }))}
                >
                  <option value="">Tamu Walk-In Baru</option>
                  {pelangganList.map((u) => (
                    <option key={u.id} value={u.id}>{u.nama} ({u.email})</option>
                  ))}
                </select>
              </div>
              {!walkInForm.pelanggan_id && (
                <div className="form-grid-2">
                  <div className="field-group">
                    <label htmlFor="wi-nama" className="field-label">Nama Lengkap</label>
                    <input id="wi-nama" className="input-control" required value={walkInForm.nama_baru} onChange={(e) => setWalkInForm((p) => ({ ...p, nama_baru: e.target.value }))} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="wi-email" className="field-label">Email Tamu</label>
                    <input id="wi-email" type="email" className="input-control" required value={walkInForm.email_baru} onChange={(e) => setWalkInForm((p) => ({ ...p, email_baru: e.target.value }))} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="wi-hp" className="field-label">No. WhatsApp</label>
                    <input id="wi-hp" className="input-control" required value={walkInForm.no_hp_baru} onChange={(e) => setWalkInForm((p) => ({ ...p, no_hp_baru: e.target.value }))} />
                  </div>
                  <div className="field-group">
                    <label htmlFor="wi-ktp" className="field-label">No. KTP</label>
                    <input id="wi-ktp" className="input-control" value={walkInForm.no_ktp_baru} onChange={(e) => setWalkInForm((p) => ({ ...p, no_ktp_baru: e.target.value }))} />
                  </div>
                </div>
              )}
              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="wi-unit" className="field-label">Kendaraan</label>
                  <select id="wi-unit" className="select-control" required value={walkInForm.kendaraan_id} onChange={(e) => setWalkInForm((p) => ({ ...p, kendaraan_id: e.target.value }))}>
                    {vehiclesAll.map((v) => (
                      <option key={v.id} value={v.id}>{v.merk} {v.model} ({v.plat_nomor})</option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="wi-layanan" className="field-label">Opsi Layanan</label>
                  <select id="wi-layanan" className="select-control" value={walkInForm.dengan_supir ? '1' : '0'} onChange={(e) => setWalkInForm((p) => ({ ...p, dengan_supir: e.target.value === '1' }))}>
                    <option value="0">Lepas Kunci</option>
                    <option value="1">Dengan Supir</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="wi-mulai" className="field-label">Waktu Ambil (WIB)</label>
                  <input id="wi-mulai" type="datetime-local" className="input-control" required value={walkInForm.waktu_mulai} onChange={(e) => setWalkInForm((p) => ({ ...p, waktu_mulai: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="wi-selesai" className="field-label">Waktu Kembali (WIB)</label>
                  <input id="wi-selesai" type="datetime-local" className="input-control" required value={walkInForm.waktu_selesai} onChange={(e) => setWalkInForm((p) => ({ ...p, waktu_selesai: e.target.value }))} />
                </div>
              </div>
              <label htmlFor="wi-confirm" className="row-wrap">
                <input id="wi-confirm" type="checkbox" checked={walkInForm.direct_confirm} onChange={(e) => setWalkInForm((p) => ({ ...p, direct_confirm: e.target.checked }))} />
                <span>Pembayaran tunai & KYC langsung diverifikasi lunas di loket</span>
              </label>
              <button type="submit" className="btn-emerald-pill">Simpan Reservasi Walk-In</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CHECKOUT */}
      {checkoutTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="co-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="co-title">Check-Out Serah Terima ({checkoutTarget.kode_booking})</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal check-out" onClick={() => setCheckoutTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleCheckoutSubmit} className="stack-md">
              <div className="field-group">
                <label htmlFor="co-odo" className="field-label">Odometer Awal Saat Serah Terima (km)</label>
                <input id="co-odo" type="number" className="input-control" required value={checkoutForm.odometer_awal} onChange={(e) => setCheckoutForm((p) => ({ ...p, odometer_awal: e.target.value }))} />
              </div>
              <div className="field-group">
                <label htmlFor="co-bbm" className="field-label">Level BBM Awal</label>
                <select id="co-bbm" className="select-control" value={checkoutForm.level_bbm_awal} onChange={(e) => setCheckoutForm((p) => ({ ...p, level_bbm_awal: e.target.value }))}>
                  <option value="penuh">Penuh (4/4)</option>
                  <option value="3/4">3/4 Tangki</option>
                  <option value="1/2">1/2 Tangki</option>
                  <option value="1/4">1/4 Tangki</option>
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="co-kondisi" className="field-label">Catatan Kondisi Fisik Awal</label>
                <textarea id="co-kondisi" className="input-control" rows={2} value={checkoutForm.kondisi_awal} onChange={(e) => setCheckoutForm((p) => ({ ...p, kondisi_awal: e.target.value }))} />
              </div>
              {Number(checkoutTarget.deposit_jaminan_snapshot) > 0 && (
                <label htmlFor="co-deposit" className="alert-banner alert-warning" style={{ cursor: 'pointer' }}>
                  <input id="co-deposit" type="checkbox" required checked={checkoutForm.deposit_diterima} onChange={(e) => setCheckoutForm((p) => ({ ...p, deposit_diterima: e.target.checked }))} />
                  <span>Deposit jaminan <strong className="tabular-nums">{formatRupiah(checkoutTarget.deposit_jaminan_snapshot)}</strong> sudah diterima dari pelanggan (dikembalikan saat unit kembali).</span>
                </label>
              )}
              {(checkoutTarget.layanan_antar || checkoutTarget.addon_snapshot?.length > 0) && (
                <div className="alert-banner alert-info">
                  <span>
                    {checkoutTarget.layanan_antar && <>Antar ke: <strong>{checkoutTarget.alamat_antar}</strong>. </>}
                    {checkoutTarget.addon_snapshot?.length > 0 && <>Siapkan: {checkoutTarget.addon_snapshot.map((a) => a.nama).join(', ')}.</>}
                  </span>
                </div>
              )}
              <button type="submit" className="btn-emerald-pill">Konfirmasi Serah Terima</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: PENGEMBALIAN / CHECK-IN */}
      {returnTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ret-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="ret-title">Proses Pengembalian ({returnTarget.kode_booking})</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal pengembalian" onClick={() => setReturnTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="alert-banner alert-info">
              <span>Jadwal Kembali Seharusnya: {formatWib(returnTarget.waktu_selesai)}</span>
            </div>
            <form onSubmit={handleReturnSubmit} className="stack-md">
              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="ret-waktu" className="field-label">Waktu Kembali Aktual (WIB)</label>
                  <input id="ret-waktu" type="datetime-local" className="input-control" required value={returnForm.waktu_kembali_aktual} onChange={(e) => setReturnForm((p) => ({ ...p, waktu_kembali_aktual: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="ret-odo" className="field-label">Odometer Akhir (km)</label>
                  <input id="ret-odo" type="number" className="input-control" required value={returnForm.odometer_akhir} onChange={(e) => setReturnForm((p) => ({ ...p, odometer_akhir: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="ret-bbm" className="field-label">Level BBM Akhir</label>
                  <select id="ret-bbm" className="select-control" value={returnForm.level_bbm_akhir} onChange={(e) => setReturnForm((p) => ({ ...p, level_bbm_akhir: e.target.value }))}>
                    <option value="penuh">Penuh (4/4)</option>
                    <option value="3/4">3/4 Tangki</option>
                    <option value="1/2">1/2 Tangki</option>
                    <option value="1/4">1/4 Tangki</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="ret-kondisi" className="field-label">Kondisi Fisik</label>
                  <select id="ret-kondisi" className="select-control" value={returnForm.kondisi_akhir} onChange={(e) => setReturnForm((p) => ({ ...p, kondisi_akhir: e.target.value }))}>
                    <option value="baik">Baik / Tanpa Cacat Baru</option>
                    <option value="perlu_perawatan">Lecet / Perlu Perawatan Ringan</option>
                    <option value="rusak">Rusak (Perlu Perbaikan)</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="ret-biaya" className="field-label">Biaya Kerusakan / Tambahan (Rp)</label>
                  <input id="ret-biaya" type="number" className="input-control" value={returnForm.biaya_kerusakan} onChange={(e) => setReturnForm((p) => ({ ...p, biaya_kerusakan: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="ret-metode" className="field-label">Metode Pelunasan Denda</label>
                  <select id="ret-metode" className="select-control" value={returnForm.metode_pelunasan} onChange={(e) => setReturnForm((p) => ({ ...p, metode_pelunasan: e.target.value }))}>
                    <option value="tunai">Lunas Tunai di Loket</option>
                    <option value="portal">Kirim Tagihan ke Portal Pelanggan</option>
                    {returnTarget.status_deposit === 'diterima' && Number(returnTarget.deposit_jaminan_snapshot) > 0 && (
                      <option value="potong_deposit">Potong dari Deposit Jaminan</option>
                    )}
                  </select>
                </div>
              </div>
              <div className="field-group">
                <label htmlFor="ret-catatan" className="field-label">Catatan Inspeksi / Kerusakan</label>
                <textarea id="ret-catatan" className="input-control" rows={2} value={returnForm.catatan_kerusakan} onChange={(e) => setReturnForm((p) => ({ ...p, catatan_kerusakan: e.target.value }))} />
              </div>
              <label htmlFor="ret-maint" className="row-wrap">
                <input id="ret-maint" type="checkbox" checked={returnForm.alihkan_ke_perawatan} onChange={(e) => setReturnForm((p) => ({ ...p, alihkan_ke_perawatan: e.target.checked }))} />
                <span>Alihkan status unit ke Dalam Perawatan setelah kembali</span>
              </label>

              <div className="alert-banner alert-warning">
                <div>
                  <strong>Estimasi Denda:</strong> Telat {returnFinePreview.lateMinutes} menit = {formatRupiah(returnFinePreview.dendaTelat)}
                </div>
                <strong className="tabular-nums">Total Tambahan: {formatRupiah(returnFinePreview.totalTambahan)}</strong>
              </div>
              {returnTarget.status_deposit === 'diterima' && Number(returnTarget.deposit_jaminan_snapshot) > 0 && (
                <div className="alert-banner alert-info">
                  <span>
                    Deposit ditahan {formatRupiah(returnTarget.deposit_jaminan_snapshot)}. Dikembalikan ke pelanggan:{' '}
                    <strong className="tabular-nums">
                      {formatRupiah(Math.max(0, Number(returnTarget.deposit_jaminan_snapshot) - (returnForm.metode_pelunasan === 'potong_deposit' ? returnFinePreview.totalTambahan : 0)))}
                    </strong>
                    {returnTarget.layanan_jemput && <> · Jemput unit di: <strong>{returnTarget.alamat_jemput}</strong></>}
                  </span>
                </div>
              )}
              <button type="submit" className="btn-emerald-pill">Simpan Pengembalian</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REASSIGN UNIT */}
      {reassignTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="rea-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="rea-title">Alihkan Unit ({reassignTarget.kode_booking})</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal reassign" onClick={() => setReassignTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleReassignSubmit} className="stack-md">
              <div className="field-group">
                <label htmlFor="rea-unit" className="field-label">Pilih Unit Pengganti</label>
                <select id="rea-unit" className="select-control" required value={reassignForm.kendaraan_baru_id} onChange={(e) => setReassignForm((p) => ({ ...p, kendaraan_baru_id: e.target.value }))}>
                  {vehiclesAll.filter((v) => v.id !== reassignTarget.kendaraan_id).map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.merk} {v.model} ({v.plat_nomor}) - {formatRupiah(v.tarif_harian)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field-group">
                <label htmlFor="rea-alasan" className="field-label">Alasan Pengalihan</label>
                <input id="rea-alasan" className="input-control" required value={reassignForm.alasan} onChange={(e) => setReassignForm((p) => ({ ...p, alasan: e.target.value }))} />
              </div>
              <label htmlFor="rea-refund" className="row-wrap">
                <input id="rea-refund" type="checkbox" checked={reassignForm.refund_downgrade} onChange={(e) => setReassignForm((p) => ({ ...p, refund_downgrade: e.target.checked }))} />
                <span>Catat refund penyesuaian otomatis bila tarif unit pengganti lebih rendah</span>
              </label>
              <button type="submit" className="btn-emerald-pill">Alihkan Unit</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: TAMBAH / EDIT KENDARAAN */}
      {vehicleModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="veh-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="veh-title">{editingVehicleId ? 'Edit Data Armada' : 'Tambah Armada Baru'}</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal kendaraan" onClick={() => setVehicleModalOpen(false)}>
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveVehicle} className="stack-md">
              <div className="form-grid-2">
                <div className="field-group">
                  <label htmlFor="v-kat" className="field-label">Kategori</label>
                  <select id="v-kat" className="select-control" value={vehicleForm.kategori_id} onChange={(e) => setVehicleForm((p) => ({ ...p, kategori_id: e.target.value }))}>
                    {kategoriList.map((k) => (
                      <option key={k.id} value={k.id}>{k.nama_kategori}</option>
                    ))}
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="v-plat" className="field-label">Plat Nomor</label>
                  <input id="v-plat" className="input-control" required disabled={Boolean(editingVehicleId)} value={vehicleForm.plat_nomor} onChange={(e) => setVehicleForm((p) => ({ ...p, plat_nomor: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="v-merk" className="field-label">Merk</label>
                  <input id="v-merk" className="input-control" required value={vehicleForm.merk} onChange={(e) => setVehicleForm((p) => ({ ...p, merk: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="v-model" className="field-label">Model</label>
                  <input id="v-model" className="input-control" required value={vehicleForm.model} onChange={(e) => setVehicleForm((p) => ({ ...p, model: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="v-trans" className="field-label">Transmisi</label>
                  <select id="v-trans" className="select-control" value={vehicleForm.transmisi} onChange={(e) => setVehicleForm((p) => ({ ...p, transmisi: e.target.value }))}>
                    <option value="matic">Matic</option>
                    <option value="manual">Manual</option>
                  </select>
                </div>
                <div className="field-group">
                  <label htmlFor="v-tarif" className="field-label">Tarif Harian (Rp)</label>
                  <input id="v-tarif" type="number" className="input-control" required value={vehicleForm.tarif_harian} onChange={(e) => setVehicleForm((p) => ({ ...p, tarif_harian: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="v-kursi" className="field-label">Kapasitas Penumpang</label>
                  <input id="v-kursi" type="number" className="input-control" value={vehicleForm.kapasitas_penumpang} onChange={(e) => setVehicleForm((p) => ({ ...p, kapasitas_penumpang: e.target.value }))} />
                </div>
                <div className="field-group">
                  <label htmlFor="v-foto" className="field-label">Foto Unit</label>
                  <select id="v-foto" className="select-control" value={vehicleForm.foto_utama_url} onChange={(e) => setVehicleForm((p) => ({ ...p, foto_utama_url: e.target.value }))}>
                    <option value="/images/cat-city.jpg">Studio City Car</option>
                    <option value="/images/cat-mpv.jpg">Studio MPV Keluarga</option>
                    <option value="/images/hero-fleet.jpg">Studio SUV Eksekutif</option>
                  </select>
                </div>
              </div>
              <button type="submit" className="btn-emerald-pill">Simpan Unit</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: FORCE MAINTENANCE CONFIRM */}
      {forceMaintModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="fm-title">
          <div className="modal-box stack-md">
            <h2 id="fm-title">Bentrok Reservasi Mendatang</h2>
            <p>{forceMaintModal.message}</p>
            <div className="row-wrap">
              <button data-modal-close type="button" className="btn-outline-pill" onClick={() => setForceMaintModal(null)}>
                Kembali untuk Reassign
              </button>
              <button
                type="button"
                className="btn-danger-pill"
                onClick={() => handleChangeVehicleStatus(forceMaintModal.vehicleId, forceMaintModal.newStatus, true)}
              >
                Ubah ke Perawatan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: COMPLETE MAINTENANCE */}
      {completeMaintTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="cm-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="cm-title">Selesaikan Perawatan Unit</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal selesai perawatan" onClick={() => setCompleteMaintTarget(null)}>
                <X size={18} />
              </button>
            </div>
            <form
              className="stack-md"
              onSubmit={(e) => {
                e.preventDefault();
                handleMaintStatusUpdate(completeMaintTarget.id, 'selesai', {
                  odometer_saat_servis: Number(completeMaintForm.odometer_saat_servis),
                  biaya_servis: Number(completeMaintForm.biaya_servis),
                  reset_siklus_servis: completeMaintForm.reset_siklus_servis
                });
              }}
            >
              <div className="field-group">
                <label htmlFor="cm-odo" className="field-label">Odometer Saat Servis Selesai (km)</label>
                <input id="cm-odo" type="number" className="input-control" required value={completeMaintForm.odometer_saat_servis} onChange={(e) => setCompleteMaintForm((p) => ({ ...p, odometer_saat_servis: e.target.value }))} />
              </div>
              <div className="field-group">
                <label htmlFor="cm-biaya" className="field-label">Biaya Servis Aktual (Rp)</label>
                <input id="cm-biaya" type="number" className="input-control" required value={completeMaintForm.biaya_servis} onChange={(e) => setCompleteMaintForm((p) => ({ ...p, biaya_servis: e.target.value }))} />
              </div>
              <label htmlFor="cm-reset" className="row-wrap">
                <input id="cm-reset" type="checkbox" checked={completeMaintForm.reset_siklus_servis} onChange={(e) => setCompleteMaintForm((p) => ({ ...p, reset_siklus_servis: e.target.checked }))} />
                <span>Reset batas kilometer servis berikutnya</span>
              </label>
              <button type="submit" className="btn-emerald-pill">Tandai Servis Selesai</button>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: KYC INSPECTION */}
      {kycModalUser && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="kyc-m-title">
          <div className="modal-box stack-md">
            <div className="row-between">
              <h2 id="kyc-m-title">Verifikasi KYC: {kycModalUser.nama}</h2>
              <button data-modal-close type="button" className="icon-btn" aria-label="Tutup modal verifikasi KYC" onClick={() => setKycModalUser(null)}>
                <X size={18} />
              </button>
            </div>
            <div className="form-grid-2">
              <div className="stack-sm">
                <strong>KTP (NIK: {kycModalUser.no_ktp || '-'})</strong>
                <span className={badgeClassFor(kycModalUser.status_ktp)}>{labelFor(kycModalUser.status_ktp)}</span>
                {kycModalUser.foto_ktp_path ? (
                  <img
                    src={kycModalUser.foto_ktp_path}
                    alt={`Dokumen KTP ${kycModalUser.nama}`}
                    width={320}
                    height={200}
                    className="kyc-thumb"
                  />
                ) : (
                  <p className="muted-sm">Belum ada foto KTP terunggah.</p>
                )}
                <div className="row-wrap">
                  <button type="button" className="btn-emerald-pill" onClick={() => handleApproveKyc(kycModalUser.id, 'ktp')}>
                    Setujui KTP
                  </button>
                  <button
                    type="button"
                    className="btn-danger-pill"
                    onClick={() => setKycRejectForm({ open: true, userId: kycModalUser.id, dokumen: 'ktp', catatan: '' })}
                  >
                    Tolak KTP
                  </button>
                </div>
              </div>

              <div className="stack-sm">
                <strong>SIM A ({kycModalUser.no_sim || '-'})</strong>
                <span className={badgeClassFor(kycModalUser.status_sim)}>{labelFor(kycModalUser.status_sim)}</span>
                {kycModalUser.foto_sim_path ? (
                  <img
                    src={kycModalUser.foto_sim_path}
                    alt={`Dokumen SIM ${kycModalUser.nama}`}
                    width={320}
                    height={200}
                    className="kyc-thumb"
                  />
                ) : (
                  <p className="muted-sm">Belum ada foto SIM terunggah.</p>
                )}
                <div className="row-wrap">
                  <button type="button" className="btn-emerald-pill" onClick={() => handleApproveKyc(kycModalUser.id, 'sim')}>
                    Setujui SIM
                  </button>
                  <button
                    type="button"
                    className="btn-danger-pill"
                    onClick={() => setKycRejectForm({ open: true, userId: kycModalUser.id, dokumen: 'sim', catatan: '' })}
                  >
                    Tolak SIM
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: REJECT KYC REASON */}
      {kycRejectForm.open && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="kyc-rej-title">
          <div className="modal-box stack-md">
            <h2 id="kyc-rej-title">Alasan Penolakan {kycRejectForm.dokumen.toUpperCase()}</h2>
            <form onSubmit={handleRejectKycSubmit} className="stack-md">
              <div className="field-group">
                <label htmlFor="kyc-rej-note" className="field-label">Jelaskan alasan penolakan untuk pelanggan</label>
                <textarea
                  id="kyc-rej-note"
                  className="input-control"
                  rows={3}
                  required
                  placeholder="Contoh: Foto buram / NIK tidak terbaca jelas"
                  value={kycRejectForm.catatan}
                  onChange={(e) => setKycRejectForm((p) => ({ ...p, catatan: e.target.value }))}
                />
              </div>
              <div className="row-wrap">
                <button data-modal-close type="button" className="btn-outline-pill" onClick={() => setKycRejectForm({ open: false, userId: null, dokumen: 'ktp', catatan: '' })}>
                  Batal
                </button>
                <button type="submit" className="btn-danger-pill">Tolak & Refund</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: BLACKLIST */}
      {blacklistModal.open && blacklistModal.user && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="blk-title">
          <div className="modal-box stack-md">
            <h2 id="blk-title">
              {blacklistModal.user.is_blacklisted ? 'Pulihkan Pelanggan dari Blacklist' : 'Blokir Pelanggan (Blacklist)'}
            </h2>
            <form onSubmit={handleToggleBlacklist} className="stack-md">
              {!blacklistModal.user.is_blacklisted && (
                <div className="field-group">
                  <label htmlFor="blk-reason" className="field-label">Alasan Blacklist</label>
                  <input
                    id="blk-reason"
                    className="input-control"
                    required
                    value={blacklistModal.alasan}
                    onChange={(e) => setBlacklistModal((p) => ({ ...p, alasan: e.target.value }))}
                  />
                </div>
              )}
              <div className="row-wrap">
                <button data-modal-close type="button" className="btn-outline-pill" onClick={() => setBlacklistModal({ open: false, user: null, alasan: '' })}>
                  Batal
                </button>
                <button type="submit" className="btn-danger-pill">
                  {blacklistModal.user.is_blacklisted ? 'Aktifkan Kembali' : 'Konfirmasi Blacklist'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
