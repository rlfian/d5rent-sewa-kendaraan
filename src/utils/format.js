export function formatRupiah(amount) {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const formatted = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 }).format(abs);
  return num < 0 ? `-Rp ${formatted}` : `Rp ${formatted}`;
}

export function formatWib(iso) {
  if (!iso) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(new Date(iso)) + ' WIB';
}

export function toLocalInputWib(dateObj = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const wib = new Date(dateObj.getTime() + 7 * 3600_000);
  return `${wib.getUTCFullYear()}-${pad(wib.getUTCMonth() + 1)}-${pad(wib.getUTCDate())}T${pad(wib.getUTCHours())}:${pad(wib.getUTCMinutes())}`;
}

export function localWibInputToIso(localStr) {
  if (!localStr) return '';
  return `${localStr}:00+07:00`;
}

export function normalizeWaNumber(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '6281234567890';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  return digits.startsWith('62') ? digits : `62${digits}`;
}

export function buildWaLink(phone, message) {
  const num = normalizeWaNumber(phone);
  return `https://wa.me/${num}?text=${encodeURIComponent(message)}`;
}

export const STATUS_LABELS = {
  menunggu_pembayaran: 'Menunggu Pembayaran',
  menunggu_verifikasi_kyc: 'Menunggu Verifikasi KYC',
  dikonfirmasi: 'Dikonfirmasi',
  sedang_disewa: 'Sedang Disewa',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
  overdue: 'Terlambat (Overdue)',
  tersedia: 'Tersedia',
  dalam_perawatan: 'Dalam Perawatan',
  nonaktif: 'Nonaktif',
  belum_lengkap: 'Belum Lengkap',
  menunggu_verifikasi: 'Menunggu Verifikasi',
  terverifikasi: 'Terverifikasi',
  ditolak: 'Ditolak'
};

const LABEL_TAGIHAN = {
  sewa_awal: 'Sewa awal',
  perpanjangan_sewa: 'Perpanjangan sewa',
  denda_pengembalian: 'Denda/kerusakan',
  refund_pembatalan: 'Refund pembatalan',
  refund_penyesuaian: 'Refund penyesuaian'
};
const LABEL_METODE = {
  qris: 'QRIS',
  virtual_account: 'Virtual Account',
  transfer_bank: 'Transfer bank',
  tunai_simulasi: 'Tunai di loket',
  simulasi_refund: 'Refund',
  duitku: 'Duitku',
  midtrans: 'Midtrans'
};

export function isRefund(p) {
  return String(p?.jenis_tagihan || '').startsWith('refund');
}
export function labelTagihan(jenis) {
  return LABEL_TAGIHAN[jenis] || String(jenis || '').replace(/_/g, ' ');
}
export function labelMetode(metode) {
  return LABEL_METODE[metode] || String(metode || '').replace(/_/g, ' ');
}
// A refund row is money going back to the customer, so "lunas" reads as "dikembalikan".
export function labelStatusBayar(p) {
  if (isRefund(p) && p.status_pembayaran === 'lunas') return 'dikembalikan';
  return String(p?.status_pembayaran || '').replace(/_/g, ' ');
}

// Lists show only the first 4 and last 4 digits of an NIK; the full number stays in the
// verification dialog where staff actually need it.
export function maskNik(nik) {
  const d = String(nik || '');
  if (d.length <= 8) return d;
  return `${d.slice(0, 4)}${'•'.repeat(d.length - 8)}${d.slice(-4)}`;
}
