// Session lives in an HttpOnly cookie set by the server; JavaScript never sees
// the token. We only keep a non-secret flag to know whether to call /api/me.
const SESSION_FLAG = 'd5rent_session';

export function getToken() {
  return localStorage.getItem(SESSION_FLAG) || '';
}

export function setToken(token) {
  localStorage.removeItem('d5rent_token'); // remove tokens stored by older versions
  if (token) localStorage.setItem(SESSION_FLAG, '1');
  else localStorage.removeItem(SESSION_FLAG);
}

export async function logoutSession() {
  setToken(null);
  try {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  } catch {
    /* offline: the cookie expires on its own */
  }
}

export async function apiRequest(url, { method = 'GET', body = null } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';

  const res = await fetch(url, {
    method,
    headers,
    credentials: 'same-origin',
    body: body ? JSON.stringify(body) : undefined
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/csv')) {
    if (!res.ok) throw new Error('Gagal mengunduh CSV');
    return res.text();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || 'Terjadi kesalahan pada server.');
    err.code = data.code || 'API_ERROR';
    err.status = res.status;
    err.details = data.details || {};
    throw err;
  }
  return data;
}
