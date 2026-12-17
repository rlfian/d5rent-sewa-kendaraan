import express from 'express';
import { classifyStatus, createSnapTransaction, fetchTransactionStatus, midtransConfig, publicPaymentConfig, verifyNotificationSignature } from './midtrans.js';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildSeedData, hashPassword, verifyPassword, normalizePhone } from './seed.js';
import { classifyDuitku, createDuitkuInvoice, duitkuConfig, fetchDuitkuStatus, verifyDuitkuCallback } from './duitku.js';
import { BUSINESS_NUMERIC_LIMITS, BUSINESS_TEXT_LIMITS, addonCatalog, computeServices } from './business.js';
import {
  ms,
  getBufferMs,
  cleanupExpiredInPlace,
  effectiveEndMs,
  isReservationBlockingStatus,
  hasVehicleOverlap,
  hasDriverOverlap,
  computePriceBreakdown,
  calculateLateFine
} from './engine.js';
import {
  runInTransaction,
  markDirty,
  seedIfEmpty,
  schemaReady,
  migrate,
  ping,
  savePrivateFile,
  deletePrivateFileByPath,
  readPrivateFile
} from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
// Session signing secret. Never falls back to a value that is public in the repo
// when a real database is configured: it is derived from the private DB URL.
const TOKEN_SECRET = (() => {
  const explicit = process.env.D5_SECRET || process.env.SUPABASE_JWT_SECRET;
  if (explicit) return explicit;
  const dbUrl = process.env.DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRES_URL_NON_POOLING || '';
  if (dbUrl && !/@(127\.0\.0\.1|localhost)[:/]/.test(dbUrl)) {
    return crypto.createHash('sha256').update(`d5rent-session|${dbUrl}`).digest('hex');
  }
  return 'd5rent-local-dev-only-secret';
})();
const IS_PROD = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
const SESSION_COOKIE = 'd5_session';

// Seed demo data once per process when the database is still empty.
let readyPromise = null;
function ensureReady() {
  if (!readyPromise) {
    readyPromise = (async () => {
      if (!(await schemaReady())) await migrate();
      await seedIfEmpty(buildSeedData);
    })().catch((err) => {
      readyPromise = null;
      throw err;
    });
  }
  return readyPromise;
}

// Persisted at the end of the request transaction (see server/db.js).
function saveDb(db) {
  markDirty(db);
}

// Hold the handler's response until the transaction has committed, so a
// constraint violation can never be reported to the client as a success.
function captureResponse(res) {
  const orig = { status: res.status, json: res.json, send: res.send };
  let code = 200;
  let kind = null;
  let body;
  res.status = (c) => { code = c; return res; };
  res.json = (b) => { kind = 'json'; body = b; return res; };
  res.send = (b) => { kind = 'send'; body = b; return res; };
  return {
    restore() {
      res.status = orig.status;
      res.json = orig.json;
      res.send = orig.send;
    },
    flush() {
      this.restore();
      if (kind) res.status(code)[kind](body);
    }
  };
}

function sendDbError(res, err) {
  if (err.apiStatus) return apiError(res, err.apiStatus, err.apiCode || 'ERROR', err.message);
  switch (err.code) {
    case '23P01':
      return apiError(res, 409, 'SCHEDULE_CONFLICT', 'Jadwal bentrok dengan reservasi aktif lain pada unit yang sama.', { constraint: err.constraint });
    case '23505':
      return apiError(res, 409, 'DUPLICATE_CONFLICT', 'Data yang sama sudah tercatat (transaksi ganda dicegah).', { constraint: err.constraint });
    case '23514':
      return apiError(res, 422, 'CONSTRAINT_VIOLATION', 'Data tidak memenuhi aturan validasi database.', { constraint: err.constraint });
    case '23503':
      return apiError(res, 422, 'REFERENCE_INVALID', 'Data rujukan tidak valid.', { constraint: err.constraint });
    default:
      console.error('[db]', err);
      return apiError(res, 500, 'DB_ERROR', 'Terjadi kesalahan pada server database.');
  }
}

async function withDbLock(res, fn) {
  try {
    await ensureReady();
  } catch (err) {
    return sendDbError(res, err);
  }
  const cap = captureResponse(res);
  try {
    await runInTransaction((db) => fn(db));
    cap.flush();
  } catch (err) {
    cap.restore();
    if (!res.headersSent) sendDbError(res, err);
  }
}

function nextId(db, table) {
  const val = db.seq[table] || 1;
  db.seq[table] = val + 1;
  return val;
}

function logAudit(db, userId, aksi, entitas, entitasId, detail = {}) {
  db.audit_logs.unshift({
    id: nextId(db, 'audit_logs'),
    user_id: userId,
    aksi,
    entitas,
    entitas_id: entitasId,
    detail_perubahan_json: detail,
    created_at: new Date().toISOString()
  });
}

function addNotification(db, { userId, judul, pesan, tipe, referensiId = null, actionUrl = null, dedupKey = null }) {
  if (dedupKey && db.notifikasi.some((n) => n.user_id === userId && n.dedup_key === dedupKey)) {
    return;
  }
  db.notifikasi.unshift({
    id: nextId(db, 'notifikasi'),
    user_id: userId,
    judul,
    pesan,
    tipe,
    referensi_id: referensiId,
    action_url: actionUrl,
    dedup_key: dedupKey,
    dibaca: false,
    created_at: new Date().toISOString()
  });
}

function signToken(user) {
  const payload = Buffer.from(JSON.stringify({
    id: user.id,
    role: user.role,
    token_version: user.token_version,
    exp: Date.now() + 7 * 86400_000
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(payload).digest('base64url');
  if (!sig || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!data || typeof data.exp !== 'number' || data.exp < Date.now()) return null;
    return data;
  } catch {
    return null;
  }
}

function readCookie(req, name) {
  const raw = req.headers.cookie || '';
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

// Session = HttpOnly cookie (JS cannot read it), SameSite=Lax against CSRF.
function setSessionCookie(res, token) {
  const parts = [`${SESSION_COOKIE}=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${7 * 86400}`];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${IS_PROD ? '; Secure' : ''}`);
}

// Issue a session: cookie for the browser, token in the body only for API tools.
function issueSession(res, user) {
  const token = signToken(user);
  setSessionCookie(res, token);
  return token;
}

// Very small fixed-window rate limiter (per server instance).
const rateBuckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const b = rateBuckets.get(key);
  if (!b || now > b.reset) {
    rateBuckets.set(key, { count: 1, reset: now + windowMs });
    if (rateBuckets.size > 5000) rateBuckets.clear();
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}

// req.ip honours 'trust proxy' (one hop): it is the address our own proxy saw, not the
// first X-Forwarded-For entry, which any client can set to a fake value.
function clientIp(req) {
  return String(req.ip || req.socket?.remoteAddress || '');
}

function limiter(name, limit, windowMs) {
  return (req, res, next) => {
    if (!rateLimit(`${name}|${clientIp(req)}`, limit, windowMs)) {
      return apiError(res, 429, 'RATE_LIMITED', 'Terlalu banyak percobaan. Coba lagi beberapa menit lagi.');
    }
    next();
  };
}

// Counts only failed attempts (4xx except 429), so many legitimate logins from
// one shared network (campus Wi-Fi, carrier NAT) are never locked out.
function failLimiter(name, limit, windowMs) {
  return (req, res, next) => {
    const key = `${name}|${clientIp(req)}`;
    const b = rateBuckets.get(key);
    if (b && Date.now() <= b.reset && b.count >= limit) {
      return apiError(res, 429, 'RATE_LIMITED', 'Terlalu banyak percobaan gagal. Coba lagi beberapa menit lagi.');
    }
    res.on('finish', () => {
      if (res.statusCode >= 400 && res.statusCode < 500 && res.statusCode !== 429) rateLimit(key, limit, windowMs);
    });
    next();
  };
}

function signFilePath(p) {
  if (!p || !String(p).startsWith('/api/files/privat/')) return p;
  const exp = Date.now() + 30 * 60_000;
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(`${p}|${exp}`).digest('base64url');
  return `${p}?exp=${exp}&sig=${sig}`;
}

function sanitizeUser(u) {
  if (!u) return null;
  const { password_hash, reset_token_hash, ...safe } = u;
  return {
    ...safe,
    foto_ktp_path: signFilePath(u.foto_ktp_path),
    foto_sim_path: signFilePath(u.foto_sim_path),
    has_password: Boolean(password_hash)
  };
}

function apiError(res, status, code, message, details = {}) {
  return res.status(status).json({ code, message, details });
}

function getAuthUser(req, db) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : readCookie(req, SESSION_COOKIE);
  const parsed = verifyToken(token);
  if (!parsed) return null;
  const user = db.users.find((u) => u.id === parsed.id && !u.deleted_at);
  if (!user || !user.is_active || user.token_version !== parsed.token_version) return null;
  return user;
}

function requireAuth(req, res, db) {
  const user = getAuthUser(req, db);
  if (!user) {
    apiError(res, 401, 'UNAUTHORIZED', 'Sesi login tidak valid atau telah kedaluwarsa.');
    return null;
  }
  // An account still on its initial password may only read itself and change it.
  if (user.wajib_ganti_password && !PASSWORD_CHANGE_ALLOWED.has(req.path)) {
    apiError(res, 403, 'PASSWORD_CHANGE_REQUIRED', 'Ganti password awal terlebih dahulu sebelum memakai portal.');
    return null;
  }
  return user;
}
const PASSWORD_CHANGE_ALLOWED = new Set(['/api/me', '/api/me/password']);

function requireAdmin(req, res, db) {
  const user = requireAuth(req, res, db);
  if (!user) return null;
  if (user.role !== 'pengelola') {
    apiError(res, 403, 'FORBIDDEN', 'Akses khusus untuk Pengelola.');
    return null;
  }
  return user;
}

function getVehicleStats(db, vId) {
  const reviews = db.ulasan.filter((u) => u.kendaraan_id === vId && u.is_visible);
  const count = reviews.length;
  const avg = count ? Number((reviews.reduce((acc, r) => acc + r.rating, 0) / count).toFixed(1)) : null;
  return { rating_rata_rata: avg, jumlah_ulasan: count };
}

function enrichReservation(db, r) {
  const v = db.kendaraan.find((x) => x.id === r.kendaraan_id);
  const vAwal = r.kendaraan_awal_id ? db.kendaraan.find((x) => x.id === r.kendaraan_awal_id) : null;
  const cat = v ? db.kategori_kendaraan.find((c) => c.id === v.kategori_id) : null;
  const cust = db.users.find((u) => u.id === r.pelanggan_id);
  const supir = r.supir_id ? db.supir.find((s) => s.id === r.supir_id) : null;
  const checkout = db.checkout_kendaraan.find((c) => c.reservasi_id === r.id) || null;
  const pengembalian = db.pengembalian.find((p) => p.reservasi_id === r.id) || null;
  const payments = db.pembayaran.filter((p) => p.reservasi_id === r.id);
  const extensions = db.perpanjangan_sewa.filter((e) => e.reservasi_id === r.id);
  const review = db.ulasan.find((u) => u.reservasi_id === r.id) || null;
  const isOverdue = r.status_reservasi === 'sedang_disewa' && Date.now() > ms(r.waktu_selesai);
  let liveFineEstimate = 0;
  if (isOverdue) {
    liveFineEstimate = calculateLateFine({
      waktuSelesaiIso: r.waktu_selesai,
      waktuKembaliIso: new Date().toISOString(),
      tarifHarianSnapshot: r.tarif_harian_snapshot,
      gracePeriodMenit: r.grace_period_menit_snapshot,
      persenDendaPerJam: r.persen_denda_per_jam_snapshot,
      persenCapDendaHarian: r.persen_cap_denda_snapshot
    }).dendaKeterlambatan;
  }

  return {
    ...r,
    is_overdue: isOverdue,
    live_fine_estimate: liveFineEstimate,
    kendaraan: v ? { ...v, nama_kategori: cat?.nama_kategori || '' } : null,
    kendaraan_awal: vAwal ? { id: vAwal.id, merk: vAwal.merk, model: vAwal.model, plat_nomor: vAwal.plat_nomor } : null,
    pelanggan: cust ? sanitizeUser(cust) : null,
    supir,
    checkout,
    pengembalian,
    pembayaran: payments,
    perpanjangan: extensions,
    ulasan: review
  };
}

function evaluateOnDemandAlerts(db, adminUser) {
  const nowMs = Date.now();
  const todayStr = new Date(nowMs).toISOString().slice(0, 10);
  let dirty = false;

  for (const r of db.reservasi) {
    if (r.status_reservasi === 'sedang_disewa' && nowMs > ms(r.waktu_selesai)) {
      const k = `overdue-${r.id}-${todayStr}`;
      if (!db.notifikasi.some((n) => n.user_id === adminUser.id && n.dedup_key === k)) {
        addNotification(db, {
          userId: adminUser.id,
          judul: `Unit Terlambat (${r.kode_booking})`,
          pesan: `Jadwal kembali telah lewat. Segera hubungi penyewa atau proses pengembalian.`,
          tipe: 'overdue',
          referensiId: r.id,
          actionUrl: '/admin/reservasi',
          dedupKey: k
        });
        dirty = true;
      }
    }
  }
  for (const m of db.jadwal_perawatan) {
    if ((m.status === 'terjadwal' && nowMs > ms(m.waktu_mulai)) || (m.status === 'berlangsung' && nowMs > ms(m.waktu_selesai))) {
      const k = `maint-due-${m.id}-${todayStr}`;
      if (!db.notifikasi.some((n) => n.user_id === adminUser.id && n.dedup_key === k)) {
        addNotification(db, {
          userId: adminUser.id,
          judul: `Perawatan Jatuh Tempo (#${m.id})`,
          pesan: `${m.jenis_perawatan} melewati jadwalnya dan perlu diperbarui statusnya.`,
          tipe: 'perawatan_jatuh_tempo',
          referensiId: m.id,
          actionUrl: '/admin/kendaraan',
          dedupKey: k
        });
        dirty = true;
      }
    }
  }
  if (dirty) saveDb(db);
}

// Allows only this site plus what the app really loads: Google Fonts, the Google Maps embed,
// Midtrans Snap (script + iframe) and the Duitku payment page. Keep in sync with vercel.json.
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://app.midtrans.com https://app.sandbox.midtrans.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "connect-src 'self' https://*.midtrans.com",
  "frame-src https://www.google.com https://*.midtrans.com https://*.duitku.com",
  "form-action 'self' https://*.duitku.com https://*.midtrans.com",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "object-src 'none'"
].join('; ');

const app = express();
app.disable('x-powered-by');
// Trust exactly one proxy hop (Caddy on the VPS, or Vercel's edge) so req.ip is the real
// client address. `true` would trust any X-Forwarded-For a client sends, letting an attacker
// rotate fake IPs to slip past the login rate limiter. Override with TRUST_PROXY if needed.
app.set('trust proxy', process.env.TRUST_PROXY ? Number(process.env.TRUST_PROXY) : 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
  if (req.path.startsWith('/api')) res.setHeader('Cache-Control', 'no-store');
  next();
});
app.use(express.json({ limit: '4mb' }));
// Duitku posts its payment callback as x-www-form-urlencoded.
app.use('/api/pembayaran/duitku/callback', express.urlencoded({ extended: false, limit: '64kb' }));
app.use((err, req, res, next) => {
  if (err?.type === 'entity.parse.failed') return apiError(res, 400, 'INVALID_JSON', 'Body permintaan bukan JSON yang valid.');
  if (err?.type === 'entity.too.large') return apiError(res, 413, 'PAYLOAD_TOO_LARGE', 'Ukuran data terlalu besar (maks 4 MB).');
  return next(err);
});

// Healthcheck
app.get('/api/health', async (req, res) => {
  try {
    await ping();
    await ensureReady();
    res.json({
      status: 'ok',
      database: 'postgresql connected (SELECT 1)',
      timezone: 'Asia/Jakarta',
      server_time: new Date().toISOString()
    });
  } catch (err) {
    apiError(res, 503, 'DB_UNAVAILABLE', 'Database tidak dapat dihubungi.', { reason: err.message });
  }
});

// Private KYC files: served only with a short-lived signature issued to the
// owner or to a pengelola (via sanitizeUser).
app.get('/api/files/privat/:entity/:id', async (req, res) => {
  const p = `/api/files/privat/${req.params.entity}/${req.params.id}`;
  const exp = Number(req.query.exp || 0);
  const expected = crypto.createHmac('sha256', TOKEN_SECRET).update(`${p}|${exp}`).digest('base64url');
  const sig = String(req.query.sig || '');
  if (!exp || exp < Date.now() || sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
    return apiError(res, 403, 'FORBIDDEN', 'Tautan file tidak valid atau sudah kedaluwarsa.');
  }
  try {
    const file = await readPrivateFile(Number(req.params.id));
    if (!file || file.entitas !== req.params.entity) return apiError(res, 404, 'NOT_FOUND', 'File tidak ditemukan.');
    res.setHeader('Content-Type', file.mime_type);
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.send(file.data);
  } catch (err) {
    sendDbError(res, err);
  }
});

// Public Bootstrap
app.get('/api/public/bootstrap', (req, res) => withDbLock(res, (db) => {
  const changed = cleanupExpiredInPlace(db);
  if (changed) saveDb(db);

  const kategori = db.kategori_kendaraan.filter((c) => !c.deleted_at);
  const kendaraan = db.kendaraan
    .filter((v) => !v.deleted_at)
    .map((v) => ({
      ...v,
      nama_kategori: kategori.find((c) => c.id === v.kategori_id)?.nama_kategori || '',
      ...getVehicleStats(db, v.id)
    }));
  const ulasan = db.ulasan
    .filter((u) => u.is_visible)
    .map((u) => {
      const user = db.users.find((x) => x.id === u.pelanggan_id);
      const veh = db.kendaraan.find((x) => x.id === u.kendaraan_id);
      return {
        ...u,
        nama_pelanggan: user ? user.nama : 'Pelanggan',
        kendaraan_label: veh ? `${veh.merk} ${veh.model}` : ''
      };
    });
  const kupon = db.kupon_promo.filter((k) => !k.deleted_at && k.aktif).map((k) => ({
    id: k.id,
    kode_promo: k.kode_promo,
    nama_promo: k.nama_promo,
    tipe_diskon: k.tipe_diskon,
    nilai_diskon: k.nilai_diskon,
    min_durasi_hari: k.min_durasi_hari,
    maks_potongan: k.maks_potongan
  }));

  res.json({
    pengaturan: db.pengaturan_sistem,
    kategori,
    kendaraan,
    ulasan,
    kupon,
    aturan_tarif: db.aturan_tarif.filter((a) => a.aktif),
    supir_tersedia_count: db.supir.filter((s) => !s.deleted_at && s.status_supir === 'tersedia').length,
    addon_katalog: addonCatalog(db.pengaturan_sistem),
    pembayaran: paymentGatewayConfig()
  });
}));

