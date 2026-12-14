// PostgreSQL persistence layer for DriveFive (formerly D5Rent).
//
// Every request runs inside one PostgreSQL transaction that takes a global
// transaction-scoped advisory lock, loads the working set of the d5rent schema,
// lets the (unchanged) business logic in index.js mutate that in-memory copy,
// then writes back only the rows/columns that changed. Database constraints
// (EXCLUDE USING gist, partial unique indexes, CHECKs) remain the final guard:
// if any of them fires, the whole transaction rolls back and the client gets
// a 409/422 instead of a false success.
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyBusinessDefaults } from './business.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const SCHEMA = process.env.DB_SCHEMA || 'd5rent';
const LOCK_KEY = 5005;

// Tables in foreign-key order (parents first) so inserts never violate FKs.
export const TABLES = [
  'users',
  'kategori_kendaraan',
  'kendaraan',
  'aturan_tarif',
  'kupon_promo',
  'supir',
  'jadwal_perawatan',
  'reservasi',
  'perpanjangan_sewa',
  'pembayaran',
  'checkout_kendaraan',
  'pengembalian',
  'ulasan',
  'notifikasi',
  'audit_logs'
];
// nextId() keys used by the business logic that differ from table names.
const SEQ_ALIASES = { kategori: 'kategori_kendaraan' };

// Type parsers: keep values in the same shape the JSON store used.
pg.types.setTypeParser(20, (v) => (v === null ? null : Number(v))); // int8
pg.types.setTypeParser(1700, (v) => (v === null ? null : Number(v))); // numeric
pg.types.setTypeParser(1184, (v) => (v === null ? null : new Date(v).toISOString())); // timestamptz
pg.types.setTypeParser(1114, (v) => (v === null ? null : new Date(`${v}Z`).toISOString())); // timestamp
pg.types.setTypeParser(1082, (v) => v); // date stays 'YYYY-MM-DD'

function connectionString() {
  return (
    process.env.DATABASE_URL ||
    process.env.POSTGRES_URL ||
    process.env.POSTGRES_URL_NON_POOLING ||
    ''
  );
}

let pool = null;
export function getPool() {
  if (pool) return pool;
  const raw = connectionString();
  if (!raw) throw new Error('DATABASE_URL belum diatur.');
  const url = new URL(raw);
  const isLocal = ['localhost', '127.0.0.1', '::1'].includes(url.hostname);
  // Managed Postgres (Supabase pooler) uses a certificate chain node-pg does not
  // trust by default; keep TLS on but skip CA verification.
  url.searchParams.delete('sslmode');
  url.searchParams.delete('supa');
  pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: isLocal || process.env.DB_SSL === 'false' ? false : { rejectUnauthorized: false },
    max: Number(process.env.DB_POOL_MAX || 3),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 15_000
  });
  pool.on('error', () => {});
  return pool;
}

let columnCache = null;
async function getColumns(client) {
  if (columnCache) return columnCache;
  const { rows } = await client.query(
    `SELECT table_name, column_name, data_type
       FROM information_schema.columns
      WHERE table_schema = $1`,
    [SCHEMA]
  );
  const map = {};
  for (const r of rows) {
    map[r.table_name] ||= {};
    map[r.table_name][r.column_name] = r.data_type;
  }
  columnCache = map;
  return map;
}

function parseSettingValue(v) {
  if (v === null || v === undefined) return v;
  if (/^-?\d{1,9}(\.\d+)?$/.test(v)) return Number(v);
  if (v === 'true') return true;
  if (v === 'false') return false;
  return v;
}

