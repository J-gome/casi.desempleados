const { sql, ensureSchema, readSession, json, readBody } = require('./_lib');

module.exports = async (req, res) => {
  try {
    await ensureSchema();
    const user = readSession(req);
    if (!user) return json(res, 401, { error: 'Inicia sesión primero' });

    if (req.method === 'GET') {
      const users = await sql('SELECT id, username, display_name FROM radar_users ORDER BY id');
      const offers = await sql(
        `SELECT o.id, o.estado, o.data, o.owner_id, u.username AS owner_username, u.display_name AS owner_display
         FROM radar_offers o LEFT JOIN radar_users u ON u.id = o.owner_id
         ORDER BY o.updated_at DESC`);
      return json(res, 200, {
        users: users.map(u => ({ id: u.id, username: u.username, display: u.display_name })),
        offers: offers.map(o => ({ ...o.data, id: Number(o.id), estado: o.estado, owner_id: o.owner_id, owner: o.owner_display || o.owner_username || '' }))
      });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const d = body.offer || {};
      if (!d.id || !d.producto) return json(res, 400, { error: 'Falta la oferta' });
      const existing = await sql('SELECT owner_id, data FROM radar_offers WHERE id = $1', [d.id]);
      const ownerId = existing[0] ? existing[0].owner_id : user.uid;
      const prev = existing[0] ? existing[0].data : {};
      const data = { ...prev, ...d };
      if (data.estado === 'publicada' && prev.estado !== 'publicada') {
        data.published_by = user.display; data.published_at = new Date().toISOString();
      }
      await sql(
        `INSERT INTO radar_offers (id, owner_id, estado, data) VALUES ($1,$2,$3,$4)
         ON CONFLICT (id) DO UPDATE SET estado = EXCLUDED.estado, data = EXCLUDED.data, updated_at = now()`,
        [d.id, ownerId, data.estado || 'candidata', JSON.stringify(data)]);
      return json(res, 200, { ok: true, offer: { ...data, owner_id: ownerId } });
    }

    if (req.method === 'DELETE') {
      const body = await readBody(req);
      if (!body.id) return json(res, 400, { error: 'Falta el id' });
      await sql('DELETE FROM radar_offers WHERE id = $1', [body.id]);
      return json(res, 200, { ok: true });
    }
    return json(res, 405, { error: 'Método no permitido' });
  } catch (e) {
    return json(res, 500, { error: e.message });
  }
};