// Auth endpoints
app.post('/api/auth/register', limiter('register', 10, 60 * 60_000), async (req, res) => {
  return withDbLock(res, (db) => {
    const { nama, email, password, no_hp, setuju_privasi } = req.body || {};
    if (!nama || !email || !password || !no_hp) {
      return apiError(res, 400, 'VALIDATION_ERROR', 'Nama, email, password, dan no. HP wajib diisi.');
    }
    if (setuju_privasi !== true) {
      return apiError(res, 400, 'CONSENT_REQUIRED', 'Anda perlu menyetujui Syarat & Ketentuan serta Kebijakan Privasi untuk mendaftar.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())) {
      return apiError(res, 400, 'VALIDATION_ERROR', 'Format email tidak valid.');
    }
    if (String(password).length < 8) {
      return apiError(res, 400, 'WEAK_PASSWORD', 'Password minimal 8 karakter.');
    }
    if (normalizePhone(no_hp).length < 10) {
      return apiError(res, 400, 'VALIDATION_ERROR', 'Nomor WhatsApp tidak valid.');
    }
    const cleanEmail = String(email).trim().toLowerCase();
    const existing = db.users.find((u) => u.email.toLowerCase() === cleanEmail && !u.deleted_at);
    if (existing) {
      if (!existing.password_hash) {
        return apiError(res, 409, 'WALKIN_ACCOUNT_EXISTS', 'Email ini sudah terdaftar dari transaksi loket; silakan gunakan Atur Password untuk mengklaim akun Anda.');
      }
      return apiError(res, 409, 'EMAIL_EXISTS', 'Email sudah terdaftar.');
    }
    const user = {
      id: nextId(db, 'users'),
      nama: String(nama).trim(),
      email: cleanEmail,
      password_hash: hashPassword(password),
      no_hp: normalizePhone(no_hp),
      role: 'pelanggan', // enforced server-side
      is_active: true,
      token_version: 1,
      is_blacklisted: false,
      alasan_blacklist: null,
      no_ktp: null,
      no_sim: null,
      foto_ktp_path: null,
      foto_sim_path: null,
      status_ktp: 'belum_lengkap',
      status_sim: 'belum_lengkap',
      catatan_kyc: null,
      setuju_privasi_at: new Date().toISOString(),
      deleted_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.users.push(user);
    logAudit(db, user.id, 'REGISTER', 'users', user.id, { email: user.email });
    saveDb(db);
    res.status(201).json({ token: issueSession(res, user), user: sanitizeUser(user) });
  });
});

app.post('/api/auth/login', failLimiter('login', 10, 15 * 60_000), (req, res) => withDbLock(res, (db) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === cleanEmail && !u.deleted_at);
  if (!user) return apiError(res, 401, 'INVALID_CREDENTIALS', 'Email atau password salah.');
  if (!user.is_active) return apiError(res, 403, 'ACCOUNT_INACTIVE', 'Akun telah dinonaktifkan.');
  if (!user.password_hash) {
    return apiError(res, 403, 'ACCOUNT_NOT_CLAIMED', 'Akun loket belum memiliki password. Gunakan menu Atur Password untuk mengklaim akun Anda.');
  }
  if (!verifyPassword(password || '', user.password_hash)) {
    // Failed attempts on staff accounts are kept in the audit trail (customers are rate-limited only).
    if (user.role === 'pengelola') {
      logAudit(db, user.id, 'LOGIN_GAGAL', 'users', user.id, { ip: req.ip });
      saveDb(db);
    }
    return apiError(res, 401, 'INVALID_CREDENTIALS', 'Email atau password salah.');
  }
  if (!user.password_hash.startsWith('scrypt$')) {
    user.password_hash = hashPassword(password);
    saveDb(db);
  }
  if (user.role === 'pengelola') {
    logAudit(db, user.id, 'LOGIN', 'users', user.id, { ip: req.ip });
    saveDb(db);
  }
  res.json({ token: issueSession(res, user), user: sanitizeUser(user) });
}));

// One-click demo sign-in for the two seeded customer accounts. Only active while the
// database runs in demo mode, and never for staff accounts, so no password has to ship in
// the browser bundle and the admin panel cannot be opened from the login page.
const DEMO_CUSTOMERS = { budi: 'budi@contoh.id', siti: 'siti@contoh.id' };
app.post('/api/auth/demo-login', limiter('demo-login', 30, 15 * 60_000), (req, res) => withDbLock(res, (db) => {
  if (db.pengaturan_sistem.mode_demo !== true) {
    return apiError(res, 404, 'NOT_FOUND', 'Endpoint tidak ditemukan.');
  }
  const email = DEMO_CUSTOMERS[String(req.body?.akun || '')];
  const user = email && db.users.find((u) => u.email === email && !u.deleted_at && u.is_active && u.role === 'pelanggan');
  if (!user) return apiError(res, 404, 'DEMO_ACCOUNT_NOT_FOUND', 'Akun demo tidak tersedia.');
  res.json({ token: issueSession(res, user), user: sanitizeUser(user) });
}));

// Lupa password / klaim akun walk-in. Tanpa layanan email, permintaan diteruskan
// ke Pengelola yang menerbitkan tautan atur-password sekali pakai (dikirim via WA).
// Respons selalu generik agar tidak membocorkan email mana yang terdaftar.
app.post('/api/auth/forgot-password', limiter('forgot', 5, 15 * 60_000), (req, res) => withDbLock(res, (db) => {
  const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
  const user = db.users.find((u) => u.email.toLowerCase() === cleanEmail && !u.deleted_at && u.role === 'pelanggan');
  if (user) {
    const today = new Date().toISOString().slice(0, 10);
    for (const adm of db.users.filter((u) => u.role === 'pengelola' && u.is_active && !u.deleted_at)) {
      addNotification(db, {
        userId: adm.id,
        judul: user.password_hash ? 'Permintaan Reset Password' : 'Permintaan Klaim Akun Walk-In',
        pesan: `${user.nama} (${user.email}) meminta tautan atur password. Verifikasi identitas lalu kirim tautan via WhatsApp.`,
        tipe: 'reset_password',
        referensiId: user.id,
        actionUrl: '/admin/pelanggan',
        dedupKey: `reset-${user.id}-${today}`
      });
    }
    saveDb(db);
  }
  res.json({ message: 'Jika email terdaftar, Pengelola akan memverifikasi dan mengirim tautan atur password ke WhatsApp Anda.' });
}));

