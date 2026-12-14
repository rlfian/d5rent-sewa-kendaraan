// End-to-end API QA against a running server (local or online), following the
// PRD v6.3 QA matrix. Usage: QA_BASE=http://localhost:3000 node scripts/qa-api.js
// Uses the seeded demo accounts; creates its own test customers and bookings.
const BASE = process.env.QA_BASE || 'http://localhost:3000';
let passed = 0;
let failed = 0;
const failures = [];

function check(name, cond, extra = '') {
  if (cond) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    failures.push(`${name} ${extra}`);
    console.log(`  FAIL ${name} ${extra}`);
  }
}

// DriveFive v2: registration/booking require explicit consent and hand-over requires
// confirming the security deposit. Old scenarios send them implicitly.
function withConsent(path, body) {
  if (!body || typeof body !== 'object') return body;
  if (path === '/api/auth/register' && body.setuju_privasi === undefined) return { ...body, setuju_privasi: true };
  if (path === '/api/reservasi' && body.setuju_sk === undefined) return { ...body, setuju_sk: true };
  if (/\/api\/admin\/reservasi\/\d+\/checkout$/.test(path) && body.deposit_diterima === undefined) return { ...body, deposit_diterima: true };
  return body;
}

async function call(method, path, { body, cookie, headers = {} } = {}) {
  body = withConsent(path, body);
  const h = { ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (cookie) h.Cookie = cookie;
  const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  const setCookie = res.headers.get('set-cookie') || '';
  return { status: res.status, data, setCookie, headers: res.headers };
}

function cookieFrom(r) {
  const m = /d5_session=([^;]+)/.exec(r.setCookie || '');
  return m ? `d5_session=${m[1]}` : null;
}

async function login(email, password) {
  const r = await call('POST', '/api/auth/login', { body: { email, password } });
  return { r, cookie: cookieFrom(r) };
}

const H = 3600_000;
const D = 24 * H;
// Future slots get a per-run random shift so repeated runs against the same
// database never collide with bookings left by an earlier run.
const SHIFT = (Math.floor(Math.random() * 40) + 1) * 100 * D;
const iso = (msFromNow) => new Date(Date.now() + msFromNow + (msFromNow >= D ? SHIFT : 0)).toISOString();
const uniq = Date.now().toString(36);

async function registerCustomer(tag) {
  const email = `qa-${tag}-${uniq}@contoh.id`;
  const r = await call('POST', '/api/auth/register', {
    body: { nama: `QA ${tag}`, email, password: 'Rahasia123!', no_hp: '081299990000' }
  });
  return { email, cookie: cookieFrom(r), user: r.data.user, r };
}

async function main() {
  console.log(`QA target: ${BASE}\n`);

  console.log('[1] Health, headers & bootstrap');
  const health = await call('GET', '/api/health');
  check('GET /api/health 200 + SELECT 1', health.status === 200 && /SELECT 1/.test(health.data.database || ''), JSON.stringify(health.data));
  check('security header nosniff', health.headers.get('x-content-type-options') === 'nosniff');
  check('no x-powered-by', !health.headers.get('x-powered-by'));
  const boot = await call('GET', '/api/public/bootstrap');
  check('bootstrap lists vehicles', boot.status === 200 && boot.data.kendaraan.length >= 5);
  check('bootstrap does not leak password hashes', !JSON.stringify(boot.data).includes('password_hash'));
  const vehicles = boot.data.kendaraan.filter((v) => v.status_armada === 'tersedia');

  console.log('\n[2] Authentication & session security');
  const bad = await call('POST', '/api/auth/login', { body: { email: 'admin@d5rent.id', password: 'salah' } });
  check('wrong password -> 401', bad.status === 401);
  const admin = await login('admin@d5rent.id', 'Admin123!');
  check('admin login 200', admin.r.status === 200);
  check('session cookie is HttpOnly + SameSite=Lax', /HttpOnly/i.test(admin.r.setCookie) && /SameSite=Lax/i.test(admin.r.setCookie));
  const adminCookie = admin.cookie;
  const me = await call('GET', '/api/me', { cookie: adminCookie });
  check('GET /api/me via cookie', me.status === 200 && me.data.user.role === 'pengelola');
  check('/api/me hides password_hash', !('password_hash' in me.data.user) && !('reset_token_hash' in me.data.user));
  const forged = await call('GET', '/api/me', { headers: { Authorization: 'Bearer eyJpZCI6MSwicm9sZSI6InBlbmdlbG9sYSIsInRva2VuX3ZlcnNpb24iOjEsImV4cCI6OTk5OTk5OTk5OTk5OX0.palsu' } });
  check('forged token rejected 401', forged.status === 401);
  const garbage = await call('GET', '/api/me', { headers: { Authorization: 'Bearer !!!.@@@' } });
  check('garbage token -> 401 (no crash)', garbage.status === 401);
  const noAuthAdmin = await call('GET', '/api/admin/dashboard');
  check('admin endpoint without session -> 401', noAuthAdmin.status === 401);

  const weak = await call('POST', '/api/auth/register', { body: { nama: 'Lemah', email: `weak-${uniq}@contoh.id`, password: '123', no_hp: '08123456789' } });
  check('weak password rejected', weak.status === 400);
  const roleInject = await call('POST', '/api/auth/register', { body: { nama: 'Nakal', email: `nakal-${uniq}@contoh.id`, password: 'Rahasia123!', no_hp: '081234567890', role: 'pengelola' } });
  check('register cannot self-assign pengelola', roleInject.status === 201 && roleInject.data.user.role === 'pelanggan');
  const custAdminTry = await call('GET', '/api/admin/dashboard', { cookie: cookieFrom(roleInject) });
  check('pelanggan blocked from admin API (403)', custAdminTry.status === 403);
  check('no_hp normalized to 628xx', roleInject.data.user.no_hp === '6281234567890');

  const oldReset = await call('POST', '/api/auth/claim-or-reset', { body: { email: 'admin@d5rent.id', new_password: 'diambilalih' } });
  check('old unauthenticated reset endpoint is gone', oldReset.status === 404);
  const forgot = await call('POST', '/api/auth/forgot-password', { body: { email: 'admin@d5rent.id' } });
  check('forgot-password gives generic reply', forgot.status === 200 && !forgot.data.token);
  const badReset = await call('POST', '/api/auth/reset-password', { body: { email: 'admin@d5rent.id', token: 'tebak', new_password: 'Diambil123!' } });
  check('reset with invalid token rejected', badReset.status === 400);
  const stillAdmin = await login('admin@d5rent.id', 'Admin123!');
  check('admin password unchanged after attack', stillAdmin.r.status === 200);

  console.log('\n[3] Search validation & pricing');
  const badSearch = await call('GET', '/api/kendaraan/tersedia?mulai=abc&selesai=xyz');
  check('invalid search dates -> 400', badSearch.status === 400, `got ${badSearch.status}`);
  const shortSearch = await call('GET', `/api/kendaraan/tersedia?mulai=${encodeURIComponent(iso(2 * D))}&selesai=${encodeURIComponent(iso(2 * D + 5 * H))}`);
  check('search shorter than 24h -> 400', shortSearch.status === 400, `got ${shortSearch.status}`);
  const badEst = await call('POST', '/api/reservasi/estimasi-harga', { body: { kendaraan_id: vehicles[0].id, waktu_mulai: 'x', waktu_selesai: 'y' } });
  check('estimate with invalid dates -> 400', badEst.status === 400, `got ${badEst.status}`);

  console.log('\n[4] Anti double-booking (concurrent) & buffer');
  const cA = await registerCustomer('a');
  const cB = await registerCustomer('b');
  const v = vehicles.find((x) => x.id === 1) || vehicles[0];
  const start = iso(20 * D);
  const end = iso(22 * D);
  const [r1, r2] = await Promise.all([
    call('POST', '/api/reservasi', { cookie: cA.cookie, body: { kendaraan_id: v.id, waktu_mulai: start, waktu_selesai: end } }),
    call('POST', '/api/reservasi', { cookie: cB.cookie, body: { kendaraan_id: v.id, waktu_mulai: start, waktu_selesai: end } })
  ]);
  const statuses = [r1.status, r2.status].sort();
  check('two concurrent bookings -> exactly one 201 and one 409', statuses[0] === 201 && statuses[1] === 409, JSON.stringify(statuses));
  const winner = r1.status === 201 ? { res: r1, cust: cA } : { res: r2, cust: cB };
  const resv = winner.res.data.reservasi;
  check('snapshot tarif & denda rules stored', resv && resv.tarif_harian_snapshot > 0 && resv.grace_period_menit_snapshot === 60 && Number(resv.persen_denda_per_jam_snapshot) === 15);
  const buffer = await call('POST', '/api/reservasi', { cookie: (winner.cust === cA ? cB : cA).cookie, body: { kendaraan_id: v.id, waktu_mulai: iso(22 * D + 2 * H), waktu_selesai: iso(23 * D + 2 * H) } });
  check('booking within 3h buffer after return -> 409', buffer.status === 409, `got ${buffer.status}`);
  const pastStart = await call('POST', '/api/reservasi', { cookie: cA.cookie, body: { kendaraan_id: v.id, waktu_mulai: iso(-2 * H), waktu_selesai: iso(D) } });
  check('start time beyond 30m tolerance rejected', pastStart.status === 422, `got ${pastStart.status}`);

  console.log('\n[5] Payment simulation idempotency');
  const payCookie = winner.cust.cookie;
  const fail = await call('POST', '/api/pembayaran/simulasi', { cookie: payCookie, body: { reservasi_id: resv.id, hasil: 'gagal' } });
  check('failed payment recorded', fail.status === 200 || fail.status === 201, `got ${fail.status}`);
  const key = `qa-pay-${uniq}`;
  const [p1, p2] = await Promise.all([
    call('POST', '/api/pembayaran/simulasi', { cookie: payCookie, body: { reservasi_id: resv.id, hasil: 'lunas', idempotency_key: key } }),
    call('POST', '/api/pembayaran/simulasi', { cookie: payCookie, body: { reservasi_id: resv.id, hasil: 'lunas', idempotency_key: key } })
  ]);
  check('parallel duplicate payment both answered', p1.status < 300 && p2.status < 300, `${p1.status}/${p2.status}`);
  const p3 = await call('POST', '/api/pembayaran/simulasi', { cookie: payCookie, body: { reservasi_id: resv.id, hasil: 'lunas', idempotency_key: `${key}-other` } });
  check('second payment with new key rejected (no double payment)', p3.status === 409 || p3.status === 422, `got ${p3.status}`);
  const mine = await call('GET', '/api/reservasi/saya', { cookie: payCookie });
  const paid = mine.data.items.find((x) => x.id === resv.id);
  const lunasRows = paid.pembayaran.filter((x) => x.jenis_tagihan === 'sewa_awal' && x.status_pembayaran === 'lunas');
  check('exactly one sewa_awal lunas row', lunasRows.length === 1, `rows=${lunasRows.length}`);
  const refs = paid.pembayaran.map((x) => x.kode_referensi);
  check('kode_referensi unique per attempt', new Set(refs).size === refs.length);
  check('unverified KYC -> menunggu_verifikasi_kyc after payment', paid.status_reservasi === 'menunggu_verifikasi_kyc', paid.status_reservasi);

  const otherCust = winner.cust === cA ? cB : cA;
  const idor = await call('POST', '/api/pembayaran/simulasi', { cookie: otherCust.cookie, body: { reservasi_id: resv.id, hasil: 'lunas' } });
  check('cannot pay/inspect other customer reservation (403)', idor.status === 403, `got ${idor.status}`);
  const idorCancel = await call('POST', `/api/reservasi/${resv.id}/batal`, { cookie: otherCust.cookie, body: {} });
  check('cannot cancel other customer reservation', idorCancel.status === 403 || idorCancel.status === 404, `got ${idorCancel.status}`);

  console.log('\n[6] Hoarding limit');
  const h1 = await call('POST', '/api/reservasi', { cookie: otherCust.cookie, body: { kendaraan_id: 2, waktu_mulai: iso(30 * D), waktu_selesai: iso(31 * D) } });
  const h2 = await call('POST', '/api/reservasi', { cookie: otherCust.cookie, body: { kendaraan_id: 3, waktu_mulai: iso(30 * D), waktu_selesai: iso(31 * D) } });
  const h3 = await call('POST', '/api/reservasi', { cookie: otherCust.cookie, body: { kendaraan_id: 4, waktu_mulai: iso(40 * D), waktu_selesai: iso(41 * D) } });
  check('two pending allowed', h1.status === 201 && h2.status === 201, `${h1.status}/${h2.status}`);
  check('third pending reservation rejected', h3.status === 409, `got ${h3.status}`);

  console.log('\n[7] KYC private files & independent verification');
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const kyc = await call('PUT', '/api/me/kyc', { cookie: payCookie, body: { no_ktp: `3273${uniq}`.slice(0, 16), foto_ktp_path: tinyPng, no_sim: `SIM${uniq}`, foto_sim_path: tinyPng } });
  check('KYC upload accepted', kyc.status === 200, `got ${kyc.status}`);
  const fotoUrl = kyc.data.user?.foto_ktp_path || '';
  check('photo stored as private signed URL (not data URL)', fotoUrl.startsWith('/api/files/privat/ktp/') && fotoUrl.includes('sig='));
  const fileOk = await fetch(BASE + fotoUrl);
  check('signed URL serves the image', fileOk.status === 200 && (fileOk.headers.get('content-type') || '').startsWith('image/'));
  const unsigned = await call('GET', fotoUrl.split('?')[0]);
  check('unsigned private file URL -> 403', unsigned.status === 403);
  const badType = await call('PUT', '/api/me/kyc', { cookie: otherCust.cookie, body: { no_ktp: '1111222233334444', foto_ktp_path: 'data:text/html;base64,PHNjcmlwdD4=' } });
  check('non-image upload rejected', badType.status === 422, `got ${badType.status}`);
  const steal = await call('PUT', '/api/me/kyc', { cookie: otherCust.cookie, body: { no_ktp: '1111222233334444', foto_ktp_path: fotoUrl } });
  const stealUser = steal.data.user || {};
  check('cannot attach another user private file', !String(stealUser.foto_ktp_path || '').startsWith(fotoUrl.split('?')[0]));

  const custId = kyc.data.user.id;
  const apprKtp = await call('PATCH', `/api/admin/kyc/${custId}`, { cookie: adminCookie, body: { dokumen: 'ktp', aksi: 'approve' } });
  const apprSim = await call('PATCH', `/api/admin/kyc/${custId}`, { cookie: adminCookie, body: { dokumen: 'sim', aksi: 'approve' } });
  check('admin approves KTP & SIM', apprKtp.status === 200 && apprSim.status === 200, `${apprKtp.status}/${apprSim.status}`);
  const afterKyc = await call('GET', '/api/reservasi/saya', { cookie: payCookie });
  const confirmed = afterKyc.data.items.find((x) => x.id === resv.id);
  check('reservation auto -> dikonfirmasi after KYC approval', confirmed.status_reservasi === 'dikonfirmasi', confirmed.status_reservasi);
  const simReupload = await call('PUT', '/api/me/kyc', { cookie: payCookie, body: { no_sim: `SIMB${uniq}`, foto_sim_path: tinyPng, force_update_sim: true } });
  check('new SIM keeps KTP terverifikasi', simReupload.data.user?.status_ktp === 'terverifikasi' && simReupload.data.user?.status_sim === 'menunggu_verifikasi', JSON.stringify({ ktp: simReupload.data.user?.status_ktp, sim: simReupload.data.user?.status_sim }));
  await call('PATCH', `/api/admin/kyc/${custId}`, { cookie: adminCookie, body: { dokumen: 'sim', aksi: 'approve' } });

  console.log('\n[8] Check-out, check-in & late fine');
  const futureCheckout = await call('POST', `/api/admin/reservasi/${resv.id}/checkout`, { cookie: adminCookie, body: { odometer_awal: 0 } });
  check('checkout with odometer below last reading rejected', futureCheckout.status === 422, `got ${futureCheckout.status}`);

  // Use seeded sedang_disewa reservation to test returns.
  const adminList = await call('GET', '/api/admin/reservasi', { cookie: adminCookie });
  const active = adminList.data.items.find((x) => x.status_reservasi === 'sedang_disewa');
  if (active) {
    const noNote = await call('POST', `/api/admin/reservasi/${active.id}/pengembalian`, {
      cookie: adminCookie,
      body: { odometer_akhir: (active.checkout?.odometer_awal || 0) + 100, kondisi_akhir: 'rusak', biaya_kerusakan: 100000, catatan_kerusakan: '' }
    });
    check('damage without note rejected', noNote.status === 422, `got ${noNote.status}`);
    const lowOdo = await call('POST', `/api/admin/reservasi/${active.id}/pengembalian`, {
      cookie: adminCookie,
      body: { odometer_akhir: 0 }
    });
    check('return odometer below checkout rejected', lowOdo.status === 422, `got ${lowOdo.status}`);
    const lateBy = new Date(new Date(active.waktu_selesai).getTime() + (2 * 60 + 15) * 60_000).toISOString();
    const ret = await call('POST', `/api/admin/reservasi/${active.id}/pengembalian`, {
      cookie: adminCookie,
      body: { odometer_akhir: (active.checkout?.odometer_awal || 0) + 250, waktu_kembali_aktual: lateBy, metode_pelunasan: 'tunai' }
    });
    const expected = Math.round(3 * 0.15 * Number(active.tarif_harian_snapshot));
    const got = Number(ret.data.reservasi?.pengembalian?.denda_keterlambatan);
    check('late 2h15m -> 3 jam x 15% fine', ret.status === 200 && got === expected, `got ${got} expected ${expected} (${ret.status} ${ret.data.message || ''})`);
    const dendaRow = (ret.data.reservasi?.pembayaran || []).find((x) => x.jenis_tagihan === 'denda_pengembalian' && x.status_pembayaran === 'lunas');
    check('cash fine recorded in pembayaran', Boolean(dendaRow));
  } else {
    check('seeded sedang_disewa reservation exists', false);
  }

  console.log('\n[9] Reports & misc admin');
  const lap = await call('GET', '/api/admin/laporan', { cookie: adminCookie });
  check('laporan 200 with net revenue fields', lap.status === 200 && JSON.stringify(lap.data).includes('pendapatan'), `got ${lap.status}`);
  const csv = await fetch(`${BASE}/api/admin/laporan/export-csv`, { headers: { Cookie: adminCookie } });
  check('CSV export', csv.status === 200 && (csv.headers.get('content-type') || '').includes('text/csv'));
  const csvAnon = await call('GET', '/api/admin/laporan/export-csv');
  check('CSV export requires admin', csvAnon.status === 401);
  const link = await call('POST', `/api/admin/pelanggan/${custId}/reset-link`, { cookie: adminCookie });
  check('admin issues reset link', link.status === 200 && /token=/.test(link.data.url || ''));
  const token = new URL(link.data.url).searchParams.get('token');
  const reset = await call('POST', '/api/auth/reset-password', { body: { email: winner.cust.email, token, new_password: 'BaruSekali123!' } });
  check('reset with valid token works', reset.status === 200, `got ${reset.status}`);
  const reuse = await call('POST', '/api/auth/reset-password', { body: { email: winner.cust.email, token, new_password: 'LagiLagi123!' } });
  check('reset token is single use', reuse.status === 400);
  const oldSession = await call('GET', '/api/me', { cookie: payCookie });
  check('old session invalidated after reset (token_version)', oldSession.status === 401);

  const invalidJson = await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' });
  check('malformed JSON -> 400', invalidJson.status === 400);
  const unknown = await call('GET', '/api/tidak-ada');
  check('unknown API -> 404 JSON', unknown.status === 404 && unknown.data.code === 'NOT_FOUND');

  console.log('\n[10] Blacklist, unpaid fines, walk-in, maintenance, extension');
  // Walk-in direct confirm for a new guest (account without password, claimable later).
  const walkEmail = `walkin-${uniq}@contoh.id`;
  const walk = await call('POST', '/api/admin/reservasi', {
    cookie: adminCookie,
    body: { nama_baru: 'Tamu Loket', email_baru: walkEmail, no_hp_baru: '081377778888', no_ktp_baru: `32${Date.now()}`.slice(0, 16), no_sim_baru: 'SIMLOKET1', kendaraan_id: 5, waktu_mulai: iso(50 * D), waktu_selesai: iso(51 * D), direct_confirm: true }
  });
  check('walk-in direct confirm -> dikonfirmasi', walk.status === 201 && walk.data.reservasi?.status_reservasi === 'dikonfirmasi', `${walk.status} ${walk.data.reservasi?.status_reservasi || walk.data.message}`);
  const walkLogin = await call('POST', '/api/auth/login', { body: { email: walkEmail, password: 'apaaja123' } });
  check('unclaimed walk-in login -> ACCOUNT_NOT_CLAIMED', walkLogin.data.code === 'ACCOUNT_NOT_CLAIMED', walkLogin.data.code);
  const walkReg = await call('POST', '/api/auth/register', { body: { nama: 'Tamu', email: walkEmail, password: 'Rahasia123!', no_hp: '081377778888' } });
  check('register with walk-in email hints claim', walkReg.data.code === 'WALKIN_ACCOUNT_EXISTS', walkReg.data.code);

  // Maintenance overlapping an active rental must be rejected.
  const listNow = await call('GET', '/api/admin/reservasi', { cookie: adminCookie });
  const rented = listNow.data.items.find((x) => x.status_reservasi === 'sedang_disewa');
  if (rented) {
    const maint = await call('POST', '/api/admin/perawatan', {
      cookie: adminCookie,
      body: { kendaraan_id: rented.kendaraan_id, waktu_mulai: iso(-1 * H), waktu_selesai: iso(5 * H), jenis_perawatan: 'Ganti oli' }
    });
    check('maintenance clashing with sedang_disewa rejected', maint.status === 409 || maint.status === 422, `got ${maint.status}`);
  }

  // Blacklist blocks new bookings but still allows login.
  const victim = await registerCustomer('bl');
  const bl = await call('PATCH', `/api/admin/pelanggan/${victim.user.id}/blacklist`, { cookie: adminCookie, body: { is_blacklisted: true, alasan: 'Uji QA' } });
  check('admin blacklists customer', bl.status === 200, `got ${bl.status}`);
  const blMe = await call('GET', '/api/me', { cookie: victim.cookie });
  check('blacklisted customer can still log in/view', blMe.status === 200);
  const blBook = await call('POST', '/api/reservasi', { cookie: victim.cookie, body: { kendaraan_id: 3, waktu_mulai: iso(60 * D), waktu_selesai: iso(61 * D) } });
  check('blacklisted customer cannot book (403)', blBook.status === 403, `got ${blBook.status}`);
  const blNoReason = await call('PATCH', `/api/admin/pelanggan/${cA.user.id}/blacklist`, { cookie: adminCookie, body: { is_blacklisted: true, alasan: '' } });
  check('blacklist requires a reason', blNoReason.status === 400 || blNoReason.status === 422, `got ${blNoReason.status}`);

  // Expired-payment simulation frees the slot for someone else.
  const exA = await registerCustomer('ex1');
  const exB = await registerCustomer('ex2');
  const slot = { kendaraan_id: 4, waktu_mulai: iso(70 * D), waktu_selesai: iso(71 * D) };
  const exR = await call('POST', '/api/reservasi', { cookie: exA.cookie, body: slot });
  await call('POST', '/api/pembayaran/simulasi', { cookie: exA.cookie, body: { reservasi_id: exR.data.reservasi.id, hasil: 'expired' } });
  const exR2 = await call('POST', '/api/reservasi', { cookie: exB.cookie, body: slot });
  check('expired booking releases slot', exR2.status === 201, `got ${exR2.status}`);

  // Brute-force guard: only failed logins count. Local only (locks this IP for 15 min).
  if (/localhost|127\.0\.0\.1/.test(BASE)) {
    for (let i = 0; i < 12; i += 1) await login('admin@d5rent.id', 'Admin123!');
    const okMany = await login('admin@d5rent.id', 'Admin123!');
    check('successful logins are not rate limited', okMany.r.status === 200, `got ${okMany.r.status}`);
    let last;
    for (let i = 0; i < 11; i += 1) last = await call('POST', '/api/auth/login', { body: { email: 'bf@d5rent.id', password: 'x' } });
    check('11th failed login -> 429', last.status === 429, `got ${last.status}`);
  }

  console.log(`\nResult: ${passed} passed, ${failed} failed`);
  if (failed) {
    console.log('Failures:\n - ' + failures.join('\n - '));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
