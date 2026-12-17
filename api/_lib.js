const crypto = require('crypto');

function dbUrl() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new Error('Falta DATABASE_URL (crea la base Neon en Vercel > Storage)');
  return url;
}
async function sql(query, params = []) {
  const url = dbUrl();
  const host = new URL(url).host;
  const res = await fetch(`https://${host}/sql`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Neon-Connection-String': url },
    body: JSON.stringify({ query, params })
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('DB: ' + (data.message || res.status));
  return data.rows || [];
}
let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await sql(`CREATE TABLE IF NOT EXISTS radar_users (
        id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL,
        display_name TEXT NOT NULL, pass_hash TEXT NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now())`);
      await sql(`CREATE TABLE IF NOT EXISTS radar_offers (
        id BIGINT PRIMARY KEY, owner_id INT REFERENCES radar_users(id),
        estado TEXT NOT NULL DEFAULT 'candidata', data JSONB NOT NULL,
        created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now())`);
    })();
  }
  return schemaReady;
}
function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(pw, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyPassword(pw, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const calc = crypto.scryptSync(pw, salt, 64);
  const orig = Buffer.from(hash, 'hex');
  return calc.length === orig.length && crypto.timingSafeEqual(calc, orig);
}
function secret() {
  const s = process.env.AUTH_SECRET;
  if (!s) throw new Error('Falta AUTH_SECRET en las variables de entorno de Vercel');
  return s;
}
function makeSession(user) {
  const payload = Buffer.from(JSON.stringify({
    uid: user.id, username: user.username, display: user.display_name,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 30
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  return payload + '.' + sig;
}
function readSession(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)radar_session=([^;]+)/);
  if (!m) return null;
  const [payload, sig] = decodeURIComponent(m[1]).split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch { return null; }
}
function sessionCookie(value, maxAge) {
  return `radar_session=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}
function json(res, status, obj, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
}
async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  let raw = '';
  for await (const chunk of req) raw += chunk;
  try { return JSON.parse(raw || '{}'); } catch { return {}; }
}
module.exports = { sql, ensureSchema, hashPassword, verifyPassword, makeSession, readSession, sessionCookie, json, readBody };