// Pengelola menerbitkan tautan atur password (token acak, disimpan sebagai SHA-256, berlaku 24 jam).
app.post('/api/admin/pelanggan/:userId/reset-link', (req, res) => withDbLock(res, (db) => {
  const admin = requireAdmin(req, res, db);
  if (!admin) return;
  const target = db.users.find((u) => u.id === Number(req.params.userId) && !u.deleted_at && u.role === 'pelanggan');
  if (!target) return apiError(res, 404, 'NOT_FOUND', 'Pelanggan tidak ditemukan.');
  const token = crypto.randomBytes(24).toString('base64url');
  target.reset_token_hash = crypto.createHash('sha256').update(token).digest('hex');
  target.reset_token_expires_at = new Date(Date.now() + 24 * 3600_000).toISOString();
  target.updated_at = new Date().toISOString();
  logAudit(db, admin.id, 'ISSUE_RESET_LINK', 'users', target.id, {});
  saveDb(db);
  const origin = `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const url = `${origin}/reset-password?email=${encodeURIComponent(target.email)}&token=${token}`;
  res.json({ url, expires_at: target.reset_token_expires_at, no_hp: target.no_hp });
}));

app.post('/api/auth/reset-password', limiter('reset', 10, 15 * 60_000), (req, res) => withDbLock(res, (db) => {
  const { email, token, new_password } = req.body || {};
  if (!email || !token || !new_password) {
    return apiError(res, 400, 'VALIDATION_ERROR', 'Email, token, dan password baru wajib diisi.');
  }
  if (String(new_password).length < 8) return apiError(res, 400, 'WEAK_PASSWORD', 'Password minimal 8 karakter.');
  const user = db.users.find((u) => u.email.toLowerCase() === String(email).trim().toLowerCase() && !u.deleted_at);
  const hash = crypto.createHash('sha256').update(String(token)).digest('hex');
  const valid = user && user.reset_token_hash && user.reset_token_expires_at &&
    ms(user.reset_token_expires_at) > Date.now() &&
    crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(user.reset_token_hash));
  if (!valid) return apiError(res, 400, 'INVALID_RESET_TOKEN', 'Tautan atur password tidak valid atau sudah kedaluwarsa.');
  user.password_hash = hashPassword(new_password);
  user.reset_token_hash = null;
  user.reset_token_expires_at = null;
  user.token_version += 1;
  user.updated_at = new Date().toISOString();
  logAudit(db, user.id, 'RESET_OR_CLAIM_PASSWORD', 'users', user.id, {});
  saveDb(db);
  res.json({ message: 'Password berhasil diatur. Silakan masuk dengan password baru.' });
}));

app.put('/api/me/password', limiter('chpass', 10, 15 * 60_000), (req, res) => withDbLock(res, (db) => {
  const user = requireAuth(req, res, db);
  if (!user) return;
  const { password_lama, password_baru } = req.body || {};
  if (!verifyPassword(password_lama || '', user.password_hash)) {
    return apiError(res, 401, 'INVALID_CREDENTIALS', 'Password lama salah.');
  }
  if (String(password_baru || '').length < 8) return apiError(res, 400, 'WEAK_PASSWORD', 'Password baru minimal 8 karakter.');
  if (password_baru === password_lama) return apiError(res, 400, 'SAME_PASSWORD', 'Password baru harus berbeda dari password lama.');
  user.password_hash = hashPassword(password_baru);
  user.wajib_ganti_password = false;
  user.token_version += 1; // logout all other sessions
  user.updated_at = new Date().toISOString();
  logAudit(db, user.id, 'CHANGE_PASSWORD', 'users', user.id, {});
  saveDb(db);
  res.json({ token: issueSession(res, user), message: 'Password berhasil diubah. Sesi di perangkat lain telah dikeluarkan.' });
}));

app.post('/api/auth/logout', (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => withDbLock(res, (db) => {
  const user = requireAuth(req, res, db);
  if (!user) return;
  if (user.role === 'pengelola') evaluateOnDemandAlerts(db, user);
  const unpaidFine = db.reservasi
    .filter((r) => r.pelanggan_id === user.id)
    .map((r) => db.pengembalian.find((p) => p.reservasi_id === r.id && p.status_pelunasan_tambahan === 'belum_lunas'))
    .filter(Boolean);
  const notifs = db.notifikasi.filter((n) => n.user_id === user.id).slice(0, 20);
  res.json({
    user: sanitizeUser(user),
    unpaid_fines_total: unpaidFine.reduce((a, b) => a + Number(b.total_tagihan_tambahan), 0),
    notifikasi: notifs
  });
}));

app.put('/api/me/kyc', async (req, res) => {
  return withDbLock(res, async (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    const { no_ktp, no_sim, force_update_ktp, force_update_sim } = req.body || {};
    // Accept either a fresh upload (data URL), the unchanged current file, or a bundled demo image.
    const normalizeFotoInput = (val, current) => {
      if (val === undefined || val === null || val === '') return val;
      const s = String(val);
      if (s.startsWith('data:')) return s;
      const bare = s.split('?')[0];
      if (bare === current || bare.startsWith('/images/')) return bare;
      return undefined;
    };
    const foto_ktp_path = normalizeFotoInput(req.body?.foto_ktp_path, user.foto_ktp_path);
    const foto_sim_path = normalizeFotoInput(req.body?.foto_sim_path, user.foto_sim_path);

    if (no_ktp !== undefined || foto_ktp_path !== undefined) {
      if (user.status_ktp === 'terverifikasi' && !force_update_ktp) {
        return apiError(res, 422, 'KTP_LOCKED', 'KTP sudah terverifikasi. Ajukan pembaruan resmi bila ingin mengganti data KTP.');
      }
      if (no_ktp) user.no_ktp = String(no_ktp).trim();
      if (foto_ktp_path && foto_ktp_path !== user.foto_ktp_path) {
        const oldPath = user.foto_ktp_path;
        user.foto_ktp_path = String(foto_ktp_path).startsWith('data:')
          ? await savePrivateFile(db.__client, { ownerUserId: user.id, entitas: 'ktp', dataUrl: foto_ktp_path })
          : foto_ktp_path;
        await deletePrivateFileByPath(db.__client, oldPath);
      }
      if (user.no_ktp && user.foto_ktp_path) user.status_ktp = 'menunggu_verifikasi';
    }

    if (no_sim !== undefined || foto_sim_path !== undefined) {
      if (user.status_sim === 'terverifikasi' && !force_update_sim) {
        return apiError(res, 422, 'SIM_LOCKED', 'SIM sudah terverifikasi. Ajukan pembaruan resmi bila ingin mengganti data SIM.');
      }
      if (no_sim) user.no_sim = String(no_sim).trim();
      if (foto_sim_path && foto_sim_path !== user.foto_sim_path) {
        const oldPath = user.foto_sim_path;
        user.foto_sim_path = String(foto_sim_path).startsWith('data:')
          ? await savePrivateFile(db.__client, { ownerUserId: user.id, entitas: 'sim', dataUrl: foto_sim_path })
          : foto_sim_path;
        await deletePrivateFileByPath(db.__client, oldPath);
      }
      if (user.no_sim && user.foto_sim_path) user.status_sim = 'menunggu_verifikasi';
    }

    user.updated_at = new Date().toISOString();
    const admins = db.users.filter((u) => u.role === 'pengelola' && u.is_active);
    for (const adm of admins) {
      addNotification(db, {
        userId: adm.id,
        judul: 'Verifikasi KYC Pelanggan',
        pesan: `${user.nama} mengirim dokumen KYC untuk ditinjau.`,
        tipe: 'kyc_pending',
        referensiId: user.id,
        actionUrl: '/admin/kyc'
      });
    }
    saveDb(db);
    res.json({ user: sanitizeUser(user) });
  });
});

// Availability Search
app.get('/api/kendaraan/tersedia', (req, res) => withDbLock(res, (db) => {
  const changed = cleanupExpiredInPlace(db);
  if (changed) saveDb(db);

  const { mulai, selesai, kategori_id, transmisi, kapasitas, search, sort } = req.query;
  const hasRange = Boolean(mulai && selesai);
  let reqStartMs = null;
  let reqEndMs = null;

  if (hasRange) {
    reqStartMs = ms(mulai);
    reqEndMs = ms(selesai);
    if (Number.isNaN(reqStartMs) || Number.isNaN(reqEndMs)) {
      return apiError(res, 400, 'INVALID_DATE', 'Format tanggal mulai/selesai harus ISO-8601 yang valid.');
    }
    if (reqEndMs - reqStartMs < Number(db.pengaturan_sistem.min_durasi_jam) * 3600_000) {
      return apiError(res, 400, 'MIN_DURATION', 'Durasi sewa minimal adalah 24 jam (1 hari).');
    }
  }

  let list = db.kendaraan.filter((v) => !v.deleted_at);
  if (hasRange) {
    list = list.filter((v) => v.status_armada === 'tersedia' && !hasVehicleOverlap(db, v.id, reqStartMs, reqEndMs).conflict);
  }
  if (kategori_id && Number(kategori_id) > 0) list = list.filter((v) => v.kategori_id === Number(kategori_id));
  if (transmisi && ['manual', 'matic'].includes(transmisi)) list = list.filter((v) => v.transmisi === transmisi);
  if (kapasitas && Number(kapasitas) > 0) list = list.filter((v) => v.kapasitas_penumpang >= Number(kapasitas));
  if (search) {
    const q = String(search).toLowerCase();
    list = list.filter((v) => `${v.merk} ${v.model} ${v.plat_nomor}`.toLowerCase().includes(q));
  }

  const enriched = list.map((v) => {
    const cat = db.kategori_kendaraan.find((c) => c.id === v.kategori_id);
    const stats = getVehicleStats(db, v.id);
    const estimasi = hasRange
      ? computePriceBreakdown(db, { kendaraan: v, startIso: mulai, endIso: selesai })
      : null;
    return {
      ...v,
      nama_kategori: cat?.nama_kategori || '',
      ...stats,
      estimasi
    };
  });

  if (sort === 'harga_asc') enriched.sort((a, b) => a.tarif_harian - b.tarif_harian);
  else if (sort === 'harga_desc') enriched.sort((a, b) => b.tarif_harian - a.tarif_harian);
  else if (sort === 'rating') enriched.sort((a, b) => (b.rating_rata_rata || 0) - (a.rating_rata_rata || 0));

  res.json({ items: enriched, total: enriched.length });
}));

app.get('/api/kendaraan/:id/kalender-ketersediaan', (req, res) => withDbLock(res, (db) => {
  const id = Number(req.params.id);
  const v = db.kendaraan.find((x) => x.id === id && !x.deleted_at);
  if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
  const nowMs = Date.now();
  const bufferMin = Number(db.pengaturan_sistem.buffer_time_menit);

  const blocks = [];
  for (const r of db.reservasi) {
    if (r.kendaraan_id !== id || !isReservationBlockingStatus(db, r, nowMs)) continue;
    blocks.push({
      type: r.status_reservasi === 'sedang_disewa' && nowMs > ms(r.waktu_selesai) ? 'overdue' : 'reservasi',
      status: r.status_reservasi,
      mulai: r.waktu_mulai,
      selesai: new Date(effectiveEndMs(db, r, nowMs)).toISOString(),
      buffer_selesai: new Date(effectiveEndMs(db, r, nowMs) + bufferMin * 60_000).toISOString()
    });
  }
  for (const m of db.jadwal_perawatan) {
    if (m.kendaraan_id !== id || !['terjadwal', 'berlangsung'].includes(m.status)) continue;
    blocks.push({
      type: 'perawatan',
      status: m.status,
      mulai: m.waktu_mulai,
      selesai: m.waktu_selesai,
      jenis: m.jenis_perawatan
    });
  }
  res.json({ kendaraan: v, blocks, buffer_menit: bufferMin });
}));

// Merges delivery/add-on pricing into the rental breakdown shown at checkout.
function withServices(breakdown, services) {
  return {
    ...breakdown,
    totalSewaKendaraan: breakdown.totalBiayaSewa,
    biayaAntar: services.biayaAntar,
    biayaJemput: services.biayaJemput,
    biayaAntarJemput: services.biayaAntarJemput,
    addonLines: services.addonLines,
    biayaAddon: services.biayaAddon,
    depositJaminan: services.depositJaminan,
    totalBiayaSewa: breakdown.totalBiayaSewa + services.biayaAntarJemput + services.biayaAddon
  };
}

app.post('/api/reservasi/estimasi-harga', (req, res) => withDbLock(res, (db) => {
  const user = getAuthUser(req, db);
  const { kendaraan_id, waktu_mulai, waktu_selesai, dengan_supir, kode_promo } = req.body || {};
  const v = db.kendaraan.find((x) => x.id === Number(kendaraan_id) && !x.deleted_at);
  if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
  // Addresses are only validated on the real booking; the estimate just prices the toggles.
  const est = { ...(req.body || {}), alamat_antar: 'x'.repeat(10), alamat_jemput: 'x'.repeat(10) };
  if (Number.isNaN(ms(waktu_mulai)) || Number.isNaN(ms(waktu_selesai))) {
    return apiError(res, 400, 'INVALID_DATE', 'Format tanggal mulai/selesai tidak valid (ISO-8601).');
  }
  if (ms(waktu_selesai) - ms(waktu_mulai) < Number(db.pengaturan_sistem.min_durasi_jam) * 3600_000) {
    return apiError(res, 400, 'MIN_DURATION', 'Durasi sewa minimal 24 jam.');
  }
  const activeDriver = db.supir.find((s) => !s.deleted_at && s.status_supir === 'tersedia');
  const breakdown = computePriceBreakdown(db, {
    kendaraan: v,
    startIso: waktu_mulai,
    endIso: waktu_selesai,
    denganSupir: Boolean(dengan_supir),
    supirTarif: activeDriver ? activeDriver.tarif_harian : 150000,
    kodePromo: kode_promo || '',
    pelangganId: user?.id || null
  });
  let services;
  try {
    services = computeServices(db.pengaturan_sistem, {
      durasiHari: breakdown.durasiHari,
      layananAntar: est.layanan_antar,
      alamatAntar: est.alamat_antar,
      layananJemput: est.layanan_jemput,
      alamatJemput: est.alamat_jemput,
      addons: est.addons
    });
  } catch (e) {
    return apiError(res, 422, e.code || 'INVALID_SERVICE', e.message);
  }
  res.json(withServices(breakdown, services));
}));

// Create Reservation (Customer)
app.post('/api/reservasi', limiter('reservasi', 30, 10 * 60_000), async (req, res) => {
  return withDbLock(res, (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    if (user.is_blacklisted) {
      return apiError(res, 403, 'USER_BLACKLISTED', `Akun Anda ditangguhkan: ${user.alasan_blacklist || 'Hubungi pengelola'}.`);
    }

    const { kendaraan_id, waktu_mulai, waktu_selesai, dengan_supir = false, kode_promo = '', catatan_pelanggan = '', setuju_sk } = req.body || {};
    const v = db.kendaraan.find((x) => x.id === Number(kendaraan_id) && !x.deleted_at);
    if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
    if (setuju_sk !== true) {
      return apiError(res, 400, 'CONSENT_REQUIRED', 'Centang persetujuan Syarat & Ketentuan Sewa sebelum membuat reservasi.');
    }

    const reqStartMs = ms(waktu_mulai);
    const reqEndMs = ms(waktu_selesai);
    if (Number.isNaN(reqStartMs) || Number.isNaN(reqEndMs)) {
      return apiError(res, 400, 'INVALID_DATE', 'Format tanggal mulai/selesai tidak valid.');
    }
    const tolMs = Number(db.pengaturan_sistem.toleransi_submit_menit) * 60_000;
    if (reqStartMs < Date.now() - tolMs) {
      return apiError(res, 422, 'PAST_START_TIME', 'Waktu mulai sudah melewati batas toleransi. Klik Perbarui ke waktu sekarang.');
    }
    if (reqEndMs - reqStartMs < Number(db.pengaturan_sistem.min_durasi_jam) * 3600_000) {
      return apiError(res, 422, 'MIN_DURATION', 'Durasi sewa minimal adalah 24 jam.');
    }

    // Cross-entity lazy cleanup (vehicle, customer, coupon)
    const kuponObj = kode_promo ? db.kupon_promo.find((k) => k.kode_promo.toUpperCase() === kode_promo.trim().toUpperCase() && !k.deleted_at) : null;
    cleanupExpiredInPlace(db, { kendaraanId: v.id, pelangganId: user.id, kuponId: kuponObj?.id || null });

    // Unpaid fine guard
    const hasUnpaidFine = db.reservasi.some(
      (r) => r.pelanggan_id === user.id && db.pengembalian.some((p) => p.reservasi_id === r.id && p.status_pelunasan_tambahan === 'belum_lunas')
    );
    if (hasUnpaidFine) {
      return apiError(res, 422, 'UNPAID_FINE_EXISTS', 'Anda memiliki tagihan denda/kerusakan yang belum dilunasi. Selesaikan pelunasan sebelum memesan unit baru.');
    }

    // Anti-hoarding max pending check
    const pendingCount = db.reservasi.filter((r) => r.pelanggan_id === user.id && r.status_reservasi === 'menunggu_pembayaran').length;
    if (pendingCount >= Number(db.pengaturan_sistem.max_pending_per_user)) {
      return apiError(res, 409, 'MAX_PENDING_REACHED', `Maksimal ${db.pengaturan_sistem.max_pending_per_user} reservasi menunggu pembayaran per akun.`);
    }

    if (v.status_armada !== 'tersedia') {
      return apiError(res, 409, 'VEHICLE_UNAVAILABLE', 'Kendaraan sedang dalam perawatan atau nonaktif.');
    }

    const overlap = hasVehicleOverlap(db, v.id, reqStartMs, reqEndMs);
    if (overlap.conflict) {
      return apiError(res, 409, 'SCHEDULE_CONFLICT', 'Jadwal bertabrakan dengan reservasi lain atau jeda inspeksi 3 jam.');
    }

    // Driver check if dengan_supir
    let assignedDriver = null;
    if (dengan_supir) {
      assignedDriver = db.supir.find(
        (s) => !s.deleted_at && s.status_supir === 'tersedia' && !hasDriverOverlap(db, s.id, reqStartMs, reqEndMs)
      );
      if (!assignedDriver) {
        return apiError(res, 409, 'DRIVER_UNAVAILABLE', 'Semua supir penuh pada jadwal tersebut. Silakan pilih Lepas Kunci atau ubah waktu.');
      }
    }

    const pricing = computePriceBreakdown(db, {
      kendaraan: v,
      startIso: waktu_mulai,
      endIso: waktu_selesai,
      denganSupir: Boolean(dengan_supir),
      supirTarif: assignedDriver ? assignedDriver.tarif_harian : 0,
      kodePromo: kode_promo,
      pelangganId: user.id
    });
    if (pricing.kuponError) {
      return apiError(res, 422, 'INVALID_COUPON', pricing.kuponError);
    }
    let services;
    try {
      services = computeServices(db.pengaturan_sistem, {
        durasiHari: pricing.durasiHari,
        layananAntar: req.body.layanan_antar,
        alamatAntar: req.body.alamat_antar,
        layananJemput: req.body.layanan_jemput,
        alamatJemput: req.body.alamat_jemput,
        addons: req.body.addons
      });
    } catch (e) {
      return apiError(res, 422, e.code || 'INVALID_SERVICE', e.message);
    }

    if (pricing.kupon) pricing.kupon.kuota_terpakai += 1;

    const newId = nextId(db, 'reservasi');
    const kodeBooking = `D5-2026-${String(newId).padStart(4, '0')}`;
    const nowIso = new Date().toISOString();
    const batasBayar = new Date(Date.now() + Number(db.pengaturan_sistem.batas_bayar_menit) * 60_000).toISOString();

    const reservation = {
      id: newId,
      kode_booking: kodeBooking,
      pelanggan_id: user.id,
      kendaraan_id: v.id,
      kendaraan_awal_id: null,
      alasan_reassign: null,
      supir_id: assignedDriver ? assignedDriver.id : null,
      dengan_supir: Boolean(dengan_supir),
      kupon_id: pricing.kupon ? pricing.kupon.id : null,
      dibuat_oleh_admin_id: null,
      waktu_mulai: new Date(reqStartMs).toISOString(),
      waktu_selesai_awal: new Date(reqEndMs).toISOString(),
      waktu_selesai: new Date(reqEndMs).toISOString(),
      durasi_hari: pricing.durasiHari,
      tarif_harian_snapshot: pricing.tarifHarian,
      tarif_supir_snapshot: pricing.tarifSupirSnapshot,
      penyesuaian_tarif_snapshot: pricing.penyesuaianTarifSnapshot,
      diskon_kupon_snapshot: pricing.diskonKupon,
      grace_period_menit_snapshot: Number(db.pengaturan_sistem.grace_period_menit),
      persen_denda_per_jam_snapshot: Number(db.pengaturan_sistem.persen_denda_per_jam),
      persen_cap_denda_snapshot: Number(db.pengaturan_sistem.persen_cap_denda_harian),
      total_biaya_sewa: pricing.totalBiayaSewa + services.biayaAntarJemput + services.biayaAddon,
      layanan_antar: services.layananAntar,
      alamat_antar: services.alamatAntar,
      layanan_jemput: services.layananJemput,
      alamat_jemput: services.alamatJemput,
      biaya_antar_jemput_snapshot: services.biayaAntarJemput,
      addon_snapshot: services.addonLines,
      biaya_addon_snapshot: services.biayaAddon,
      biaya_addon_harian_snapshot: services.biayaAddonHarian,
      deposit_jaminan_snapshot: services.depositJaminan,
      status_deposit: 'belum_diterima',
      deposit_dipotong: 0,
      setuju_sk_at: nowIso,
      status_reservasi: 'menunggu_pembayaran',
      jenis_pembatalan: null,
      alasan_batal: null,
      dibatalkan_oleh: null,
      batas_bayar: batasBayar,
      catatan_pelanggan: catatan_pelanggan || null,
      created_at: nowIso,
      updated_at: nowIso
    };
    db.reservasi.push(reservation);
    logAudit(db, user.id, 'CREATE_RESERVASI', 'reservasi', reservation.id, { kode_booking: kodeBooking, total: reservation.total_biaya_sewa });

    for (const adm of db.users.filter((u) => u.role === 'pengelola' && u.is_active)) {
      addNotification(db, {
        userId: adm.id,
        judul: `Reservasi Baru ${kodeBooking}`,
        pesan: `${user.nama} memesan ${v.merk} ${v.model} (${pricing.durasiHari} hari).`,
        tipe: 'booking_baru',
        referensiId: reservation.id,
        actionUrl: '/admin/reservasi'
      });
    }
    saveDb(db);
    res.status(201).json({ reservasi: enrichReservation(db, reservation) });
  });
});

app.get('/api/reservasi/saya', (req, res) => withDbLock(res, (db) => {
  const user = requireAuth(req, res, db);
  if (!user) return;
  const changed = cleanupExpiredInPlace(db, { pelangganId: user.id });
  if (changed) saveDb(db);
  const items = db.reservasi
    .filter((r) => r.pelanggan_id === user.id)
    .sort((a, b) => ms(b.created_at) - ms(a.created_at))
    .map((r) => enrichReservation(db, r));
  res.json({ items });
}));

app.post('/api/reservasi/:id/batal', async (req, res) => {
  return withDbLock(res, (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r) return apiError(res, 404, 'NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (r.pelanggan_id !== user.id && user.role !== 'pengelola') {
      return apiError(res, 403, 'FORBIDDEN', 'Tidak memiliki izin membatalkan reservasi ini.');
    }
    if (!['menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi'].includes(r.status_reservasi)) {
      return apiError(res, 422, 'INVALID_TRANSITION', 'Reservasi sudah diambil atau selesai.');
    }

    const { alasan = 'Dibatalkan oleh pelanggan' } = req.body || {};
    const prevStatus = r.status_reservasi;
    const minHours = Number(db.pengaturan_sistem.batas_batal_mandiri_jam);
    if (user.role !== 'pengelola' && prevStatus === 'dikonfirmasi' && (ms(r.waktu_mulai) - Date.now()) < minHours * 3600_000) {
      return apiError(res, 422, 'LATE_CANCEL', `Pembatalan mandiri maksimal ${minHours} jam sebelum jadwal mulai. Hubungi Pengelola.`);
    }

    r.status_reservasi = 'dibatalkan';
    r.jenis_pembatalan = user.role === 'pengelola' ? 'batal_pengelola' : 'batal_pelanggan';
    r.alasan_batal = alasan;
    r.dibatalkan_oleh = user.id;
    r.updated_at = new Date().toISOString();

    if (r.kupon_id) {
      const k = db.kupon_promo.find((x) => x.id === r.kupon_id);
      if (k && k.kuota_terpakai > 0) k.kuota_terpakai -= 1;
    }

    // Refund if already paid sewa_awal
    const paidSewa = db.pembayaran.find((p) => p.reservasi_id === r.id && p.jenis_tagihan === 'sewa_awal' && p.status_pembayaran === 'lunas');
    const existingRefund = db.pembayaran.find((p) => p.reservasi_id === r.id && p.jenis_tagihan === 'refund_pembatalan' && p.status_pembayaran === 'lunas');
    if (paidSewa && !existingRefund && Number(paidSewa.jumlah) > 0) {
      const pct = req.body?.persen_refund !== undefined && user.role === 'pengelola' ? Number(req.body.persen_refund) : 100;
      const refundAmt = Math.round((pct / 100) * Number(paidSewa.jumlah));
      if (refundAmt > 0) {
        db.pembayaran.push({
          id: nextId(db, 'pembayaran'),
          reservasi_id: r.id,
          perpanjangan_id: null,
          jenis_tagihan: 'refund_pembatalan',
          metode_simulasi: 'simulasi_refund',
          jumlah: refundAmt,
          status_pembayaran: 'lunas',
          kode_referensi: `REF-${r.kode_booking}-RFD-${Date.now()}`,
          idempotency_key: `refund-${r.id}`,
          waktu_bayar: new Date().toISOString(),
          catatan: `Simulasi refund ${pct}% (${alasan})`,
          created_at: new Date().toISOString()
        });
      }
    }
    logAudit(db, user.id, 'CANCEL_RESERVASI', 'reservasi', r.id, { prevStatus, jenis: r.jenis_pembatalan });
    saveDb(db);
    res.json({ reservasi: enrichReservation(db, r) });
  });
});

// Extend Rental
app.post('/api/reservasi/:id/perpanjangan', async (req, res) => {
  return withDbLock(res, (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r) return apiError(res, 404, 'NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (r.pelanggan_id !== user.id) return apiError(res, 403, 'FORBIDDEN', 'Akses ditolak.');
    if (user.is_blacklisted) return apiError(res, 403, 'USER_BLACKLISTED', 'Akun ditangguhkan.');
    const hasOtherUnpaidFine = db.reservasi.some(
      (x) => x.pelanggan_id === user.id && db.pengembalian.some((p) => p.reservasi_id === x.id && p.status_pelunasan_tambahan === 'belum_lunas')
    );
    if (hasOtherUnpaidFine) {
      return apiError(res, 422, 'UNPAID_FINE_EXISTS', 'Lunasi tagihan denda/kerusakan sebelumnya sebelum mengajukan perpanjangan.');
    }

    cleanupExpiredInPlace(db, { kendaraanId: r.kendaraan_id, pelangganId: user.id });

    if (r.status_reservasi !== 'sedang_disewa') {
      return apiError(res, 422, 'INVALID_STATE', 'Perpanjangan hanya dapat diajukan saat status sedang disewa.');
    }
    if (Date.now() > ms(r.waktu_selesai)) {
      return apiError(res, 422, 'ALREADY_OVERDUE', 'Jadwal kembali sudah terlewat. Segera hubungi Pengelola untuk proses pengembalian.');
    }
    const existingPending = db.perpanjangan_sewa.find((e) => e.reservasi_id === r.id && e.status_perpanjangan === 'menunggu_pembayaran');
    if (existingPending) {
      return apiError(res, 409, 'EXTEND_PENDING_EXISTS', 'Masih ada pengajuan perpanjangan yang menunggu pembayaran.');
    }

    const { waktu_selesai_baru } = req.body || {};
    const newEndMs = ms(waktu_selesai_baru);
    const oldEndMs = ms(r.waktu_selesai);
    if (Number.isNaN(newEndMs) || newEndMs <= oldEndMs) {
      return apiError(res, 400, 'INVALID_DATE', 'Waktu selesai baru harus lebih besar dari jadwal kembali saat ini.');
    }

    const overlap = hasVehicleOverlap(db, r.kendaraan_id, oldEndMs, newEndMs, r.id);
    if (overlap.conflict) {
      return apiError(res, 409, 'SCHEDULE_CONFLICT', 'Perpanjangan gagal: unit sudah dipesan atau dijadwalkan perawatan pada rentang waktu tersebut.');
    }
    if (r.dengan_supir && r.supir_id) {
      const sup = db.supir.find((s) => s.id === r.supir_id && !s.deleted_at);
      if (!sup || sup.status_supir !== 'tersedia' || hasDriverOverlap(db, r.supir_id, oldEndMs, newEndMs, r.id)) {
        return apiError(res, 409, 'DRIVER_CONFLICT', 'Supir yang bertugas tidak tersedia/cuti pada jadwal perpanjangan.');
      }
    }

    const tambahanHari = Math.max(1, Math.ceil((newEndMs - oldEndMs) / 86400_000));
    const v = db.kendaraan.find((x) => x.id === r.kendaraan_id);
    const fakeVehicleForExtend = { ...v, tarif_harian: r.tarif_harian_snapshot };
    // Non-retroactive extension price using snapshot rate + peak blocks on extension period only
    const extPricing = computePriceBreakdown(db, {
      kendaraan: fakeVehicleForExtend,
      startIso: r.waktu_selesai,
      endIso: new Date(newEndMs).toISOString(),
      denganSupir: r.dengan_supir,
      supirTarif: r.tarif_supir_snapshot
    });
    const biayaTambahan = (tambahanHari * r.tarif_harian_snapshot) + (r.dengan_supir ? tambahanHari * r.tarif_supir_snapshot : 0) + extPricing.peakPenyesuaian
      + tambahanHari * Number(r.biaya_addon_harian_snapshot || 0);

    const ext = {
      id: nextId(db, 'perpanjangan_sewa'),
      reservasi_id: r.id,
      waktu_selesai_lama: r.waktu_selesai,
      waktu_selesai_baru: new Date(newEndMs).toISOString(),
      tambahan_hari: tambahanHari,
      biaya_tambahan: biayaTambahan,
      status_perpanjangan: 'menunggu_pembayaran',
      batas_bayar: new Date(Date.now() + Number(db.pengaturan_sistem.batas_bayar_menit) * 60_000).toISOString(),
      created_at: new Date().toISOString()
    };
    db.perpanjangan_sewa.push(ext);
    saveDb(db);
    res.status(201).json({ perpanjangan: ext, reservasi: enrichReservation(db, r) });
  });
});

// Payment Simulation (sewa_awal | perpanjangan_sewa | denda_pengembalian)
// ---------- Payments: shared charge rules (simulation and Midtrans) ----------

// Validates what is being paid and returns its amount, or { error }.
function resolveCharge(db, r, jenis_tagihan, perpanjangan_id) {
  const fail = (status, code, message) => ({ error: { status, code, message } });
  if (jenis_tagihan === 'sewa_awal') {
    if (r.status_reservasi !== 'menunggu_pembayaran') return fail(409, 'INVALID_PAYMENT_STATE', 'Status reservasi tidak menunggu pembayaran.');
    if (Date.now() > ms(r.batas_bayar)) {
      cleanupExpiredInPlace(db, { kendaraanId: r.kendaraan_id });
      saveDb(db);
      return fail(409, 'PAYMENT_EXPIRED', 'Batas waktu pembayaran 30 menit telah habis.');
    }
    if (db.pembayaran.some((p) => p.reservasi_id === r.id && p.jenis_tagihan === 'sewa_awal' && p.status_pembayaran === 'lunas')) {
      return fail(409, 'ALREADY_PAID', 'Tagihan sewa awal sudah lunas.');
    }
    return { jumlah: Number(r.total_biaya_sewa), deadline: r.batas_bayar, label: `Sewa ${r.kode_booking}` };
  }
  if (jenis_tagihan === 'perpanjangan_sewa') {
    const ext = db.perpanjangan_sewa.find((e) => e.id === Number(perpanjangan_id) && e.reservasi_id === r.id);
    if (!ext || ext.status_perpanjangan !== 'menunggu_pembayaran' || r.status_reservasi !== 'sedang_disewa') {
      return fail(409, 'INVALID_EXTEND_STATE', 'Pengajuan perpanjangan tidak valid atau mobil sudah dikembalikan.');
    }
    if (Date.now() > ms(ext.batas_bayar)) {
      ext.status_perpanjangan = 'dibatalkan';
      saveDb(db);
      return fail(409, 'EXTEND_EXPIRED', 'Batas waktu pembayaran perpanjangan telah berakhir.');
    }
    return { jumlah: Number(ext.biaya_tambahan), ext, deadline: ext.batas_bayar, label: `Perpanjangan ${r.kode_booking}` };
  }
  if (jenis_tagihan === 'denda_pengembalian') {
    const ret = db.pengembalian.find((p) => p.reservasi_id === r.id);
    if (!ret || ret.status_pelunasan_tambahan !== 'belum_lunas') {
      return fail(409, 'NO_UNPAID_FINE', 'Tidak ada tagihan denda tertunggak untuk reservasi ini.');
    }
    return { jumlah: Number(ret.total_tagihan_tambahan), ret, deadline: null, label: `Denda ${r.kode_booking}` };
  }
  return fail(400, 'INVALID_TYPE', 'Jenis tagihan tidak dikenal.');
}

// Applies the business effect of a settled charge.
function applyPaidCharge(db, r, jenis_tagihan, { ext, ret, jumlah }) {
  const cust = db.users.find((u) => u.id === r.pelanggan_id);
  if (jenis_tagihan === 'sewa_awal') {
    const kycOk = cust.status_ktp === 'terverifikasi' && (r.dengan_supir || cust.status_sim === 'terverifikasi');
    r.status_reservasi = kycOk ? 'dikonfirmasi' : 'menunggu_verifikasi_kyc';
    r.updated_at = new Date().toISOString();
  } else if (jenis_tagihan === 'perpanjangan_sewa' && ext) {
    ext.status_perpanjangan = 'disetujui_lunas';
    r.waktu_selesai = ext.waktu_selesai_baru;
    r.durasi_hari += ext.tambahan_hari;
    r.total_biaya_sewa += ext.biaya_tambahan;
    r.updated_at = new Date().toISOString();
  } else if (jenis_tagihan === 'denda_pengembalian' && ret) {
    ret.status_pelunasan_tambahan = 'lunas';
    for (const adm of db.users.filter((u) => u.role === 'pengelola' && u.is_active)) {
      addNotification(db, {
        userId: adm.id,
        judul: `Denda ${r.kode_booking} Lunas`,
        pesan: `Pelanggan telah melunasi tagihan denda sebesar Rp ${Number(jumlah).toLocaleString('id-ID')} via portal.`,
        tipe: 'denda_lunas',
        referensiId: r.id,
        actionUrl: '/admin/reservasi',
        dedupKey: `fine-paid-${r.id}`
      });
    }
  }
}

function notifyAdmins(db, { judul, pesan, tipe, referensiId, dedupKey }) {
  for (const adm of db.users.filter((u) => u.role === 'pengelola' && u.is_active)) {
    addNotification(db, { userId: adm.id, judul, pesan, tipe, referensiId, actionUrl: '/admin/reservasi', dedupKey: `${dedupKey}-${adm.id}` });
  }
}

app.post('/api/pembayaran/simulasi', async (req, res) => {
  return withDbLock(res, (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    if ((duitkuConfig().enabled || midtransConfig().enabled) && user.role !== 'pengelola') {
      return apiError(res, 403, 'GATEWAY_ACTIVE', 'Pembayaran memakai payment gateway. Gunakan tombol Bayar Sekarang.');
    }
    const {
      reservasi_id,
      perpanjangan_id = null,
      jenis_tagihan = 'sewa_awal',
      metode_simulasi = 'qris',
      hasil = 'lunas', // 'lunas' | 'gagal' | 'expired'
      idempotency_key = null
    } = req.body || {};

    // Ownership is checked before an idempotent replay, and a replay only matches a payment
    // of this same reservation, so a guessed key can never reveal someone else's booking.
    const r = db.reservasi.find((x) => x.id === Number(reservasi_id));
    if (!r) return apiError(res, 404, 'NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (r.pelanggan_id !== user.id && user.role !== 'pengelola') {
      return apiError(res, 403, 'FORBIDDEN', 'Tidak diizinkan membayar reservasi ini.');
    }
    if (idempotency_key) {
      const existingByKey = db.pembayaran.find((p) => p.idempotency_key === idempotency_key && p.reservasi_id === r.id);
      if (existingByKey) {
        return res.json({ pembayaran: existingByKey, reservasi: enrichReservation(db, r), idempotent_replay: true });
      }
      if (db.pembayaran.some((p) => p.idempotency_key === idempotency_key)) {
        return apiError(res, 409, 'IDEMPOTENCY_CONFLICT', 'Kunci transaksi sudah dipakai. Muat ulang halaman lalu coba lagi.');
      }
    }
    if (!['qris', 'virtual_account', 'transfer_bank'].includes(metode_simulasi)) {
      return apiError(res, 400, 'INVALID_METHOD', 'Metode pembayaran simulasi tidak dikenal.');
    }

    // Simulasi kedaluwarsa instant
    if (hasil === 'expired' && jenis_tagihan === 'sewa_awal' && r.status_reservasi === 'menunggu_pembayaran') {
      r.status_reservasi = 'dibatalkan';
      r.jenis_pembatalan = 'expired';
      r.alasan_batal = 'Simulasi kedaluwarsa oleh penguji';
      r.updated_at = new Date().toISOString();
      if (r.kupon_id) {
        const k = db.kupon_promo.find((x) => x.id === r.kupon_id);
        if (k && k.kuota_terpakai > 0) k.kuota_terpakai -= 1;
      }
      saveDb(db);
      return res.json({ reservasi: enrichReservation(db, r), message: 'Reservasi disimulasikan kedaluwarsa dan unit kembali tersedia.' });
    }

    const charge = resolveCharge(db, r, jenis_tagihan, perpanjangan_id);
    if (charge.error) return apiError(res, charge.error.status, charge.error.code, charge.error.message);
    const { jumlah, ext } = charge;

    const attemptCount = db.pembayaran.filter((p) => p.reservasi_id === r.id).length + 1;
    const payRow = {
      id: nextId(db, 'pembayaran'),
      reservasi_id: r.id,
      perpanjangan_id: ext ? ext.id : null,
      jenis_tagihan,
      metode_simulasi,
      jumlah,
      status_pembayaran: hasil === 'lunas' ? 'lunas' : 'gagal',
      kode_referensi: `REF-${r.kode_booking}-${attemptCount}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      idempotency_key: hasil === 'lunas' ? (idempotency_key || `auto-${jenis_tagihan}-${r.id}-${ext?.id || 0}`) : null,
      waktu_bayar: hasil === 'lunas' ? new Date().toISOString() : null,
      catatan: hasil === 'lunas' ? `Simulasi ${metode_simulasi} berhasil` : `Simulasi ${metode_simulasi} gagal`,
      created_at: new Date().toISOString()
    };
    db.pembayaran.push(payRow);

    if (hasil === 'lunas') {
      applyPaidCharge(db, r, jenis_tagihan, charge);
      logAudit(db, user.id, 'SIMULATE_PAYMENT_SUCCESS', 'pembayaran', payRow.id, { jenis_tagihan, jumlah });
    }

    saveDb(db);
    res.json({ pembayaran: payRow, reservasi: enrichReservation(db, r) });
  });
});

