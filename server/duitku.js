// Duitku POP integration (QRIS, virtual account, e-wallet, retail, card).
// Enabled only when DUITKU_MERCHANT_CODE and DUITKU_API_KEY are set; it then takes
// precedence over Midtrans. Without either gateway the app keeps the built-in simulation.
//
// Env:
//   DUITKU_MERCHANT_CODE   project code from the Duitku merchant portal (e.g. DS12345)
//   DUITKU_API_KEY         secret, server only (Vercel env var)
//   DUITKU_IS_PRODUCTION   "true" for live money; anything else = sandbox
//   DUITKU_POP_BASE / DUITKU_API_BASE  optional overrides (tests/mocks)
//
// Signatures follow docs.duitku.com (HMAC-SHA256, lowercase hex, version 1):
//   createInvoice header : HMAC_SHA256(merchantCode + timestamp, apiKey)
//   callback             : HMAC_SHA256(merchantCode + amount + merchantOrderId, apiKey)
//   transactionStatus    : HMAC_SHA256(merchantCode + merchantOrderId, apiKey)
import crypto from 'node:crypto';

export function duitkuConfig() {
  const merchantCode = (process.env.DUITKU_MERCHANT_CODE || '').trim();
  const apiKey = (process.env.DUITKU_API_KEY || '').trim();
  const isProduction = process.env.DUITKU_IS_PRODUCTION === 'true';
  return {
    enabled: Boolean(merchantCode && apiKey),
    merchantCode,
    apiKey,
    isProduction,
    popBase: process.env.DUITKU_POP_BASE || (isProduction ? 'https://api-prod.duitku.com' : 'https://api-sandbox.duitku.com'),
    apiBase: process.env.DUITKU_API_BASE || (isProduction ? 'https://passport.duitku.com' : 'https://sandbox.duitku.com')
  };
}

function hmac(text, key) {
  return crypto.createHmac('sha256', key).update(text).digest('hex');
}

async function postJson(url, body, headers = {}) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000)
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 200) };
  }
  return { status: res.status, data };
}

// Creates a Duitku invoice; returns { reference, paymentUrl }.
export async function createDuitkuInvoice({ orderId, amount, expiryMinutes, customer, itemName, callbackUrl, returnUrl }) {
  const c = duitkuConfig();
  const timestamp = String(Date.now());
  const body = {
    paymentAmount: amount,
    merchantOrderId: orderId,
    productDetails: itemName.slice(0, 255),
    email: customer.email,
    phoneNumber: customer.no_hp || '',
    customerVaName: customer.nama.slice(0, 20),
    merchantUserInfo: customer.email,
    itemDetails: [{ name: itemName.slice(0, 50), price: amount, quantity: 1 }],
    callbackUrl,
    returnUrl,
    expiryPeriod: Math.max(1, Math.floor(expiryMinutes))
  };
  const { status, data } = await postJson(`${c.popBase}/api/merchant/createInvoice`, body, {
    'x-duitku-signature': hmac(`${c.merchantCode}${timestamp}`, c.apiKey),
    'x-duitku-timestamp': timestamp,
    'x-duitku-merchantcode': c.merchantCode,
    'x-duitku-signature-version': '1'
  });
  if (status !== 200 || !data.paymentUrl) {
    const err = new Error(`Duitku menolak transaksi: ${data.statusMessage || data.Message || data.raw || `HTTP ${status}`}`);
    err.status = 502;
    throw err;
  }
  return { reference: data.reference, paymentUrl: data.paymentUrl };
}

// Authoritative status: { statusCode: '00' | '01' | '02', amount, reference }.
export async function fetchDuitkuStatus(orderId) {
  const c = duitkuConfig();
  const { status, data } = await postJson(`${c.apiBase}/webapi/api/merchant/transactionStatus`, {
    merchantCode: c.merchantCode,
    merchantOrderId: orderId,
    signature: hmac(`${c.merchantCode}${orderId}`, c.apiKey)
  });
  if (status !== 200) return { ...data, http_status: status };
  return data;
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// Callback signature check. Accepts the documented v1 formula and, should the
// project ever be switched to v2 callbacks, the v2 formula as well.
export function verifyDuitkuCallback(p) {
  const c = duitkuConfig();
  if (!c.enabled || !p || typeof p.signature !== 'string') return false;
  if (String(p.merchantCode) !== c.merchantCode) return false;
  const v1 = hmac(`${p.merchantCode}${p.amount}${p.merchantOrderId}`, c.apiKey);
  const v2 = hmac(
    `${p.merchantCode}${p.amount}${p.merchantOrderId}${p.reference || ''}${p.paymentCode || ''}${p.resultCode || ''}${p.publisherOrderId || ''}`,
    c.apiKey
  );
  return safeEqual(v1, p.signature) || safeEqual(v2, p.signature);
}

// Maps a Duitku transactionStatus statusCode to our payment state.
export function classifyDuitku(statusCode) {
  if (statusCode === '00') return 'lunas';
  if (statusCode === '02') return 'gagal';
  return 'pending';
}
