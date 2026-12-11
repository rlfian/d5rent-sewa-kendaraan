// QA for a fresh database seeded in production mode (SEED_DEMO_DATA=false):
// no demo customers, demo buttons hidden, admin forced to change the initial
// password before any admin endpoint works. Run only against a FRESH database.
// Usage: QA_BASE=http://localhost:3000 node scripts/qa-production-mode.mjs
import crypto from 'node:crypto';

const BASE = process.env.QA_BASE || 'http://localhost:3000';
const INITIAL = process.env.INITIAL_ADMIN_PASSWORD || 'Admin123!';
let passed = 0;
let failed = 0;
const check = (n, c, x = '') => { if (c) { passed += 1; console.log(`  ok   ${n}`); } else { failed += 1; console.log(`  FAIL ${n} ${x}`); } };
async function call(method, path, { body, cookie } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  let data; const t = await res.text(); try { data = JSON.parse(t); } catch { data = t; }
  const m = /d5_session=([^;]+)/.exec(res.headers.get('set-cookie') || '');
  return { status: res.status, data, cookie: m ? `d5_session=${m[1]}` : null };
}

const boot = await call('GET', '/api/public/bootstrap');
check('demo mode off', boot.data.pengaturan?.mode_demo === false, String(boot.data.pengaturan?.mode_demo));
check('catalog seeded', (boot.data.kendaraan || []).length > 0);
check('no demo reviews', (boot.data.ulasan || []).length === 0);
const budi = await call('POST', '/api/auth/login', { body: { email: 'budi@contoh.id', password: 'Budi123!' } });
check('demo customer account does not exist', budi.status === 401, `got ${budi.status}`);

const adm = await call('POST', '/api/auth/login', { body: { email: 'admin@d5rent.id', password: INITIAL } });
check('admin can log in with initial password', adm.status === 200, `got ${adm.status}`);
check('admin flagged to change password', adm.data.user?.wajib_ganti_password === true);
const dash = await call('GET', '/api/admin/dashboard', { cookie: adm.cookie });
check('admin endpoints blocked until password changed', dash.status === 403 && dash.data.code === 'PASSWORD_CHANGE_REQUIRED', `got ${dash.status}`);
const me = await call('GET', '/api/me', { cookie: adm.cookie });
check('/api/me still readable', me.status === 200);
const same = await call('PUT', '/api/me/password', { cookie: adm.cookie, body: { password_lama: INITIAL, password_baru: INITIAL } });
check('reusing the initial password refused', same.status === 400, `got ${same.status}`);
const fresh = `T-${crypto.randomBytes(9).toString('base64url')}`;
const ch = await call('PUT', '/api/me/password', { cookie: adm.cookie, body: { password_lama: INITIAL, password_baru: fresh } });
check('password changed', ch.status === 200, `got ${ch.status}`);
const old = await call('GET', '/api/admin/dashboard', { cookie: adm.cookie });
check('old session revoked after change', old.status === 401, `got ${old.status}`);
const re = await call('POST', '/api/auth/login', { body: { email: 'admin@d5rent.id', password: fresh } });
const dash2 = await call('GET', '/api/admin/dashboard', { cookie: re.cookie });
check('admin portal works with new password', dash2.status === 200 && re.data.user?.wajib_ganti_password === false, `got ${dash2.status}`);
const oldPw = await call('POST', '/api/auth/login', { body: { email: 'admin@d5rent.id', password: INITIAL } });
check('initial password no longer works', oldPw.status === 401, `got ${oldPw.status}`);

console.log(`\nResult: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