// ---------- Midtrans Snap ----------

async function dbTx(fn) {
  await ensureReady();
  return runInTransaction(fn);
}

// Settles (or fails) one Midtrans order from an authoritative status payload.
// Idempotent: replays of the same notification change nothing.
// Which gateway the browser should use. Duitku wins when both are configured.
function paymentGatewayConfig() {
  const d = duitkuConfig();
  if (d.enabled) return { mode: 'duitku', is_production: d.isProduction };
  return publicPaymentConfig();
}

// Shared settlement for gateway payments (Midtrans, Duitku). `state` must come
// from a verified source: a signed notification or the gateway's status API.
function applyGatewayResult(db, { metode, label, orderId, state, amount, tag }) {
  const pay = db.pembayaran.find((p) => p.kode_referensi === orderId && p.metode_simulasi === metode);
  if (!pay) return { found: false };
  const r = db.reservasi.find((x) => x.id === pay.reservasi_id);
  const audit = metode.toUpperCase();
  if (pay.status_pembayaran === 'lunas' || state === 'pending') return { found: true, pay, r, state: pay.status_pembayaran };
  if (Math.round(Number(amount)) !== Math.round(Number(pay.jumlah))) {
    pay.catatan = `Nominal ${label} (${amount}) tidak cocok dengan tagihan; ditahan untuk diperiksa Admin.`;
    notifyAdmins(db, { judul: `Cek pembayaran ${orderId}`, pesan: pay.catatan, tipe: 'pembayaran_anomali', referensiId: r?.id, dedupKey: `${metode}-amount-${orderId}` });
    saveDb(db);
    return { found: true, pay, r, state: 'pending' };
  }
  if (state === 'gagal') {
    if (pay.status_pembayaran === 'pending') {
      pay.status_pembayaran = 'gagal';
      pay.catatan = `${label}: ${tag || 'gagal/dibatalkan'}`;
      saveDb(db);
    }
    return { found: true, pay, r, state: 'gagal' };
  }

  // state === 'lunas': money received.
  const charge = resolveCharge(db, r, pay.jenis_tagihan, pay.perpanjangan_id);
  if (charge.error) {
    // Paid after the booking expired, or paid twice: keep the money on record
    // as pending and ask an admin to refund.
    pay.catatan = `${tag} diterima tetapi tagihan sudah tidak berlaku (${charge.error.code}). Perlu refund manual.`;
    notifyAdmins(db, { judul: `Refund diperlukan: ${orderId}`, pesan: pay.catatan, tipe: 'refund_diperlukan', referensiId: r.id, dedupKey: `${metode}-refund-${orderId}` });
    logAudit(db, r.pelanggan_id, `${audit}_PAYMENT_ORPHANED`, 'pembayaran', pay.id, { order_id: orderId, alasan: charge.error.code });
    saveDb(db);
    return { found: true, pay, r, state: 'perlu_refund' };
  }
  pay.status_pembayaran = 'lunas';
  pay.waktu_bayar = new Date().toISOString();
  pay.idempotency_key = `${metode}-${orderId}`;
  pay.catatan = tag;
  applyPaidCharge(db, r, pay.jenis_tagihan, charge);
  logAudit(db, r.pelanggan_id, `${audit}_PAYMENT_SUCCESS`, 'pembayaran', pay.id, { order_id: orderId, jumlah: pay.jumlah });
  saveDb(db);
  return { found: true, pay, r, state: 'lunas' };
}

function applyMidtransStatus(db, n) {
  return applyGatewayResult(db, {
    metode: 'midtrans',
    label: 'Midtrans',
    orderId: n.order_id,
    state: classifyStatus(n),
    amount: n.gross_amount,
    tag: classifyStatus(n) === 'gagal' ? n.transaction_status : `Midtrans ${n.payment_type || ''} ${n.transaction_id || ''}`.trim()
  });
}