async function loadSnapshot(client) {
  const db = {};
  for (const t of TABLES) {
    const { rows } = await client.query(`SELECT * FROM ${t} ORDER BY id DESC`);
    db[t] = rows;
  }
  const settings = await client.query('SELECT kunci, nilai FROM pengaturan_sistem');
  db.pengaturan_sistem = {};
  for (const r of settings.rows) db.pengaturan_sistem[r.kunci] = parseSettingValue(r.nilai);
  // Rebrand: databases seeded before the rename still hold the old default name.
  // Only the untouched default is mapped; a custom name set by the admin is kept.
  if (db.pengaturan_sistem.nama_rental === 'D5Rent') db.pengaturan_sistem.nama_rental = 'DriveFive';
  applyBusinessDefaults(db.pengaturan_sistem);

  // Ascending order matches how the JSON store pushed rows; logs/notifications
  // were unshifted (newest first), so keep those descending.
  for (const t of TABLES) {
    if (t !== 'audit_logs' && t !== 'notifikasi') db[t].reverse();
  }

  db.seq = {};
  for (const t of TABLES) {
    db.seq[t] = db[t].reduce((m, r) => Math.max(m, Number(r.id)), 0) + 1;
  }
  for (const [alias, t] of Object.entries(SEQ_ALIASES)) db.seq[alias] = db.seq[t];

  const original = {};
  for (const t of TABLES) {
    original[t] = new Map(db[t].map((r) => [r.id, JSON.stringify(r)]));
  }
  Object.defineProperty(db, '__original', { value: original, enumerable: false });
  // configurable: seedIfEmpty replaces this baseline with '{}' so every seeded setting is written.
  Object.defineProperty(db, '__originalSettings', {
    value: JSON.stringify(db.pengaturan_sistem),
    enumerable: false,
    configurable: true
  });
  return db;
}

function toDbValue(value, dataType) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (dataType === 'jsonb' || dataType === 'json') return JSON.stringify(value);
  return value;
}

function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

async function flush(client, db, { onConflictDoNothing = false } = {}) {
  const columns = await getColumns(client);
  let writes = 0;

  for (const t of TABLES) {
    const cols = columns[t] || {};
    const original = db.__original?.[t] || new Map();
    for (const row of db[t] || []) {
      const before = original.get(row.id);
      if (before === undefined) {
        const names = Object.keys(row).filter((c) => c in cols && row[c] !== undefined);
        const values = names.map((c) => toDbValue(row[c], cols[c]));
        const placeholders = names.map((_, i) => `$${i + 1}`).join(', ');
        await client.query(
          `INSERT INTO ${t} (${names.join(', ')}) VALUES (${placeholders})${onConflictDoNothing ? ' ON CONFLICT DO NOTHING' : ''}`,
          values
        );
        writes += 1;
        continue;
      }
      if (before === JSON.stringify(row)) continue;
      const prev = JSON.parse(before);
      const changed = Object.keys(row).filter(
        (c) => c in cols && c !== 'id' && row[c] !== undefined && !sameValue(row[c], prev[c])
      );
      if (!changed.length) continue;
      const sets = changed.map((c, i) => `${c} = $${i + 2}`).join(', ');
      await client.query(`UPDATE ${t} SET ${sets} WHERE id = $1`, [
        row.id,
        ...changed.map((c) => toDbValue(row[c], cols[c]))
      ]);
      writes += 1;
    }
  }

  if (db.__originalSettings !== JSON.stringify(db.pengaturan_sistem)) {
    const prev = db.__originalSettings ? JSON.parse(db.__originalSettings) : {};
    for (const [k, v] of Object.entries(db.pengaturan_sistem || {})) {
      if (sameValue(prev[k], v)) continue;
      await client.query(
        `INSERT INTO pengaturan_sistem (kunci, nilai, updated_at) VALUES ($1, $2, NOW())
         ON CONFLICT (kunci) DO ${onConflictDoNothing ? 'NOTHING' : 'UPDATE SET nilai = EXCLUDED.nilai, updated_at = NOW()'}`,
        [k, String(v)]
      );
      writes += 1;
    }
  }
  return writes;
}

async function beginLocked(client) {
  await client.query('BEGIN');
  await client.query(`SET LOCAL search_path TO ${SCHEMA}, extensions, public`);
  await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
}

