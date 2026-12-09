// ตัวช่วยฐานข้อมูล D1 + ค่าตั้ง + บันทึกการแก้ไข

export const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
export const one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
export const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();

export async function getMeta(db, key) {
  const r = await one(db, 'SELECT value FROM app_meta WHERE key = ?', key);
  return r ? r.value : null;
}

export const setMeta = (db, key, value) =>
  run(db, 'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));

export async function getSetting(db, key, fallback = null) {
  const r = await one(db, 'SELECT value FROM settings WHERE key = ?', key);
  return r ? JSON.parse(r.value) : fallback;
}

export async function setSetting(db, key, value, userId) {
  const before = await getSetting(db, key);
  await run(
    db,
    `INSERT INTO settings (key, value, updated_by) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now'), updated_by = excluded.updated_by`,
    key,
    JSON.stringify(value),
    userId ?? null,
  );
  await audit(db, userId, 'settings.update', 'settings', key, redact(before), redact(value));
}

// ไม่เก็บค่าลับลง audit log
function redact(v) {
  if (!v || typeof v !== 'object') return v;
  const out = { ...v };
  for (const k of Object.keys(out)) if (/secret|password|token/i.test(k)) out[k] = out[k] ? '***' : out[k];
  return out;
}

export const audit = (db, userId, action, entity, entityId, before, after) =>
  run(
    db,
    'INSERT INTO audit_log (user_id, action, entity, entity_id, before, after) VALUES (?, ?, ?, ?, ?, ?)',
    userId ?? null,
    action,
    entity ?? null,
    entityId == null ? null : String(entityId),
    before === undefined ? null : JSON.stringify(before),
    after === undefined ? null : JSON.stringify(after),
  );

export const currentTerm = (db) =>
  one(db, 'SELECT * FROM academic_terms WHERE is_current = 1 ORDER BY year_be DESC, term_no DESC LIMIT 1');

export async function schemaVersion(db) {
  try {
    const r = await one(db, 'SELECT name FROM d1_migrations ORDER BY id DESC LIMIT 1');
    return r ? r.name : null;
  } catch {
    return null;
  }
}