// 1) Browser asks for a Snap token for one outstanding charge.
app.post('/api/pembayaran/midtrans/token', limiter('mt-token', 30, 10 * 60_000), async (req, res) => {
  const cfg = midtransConfig();
  if (!cfg.enabled) return apiError(res, 409, 'GATEWAY_DISABLED', 'Payment gateway belum dikonfigurasi.');
  const { reservasi_id, jenis_tagihan = 'sewa_awal', perpanjangan_id = null } = req.body || {};
  let prepared;
  try {
    prepared = await dbTx((db) => {
      const user = getAuthUser(req, db);
      if (!user) return { error: { status: 401, code: 'UNAUTHORIZED', message: 'Sesi login tidak valid atau telah kedaluwarsa.' } };
      if (user.wajib_ganti_password) return { error: { status: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Ganti password awal terlebih dahulu.' } };
      const r = db.reservasi.find((x) => x.id === Number(reservasi_id));
      if (!r) return { error: { status: 404, code: 'NOT_FOUND', message: 'Reservasi tidak ditemukan.' } };
      if (r.pelanggan_id !== user.id) return { error: { status: 403, code: 'FORBIDDEN', message: 'Tidak diizinkan membayar reservasi ini.' } };
      const charge = resolveCharge(db, r, jenis_tagihan, perpanjangan_id);
      if (charge.error) return { error: charge.error };
      const amount = Math.round(charge.jumlah);
      if (amount < 1) return { error: { status: 409, code: 'NOTHING_TO_PAY', message: 'Tidak ada nominal yang perlu dibayar.' } };
      const short = { sewa_awal: 'S', perpanjangan_sewa: 'P', denda_pengembalian: 'D' }[jenis_tagihan];
      const orderId = `${r.kode_booking}-${short}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const minutesLeft = charge.deadline ? (ms(charge.deadline) - Date.now()) / 60000 : 60;
      const payRow = {
        id: nextId(db, 'pembayaran'),
        reservasi_id: r.id,
        perpanjangan_id: charge.ext ? charge.ext.id : null,
        jenis_tagihan,
        metode_simulasi: 'midtrans',
        jumlah: amount,
        status_pembayaran: 'pending',
        kode_referensi: orderId,
        idempotency_key: null,
        waktu_bayar: null,
        catatan: 'Menunggu pembayaran Midtrans',
        created_at: new Date().toISOString()
      };
      db.pembayaran.push(payRow);
      saveDb(db);
      return { orderId, amount, minutesLeft, label: charge.label, customer: { nama: user.nama, email: user.email, no_hp: user.no_hp } };
    });
  } catch (err) {
    return sendDbError(res, err);
  }
  if (prepared.error) return apiError(res, prepared.error.status, prepared.error.code, prepared.error.message);

  try {
    const snap = await createSnapTransaction({
      orderId: prepared.orderId,
      amount: prepared.amount,
      expiryMinutes: prepared.minutesLeft,
      customer: prepared.customer,
      itemName: prepared.label
    });
    return res.json({ order_id: prepared.orderId, token: snap.token, redirect_url: snap.redirect_url });
  } catch (err) {
    await dbTx((db) => {
      const pay = db.pembayaran.find((p) => p.kode_referensi === prepared.orderId);
      if (pay && pay.status_pembayaran === 'pending') {
        pay.status_pembayaran = 'gagal';
        pay.catatan = String(err.message).slice(0, 300);
        saveDb(db);
      }
    }).catch(() => {});
    console.error('[midtrans] token error:', err.message);
    return apiError(res, 502, 'GATEWAY_ERROR', 'Gagal menghubungi Midtrans. Coba lagi sebentar lagi.');
  }
});

// 2) Midtrans server-to-server notification (set this URL in the Midtrans dashboard).
app.post('/api/pembayaran/midtrans/notifikasi', async (req, res) => {
  const n = req.body || {};
  if (!verifyNotificationSignature(n)) return apiError(res, 403, 'INVALID_SIGNATURE', 'Signature notifikasi tidak valid.');
  try {
    const out = await dbTx((db) => applyMidtransStatus(db, n));
    // 200 even for unknown orders so Midtrans stops retrying test pings.
    return res.json({ ok: true, found: out.found, state: out.state || null });
  } catch (err) {
    console.error('[midtrans] notification error:', err.message);
    return sendDbError(res, err);
  }
});

// 3) Browser asks us to re-check an order with Midtrans (after the Snap popup
//    closes, or when the webhook is delayed). Status comes from Midtrans, not the client.
app.post('/api/pembayaran/midtrans/cek', limiter('mt-cek', 60, 10 * 60_000), async (req, res) => {
  if (!midtransConfig().enabled) return apiError(res, 409, 'GATEWAY_DISABLED', 'Payment gateway belum dikonfigurasi.');
  const orderId = String((req.body || {}).order_id || '');
  let owner;
  try {
    owner = await dbTx((db) => {
      const user = getAuthUser(req, db);
      const pay = db.pembayaran.find((p) => p.kode_referensi === orderId && p.metode_simulasi === 'midtrans');
      const r = pay && db.reservasi.find((x) => x.id === pay.reservasi_id);
      if (!user || !r || (r.pelanggan_id !== user.id && user.role !== 'pengelola')) return null;
      return true;
    });
  } catch (err) {
    return sendDbError(res, err);
  }
  if (!owner) return apiError(res, 404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
  let status;
  try {
    status = await fetchTransactionStatus(orderId);
  } catch (err) {
    console.error('[midtrans] status error:', err.message);
    return apiError(res, 502, 'GATEWAY_ERROR', 'Gagal mengecek status ke Midtrans.');
  }
  if (!status.transaction_status) return res.json({ state: 'pending', message: 'Pembayaran belum diterima.' });
  try {
    const out = await dbTx((db) => {
      const result = applyMidtransStatus(db, { ...status, order_id: orderId });
      return { state: result.state, reservasi: result.r ? enrichReservation(db, result.r) : null };
    });
    return res.json(out);
  } catch (err) {
    return sendDbError(res, err);
  }
});

// ---------------- DUITKU ----------------
function publicBaseUrl(req) {
  if (process.env.APP_BASE_URL) return process.env.APP_BASE_URL.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

// Asks Duitku for the authoritative state of one order and settles it.
async function settleDuitkuOrder(orderId) {
  const st = await fetchDuitkuStatus(orderId);
  if (!st.statusCode) return { state: 'pending' };
  return dbTx((db) => {
    const result = applyGatewayResult(db, {
      metode: 'duitku',
      label: 'Duitku',
      orderId,
      state: classifyDuitku(st.statusCode),
      amount: st.amount,
      tag: `Duitku ${st.reference || ''}`.trim()
    });
    return { state: result.state, reservasi: result.r ? enrichReservation(db, result.r) : null };
  });
}

// 1) Browser asks for a Duitku invoice for one outstanding charge, then redirects to paymentUrl.
app.post('/api/pembayaran/duitku/invoice', limiter('dk-invoice', 30, 10 * 60_000), async (req, res) => {
  if (!duitkuConfig().enabled) return apiError(res, 409, 'GATEWAY_DISABLED', 'Payment gateway belum dikonfigurasi.');
  const { reservasi_id, jenis_tagihan = 'sewa_awal', perpanjangan_id = null } = req.body || {};
  let prepared;
  try {
    prepared = await dbTx((db) => {
      const user = getAuthUser(req, db);
      if (!user) return { error: { status: 401, code: 'UNAUTHORIZED', message: 'Sesi login tidak valid atau telah kedaluwarsa.' } };
      if (user.wajib_ganti_password) return { error: { status: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Ganti password awal terlebih dahulu.' } };
      const r = db.reservasi.find((x) => x.id === Number(reservasi_id));
      if (!r) return { error: { status: 404, code: 'NOT_FOUND', message: 'Reservasi tidak ditemukan.' } };
      if (r.pelanggan_id !== user.id) return { error: { status: 403, code: 'FORBIDDEN', message: 'Tidak diizinkan membayar reservasi ini.' } };
      const charge = resolveCharge(db, r, jenis_tagihan, perpanjangan_id);
      if (charge.error) return { error: charge.error };
      const amount = Math.round(charge.jumlah);
      if (amount < 1) return { error: { status: 409, code: 'NOTHING_TO_PAY', message: 'Tidak ada nominal yang perlu dibayar.' } };
      const short = { sewa_awal: 'S', perpanjangan_sewa: 'P', denda_pengembalian: 'D' }[jenis_tagihan];
      const orderId = `${r.kode_booking}-${short}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      const minutesLeft = charge.deadline ? (ms(charge.deadline) - Date.now()) / 60000 : 60;
      db.pembayaran.push({
        id: nextId(db, 'pembayaran'),
        reservasi_id: r.id,
        perpanjangan_id: charge.ext ? charge.ext.id : null,
        jenis_tagihan,
        metode_simulasi: 'duitku',
        jumlah: amount,
        status_pembayaran: 'pending',
        kode_referensi: orderId,
        idempotency_key: null,
        waktu_bayar: null,
        catatan: 'Menunggu pembayaran Duitku',
        created_at: new Date().toISOString()
      });
      saveDb(db);
      return { orderId, amount, minutesLeft, label: charge.label, customer: { nama: user.nama, email: user.email, no_hp: user.no_hp } };
    });
  } catch (err) {
    return sendDbError(res, err);
  }
  if (prepared.error) return apiError(res, prepared.error.status, prepared.error.code, prepared.error.message);

  const base = publicBaseUrl(req);
  try {
    const inv = await createDuitkuInvoice({
      orderId: prepared.orderId,
      amount: prepared.amount,
      expiryMinutes: prepared.minutesLeft,
      customer: prepared.customer,
      itemName: `${prepared.label} - DriveFive`,
      callbackUrl: `${base}/api/pembayaran/duitku/callback`,
      returnUrl: `${base}/?pembayaran=duitku`
    });
    return res.json({ order_id: prepared.orderId, reference: inv.reference, payment_url: inv.paymentUrl });
  } catch (err) {
    await dbTx((db) => {
      const pay = db.pembayaran.find((p) => p.kode_referensi === prepared.orderId);
      if (pay && pay.status_pembayaran === 'pending') {
        pay.status_pembayaran = 'gagal';
        pay.catatan = String(err.message).slice(0, 300);
        saveDb(db);
      }
    }).catch(() => {});
    console.error('[duitku] invoice error:', err.message);
    return apiError(res, 502, 'GATEWAY_ERROR', 'Gagal menghubungi Duitku. Coba lagi sebentar lagi.');
  }
});

// 2) Duitku server-to-server callback. The signature proves origin; the state is
//    then re-read from Duitku's status API before anything is marked paid.
app.post('/api/pembayaran/duitku/callback', async (req, res) => {
  const p = req.body || {};
  if (!verifyDuitkuCallback(p)) return apiError(res, 403, 'INVALID_SIGNATURE', 'Signature callback tidak valid.');
  try {
    const out = await settleDuitkuOrder(String(p.merchantOrderId));
    return res.json({ ok: true, state: out.state || null });
  } catch (err) {
    console.error('[duitku] callback error:', err.message);
    return apiError(res, 500, 'CALLBACK_ERROR', 'Gagal memproses callback.');
  }
});

// 3) Browser re-checks an order (after returning from the Duitku page).
app.post('/api/pembayaran/duitku/cek', limiter('dk-cek', 60, 10 * 60_000), async (req, res) => {
  if (!duitkuConfig().enabled) return apiError(res, 409, 'GATEWAY_DISABLED', 'Payment gateway belum dikonfigurasi.');
  const orderId = String((req.body || {}).order_id || '');
  let owner;
  try {
    owner = await dbTx((db) => {
      const user = getAuthUser(req, db);
      const pay = db.pembayaran.find((x) => x.kode_referensi === orderId && x.metode_simulasi === 'duitku');
      const r = pay && db.reservasi.find((x) => x.id === pay.reservasi_id);
      if (!user || !r || (r.pelanggan_id !== user.id && user.role !== 'pengelola')) return null;
      return true;
    });
  } catch (err) {
    return sendDbError(res, err);
  }
  if (!owner) return apiError(res, 404, 'NOT_FOUND', 'Transaksi tidak ditemukan.');
  try {
    return res.json(await settleDuitkuOrder(orderId));
  } catch (err) {
    console.error('[duitku] status error:', err.message);
    return apiError(res, 502, 'GATEWAY_ERROR', 'Gagal mengecek status ke Duitku.');
  }
});

// Submit Review
app.post('/api/reservasi/:id/ulasan', async (req, res) => {
  return withDbLock(res, (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r || r.pelanggan_id !== user.id) return apiError(res, 404, 'NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (r.status_reservasi !== 'selesai') return apiError(res, 422, 'NOT_COMPLETED', 'Ulasan hanya bisa diberikan setelah penyewaan selesai.');
    if (db.ulasan.some((u) => u.reservasi_id === r.id)) return apiError(res, 409, 'ALREADY_REVIEWED', 'Anda sudah memberi ulasan untuk pesanan ini.');
    const rating = Number(req.body?.rating);
    if (!rating || rating < 1 || rating > 5) return apiError(res, 400, 'INVALID_RATING', 'Rating harus 1 sampai 5.');

    const rev = {
      id: nextId(db, 'ulasan'),
      reservasi_id: r.id,
      pelanggan_id: user.id,
      kendaraan_id: r.kendaraan_id,
      rating,
      komentar: String(req.body?.komentar || '').trim() || null,
      is_visible: true,
      created_at: new Date().toISOString()
    };
    db.ulasan.push(rev);
    saveDb(db);
    res.status(201).json({ ulasan: rev });
  });
});

// ---------------- ADMIN / PENGELOLA ENDPOINTS ----------------
app.get('/api/admin/dashboard', (req, res) => withDbLock(res, (db) => {
  const admin = requireAdmin(req, res, db);
  if (!admin) return;
  cleanupExpiredInPlace(db);
  evaluateOnDemandAlerts(db, admin);

  const nowMs = Date.now();
  const vehicles = db.kendaraan.filter((v) => !v.deleted_at);
  const activeRentals = db.reservasi.filter((r) => r.status_reservasi === 'sedang_disewa');
  const overdueRentals = activeRentals.filter((r) => nowMs > ms(r.waktu_selesai));
  const kycPending = db.users.filter((u) => !u.deleted_at && (u.status_ktp === 'menunggu_verifikasi' || u.status_sim === 'menunggu_verifikasi'));
  const unpaidFines = db.pengembalian.filter((p) => p.status_pelunasan_tambahan === 'belum_lunas');
  const totalPiutangDenda = unpaidFines.reduce((sum, p) => sum + Number(p.total_tagihan_tambahan), 0);

  const serviceAlerts = vehicles.filter((v) => (v.batas_servis_berikutnya_km - v.odometer_terakhir) <= 500);
  const pajakDaysLimit = Number(db.pengaturan_sistem.peringatan_pajak_hari || 30);
  const stnkAlerts = vehicles.filter((v) => {
    if (!v.tanggal_jatuh_tempo_pajak) return false;
    const diffDays = (ms(v.tanggal_jatuh_tempo_pajak) - nowMs) / 86400_000;
    return diffDays <= pajakDaysLimit;
  });
  const maintenanceDue = db.jadwal_perawatan.filter(
    (m) => (m.status === 'terjadwal' && nowMs > ms(m.waktu_mulai)) || (m.status === 'berlangsung' && nowMs > ms(m.waktu_selesai))
  );

  const today = new Date().toISOString().slice(0, 10);
  const pickupsToday = db.reservasi.filter((r) => r.status_reservasi === 'dikonfirmasi' && r.waktu_mulai.slice(0, 10) === today);
  const returnsToday = activeRentals.filter((r) => r.waktu_selesai.slice(0, 10) === today);

  res.json({
    kpi: {
      total_armada: vehicles.length,
      tersedia: vehicles.filter((v) => v.status_armada === 'tersedia').length,
      dalam_perawatan: vehicles.filter((v) => v.status_armada === 'dalam_perawatan').length,
      sedang_disewa: activeRentals.length,
      overdue_count: overdueRentals.length,
      kyc_pending_count: kycPending.length,
      piutang_denda_belum_lunas: totalPiutangDenda
    },
    alerts: {
      overdue: overdueRentals.map((r) => enrichReservation(db, r)),
      servis: serviceAlerts,
      stnk: stnkAlerts,
      maintenance_due: maintenanceDue,
      pickups_today: pickupsToday.map((r) => enrichReservation(db, r)),
      returns_today: returnsToday.map((r) => enrichReservation(db, r))
    }
  });
}));

app.get('/api/admin/kalender', (req, res) => withDbLock(res, (db) => {
  const admin = requireAdmin(req, res, db);
  if (!admin) return;
  cleanupExpiredInPlace(db);
  const nowMs = Date.now();
  const bufMin = Number(db.pengaturan_sistem.buffer_time_menit);

  const vehicles = db.kendaraan.filter((v) => !v.deleted_at).map((v) => {
    const events = [];
    for (const r of db.reservasi) {
      if (r.kendaraan_id !== v.id || !isReservationBlockingStatus(db, r, nowMs)) continue;
      const cust = db.users.find((u) => u.id === r.pelanggan_id);
      const endIso = new Date(effectiveEndMs(db, r, nowMs)).toISOString();
      const bufEndIso = new Date(effectiveEndMs(db, r, nowMs) + bufMin * 60_000).toISOString();
      events.push({
        id: `res-${r.id}`,
        reservasi_id: r.id,
        kode_booking: r.kode_booking,
        label: `${r.kode_booking} (${cust?.nama?.split(' ')[0] || 'User'})`,
        status: r.status_reservasi === 'sedang_disewa' && nowMs > ms(r.waktu_selesai) ? 'overdue' : r.status_reservasi,
        mulai: r.waktu_mulai,
        selesai: endIso,
        buffer_selesai: bufEndIso
      });
    }
    for (const m of db.jadwal_perawatan) {
      if (m.kendaraan_id !== v.id || !['terjadwal', 'berlangsung'].includes(m.status)) continue;
      events.push({
        id: `mnt-${m.id}`,
        label: m.jenis_perawatan,
        status: 'perawatan',
        mulai: m.waktu_mulai,
        selesai: m.waktu_selesai
      });
    }
    return { ...v, events };
  });
  res.json({ vehicles, buffer_menit: bufMin });
}));

// CRUD Kategori
app.get('/api/admin/kategori', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  res.json({ items: db.kategori_kendaraan.filter((c) => !c.deleted_at) });
}));

app.post('/api/admin/kategori', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { nama_kategori, deskripsi = '', ikon = 'car' } = req.body || {};
    if (!nama_kategori) return apiError(res, 400, 'VALIDATION_ERROR', 'Nama kategori wajib diisi.');
    if (db.kategori_kendaraan.some((c) => !c.deleted_at && c.nama_kategori.toLowerCase() === nama_kategori.trim().toLowerCase())) {
      return apiError(res, 409, 'DUPLICATE', 'Nama kategori sudah ada.');
    }
    const cat = { id: nextId(db, 'kategori'), nama_kategori: nama_kategori.trim(), deskripsi, ikon, deleted_at: null, created_at: new Date().toISOString() };
    db.kategori_kendaraan.push(cat);
    logAudit(db, admin.id, 'CREATE_KATEGORI', 'kategori_kendaraan', cat.id, { nama_kategori: cat.nama_kategori });
    saveDb(db);
    res.status(201).json({ item: cat });
  });
});

app.delete('/api/admin/kategori/:id', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const id = Number(req.params.id);
    const cat = db.kategori_kendaraan.find((c) => c.id === id && !c.deleted_at);
    if (!cat) return apiError(res, 404, 'NOT_FOUND', 'Kategori tidak ditemukan.');
    if (db.kendaraan.some((v) => v.kategori_id === id && !v.deleted_at)) {
      return apiError(res, 409, 'CATEGORY_IN_USE', 'Kategori tidak boleh dihapus karena masih memiliki kendaraan aktif.');
    }
    cat.deleted_at = new Date().toISOString();
    logAudit(db, admin.id, 'DELETE_KATEGORI', 'kategori_kendaraan', id, {});
    saveDb(db);
    res.json({ ok: true });
  });
});

// CRUD Kendaraan & Status
app.post('/api/admin/kendaraan', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { kategori_id, plat_nomor, merk, model, warna = 'Silver', tahun = 2025, transmisi = 'matic', bahan_bakar = 'Bensin', kapasitas_penumpang = 5, tarif_harian, odometer_terakhir = 0, tanggal_jatuh_tempo_pajak = null, foto_utama_url = '/images/cat-mpv.jpg' } = req.body || {};
    if (!kategori_id || !plat_nomor || !merk || !model || tarif_harian === undefined) {
      return apiError(res, 400, 'VALIDATION_ERROR', 'Lengkapi kategori, plat nomor, merk, model, dan tarif harian.');
    }
    if (db.kendaraan.some((v) => !v.deleted_at && v.plat_nomor.toUpperCase() === plat_nomor.trim().toUpperCase())) {
      return apiError(res, 409, 'DUPLICATE_PLATE', 'Plat nomor sudah terdaftar.');
    }
    const item = {
      id: nextId(db, 'kendaraan'),
      kategori_id: Number(kategori_id),
      plat_nomor: plat_nomor.trim().toUpperCase(),
      merk: merk.trim(),
      model: model.trim(),
      warna,
      tahun: Number(tahun),
      transmisi,
      bahan_bakar,
      kapasitas_penumpang: Number(kapasitas_penumpang),
      tarif_harian: Number(tarif_harian),
      odometer_terakhir: Number(odometer_terakhir),
      batas_servis_berikutnya_km: Number(odometer_terakhir) + Number(db.pengaturan_sistem.interval_servis_km),
      tanggal_jatuh_tempo_pajak,
      status_armada: 'tersedia',
      foto_utama_url,
      deleted_at: null,
      created_at: new Date().toISOString()
    };
    db.kendaraan.push(item);
    logAudit(db, admin.id, 'CREATE_KENDARAAN', 'kendaraan', item.id, { plat_nomor: item.plat_nomor });
    saveDb(db);
    res.status(201).json({ item });
  });
});