// Run fn(db) inside a locked transaction. Changes are persisted only when the
// handler called markDirty(db) (formerly saveDb) and no error occurred.
export async function runInTransaction(fn) {
  const client = await getPool().connect();
  try {
    await beginLocked(client);
    const db = await loadSnapshot(client);
    Object.defineProperty(db, '__client', { value: client, enumerable: false });
    const result = await fn(db);
    if (db.__dirty) await flush(client, db);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

export function markDirty(db) {
  Object.defineProperty(db, '__dirty', { value: true, enumerable: false, configurable: true });
}

// Create schema objects (idempotent DDL).
// True when the d5rent tables already exist (used to auto-migrate on first boot).
// Also false when the newest schema revision (DriveFive v2 columns) is missing,
// so an existing production database is upgraded by re-running the idempotent schema.
export async function schemaReady() {
  const r = await getPool().query(
    `SELECT to_regclass($1) AS t,
            EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = $2 AND table_name = 'users' AND column_name = 'setuju_privasi_at') AS v2,
            EXISTS (SELECT 1 FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace
                     WHERE n.nspname = $2 AND c.conname = 'pembayaran_metode_simulasi_check'
                       AND pg_get_constraintdef(c.oid) LIKE '%duitku%') AS v3`,
    [`${SCHEMA}.file_privat`, SCHEMA]
  );
  return Boolean(r.rows[0].t) && Boolean(r.rows[0].v2) && Boolean(r.rows[0].v3);
}

export async function migrate() {
  const client = await getPool().connect();
  try {
    const sql = fs.readFileSync(path.join(__dirname, '..', 'database', 'schema.sql'), 'utf8');
    // One transaction + advisory lock: concurrent serverless cold starts wait
    // for each other instead of racing on the same DDL.
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('drivefive-migrate'))");
    await client.query(sql);
    await client.query('COMMIT');
    columnCache = null;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Idempotent seeder: inserts demo data only when the schema has no users yet,
// using ON CONFLICT DO NOTHING so re-running is always safe.
export async function seedIfEmpty(buildSeedData) {
  const client = await getPool().connect();
  try {
    await beginLocked(client);
    const { rows } = await client.query('SELECT COUNT(*)::int AS n FROM users');
    if (rows[0].n > 0) {
      await client.query('COMMIT');
      return false;
    }
    const seeded = buildSeedData();
    const empty = await loadSnapshot(client);
    for (const t of TABLES) empty[t] = seeded[t] || [];
    empty.pengaturan_sistem = seeded.pengaturan_sistem || {};
    Object.defineProperty(empty, '__originalSettings', { value: '{}', enumerable: false });
    await flush(client, empty, { onConflictDoNothing: true });
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Private files (KTP/SIM photos) live outside the main working set so the
// per-request snapshot stays small.
export async function savePrivateFile(client, { ownerUserId, entitas, dataUrl }) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/s.exec(dataUrl || '');
  if (!m) {
    const e = new Error('Format file harus JPG, PNG, atau WEBP.');
    e.apiStatus = 422;
    e.apiCode = 'INVALID_FILE';
    throw e;
  }
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) {
    const e = new Error('Ukuran file maksimal 2 MB.');
    e.apiStatus = 422;
    e.apiCode = 'FILE_TOO_LARGE';
    throw e;
  }
  const { rows } = await client.query(
    'INSERT INTO file_privat (owner_user_id, entitas, mime_type, data) VALUES ($1, $2, $3, $4) RETURNING id',
    [ownerUserId, entitas, m[1], buf]
  );
  return `/api/files/privat/${entitas}/${rows[0].id}`;
}

export async function deletePrivateFileByPath(client, filePath) {
  const m = /^\/api\/files\/privat\/[a-z]+\/(\d+)$/.exec(filePath || '');
  if (!m) return;
  await client.query('DELETE FROM file_privat WHERE id = $1', [Number(m[1])]);
}

export async function readPrivateFile(id) {
  const client = await getPool().connect();
  try {
    const { rows } = await client.query(
      `SELECT id, owner_user_id, entitas, mime_type, data FROM ${SCHEMA}.file_privat WHERE id = $1`,
      [id]
    );
    return rows[0] || null;
  } finally {
    client.release();
  }
}

export async function ping() {
  const client = await getPool().connect();
  try {
    await client.query('SELECT 1');
    return true;
  } finally {
    client.release();
  }
}
