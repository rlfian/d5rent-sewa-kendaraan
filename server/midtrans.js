// Midtrans Snap integration (QRIS, virtual account, e-wallet, card).
// Enabled only when MIDTRANS_SERVER_KEY and MIDTRANS_CLIENT_KEY are set;
// otherwise the app keeps using the built-in payment simulation.
//
// Env:
//   MIDTRANS_SERVER_KEY     secret, server only (Vercel env var)
//   MIDTRANS_CLIENT_KEY     public, sent to the browser for snap.js
//   MIDTRANS_IS_PRODUCTION  "true" for live money; anything else = sandbox
//   MIDTRANS_SNAP_BASE / MIDTRANS_API_BASE  optional overrides (tests/mocks)
import crypto from 'node:crypto';

export function midtransConfig() {
  const serverKey = process.env.MIDTRANS_SERVER_KEY || '';
  const clientKey = process.env.MIDTRANS_CLIENT_KEY || '';
  const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  return {
    enabled: Boolean(serverKey && clientKey),
    serverKey,
    clientKey,
    isProduction,
    snapBase: process.env.MIDTRANS_SNAP_BASE || (isProduction ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com'),
    apiBase: process.env.MIDTRANS_API_BASE || (isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com')
  };
}

// What the browser needs: never the server key.
export function publicPaymentConfig() {
  const c = midtransConfig();
  if (!c.enabled) return { mode: 'simulasi' };
  return {
    mode: 'midtrans',
    client_key: c.clientKey,
    is_production: c.isProduction,
    snap_js: `${c.snapBase}/snap/snap.js`
  };
}

function authHeader(serverKey) {
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

async function callMidtrans(url, { method = 'GET', body, serverKey }) {
  const res = await fetch(url, {
    method,
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: authHeader(serverKey)
    },
    body: body ? JSON.stringify(body) : undefined,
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

// Creates a Snap transaction; returns { token, redirect_url }.
export async function createSnapTransaction({ orderId, amount, expiryMinutes, customer, itemName }) {
  const c = midtransConfig();
  const body = {
    transaction_details: { order_id: orderId, gross_amount: amount },
    item_details: [{ id: orderId.slice(0, 50), price: amount, quantity: 1, name: itemName.slice(0, 50) }],
    customer_details: { first_name: customer.nama.slice(0, 50), email: customer.email, phone: customer.no_hp },
    credit_card: { secure: true },
    expiry: { unit: 'minutes', duration: Math.max(1, Math.floor(expiryMinutes)) }
  };
  const { status, data } = await callMidtrans(`${c.snapBase}/snap/v1/transactions`, { method: 'POST', body, serverKey: c.serverKey });
  if (status !== 201 && status !== 200) {
    const msg = Array.isArray(data.error_messages) ? data.error_messages.join('; ') : data.status_message || `HTTP ${status}`;
    const err = new Error(`Midtrans menolak transaksi: ${msg}`);
    err.status = 502;
    throw err;
  }
  return { token: data.token, redirect_url: data.redirect_url };
}

// Asks Midtrans for the authoritative status of an order.
export async function fetchTransactionStatus(orderId) {
  const c = midtransConfig();
  const { status, data } = await callMidtrans(`${c.apiBase}/v2/${encodeURIComponent(orderId)}/status`, { serverKey: c.serverKey });
  if (status !== 200) return { ...data, http_status: status };
  return data;
}

// Webhook signature: sha512(order_id + status_code + gross_amount + serverKey).
export function verifyNotificationSignature(n) {
  const c = midtransConfig();
  if (!c.enabled || !n || typeof n.signature_key !== 'string') return false;
  const expected = crypto
    .createHash('sha512')
    .update(`${n.order_id}${n.status_code}${n.gross_amount}${c.serverKey}`)
    .digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(n.signature_key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Maps a Midtrans transaction status to our payment state.
export function classifyStatus(n) {
  const s = n.transaction_status;
  if (s === 'settlement') return 'lunas';
  if (s === 'capture') return n.fraud_status === 'accept' || !n.fraud_status ? 'lunas' : 'pending';
  if (['deny', 'cancel', 'expire', 'failure'].includes(s)) return 'gagal';
  return 'pending';
}
