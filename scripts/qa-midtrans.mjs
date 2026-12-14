// QA for the Midtrans integration against a local mock of the Midtrans API.
// No real keys or money: the app server must be started pointing at the mock:
//
//   MIDTRANS_SERVER_KEY=SB-Mid-server-LOCALTEST MIDTRANS_CLIENT_KEY=SB-Mid-client-LOCALTEST \
//   MIDTRANS_SNAP_BASE=http://127.0.0.1:3999 MIDTRANS_API_BASE=http://127.0.0.1:3999 \
//   DATABASE_URL=... node server/start.js
//   QA_BASE=http://localhost:3000 MIDTRANS_SERVER_KEY=SB-Mid-server-LOCALTEST node scripts/qa-midtrans.mjs
import http from 'node:http';
import crypto from 'node:crypto';

const BASE = process.env.QA_BASE || 'http://localhost:3000';
const SERVER_KEY = process.env.MIDTRANS_SERVER_KEY || 'SB-Mid-server-LOCALTEST';
const MOCK_PORT = Number(process.env.MOCK_PORT || 3999);
const D = 86400000;
const SHIFT = (Math.floor(Math.random() * 40) + 1) * 100 * D;
const iso = (ms) => new Date(Date.now() + ms + SHIFT).toISOString();
const uniq = Date.now().toString(36);

let passed = 0;
let failed = 0;
const check = (name, cond, extra = '') => {
  if (cond) { passed += 1; console.log(`  ok   ${name}`); } else { failed += 1; console.log(`  FAIL ${name} ${extra}`); }
};

// ---- Mock Midtrans ----
const orders = new Map(); // order_id -> { gross_amount, status }
const snapCalls = [];
const mock = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', () => {
    const json = (code, body) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
    const authOk = req.headers.authorization === `Basic ${Buffer.from(`${SERVER_KEY}:`).toString('base64')}`;
    if (!authOk) return json(401, { status_message: 'Unauthorized' });
    if (req.method === 'POST' && req.url === '/snap/v1/transactions') {
      const body = JSON.parse(raw);
      snapCalls.push(body);
      orders.set(body.transaction_details.order_id, { gross_amount: body.transaction_details.gross_amount, status: 'pending' });
      return json(201, { token: `tok-${body.transaction_details.order_id}`, redirect_url: 'http://mock/redirect' });
    }
    const m = /^\/v2\/([^/]+)\/status$/.exec(req.url);
    if (req.method === 'GET' && m) {
      const id = decodeURIComponent(m[1]);
      const o = orders.get(id);
      if (!o) return json(404, { status_code: '404', status_message: "Transaction doesn't exist." });
      return json(200, { order_id: id, transaction_status: o.status, gross_amount: `${o.gross_amount}.00`, status_code: o.status === 'settlement' ? '200' : '201', payment_type: 'qris', transaction_id: `trx-${id}`, fraud_status: 'accept' });
    }
    return json(404, {});
  });
});
await new Promise((r) => mock.listen(MOCK_PORT, '127.0.0.1', r));

// ---- helpers ----
// DriveFive v2: registration/booking require explicit consent and hand-over requires
// confirming the security deposit. Old scenarios send them implicitly.
function withConsent(path, body) {
  if (!body || typeof body !== 'object') return body;
  if (path === '/api/auth/register' && body.setuju_privasi === undefined) return { ...body, setuju_privasi: true };
  if (path === '/api/reservasi' && body.setuju_sk === undefined) return { ...body, setuju_sk: true };
  if (/\/api\/admin\/reservasi\/\d+\/checkout$/.test(path) && body.deposit_diterima === undefined) return { ...body, deposit_diterima: true };
  return body;
}

async function call(method, path, { body, cookie } = {}) {
  body = withConsent(path, body);
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, setCookie: res.headers.get('set-cookie') || '' };
}
const cookieOf = (r) => { const m = /d5_session=([^;]+)/.exec(r.setCookie); return m ? `d5_session=${m[1]}` : null; };
async function newCustomer(tag) {
  const r = await call('POST', '/api/auth/register', { body: { nama: `QA MT ${tag}`, email: `qa-mt-${tag}-${uniq}@contoh.id`, password: 'Rahasia123!', no_hp: '081299990000' } });
  return cookieOf(r);
}
const sign = (n) => crypto.createHash('sha512').update(`${n.order_id}${n.status_code}${n.gross_amount}${SERVER_KEY}`).digest('hex');
const notify = (n, signature = sign(n)) => call('POST', '/api/pembayaran/midtrans/notifikasi', { body: { ...n, signature_key: signature } });