app.put('/api/admin/kendaraan/:id', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const v = db.kendaraan.find((x) => x.id === Number(req.params.id) && !x.deleted_at);
    if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
    const fields = ['kategori_id', 'merk', 'model', 'warna', 'tahun', 'transmisi', 'bahan_bakar', 'kapasitas_penumpang', 'tarif_harian', 'tanggal_jatuh_tempo_pajak', 'foto_utama_url'];
    for (const f of fields) {
      if (req.body[f] !== undefined) v[f] = ['kategori_id', 'tahun', 'kapasitas_penumpang', 'tarif_harian'].includes(f) ? Number(req.body[f]) : req.body[f];
    }
    logAudit(db, admin.id, 'UPDATE_KENDARAAN', 'kendaraan', v.id, { tarif_harian: v.tarif_harian });
    saveDb(db);
    res.json({ item: v });
  });
});

app.patch('/api/admin/kendaraan/:id/status', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const v = db.kendaraan.find((x) => x.id === Number(req.params.id) && !x.deleted_at);
    if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
    const { status_armada, force_confirm = false } = req.body || {};
    if (!['tersedia', 'dalam_perawatan', 'nonaktif'].includes(status_armada)) {
      return apiError(res, 400, 'INVALID_STATUS', 'Status armada tidak valid.');
    }
    if (status_armada === 'nonaktif') {
      const activeExist = db.reservasi.some((r) => r.kendaraan_id === v.id && ['menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi', 'sedang_disewa'].includes(r.status_reservasi));
      if (activeExist) return apiError(res, 409, 'VEHICLE_HAS_ACTIVE_BOOKING', 'Tidak dapat menonaktifkan unit yang memiliki reservasi aktif.');
    }
    if (status_armada === 'dalam_perawatan' && !force_confirm) {
      const conflicts = db.reservasi.filter((r) => r.kendaraan_id === v.id && ['menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi'].includes(r.status_reservasi));
      if (conflicts.length > 0) {
        return apiError(res, 409, 'MAINTENANCE_CONFLICT', 'Unit memiliki reservasi mendatang. Alihkan unit (Reassign) atau batalkan dulu sebelum mengubah status perawatan.', {
          conflicts: conflicts.map((c) => ({ id: c.id, kode_booking: c.kode_booking, waktu_mulai: c.waktu_mulai }))
        });
      }
    }
    v.status_armada = status_armada;
    logAudit(db, admin.id, 'CHANGE_STATUS_ARMADA', 'kendaraan', v.id, { status_armada });
    saveDb(db);
    res.json({ item: v });
  });
});

app.delete('/api/admin/kendaraan/:id', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const v = db.kendaraan.find((x) => x.id === Number(req.params.id) && !x.deleted_at);
    if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
    const activeBooking = db.reservasi.some((r) => r.kendaraan_id === v.id && ['menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi', 'sedang_disewa'].includes(r.status_reservasi));
    const activeMaint = db.jadwal_perawatan.some((m) => m.kendaraan_id === v.id && ['terjadwal', 'berlangsung'].includes(m.status));
    if (activeBooking || activeMaint) {
      return apiError(res, 409, 'VEHICLE_ACTIVE_RELATIONS', 'Unit memiliki reservasi atau perawatan aktif sehingga tidak bisa dihapus.');
    }
    v.deleted_at = new Date().toISOString();
    logAudit(db, admin.id, 'DELETE_KENDARAAN', 'kendaraan', v.id, {});
    saveDb(db);
    res.json({ ok: true });
  });
});

// Maintenance CRUD
app.get('/api/admin/perawatan', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  const items = db.jadwal_perawatan.map((m) => {
    const v = db.kendaraan.find((x) => x.id === m.kendaraan_id);
    return { ...m, kendaraan_label: v ? `${v.merk} ${v.model} (${v.plat_nomor})` : '' };
  });
  res.json({ items });
}));

app.post('/api/admin/perawatan', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { kendaraan_id, waktu_mulai, waktu_selesai, jenis_perawatan, reset_siklus_servis = false, biaya_servis = 0, catatan = '', status = 'terjadwal' } = req.body || {};
    const v = db.kendaraan.find((x) => x.id === Number(kendaraan_id) && !x.deleted_at);
    if (!v) return apiError(res, 404, 'NOT_FOUND', 'Kendaraan tidak ditemukan.');
    const startMs = ms(waktu_mulai);
    const endMs = ms(waktu_selesai);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs <= startMs) {
      return apiError(res, 400, 'INVALID_DATE', 'Waktu selesai perawatan harus setelah waktu mulai.');
    }

    cleanupExpiredInPlace(db, { kendaraanId: v.id });
    // Strict block on sedang_disewa, pending extend, or other maintenance
    const nowMs = Date.now();
    for (const r of db.reservasi) {
      if (r.kendaraan_id !== v.id) continue;
      if (r.status_reservasi === 'sedang_disewa' || db.perpanjangan_sewa.some((e) => e.reservasi_id === r.id && e.status_perpanjangan === 'menunggu_pembayaran' && ms(e.batas_bayar) > nowMs)) {
        const rEnd = effectiveEndMs(db, r, nowMs) + getBufferMs(db);
        if (ms(r.waktu_mulai) < endMs && rEnd > startMs) {
          return apiError(res, 409, 'RENTAL_IN_PROGRESS', `Unit sedang disewa/diperpanjang (${r.kode_booking}) pada rentang waktu ini.`);
        }
      }
      if (['dikonfirmasi', 'menunggu_verifikasi_kyc', 'menunggu_pembayaran'].includes(r.status_reservasi)) {
        const rEnd = ms(r.waktu_selesai) + getBufferMs(db);
        if (ms(r.waktu_mulai) < endMs && rEnd > startMs) {
          return apiError(res, 409, 'BOOKING_CONFLICT', `Jadwal perawatan bertabrakan dengan reservasi ${r.kode_booking}. Lakukan Reassign Unit terlebih dahulu.`);
        }
      }
    }
    const overlapMaint = db.jadwal_perawatan.some((m) => m.kendaraan_id === v.id && ['terjadwal', 'berlangsung'].includes(m.status) && ms(m.waktu_mulai) < endMs && ms(m.waktu_selesai) > startMs);
    if (overlapMaint) return apiError(res, 409, 'MAINT_OVERLAP', 'Sudah ada jadwal perawatan lain di jam tersebut.');

    const item = {
      id: nextId(db, 'jadwal_perawatan'),
      kendaraan_id: v.id,
      waktu_mulai: new Date(startMs).toISOString(),
      waktu_selesai: new Date(endMs).toISOString(),
      jenis_perawatan,
      reset_siklus_servis: Boolean(reset_siklus_servis),
      odometer_saat_servis: v.odometer_terakhir,
      biaya_servis: Number(biaya_servis),
      catatan,
      status,
      dibuat_oleh: admin.id,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.jadwal_perawatan.push(item);
    if (status === 'berlangsung') v.status_armada = 'dalam_perawatan';
    logAudit(db, admin.id, 'CREATE_PERAWATAN', 'jadwal_perawatan', item.id, { jenis_perawatan });
    saveDb(db);
    res.status(201).json({ item });
  });
});

app.patch('/api/admin/perawatan/:id/status', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const m = db.jadwal_perawatan.find((x) => x.id === Number(req.params.id));
    if (!m) return apiError(res, 404, 'NOT_FOUND', 'Jadwal perawatan tidak ditemukan.');
    const v = db.kendaraan.find((x) => x.id === m.kendaraan_id);
    const { status, odometer_saat_servis, biaya_servis, reset_siklus_servis } = req.body || {};

    if (status === 'selesai') {
      if (odometer_saat_servis !== undefined) {
        if (Number(odometer_saat_servis) < v.odometer_terakhir) {
          return apiError(res, 422, 'INVALID_ODOMETER', `Odometer servis (${odometer_saat_servis}) tidak boleh lebih kecil dari odometer unit saat ini (${v.odometer_terakhir}).`);
        }
        m.odometer_saat_servis = Number(odometer_saat_servis);
        v.odometer_terakhir = Math.max(v.odometer_terakhir, Number(odometer_saat_servis));
      }
      if (biaya_servis !== undefined) m.biaya_servis = Number(biaya_servis);
      if (reset_siklus_servis !== undefined) m.reset_siklus_servis = Boolean(reset_siklus_servis);
      if (m.reset_siklus_servis) {
        v.batas_servis_berikutnya_km = v.odometer_terakhir + Number(db.pengaturan_sistem.interval_servis_km);
      }
    }

    m.status = status;
    m.updated_at = new Date().toISOString();
    const stillOngoing = db.jadwal_perawatan.some((x) => x.kendaraan_id === v.id && x.status === 'berlangsung');
    if (status === 'berlangsung') v.status_armada = 'dalam_perawatan';
    else if (['selesai', 'dibatalkan'].includes(status) && !stillOngoing && v.status_armada === 'dalam_perawatan') {
      v.status_armada = 'tersedia';
    }
    logAudit(db, admin.id, 'UPDATE_PERAWATAN_STATUS', 'jadwal_perawatan', m.id, { status });
    saveDb(db);
    res.json({ item: m, kendaraan: v });
  });
});

// KYC & Blacklist Admin
app.get('/api/admin/pelanggan', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  const users = db.users.filter((u) => u.role === 'pelanggan' && !u.deleted_at).map(sanitizeUser);
  res.json({ items: users });
}));

app.patch('/api/admin/kyc/:userId', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const u = db.users.find((x) => x.id === Number(req.params.userId) && !x.deleted_at);
    if (!u) return apiError(res, 404, 'NOT_FOUND', 'Pengguna tidak ditemukan.');
    const { dokumen = 'ktp', aksi, catatan = '' } = req.body || {};
    if (!['approve', 'reject'].includes(aksi)) return apiError(res, 400, 'INVALID_ACTION', 'Aksi harus approve atau reject.');
    if (aksi === 'reject' && !catatan.trim()) return apiError(res, 400, 'REASON_REQUIRED', 'Alasan penolakan wajib diisi.');

    if (dokumen === 'ktp') {
      if (aksi === 'approve' && u.no_ktp && db.users.some((x) => x.id !== u.id && !x.deleted_at && x.status_ktp === 'terverifikasi' && x.no_ktp === u.no_ktp)) {
        return apiError(res, 409, 'DUPLICATE_KTP', 'Nomor KTP ini sudah terverifikasi pada akun aktif lain.');
      }
      u.status_ktp = aksi === 'approve' ? 'terverifikasi' : 'ditolak';
    } else {
      u.status_sim = aksi === 'approve' ? 'terverifikasi' : 'ditolak';
    }
    u.catatan_kyc = catatan || (aksi === 'approve' ? 'Dokumen disetujui' : 'Ditolak');
    u.diverifikasi_oleh = admin.id;
    u.diverifikasi_pada = new Date().toISOString();

    // Update pending verification bookings automatically
    for (const r of db.reservasi) {
      if (r.pelanggan_id !== u.id || r.status_reservasi !== 'menunggu_verifikasi_kyc') continue;
      const needsSim = !r.dengan_supir;
      if (u.status_ktp === 'terverifikasi' && (!needsSim || u.status_sim === 'terverifikasi')) {
        r.status_reservasi = 'dikonfirmasi';
        r.updated_at = new Date().toISOString();
      } else if (u.status_ktp === 'ditolak' || (needsSim && u.status_sim === 'ditolak')) {
        r.status_reservasi = 'dibatalkan';
        r.jenis_pembatalan = 'kyc_ditolak';
        r.alasan_batal = `Dokumen ${dokumen.toUpperCase()} ditolak: ${u.catatan_kyc}`;
        r.dibatalkan_oleh = admin.id;
        r.updated_at = new Date().toISOString();
        if (r.kupon_id) {
          const k = db.kupon_promo.find((x) => x.id === r.kupon_id);
          if (k && k.kuota_terpakai > 0) k.kuota_terpakai -= 1;
        }
        const paidSewa = db.pembayaran.find((p) => p.reservasi_id === r.id && p.jenis_tagihan === 'sewa_awal' && p.status_pembayaran === 'lunas');
        if (paidSewa && !db.pembayaran.some((p) => p.reservasi_id === r.id && p.jenis_tagihan === 'refund_pembatalan' && p.status_pembayaran === 'lunas')) {
          db.pembayaran.push({
            id: nextId(db, 'pembayaran'),
            reservasi_id: r.id,
            perpanjangan_id: null,
            jenis_tagihan: 'refund_pembatalan',
            metode_simulasi: 'simulasi_refund',
            jumlah: paidSewa.jumlah,
            status_pembayaran: 'lunas',
            kode_referensi: `REF-${r.kode_booking}-KYC-RFD`,
            idempotency_key: `refund-kyc-${r.id}`,
            waktu_bayar: new Date().toISOString(),
            catatan: r.alasan_batal,
            created_at: new Date().toISOString()
          });
        }
      }
    }

    addNotification(db, {
      userId: u.id,
      judul: `Verifikasi ${dokumen.toUpperCase()} ${aksi === 'approve' ? 'Disetujui' : 'Ditolak'}`,
      pesan: u.catatan_kyc,
      tipe: 'kyc_result',
      referensiId: u.id,
      actionUrl: '/profil'
    });
    logAudit(db, admin.id, `KYC_${aksi.toUpperCase()}_${dokumen.toUpperCase()}`, 'users', u.id, { catatan });
    saveDb(db);
    res.json({ user: sanitizeUser(u) });
  });
});

app.patch('/api/admin/pelanggan/:userId/blacklist', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const u = db.users.find((x) => x.id === Number(req.params.userId) && x.role === 'pelanggan' && !x.deleted_at);
    if (!u) return apiError(res, 404, 'NOT_FOUND', 'Pelanggan tidak ditemukan.');
    const { is_blacklisted, alasan = '' } = req.body || {};
    if (is_blacklisted && !alasan.trim()) return apiError(res, 400, 'REASON_REQUIRED', 'Alasan blacklist wajib diisi.');
    u.is_blacklisted = Boolean(is_blacklisted);
    u.alasan_blacklist = is_blacklisted ? alasan.trim() : null;
    logAudit(db, admin.id, is_blacklisted ? 'BLACKLIST_USER' : 'UNBLACKLIST_USER', 'users', u.id, { alasan });
    saveDb(db);
    res.json({ user: sanitizeUser(u) });
  });
});

// Admin Reservations, Walk-In, Reassign, No-Show, Checkout, Return
app.get('/api/admin/reservasi', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  const changed = cleanupExpiredInPlace(db);
  if (changed) saveDb(db);
  const { search = '', status = '' } = req.query;
  let items = db.reservasi.map((r) => enrichReservation(db, r));
  if (status) items = items.filter((r) => (status === 'overdue' ? r.is_overdue : r.status_reservasi === status));
  if (search) {
    const q = String(search).toLowerCase();
    items = items.filter((r) => `${r.kode_booking} ${r.pelanggan?.nama || ''} ${r.kendaraan?.merk || ''} ${r.kendaraan?.model || ''} ${r.kendaraan?.plat_nomor || ''}`.toLowerCase().includes(q));
  }
  items.sort((a, b) => ms(b.created_at) - ms(a.created_at));
  res.json({ items });
}));

