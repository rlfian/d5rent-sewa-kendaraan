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