try {
  console.log(`Midtrans QA → ${BASE} (mock :${MOCK_PORT})\n`);
  const boot = await call('GET', '/api/public/bootstrap');
  check('bootstrap reports gateway mode', boot.data.pembayaran?.mode === 'midtrans', JSON.stringify(boot.data.pembayaran));
  check('server key never exposed to browser', !JSON.stringify(boot.data).includes(SERVER_KEY));

  const a = await newCustomer('a');
  const b = await newCustomer('b');
  const book = async (cookie, vehicleId, day) => call('POST', '/api/reservasi', { cookie, body: { kendaraan_id: vehicleId, waktu_mulai: iso(day * D), waktu_selesai: iso((day + 1) * D) } });

  const r1 = await book(a, 1, 10);
  check('booking created', r1.status === 201, `got ${r1.status} ${r1.data.message || ''}`);
  const resv = r1.data.reservasi;

  const sim = await call('POST', '/api/pembayaran/simulasi', { cookie: a, body: { reservasi_id: resv.id, hasil: 'lunas' } });
  check('free simulated payment blocked when gateway active', sim.status === 403 && sim.data.code === 'GATEWAY_ACTIVE', `got ${sim.status}`);

  const otherTok = await call('POST', '/api/pembayaran/midtrans/token', { cookie: b, body: { reservasi_id: resv.id } });
  check("cannot open payment for someone else's booking", otherTok.status === 403, `got ${otherTok.status}`);

  const tok = await call('POST', '/api/pembayaran/midtrans/token', { cookie: a, body: { reservasi_id: resv.id, jenis_tagihan: 'sewa_awal' } });
  check('snap token issued', tok.status === 200 && tok.data.token && tok.data.order_id, `got ${tok.status} ${JSON.stringify(tok.data)}`);
  const sent = snapCalls.at(-1);
  check('gross amount sent = booking total', sent && sent.transaction_details.gross_amount === Math.round(Number(resv.total_biaya_sewa)), JSON.stringify(sent?.transaction_details));
  check('snap expiry follows 30-minute hold', sent && sent.expiry.duration <= 30 && sent.expiry.duration >= 1, JSON.stringify(sent?.expiry));

  const orderId = tok.data.order_id;
  const gross = `${Math.round(Number(resv.total_biaya_sewa))}.00`;
  const settle = { order_id: orderId, status_code: '200', gross_amount: gross, transaction_status: 'settlement', payment_type: 'qris', transaction_id: 'trx-1' };

  const forged = await notify(settle, 'a'.repeat(128));
  check('webhook with forged signature rejected', forged.status === 403, `got ${forged.status}`);

  const wrongAmount = { ...settle, gross_amount: '1000.00' };
  const wa = await notify(wrongAmount);
  check('settlement with wrong amount not accepted', wa.status === 200 && wa.data.state === 'pending', JSON.stringify(wa.data));

  const ok = await notify(settle);
  check('valid settlement webhook accepted', ok.status === 200 && ok.data.state === 'lunas', JSON.stringify(ok.data));
  const replay = await notify(settle);
  check('webhook replay is idempotent', replay.status === 200 && replay.data.state === 'lunas', JSON.stringify(replay.data));

  const mine = await call('GET', '/api/reservasi/saya', { cookie: a });
  const after = (mine.data.items || []).find((x) => x.id === resv.id);
  check('booking leaves waiting-for-payment after settlement', after && after.status_reservasi !== 'menunggu_pembayaran', after?.status_reservasi);
  const paidRows = (after?.pembayaran || []).filter((p) => p.status_pembayaran === 'lunas' && p.jenis_tagihan === 'sewa_awal');
  check('exactly one paid row recorded', paidRows.length === 1, `got ${paidRows.length}`);

  // Status re-check path (webhook never arrived).
  const r2 = await book(b, 2, 12);
  const tok2 = await call('POST', '/api/pembayaran/midtrans/token', { cookie: b, body: { reservasi_id: r2.data.reservasi.id } });
  const pend = await call('POST', '/api/pembayaran/midtrans/cek', { cookie: b, body: { order_id: tok2.data.order_id } });
  check('status check before paying -> pending', pend.status === 200 && pend.data.state === 'pending', JSON.stringify(pend.data));
  const spy = await call('POST', '/api/pembayaran/midtrans/cek', { cookie: a, body: { order_id: tok2.data.order_id } });
  check("cannot check someone else's order", spy.status === 404, `got ${spy.status}`);
  orders.get(tok2.data.order_id).status = 'settlement';
  const paid2 = await call('POST', '/api/pembayaran/midtrans/cek', { cookie: b, body: { order_id: tok2.data.order_id } });
  check('status check after paying -> lunas + updated booking', paid2.data.state === 'lunas' && paid2.data.reservasi?.status_reservasi !== 'menunggu_pembayaran', JSON.stringify(paid2.data.state));

  // Expired / cancelled transaction.
  const r3 = await book(a, 3, 14);
  const tok3 = await call('POST', '/api/pembayaran/midtrans/token', { cookie: a, body: { reservasi_id: r3.data.reservasi.id } });
  const exp = await notify({ order_id: tok3.data.order_id, status_code: '407', gross_amount: `${Math.round(Number(r3.data.reservasi.total_biaya_sewa))}.00`, transaction_status: 'expire' });
  check('expired transaction marked failed', exp.data.state === 'gagal', JSON.stringify(exp.data));

  // Paying twice for the same booking: second payment flagged for refund.
  const tok4 = await call('POST', '/api/pembayaran/midtrans/token', { cookie: b, body: { reservasi_id: r2.data.reservasi.id } });
  check('no new token for an already paid booking', tok4.status === 409, `got ${tok4.status}`);
} catch (err) {
  failed += 1;
  console.error(err);
} finally {
  mock.close();
}
console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