app.post('/api/admin/reservasi', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { pelanggan_id, nama_baru, email_baru, no_hp_baru, no_ktp_baru, no_sim_baru, kendaraan_id, waktu_mulai, waktu_selesai, dengan_supir = false, direct_confirm = true } = req.body || {};

    let customer = pelanggan_id ? db.users.find((u) => u.id === Number(pelanggan_id) && !u.deleted_at) : null;
    if (!customer) {
      if (!nama_baru || !email_baru || !no_hp_baru) {
        return apiError(res, 400, 'VALIDATION_ERROR', 'Pilih pelanggan atau isi nama, email, dan no. HP untuk pelanggan walk-in baru.');
      }
      const cleanEmail = String(email_baru).trim().toLowerCase();
      customer = db.users.find((u) => u.email.toLowerCase() === cleanEmail && !u.deleted_at);
      if (!customer) {
        customer = {
          id: nextId(db, 'users'),
          nama: nama_baru.trim(),
          email: cleanEmail,
          password_hash: null, // Unclaimed walk-in account
          no_hp: normalizePhone(no_hp_baru),
          role: 'pelanggan',
          is_active: true,
          token_version: 1,
          is_blacklisted: false,
          alasan_blacklist: null,
          no_ktp: no_ktp_baru || null,
          no_sim: no_sim_baru || null,
          foto_ktp_path: null,
          foto_sim_path: null,
          status_ktp: direct_confirm ? 'terverifikasi' : 'belum_lengkap',
          status_sim: direct_confirm && no_sim_baru ? 'terverifikasi' : 'belum_lengkap',
          catatan_kyc: direct_confirm ? `Diverifikasi fisik di loket oleh ${admin.nama}` : null,
          deleted_at: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString()
        };
        db.users.push(customer);
      }
    }

    if (customer.is_blacklisted) return apiError(res, 403, 'USER_BLACKLISTED', 'Pelanggan berstatus blacklist.');

    const v = db.kendaraan.find((x) => x.id === Number(kendaraan_id) && !x.deleted_at);
    if (!v || v.status_armada !== 'tersedia') return apiError(res, 409, 'VEHICLE_UNAVAILABLE', 'Unit tidak tersedia.');
    const startMs = ms(waktu_mulai);
    const endMs = ms(waktu_selesai);
    if (endMs - startMs < Number(db.pengaturan_sistem.min_durasi_jam) * 3600_000) {
      return apiError(res, 422, 'MIN_DURATION', 'Durasi sewa minimal 24 jam.');
    }

    cleanupExpiredInPlace(db, { kendaraanId: v.id });
    if (hasVehicleOverlap(db, v.id, startMs, endMs).conflict) {
      return apiError(res, 409, 'SCHEDULE_CONFLICT', 'Jadwal bertabrakan dengan reservasi/perawatan lain.');
    }

    let driver = null;
    if (dengan_supir) {
      driver = db.supir.find((s) => !s.deleted_at && s.status_supir === 'tersedia' && !hasDriverOverlap(db, s.id, startMs, endMs));
      if (!driver) return apiError(res, 409, 'DRIVER_UNAVAILABLE', 'Tidak ada supir tersedia pada waktu tersebut.');
    }

    const pricing = computePriceBreakdown(db, {
      kendaraan: v,
      startIso: waktu_mulai,
      endIso: waktu_selesai,
      denganSupir: Boolean(dengan_supir),
      supirTarif: driver ? driver.tarif_harian : 0
    });
    const newId = nextId(db, 'reservasi');
    const kodeBooking = `D5-2026-${String(newId).padStart(4, '0')}`;
    const nowIso = new Date().toISOString();

    const r = {
      id: newId,
      kode_booking: kodeBooking,
      pelanggan_id: customer.id,
      kendaraan_id: v.id,
      kendaraan_awal_id: null,
      alasan_reassign: null,
      supir_id: driver ? driver.id : null,
      dengan_supir: Boolean(dengan_supir),
      kupon_id: null,
      dibuat_oleh_admin_id: admin.id,
      waktu_mulai: new Date(startMs).toISOString(),
      waktu_selesai_awal: new Date(endMs).toISOString(),
      waktu_selesai: new Date(endMs).toISOString(),
      durasi_hari: pricing.durasiHari,
      tarif_harian_snapshot: pricing.tarifHarian,
      tarif_supir_snapshot: pricing.tarifSupirSnapshot,
      penyesuaian_tarif_snapshot: pricing.penyesuaianTarifSnapshot,
      diskon_kupon_snapshot: 0,
      grace_period_menit_snapshot: Number(db.pengaturan_sistem.grace_period_menit),
      persen_denda_per_jam_snapshot: Number(db.pengaturan_sistem.persen_denda_per_jam),
      persen_cap_denda_snapshot: Number(db.pengaturan_sistem.persen_cap_denda_harian),
      total_biaya_sewa: pricing.totalBiayaSewa,
      deposit_jaminan_snapshot: Number(db.pengaturan_sistem.deposit_jaminan || 0),
      status_deposit: 'belum_diterima',
      deposit_dipotong: 0,
      status_reservasi: direct_confirm ? 'dikonfirmasi' : 'menunggu_pembayaran',
      jenis_pembatalan: null,
      alasan_batal: null,
      dibatalkan_oleh: null,
      batas_bayar: new Date(Date.now() + Number(db.pengaturan_sistem.batas_bayar_menit) * 60_000).toISOString(),
      catatan_pelanggan: 'Reservasi Walk-In / Loket',
      created_at: nowIso,
      updated_at: nowIso
    };
    db.reservasi.push(r);

    if (direct_confirm) {
      db.pembayaran.push({
        id: nextId(db, 'pembayaran'),
        reservasi_id: r.id,
        perpanjangan_id: null,
        jenis_tagihan: 'sewa_awal',
        metode_simulasi: 'tunai_simulasi',
        jumlah: r.total_biaya_sewa,
        status_pembayaran: 'lunas',
        kode_referensi: `REF-${r.kode_booking}-WALKIN`,
        idempotency_key: `walkin-${r.id}`,
        waktu_bayar: nowIso,
        catatan: 'Pembayaran tunai loket (Walk-In Direct Confirm)',
        created_at: nowIso
      });
    }
    logAudit(db, admin.id, 'CREATE_WALKIN_RESERVASI', 'reservasi', r.id, { kode_booking: kodeBooking, direct_confirm });
    saveDb(db);
    res.status(201).json({ reservasi: enrichReservation(db, r) });
  });
});

app.patch('/api/admin/reservasi/:id/reassign', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r) return apiError(res, 404, 'NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (!['menunggu_verifikasi_kyc', 'dikonfirmasi'].includes(r.status_reservasi)) {
      return apiError(res, 422, 'INVALID_STATE', 'Reassign unit hanya diizinkan sebelum unit di-checkout.');
    }
    const { kendaraan_baru_id, alasan = '', refund_downgrade = true } = req.body || {};
    const newV = db.kendaraan.find((x) => x.id === Number(kendaraan_baru_id) && !x.deleted_at);
    if (!newV || newV.status_armada !== 'tersedia') return apiError(res, 409, 'VEHICLE_UNAVAILABLE', 'Unit pengganti tidak tersedia.');
    if (!alasan.trim()) return apiError(res, 400, 'REASON_REQUIRED', 'Alasan pengalihan unit wajib diisi.');

    cleanupExpiredInPlace(db, { kendaraanId: newV.id });
    if (hasVehicleOverlap(db, newV.id, ms(r.waktu_mulai), ms(r.waktu_selesai), r.id).conflict) {
      return apiError(res, 409, 'SCHEDULE_CONFLICT', 'Unit pengganti sudah terpakai pada jadwal tersebut.');
    }

    const oldV = db.kendaraan.find((x) => x.id === r.kendaraan_id);
    if (!r.kendaraan_awal_id) r.kendaraan_awal_id = r.kendaraan_id;
    r.kendaraan_id = newV.id;
    r.alasan_reassign = alasan.trim();

    // Downgrade fairness: update snapshot rate to lower rate & optionally issue refund_penyesuaian
    const oldRate = Number(r.tarif_harian_snapshot);
    const newRate = Number(newV.tarif_harian);
    if (newRate < oldRate) {
      r.tarif_harian_snapshot = newRate;
      const diffTotal = (oldRate - newRate) * r.durasi_hari;
      const paidSewa = db.pembayaran.find((p) => p.reservasi_id === r.id && p.jenis_tagihan === 'sewa_awal' && p.status_pembayaran === 'lunas');
      if (refund_downgrade && paidSewa && diffTotal > 0) {
        db.pembayaran.push({
          id: nextId(db, 'pembayaran'),
          reservasi_id: r.id,
          perpanjangan_id: null,
          jenis_tagihan: 'refund_penyesuaian',
          metode_simulasi: 'simulasi_refund',
          jumlah: diffTotal,
          status_pembayaran: 'lunas',
          kode_referensi: `REF-${r.kode_booking}-DWN-${Date.now()}`,
          idempotency_key: `downgrade-${r.id}-${newV.id}-${Date.now()}`,
          waktu_bayar: new Date().toISOString(),
          catatan: `Refund selisih downgrade ke ${newV.merk} ${newV.model}`,
          created_at: new Date().toISOString()
        });
      }
    }

    r.updated_at = new Date().toISOString();
    logAudit(db, admin.id, 'REASSIGN_UNIT', 'reservasi', r.id, { dari: oldV?.plat_nomor, ke: newV.plat_nomor, alasan });
    saveDb(db);
    res.json({ reservasi: enrichReservation(db, r) });
  });
});

app.post('/api/admin/reservasi/:id/no-show', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r || r.status_reservasi !== 'dikonfirmasi') return apiError(res, 422, 'INVALID_STATE', 'Hanya reservasi dikonfirmasi yang bisa ditandai No-Show.');
    r.status_reservasi = 'dibatalkan';
    r.jenis_pembatalan = 'no_show';
    r.alasan_batal = req.body?.alasan || 'Penyewa tidak hadir mengambil kendaraan (No-Show).';
    r.dibatalkan_oleh = admin.id;
    r.updated_at = new Date().toISOString();
    logAudit(db, admin.id, 'MARK_NO_SHOW', 'reservasi', r.id, {});
    saveDb(db);
    res.json({ reservasi: enrichReservation(db, r) });
  });
});

app.post('/api/admin/reservasi/:id/checkout', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r) return apiError(res, 404, 'NOT_FOUND', 'Reservasi tidak ditemukan.');
    if (r.status_reservasi !== 'dikonfirmasi') return apiError(res, 422, 'INVALID_STATE', 'Reservasi harus berstatus dikonfirmasi.');
    if (Date.now() >= ms(r.waktu_selesai)) {
      return apiError(res, 422, 'PAST_END_TIME', 'Jadwal sewa telah berakhir; tidak dapat Check-out (gunakan Tandai No-Show).');
    }
    // Identity documents must be verified before the keys are handed over (S&K poin 1):
    // KTP for every rental, SIM A as well when the customer drives (Lepas Kunci).
    const penyewa = db.users.find((u) => u.id === r.pelanggan_id);
    if (!penyewa || penyewa.status_ktp !== 'terverifikasi') {
      return apiError(res, 422, 'KYC_REQUIRED', 'KTP penyewa belum terverifikasi. Verifikasi dokumen di tab KYC & Pelanggan sebelum serah terima unit.');
    }
    if (!r.dengan_supir && penyewa.status_sim !== 'terverifikasi') {
      return apiError(res, 422, 'KYC_REQUIRED', 'SIM penyewa belum terverifikasi. Sewa Lepas Kunci wajib SIM A terverifikasi sebelum serah terima unit.');
    }
    const v = db.kendaraan.find((x) => x.id === r.kendaraan_id);
    if (!v || v.status_armada !== 'tersedia') {
      return apiError(res, 409, 'VEHICLE_NOT_READY', 'Unit masih berstatus dalam perawatan atau nonaktif. Selesaikan perawatan atau Reassign unit dahulu.');
    }

    const { odometer_awal = v.odometer_terakhir, level_bbm_awal = 'penuh', kondisi_awal = 'Kondisi baik dan lengkap', deposit_diterima } = req.body || {};
    // The security deposit is collected at hand-over; it is held, not counted as revenue.
    if (Number(r.deposit_jaminan_snapshot || 0) > 0 && deposit_diterima !== true) {
      return apiError(res, 422, 'DEPOSIT_REQUIRED', `Terima deposit jaminan ${Number(r.deposit_jaminan_snapshot).toLocaleString('id-ID')} dari pelanggan lalu centang konfirmasinya sebelum serah terima unit.`);
    }
    if (Number(odometer_awal) < v.odometer_terakhir) {
      return apiError(res, 422, 'INVALID_ODOMETER', `Odometer awal (${odometer_awal}) tidak boleh lebih kecil dari odometer terakhir unit (${v.odometer_terakhir}).`);
    }

    v.odometer_terakhir = Number(odometer_awal);
    r.status_reservasi = 'sedang_disewa';
    r.updated_at = new Date().toISOString();
    if (Number(r.deposit_jaminan_snapshot || 0) > 0) {
      r.status_deposit = 'diterima';
      r.deposit_diterima_at = r.updated_at;
    }
    const co = {
      id: nextId(db, 'checkout_kendaraan'),
      reservasi_id: r.id,
      waktu_ambil_aktual: new Date().toISOString(),
      odometer_awal: Number(odometer_awal),
      level_bbm_awal,
      kondisi_awal,
      petugas_id: admin.id,
      created_at: new Date().toISOString()
    };
    db.checkout_kendaraan.push(co);
    logAudit(db, admin.id, 'CHECKOUT_UNIT', 'reservasi', r.id, { odometer_awal });
    saveDb(db);
    res.json({ reservasi: enrichReservation(db, r) });
  });
});

app.post('/api/admin/reservasi/:id/pengembalian', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const r = db.reservasi.find((x) => x.id === Number(req.params.id));
    if (!r || r.status_reservasi !== 'sedang_disewa') return apiError(res, 422, 'INVALID_STATE', 'Hanya reservasi sedang disewa yang dapat diproses pengembaliannya.');
    const co = db.checkout_kendaraan.find((c) => c.reservasi_id === r.id);
    const v = db.kendaraan.find((x) => x.id === r.kendaraan_id);

    const {
      waktu_kembali_aktual = new Date().toISOString(),
      odometer_akhir,
      level_bbm_akhir = 'penuh',
      kondisi_akhir = 'baik',
      catatan_kerusakan = '',
      biaya_kerusakan = 0,
      metode_pelunasan = 'tunai', // 'tunai' | 'portal'
      alihkan_ke_perawatan = false
    } = req.body || {};

    // The form sends minute precision while the hand-over time has seconds, so a return
    // entered in the same minute as the pick-up is accepted and clamped to the pick-up time.
    const ambilMs = ms(co ? co.waktu_ambil_aktual : r.waktu_mulai);
    if (Number.isNaN(ms(waktu_kembali_aktual)) || ms(waktu_kembali_aktual) < ambilMs - 60_000) {
      return apiError(res, 422, 'INVALID_RETURN_DATE', 'Waktu pengembalian aktual tidak boleh lebih awal dari waktu pengambilan.');
    }
    const waktuKembaliIso = new Date(Math.max(ms(waktu_kembali_aktual), ambilMs)).toISOString();
    const minOdo = co ? co.odometer_awal : v.odometer_terakhir;
    if (Number(odometer_akhir) < minOdo) {
      return apiError(res, 422, 'INVALID_ODOMETER', `Odometer akhir (${odometer_akhir}) tidak boleh lebih kecil dari odometer awal (${minOdo}).`);
    }
    if (!['baik', 'perlu_perawatan', 'rusak'].includes(kondisi_akhir)) {
      return apiError(res, 422, 'INVALID_CONDITION', 'Kondisi akhir harus baik, perlu_perawatan, atau rusak.');
    }
    if ((Number(biaya_kerusakan) > 0 || kondisi_akhir !== 'baik') && String(catatan_kerusakan).trim().length < 5) {
      return apiError(res, 422, 'DAMAGE_NOTE_REQUIRED', 'Catatan kerusakan minimal 5 karakter wajib diisi bila ada kerusakan atau biaya tambahan.');
    }

    // Cancel pending extension on return
    for (const ext of db.perpanjangan_sewa) {
      if (ext.reservasi_id === r.id && ext.status_perpanjangan === 'menunggu_pembayaran') {
        ext.status_perpanjangan = 'dibatalkan';
      }
    }

    const { menitTerlambat, dendaKeterlambatan } = calculateLateFine({
      waktuSelesaiIso: r.waktu_selesai,
      waktuKembaliIso,
      tarifHarianSnapshot: r.tarif_harian_snapshot,
      gracePeriodMenit: r.grace_period_menit_snapshot,
      persenDendaPerJam: r.persen_denda_per_jam_snapshot,
      persenCapDendaHarian: r.persen_cap_denda_snapshot
    });

    const totalTambahan = dendaKeterlambatan + Number(biaya_kerusakan || 0);
    const depositDitahan = r.status_deposit === 'diterima' ? Number(r.deposit_jaminan_snapshot || 0) : 0;
    if (metode_pelunasan === 'potong_deposit' && totalTambahan > depositDitahan) {
      return apiError(res, 422, 'DEPOSIT_INSUFFICIENT', `Tagihan tambahan melebihi deposit yang ditahan (${depositDitahan.toLocaleString('id-ID')}). Pilih pelunasan tunai atau via portal.`);
    }
    let statusPelunasan = 'tidak_ada';
    if (totalTambahan > 0 && metode_pelunasan === 'potong_deposit') {
      statusPelunasan = 'lunas';
      r.deposit_dipotong = totalTambahan;
      db.pembayaran.push({
        id: nextId(db, 'pembayaran'),
        reservasi_id: r.id,
        perpanjangan_id: null,
        jenis_tagihan: 'denda_pengembalian',
        metode_simulasi: 'tunai_simulasi',
        jumlah: totalTambahan,
        status_pembayaran: 'lunas',
        kode_referensi: `REF-${r.kode_booking}-FINE-DEP`,
        idempotency_key: `fine-deposit-${r.id}`,
        waktu_bayar: new Date().toISOString(),
        catatan: 'Denda/kerusakan dipotong dari deposit jaminan',
        created_at: new Date().toISOString()
      });
    } else if (totalTambahan > 0) {
      statusPelunasan = metode_pelunasan === 'tunai' ? 'lunas' : 'belum_lunas';
      if (metode_pelunasan === 'tunai') {
        db.pembayaran.push({
          id: nextId(db, 'pembayaran'),
          reservasi_id: r.id,
          perpanjangan_id: null,
          jenis_tagihan: 'denda_pengembalian',
          metode_simulasi: 'tunai_simulasi',
          jumlah: totalTambahan,
          status_pembayaran: 'lunas',
          kode_referensi: `REF-${r.kode_booking}-FINE-CASH`,
          idempotency_key: `fine-cash-${r.id}`,
          waktu_bayar: new Date().toISOString(),
          catatan: 'Pelunasan denda/kerusakan tunai di tempat saat pengembalian',
          created_at: new Date().toISOString()
        });
      }
    }

    v.odometer_terakhir = Number(odometer_akhir);
    r.status_reservasi = 'selesai';
    r.updated_at = new Date().toISOString();
    if (depositDitahan > 0) {
      const kembali = depositDitahan - Number(r.deposit_dipotong || 0);
      r.status_deposit = 'dikembalikan';
      r.deposit_dikembalikan_at = r.updated_at;
      r.catatan_deposit = Number(r.deposit_dipotong || 0) > 0
        ? `Dipotong ${Number(r.deposit_dipotong).toLocaleString('id-ID')} untuk denda/kerusakan; dikembalikan ${kembali.toLocaleString('id-ID')}.`
        : `Dikembalikan utuh ${kembali.toLocaleString('id-ID')}.`;
    }

    const ret = {
      id: nextId(db, 'pengembalian'),
      reservasi_id: r.id,
      waktu_kembali_aktual: waktuKembaliIso,
      odometer_akhir: Number(odometer_akhir),
      level_bbm_akhir,
      kondisi_akhir,
      catatan_kerusakan: catatan_kerusakan.trim() || null,
      menit_terlambat: menitTerlambat,
      denda_keterlambatan: dendaKeterlambatan,
      biaya_kerusakan: Number(biaya_kerusakan || 0),
      total_tagihan_tambahan: totalTambahan,
      status_pelunasan_tambahan: statusPelunasan,
      petugas_id: admin.id,
      created_at: new Date().toISOString()
    };
    db.pengembalian.push(ret);

    let futureConflicts = [];
    if (alihkan_ke_perawatan) {
      v.status_armada = 'dalam_perawatan';
      futureConflicts = db.reservasi
        .filter((x) => x.kendaraan_id === v.id && ['menunggu_pembayaran', 'menunggu_verifikasi_kyc', 'dikonfirmasi'].includes(x.status_reservasi))
        .map((x) => ({ id: x.id, kode_booking: x.kode_booking, waktu_mulai: x.waktu_mulai }));
    }

    logAudit(db, admin.id, 'RETURN_UNIT', 'reservasi', r.id, { menitTerlambat, totalTambahan, statusPelunasan, deposit_dipotong: Number(r.deposit_dipotong || 0) });
    saveDb(db);
    res.json({ reservasi: enrichReservation(db, r), future_conflicts: futureConflicts });
  });
});

