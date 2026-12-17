const { sql, ensureSchema, hashPassword, verifyPassword, makeSession, readSession, sessionCookie, json, readBody } = require('./_lib');

module.exports = async (req, res) => {
  try {
    await ensureSchema();
    if (req.method === 'GET') {
      const count = await sql('SELECT COUNT(*)::int AS n FROM radar_users');
      const user = readSession(req);
      return json(res, 200, { setupNeeded: count[0].n === 0, user: user ? { username: user.username, display: user.display } : null });
    }
    if (req.method !== 'POST') return json(res, 405, { error: 'Método no permitido' });
    const body = await readBody(req);

    if (body.action === 'setup') {
      const count = await sql('SELECT COUNT(*)::int AS n FROM radar_users');
      if (count[0].n > 0) return json(res, 409, { error: 'Los usuarios ya fueron creados' });
      if (!process.env.SETUP_CODE || body.code !== process.env.SETUP_CODE)
        return json(res, 403, { error: 'Código de instalación incorrecto' });
      const users = Array.isArray(body.users) ? body.users.slice(0, 2) : [];
      if (users.length !== 2) return json(res, 400, { error: 'Se necesitan exactamente 2 usuarios' });
      for (const u of users) {
        if (!/^[a-z0-9._-]{3,30}$/i.test(u.username || '')) return json(res, 400, { error: 'Usuario inválido: usa letras, números, punto o guión (3-30)' });
        if (!u.password || u.password.length < 8) return json(res, 400, { error: 'Cada contraseña necesita al menos 8 caracteres' });
      }
      if (users[0].username.toLowerCase() === users[1].username.toLowerCase())
        return json(res, 400, { error: 'Los dos usuarios deben ser distintos' });
      for (const u of users) {
        await sql('INSERT INTO radar_users (username, display_name, pass_hash) VALUES ($1,$2,$3)',
          [u.username.toLowerCase(), (u.display || u.username).slice(0, 40), hashPassword(u.password)]);
      }
      return json(res, 200, { ok: true });
    }

    if (body.action === 'login') {
      const rows = await sql('SELECT * FROM radar_users WHERE username = $1', [String(body.username || '').toLowerCase().trim()]);
      const user = rows[0];
      if (!user || !verifyPassword(String(body.password || ''), user.pass_hash)) {
        await new Promise(r => setTimeout(r, 700));
        return json(res, 401, { error: 'Usuario o contraseña incorrectos' });
      }
      return json(res, 200, { ok: true, user: { username: user.username, display: user.display_name } },
        { 'Set-Cookie': sessionCookie(makeSession(user), 60 * 60 * 24 * 30) });
    }

    if (body.action === 'logout') {
      return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie('', 0) });
    }
    return json(res, 400, { error: 'Acción desconocida' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
};