// Reviews Moderation
app.get('/api/admin/ulasan', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  const items = db.ulasan.map((u) => {
    const cust = db.users.find((x) => x.id === u.pelanggan_id);
    const v = db.kendaraan.find((x) => x.id === u.kendaraan_id);
    return { ...u, nama_pelanggan: cust?.nama || '', kendaraan_label: v ? `${v.merk} ${v.model}` : '' };
  });
  res.json({ items });
}));

app.patch('/api/admin/ulasan/:id/visibilitas', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const u = db.ulasan.find((x) => x.id === Number(req.params.id));
    if (!u) return apiError(res, 404, 'NOT_FOUND', 'Ulasan tidak ditemukan.');
    u.is_visible = Boolean(req.body?.is_visible);
    logAudit(db, admin.id, 'MODERATE_REVIEW', 'ulasan', u.id, { is_visible: u.is_visible });
    saveDb(db);
    res.json({ item: u });
  });
});

// Financial & Utilization Report
function buildReport(db, { dari, sampai, basis = 'waktu_bayar', kategori_id = '' }) {
  const nowMs = Date.now();
  const startMs = dari ? ms(dari) : nowMs - 30 * 86400_000;
  const endMs = sampai ? ms(sampai) : nowMs;
  const effectivePeriodEnd = Math.min(endMs, nowMs);

  const validResIds = new Set(
    db.reservasi
      .filter((r) => {
        if (!kategori_id) return true;
        const v = db.kendaraan.find((x) => x.id === r.kendaraan_id);
        return v && v.kategori_id === Number(kategori_id);
      })
      .map((r) => r.id)
  );

  const lunasPayments = db.pembayaran.filter((p) => {
    if (p.status_pembayaran !== 'lunas' || !validResIds.has(p.reservasi_id)) return false;
    if (basis === 'waktu_mulai') {
      const r = db.reservasi.find((x) => x.id === p.reservasi_id);
      const t = r ? ms(r.waktu_mulai) : 0;
      return t >= startMs && t <= endMs;
    }
    const t = ms(p.waktu_bayar || p.created_at);
    return t >= startMs && t <= endMs;
  });

  const sumByType = (t) => lunasPayments.filter((p) => p.jenis_tagihan === t).reduce((s, p) => s + Number(p.jumlah), 0);
  const pendapatanSewa = sumByType('sewa_awal');
  const pendapatanExtend = sumByType('perpanjangan_sewa');
  const pendapatanDenda = sumByType('denda_pengembalian');
  const totalRefund = sumByType('refund_pembatalan') + sumByType('refund_penyesuaian');
  const grossRevenue = pendapatanSewa + pendapatanExtend + pendapatanDenda;
  const netRevenue = grossRevenue - totalRefund;

  const biayaServis = db.jadwal_perawatan
    .filter((m) => {
      if (m.status !== 'selesai') return false;
      if (kategori_id) {
        const v = db.kendaraan.find((x) => x.id === m.kendaraan_id);
        if (!v || v.kategori_id !== Number(kategori_id)) return false;
      }
      const t = ms(m.waktu_selesai);
      return t >= startMs && t <= endMs;
    })
    .reduce((s, m) => s + Number(m.biaya_servis || 0), 0);

  const labaOperasional = netRevenue - biayaServis;

  const piutangBelumLunas = db.pengembalian
    .filter((p) => p.status_pelunasan_tambahan === 'belum_lunas' && validResIds.has(p.reservasi_id))
    .reduce((s, p) => s + Number(p.total_tagihan_tambahan), 0);

  // Realized cross-period utilization
  let usedSec = 0;
  for (const r of db.reservasi) {
    if (!validResIds.has(r.id) || !['sedang_disewa', 'selesai'].includes(r.status_reservasi)) continue;
    const rStart = ms(r.waktu_mulai);
    const rEnd = effectiveEndMs(db, r, nowMs);
    if (rStart < effectivePeriodEnd && rEnd > startMs) {
      usedSec += Math.max(0, (Math.min(rEnd, effectivePeriodEnd) - Math.max(rStart, startMs)) / 1000);
    }
  }
  let capSec = 0;
  for (const v of db.kendaraan) {
    if (v.status_armada === 'nonaktif') continue;
    if (kategori_id && v.kategori_id !== Number(kategori_id)) continue;
    const vStart = ms(v.created_at);
    const vEnd = v.deleted_at ? ms(v.deleted_at) : effectivePeriodEnd;
    capSec += Math.max(0, (Math.min(vEnd, effectivePeriodEnd) - Math.max(vStart, startMs)) / 1000);
  }
  const utilisasiPersen = capSec > 0 ? Number(((usedSec / capSec) * 100).toFixed(1)) : 0;

  // Vehicle ranking
  const byVehicle = db.kendaraan
    .filter((v) => !v.deleted_at && (!kategori_id || v.kategori_id === Number(kategori_id)))
    .map((v) => {
      const bookings = db.reservasi.filter((r) => r.kendaraan_id === v.id && ['dikonfirmasi', 'sedang_disewa', 'selesai'].includes(r.status_reservasi));
      const rev = bookings.reduce((s, r) => s + Number(r.total_biaya_sewa), 0);
      return { id: v.id, nama: `${v.merk} ${v.model}`, plat_nomor: v.plat_nomor, jumlah_sewa: bookings.length, total_nilai: rev };
    })
    .sort((a, b) => b.jumlah_sewa - a.jumlah_sewa);

  return {
    ringkasan: {
      pendapatan_sewa_awal: pendapatanSewa,
      pendapatan_perpanjangan: pendapatanExtend,
      pendapatan_denda: pendapatanDenda,
      gross_revenue: grossRevenue,
      total_refund: totalRefund,
      net_revenue: netRevenue,
      biaya_perawatan: biayaServis,
      laba_operasional: labaOperasional,
      piutang_denda_belum_lunas: piutangBelumLunas,
      utilisasi_persen: utilisasiPersen
    },
    transaksi: lunasPayments.map((p) => {
      const r = db.reservasi.find((x) => x.id === p.reservasi_id);
      const v = r ? db.kendaraan.find((x) => x.id === r.kendaraan_id) : null;
      return {
        ...p,
        kode_booking: r?.kode_booking || '',
        kendaraan_label: v ? `${v.merk} ${v.model}` : ''
      };
    }),
    top_kendaraan: byVehicle
  };
}

app.get('/api/admin/laporan', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  res.json(buildReport(db, req.query));
}));

app.get('/api/admin/laporan/export-csv', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  const rep = buildReport(db, req.query);
  const rows = [
    ['Kode Referensi', 'Kode Booking', 'Kendaraan', 'Jenis Tagihan', 'Metode', 'Jumlah (IDR)', 'Status', 'Waktu Bayar']
  ];
  for (const t of rep.transaksi) {
    rows.push([t.kode_referensi, t.kode_booking, `"${t.kendaraan_label}"`, t.jenis_tagihan, t.metode_simulasi, t.jumlah, t.status_pembayaran, t.waktu_bayar || t.created_at]);
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="laporan-keuangan-drivefive.csv"');
  res.send(rows.map((r) => r.join(',')).join('\n'));
}));

// Pengaturan, Kupon, Aturan Tarif, Supir, Audit Logs, Notifikasi
app.get('/api/admin/pengaturan', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  res.json({ pengaturan: db.pengaturan_sistem });
}));

app.put('/api/admin/pengaturan', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const body = req.body || {};
    const NUMERIC = {
      buffer_time_menit: [0, 1440],
      grace_period_menit: [0, 600],
      persen_denda_per_jam: [0, 100],
      persen_cap_denda_harian: [0, 500],
      tarif_supir_per_hari: [0, 10_000_000],
      batas_bayar_menit: [5, 240],
      max_pending_per_user: [1, 10],
      batas_batal_mandiri_jam: [0, 720],
      interval_servis_km: [500, 100_000],
      peringatan_pajak_hari: [1, 365],
      ...BUSINESS_NUMERIC_LIMITS
    };
    const TEXT = { nama_rental: 80, kebijakan_refund_teks: 1000, jam_buka: 5, jam_tutup: 5, no_wa_admin: 20, ...BUSINESS_TEXT_LIMITS };
    const changes = {};
    for (const [k, v] of Object.entries(body)) {
      if (NUMERIC[k]) {
        const n = Number(v);
        if (!Number.isFinite(n) || n < NUMERIC[k][0] || n > NUMERIC[k][1]) {
          return apiError(res, 422, 'INVALID_SETTING', `Nilai ${k} harus angka ${NUMERIC[k][0]}–${NUMERIC[k][1]}.`);
        }
        changes[k] = n;
      } else if (TEXT[k]) {
        const t = String(v ?? '').trim();
        if (!t || t.length > TEXT[k]) return apiError(res, 422, 'INVALID_SETTING', `Nilai ${k} wajib diisi (maks ${TEXT[k]} karakter).`);
        if ((k === 'jam_buka' || k === 'jam_tutup') && !/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
          return apiError(res, 422, 'INVALID_SETTING', 'Format jam harus HH:MM.');
        }
        changes[k] = k === 'no_wa_admin' ? normalizePhone(t) : t;
      }
      // Unknown keys are ignored (no arbitrary settings injection).
    }
    Object.assign(db.pengaturan_sistem, changes);
    logAudit(db, admin.id, 'UPDATE_SETTINGS', 'pengaturan_sistem', null, changes);
    saveDb(db);
    res.json({ pengaturan: db.pengaturan_sistem });
  });
});

app.post('/api/admin/kupon', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { kode_promo, nama_promo, tipe_diskon = 'persen', nilai_diskon, maks_potongan = null, min_durasi_hari = 1, kuota_maks = 25 } = req.body || {};
    if (!kode_promo || !nama_promo || !nilai_diskon) return apiError(res, 400, 'VALIDATION_ERROR', 'Lengkapi kode, nama, dan nilai promo.');
    if (tipe_diskon === 'persen' && (Number(nilai_diskon) <= 0 || Number(nilai_diskon) > 100)) {
      return apiError(res, 422, 'INVALID_PERCENT', 'Diskon persen harus di antara 1–100%.');
    }
    const item = {
      id: nextId(db, 'kupon_promo'),
      kode_promo: kode_promo.trim().toUpperCase(),
      nama_promo,
      tipe_diskon,
      nilai_diskon: Number(nilai_diskon),
      maks_potongan: maks_potongan ? Number(maks_potongan) : null,
      min_durasi_hari: Number(min_durasi_hari),
      kuota_maks: kuota_maks ? Number(kuota_maks) : null,
      kuota_terpakai: 0,
      batas_per_user: 2,
      berlaku_mulai: new Date(Date.now() - 86400_000).toISOString(),
      berlaku_selesai: new Date(Date.now() + 365 * 86400_000).toISOString(),
      aktif: true,
      deleted_at: null,
      created_at: new Date().toISOString()
    };
    db.kupon_promo.push(item);
    saveDb(db);
    res.status(201).json({ item });
  });
});

app.get('/api/admin/audit-logs', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  const items = db.audit_logs.slice(0, 80).map((a) => {
    const u = db.users.find((x) => x.id === a.user_id);
    return { ...a, actor_nama: u?.nama || 'Sistem' };
  });
  res.json({ items });
}));

app.patch('/api/notifikasi/:id/baca', async (req, res) => {
  return withDbLock(res, (db) => {
    const user = requireAuth(req, res, db);
    if (!user) return;
    const n = db.notifikasi.find((x) => x.id === Number(req.params.id) && x.user_id === user.id);
    if (n) n.dibaca = true;
    saveDb(db);
    res.json({ ok: true });
  });
});

app.get('/api/admin/tarif-kupon-supir', (req, res) => withDbLock(res, (db) => {
  if (!requireAdmin(req, res, db)) return;
  res.json({
    aturan_tarif: db.aturan_tarif,
    kupon_promo: db.kupon_promo.filter((k) => !k.deleted_at),
    supir: db.supir.filter((s) => !s.deleted_at),
    operators: db.users.filter((u) => u.role === 'pengelola' && !u.deleted_at).map(sanitizeUser)
  });
}));

app.post('/api/admin/aturan-tarif', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { nama_aturan, tipe_aturan = 'peak_multiplier', kategori_id = null, kendaraan_id = null, waktu_mulai = null, waktu_selesai = null, min_hari = null, persentase_penyesuaian } = req.body || {};
    if (!nama_aturan || persentase_penyesuaian === undefined) return apiError(res, 400, 'VALIDATION_ERROR', 'Nama aturan dan persentase wajib diisi.');
    if (kendaraan_id && kategori_id) return apiError(res, 422, 'INVALID_SCOPE', 'Pilih kendaraan atau kategori saja, bukan keduanya.');
    const item = {
      id: nextId(db, 'aturan_tarif'),
      kendaraan_id: kendaraan_id ? Number(kendaraan_id) : null,
      kategori_id: kategori_id ? Number(kategori_id) : null,
      nama_aturan,
      tipe_aturan,
      waktu_mulai,
      waktu_selesai,
      min_hari: min_hari ? Number(min_hari) : null,
      persentase_penyesuaian: Number(persentase_penyesuaian),
      aktif: true,
      created_at: new Date().toISOString()
    };
    db.aturan_tarif.push(item);
    logAudit(db, admin.id, 'CREATE_ATURAN_TARIF', 'aturan_tarif', item.id, { nama_aturan });
    saveDb(db);
    res.status(201).json({ item });
  });
});

app.patch('/api/admin/supir/:id/status', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const s = db.supir.find((x) => x.id === Number(req.params.id) && !x.deleted_at);
    if (!s) return apiError(res, 404, 'NOT_FOUND', 'Supir tidak ditemukan.');
    const { status_supir } = req.body || {};
    if (!['tersedia', 'cuti', 'nonaktif'].includes(status_supir)) return apiError(res, 400, 'INVALID_STATUS', 'Status supir tidak valid.');
    if (status_supir !== 'tersedia') {
      const conflict = db.reservasi.find((r) => r.supir_id === s.id && ['dikonfirmasi', 'sedang_disewa'].includes(r.status_reservasi));
      if (conflict) return apiError(res, 409, 'DRIVER_HAS_ASSIGNMENT', `Supir sedang ditugaskan pada ${conflict.kode_booking}. Alihkan supir terlebih dahulu.`);
    }
    s.status_supir = status_supir;
    saveDb(db);
    res.json({ item: s });
  });
});

app.post('/api/admin/operator', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const { nama, email, password, no_hp } = req.body || {};
    if (!nama || !email || !password) return apiError(res, 400, 'VALIDATION_ERROR', 'Lengkapi data operator.');
    const cleanEmail = email.trim().toLowerCase();
    if (db.users.some((u) => u.email.toLowerCase() === cleanEmail && !u.deleted_at)) {
      return apiError(res, 409, 'EMAIL_EXISTS', 'Email sudah digunakan.');
    }
    const op = {
      id: nextId(db, 'users'),
      nama: nama.trim(),
      email: cleanEmail,
      password_hash: hashPassword(password),
      no_hp: normalizePhone(no_hp || '6281234567890'),
      role: 'pengelola',
      is_active: true,
      token_version: 1,
      is_blacklisted: false,
      status_ktp: 'terverifikasi',
      status_sim: 'terverifikasi',
      deleted_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    };
    db.users.push(op);
    logAudit(db, admin.id, 'CREATE_OPERATOR', 'users', op.id, { email: cleanEmail });
    saveDb(db);
    res.status(201).json({ item: sanitizeUser(op) });
  });
});

app.patch('/api/admin/operator/:id/active', async (req, res) => {
  return withDbLock(res, (db) => {
    const admin = requireAdmin(req, res, db);
    if (!admin) return;
    const target = db.users.find((u) => u.id === Number(req.params.id) && u.role === 'pengelola' && !u.deleted_at);
    if (!target) return apiError(res, 404, 'NOT_FOUND', 'Operator tidak ditemukan.');
    const isActive = Boolean(req.body?.is_active);
    if (!isActive) {
      const activeAdmins = db.users.filter((u) => u.role === 'pengelola' && u.is_active && !u.deleted_at);
      if (activeAdmins.length <= 1 && target.is_active) {
        return apiError(res, 409, 'LAST_OPERATOR', 'Tidak dapat menonaktifkan pengelola aktif terakhir.');
      }
      target.token_version += 1;
    }
    target.is_active = isActive;
    logAudit(db, admin.id, 'TOGGLE_OPERATOR', 'users', target.id, { is_active: isActive });
    saveDb(db);
    res.json({ item: sanitizeUser(target) });
  });
});

// Static serving (local / single-server mode; on Vercel the CDN serves dist/)
app.use('/images', express.static(path.join(PUBLIC_DIR, 'images'), { maxAge: '7d' }));
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR, {
    // Vite fingerprints everything under /assets, so those files never change: cache for a year.
    // index.html must always be revalidated so a new deploy is picked up at once.
    setHeaders(res, filePath) {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      else res.setHeader('Cache-Control', 'public, max-age=86400');
    }
  }));
}
app.use((req, res) => {
  if (req.path.startsWith('/api')) return apiError(res, 404, 'NOT_FOUND', 'Endpoint tidak ditemukan.');
  if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(path.join(DIST_DIR, 'index.html'));
  }
  return res.status(404).send('Not found');
});

export default app;
