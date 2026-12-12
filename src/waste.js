// ธนาคารขยะ — ไม่มีเงินเกี่ยวข้อง: นักเรียนนำขยะรีไซเคิลมาฝาก แลกเป็นคะแนนความดีเข้าธนาคารความดีอัตโนมัติ
//   ขยะที่รวบรวมได้ บริจาค/ส่งมอบให้ผู้เก็บขยะ (บันทึกการส่งมอบ เพื่อดูยอดคงเหลือรอส่งมอบ)
//   ผู้รับฝาก (บทบาท waste) บันทึก · ยกเลิกได้ภายใน 7 วัน · นักเรียน/ผู้ปกครองดูสมุดสะสมของตนเอง · ผู้บริหารดูรายงาน
import { all, one, run, audit, currentTerm } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { json, need, readJson, isDate, todayTH, chunk } from './util.js';
import { canSeeStudent } from './school.js';

const VIEW = ['waste', 'director', 'deputy'];
export const MAX_POINTS = 50;   // คะแนนความดีสูงสุดต่อการฝาก 1 ครั้ง
const q3 = (n) => Math.round(Number(n) * 1000) / 1000;
const isKeeper = (u) => hasRole(u, 'waste');
const keeperOnly = (u) => { requireUser(u); need(isKeeper(u), 'สำหรับผู้ดูแลธนาคารขยะ', 403); };
const batchId = () => 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);

async function termOr400(db) {
  const t = await currentTerm(db);
  need(t, 'ยังไม่มีภาคเรียนปัจจุบัน');
  return t;
}

// ---------- ประเภทขยะ ----------
export async function types(env, user) {
  requireUser(user);
  const rows = await all(env.DB, 'SELECT * FROM waste_types ORDER BY sort_order, id');
  return json({ types: rows, can_keep: isKeeper(user), can_view: hasRole(user, ...VIEW), max_points: MAX_POINTS });
}

export async function putTypes(env, req, user) {
  keeperOnly(user);
  const db = env.DB;
  const { types: list } = await readJson(req);
  need(Array.isArray(list) && list.length <= 60 && list.every(isObj), 'รายการไม่ถูกต้อง');
  const seen = new Set();
  const stmts = list.map((t, i) => {
    const name = String(t.name || '').trim().slice(0, 60);
    need(name, 'ต้องมีชื่อประเภทขยะ');
    need(!seen.has(name), `ชื่อซ้ำ: ${name}`);
    seen.add(name);
    const pts = Number(t.points);
    need(Number.isFinite(pts) && pts >= 0 && pts <= 100, `คะแนนไม่ถูกต้อง (${name})`);
    const v = [name, String(t.unit || 'กก.').trim().slice(0, 12) || 'กก.', Math.round(pts * 100) / 100,
      String(t.icon || '♻️').slice(0, 8), t.enabled === false || t.enabled === 0 ? 0 : 1, i + 1];
    return t.id
      ? db.prepare('UPDATE waste_types SET name = ?, unit = ?, points = ?, icon = ?, enabled = ?, sort_order = ? WHERE id = ?').bind(...v, Number(t.id))
      : db.prepare('INSERT INTO waste_types (name, unit, points, icon, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?)').bind(...v);
  });
  if (stmts.length) await db.batch(stmts);
  await audit(db, user.id, 'waste.types', 'waste_types', null, undefined, { n: list.length });
  return json({ ok: true });
}

// ---------- ค้นหานักเรียน ----------
export async function lookup(env, url, user) {
  keeperOnly(user);
  const db = env.DB;
  const term = await termOr400(db);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 40);
  need(q.length >= 2, 'พิมพ์รหัสหรือชื่ออย่างน้อย 2 ตัวอักษร');
  const rows = await all(db, `SELECT s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, s.photo_url AS photo, c.label AS room, e.number AS no,
      (SELECT COALESCE(SUM(w.points), 0) FROM waste_deposits w WHERE w.student_id = s.id AND w.status = 'ok' AND w.term_id = ?) AS points
    FROM students s JOIN enrollments e ON e.student_id = s.id AND e.term_id = ? JOIN classrooms c ON c.id = e.classroom_id
    WHERE s.status = 'active' AND (s.student_code = ? OR s.first_name LIKE ? OR s.last_name LIKE ? OR s.nickname = ?)
    ORDER BY s.student_code = ? DESC, c.label, e.number LIMIT 20`, term.id, term.id, q, `%${q}%`, `%${q}%`, q, q);
  return json({ rows });
}

// ---------- ฝาก ----------
async function depositOne(db, term, user, sid, items, date, note, opId) {
  const ids = [...new Set(items.map((i) => Number(i.type_id)))];
  const tps = await all(db, `SELECT * FROM waste_types WHERE enabled = 1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const T = new Map(tps.map((t) => [t.id, t]));
  const lines = items.map((i) => {
    const t = T.get(Number(i.type_id));
    need(t, 'ไม่พบประเภทขยะ หรือปิดใช้งานแล้ว');
    const qty = q3(i.qty);
    need(Number.isFinite(qty) && qty > 0 && qty <= 1000, `ปริมาณไม่ถูกต้อง (${t.name})`);
    return { t, qty, pts: qty * t.points };
  });
  const points = Math.min(MAX_POINTS, Math.round(lines.reduce((a, l) => a + l.pts, 0)));
  if (opId) {
    const fresh = await run(db, 'INSERT OR IGNORE INTO applied_ops (op_id) VALUES (?)', opId);
    if (!fresh.meta.changes) return { duplicate: true, points: 0 };
  }
  let goodId = null;
  if (points > 0) {
    const label = `ฝากธนาคารขยะ (${lines.map((l) => l.t.name).join(', ')})`.slice(0, 120);
    const r = await run(db, "INSERT INTO good_logs (term_id, student_id, item_id, label, points, note, on_date, status, given_by, source) VALUES (?, ?, NULL, ?, ?, ?, ?, 'ok', ?, 'waste')",
      term.id, sid, label, points, lines.map((l) => `${l.t.name} ${l.qty} ${l.t.unit}`).join(', ').slice(0, 200), date, user.id);
    goodId = r.meta.last_row_id;
  }
  const batch = batchId();
  await db.batch(lines.map((l, i) => db.prepare(`INSERT INTO waste_deposits (term_id, student_id, type_id, type_name, unit, qty, points, good_log_id, batch, on_date, note, by_user)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(term.id, sid, l.t.id, l.t.name, l.t.unit, l.qty, i === 0 ? points : 0, goodId, batch, date, note, user.id)));
  return { points, lines: lines.length };
}

export async function deposit(env, req, user) {
  keeperOnly(user);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const sid = Number(b.student_id);
  need(await one(db, "SELECT 1 FROM students s JOIN enrollments e ON e.student_id = s.id AND e.term_id = ? WHERE s.id = ? AND s.status = 'active'", term.id, sid), 'ไม่พบนักเรียนในภาคเรียนนี้');
  const items = Array.isArray(b.items) ? b.items.filter((i) => isObj(i) && Number(i.qty) > 0) : [];
  need(items.length && items.length <= 20, 'ใส่ปริมาณขยะอย่างน้อย 1 ประเภท');
  const date = b.date || todayTH();
  need(isDate(date) && date <= todayTH() && date >= term.starts_on, 'วันที่ต้องอยู่ในภาคเรียนนี้และไม่เกินวันนี้');
  if (b.op_id) need(typeof b.op_id === 'string' && b.op_id.length >= 8 && b.op_id.length <= 64, 'op_id ไม่ถูกต้อง');
  const note = String(b.note || '').trim().slice(0, 200) || null;
  const r = await depositOne(db, term, user, sid, items, date, note, b.op_id);
  if (!r.duplicate) await audit(db, user.id, 'waste.deposit', 'students', sid, undefined, r);
  const tot = await one(db, "SELECT COALESCE(SUM(points), 0) AS p FROM waste_deposits WHERE student_id = ? AND term_id = ? AND status = 'ok'", sid, term.id);
  return json({ ok: true, ...r, term_points: tot.p });
}

// ---------- ยกเลิกการฝาก (ทั้งครั้ง) ----------
export async function voidDeposit(env, req, user, id) {
  keeperOnly(user);
  const db = env.DB;
  const t = await one(db, "SELECT *, julianday('now') - julianday(created_at) AS age FROM waste_deposits WHERE id = ?", id);
  need(t, 'ไม่พบรายการ', 404);
  need(t.status === 'ok', 'รายการนี้ถูกยกเลิกแล้ว');
  need(t.age <= 7 || hasRole(user, 'director'), 'ยกเลิกได้ภายใน 7 วันหลังบันทึก');
  const stmts = [db.prepare("UPDATE waste_deposits SET status = 'void' WHERE batch = ?").bind(t.batch)];
  if (t.good_log_id) stmts.push(db.prepare("UPDATE good_logs SET status = 'void', reviewed_by = ?, reviewed_at = datetime('now') WHERE id = ?").bind(user.id, t.good_log_id));
  await db.batch(stmts);
  await audit(db, user.id, 'waste.void', 'waste_deposits', id, { status: 'ok' }, { status: 'void', batch: t.batch });
  return json({ ok: true });
}

// ---------- ส่งมอบ / บริจาคให้ผู้เก็บขยะ ----------
async function stockOf(db) {
  const [inn, out] = await Promise.all([
    all(db, "SELECT type_name AS name, unit, SUM(qty) AS q FROM waste_deposits WHERE status = 'ok' GROUP BY type_name, unit"),
    all(db, "SELECT type_name AS name, unit, SUM(qty) AS q FROM waste_donations WHERE status = 'ok' GROUP BY type_name, unit"),
  ]);
  const m = new Map();
  for (const r of inn) m.set(`${r.name}|${r.unit}`, { name: r.name, unit: r.unit, received: q3(r.q), donated: 0 });
  for (const r of out) { const k = `${r.name}|${r.unit}`; const o = m.get(k) || { name: r.name, unit: r.unit, received: 0, donated: 0 }; o.donated = q3(r.q); m.set(k, o); }
  return [...m.values()].map((o) => ({ ...o, left: q3(Math.max(0, o.received - o.donated)) }));
}

export async function donate(env, req, user) {
  keeperOnly(user);
  const db = env.DB;
  const b = await readJson(req);
  const recipient = String(b.recipient || '').trim().slice(0, 80);
  need(recipient, 'ระบุผู้รับ (เช่น ชื่อผู้เก็บขยะ)');
  const date = b.date || todayTH();
  need(isDate(date) && date <= todayTH(), 'วันที่ไม่ถูกต้อง');
  const items = Array.isArray(b.items) ? b.items.filter((i) => isObj(i) && Number(i.qty) > 0) : [];
  need(items.length && items.length <= 20, 'ใส่ปริมาณที่ส่งมอบอย่างน้อย 1 ประเภท');
  const T = new Map((await all(db, 'SELECT * FROM waste_types')).map((t) => [t.id, t]));
  const note = String(b.note || '').trim().slice(0, 200) || null;
  const batch = batchId();
  const stmts = items.map((i) => {
    const t = T.get(Number(i.type_id));
    need(t, 'ไม่พบประเภทขยะ');
    const qty = q3(i.qty);
    need(Number.isFinite(qty) && qty > 0 && qty <= 100000, `ปริมาณไม่ถูกต้อง (${t.name})`);
    return db.prepare('INSERT INTO waste_donations (on_date, recipient, type_id, type_name, unit, qty, batch, note, by_user) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(date, recipient, t.id, t.name, t.unit, qty, batch, note, user.id);
  });
  await db.batch(stmts);
  await audit(db, user.id, 'waste.donate', 'waste_donations', batch, undefined, { recipient, items: items.length });
  return json({ ok: true, stock: await stockOf(db) });
}

export async function donations(env, url, user) {
  requireUser(user);
  need(hasRole(user, ...VIEW), 'สำหรับผู้ดูแลธนาคารขยะ / ผู้บริหาร', 403);
  const db = env.DB;
  const rows = await all(db, `SELECT d.id, d.on_date, d.recipient, d.type_name, d.unit, d.qty, d.batch, d.note, d.status, u.display_name AS by
    FROM waste_donations d LEFT JOIN users u ON u.id = d.by_user ORDER BY d.on_date DESC, d.id DESC LIMIT 300`);
  return json({ rows, stock: await stockOf(db), can_keep: isKeeper(user) });
}

export async function voidDonation(env, req, user, id) {
  keeperOnly(user);
  const db = env.DB;
  const d = await one(db, 'SELECT batch, status FROM waste_donations WHERE id = ?', id);
  need(d, 'ไม่พบรายการ', 404);
  need(d.status === 'ok', 'รายการนี้ถูกยกเลิกแล้ว');
  await run(db, "UPDATE waste_donations SET status = 'void' WHERE batch = ?", d.batch);
  await audit(db, user.id, 'waste.donate.void', 'waste_donations', d.batch, { status: 'ok' }, { status: 'void' });
  return json({ ok: true });
}

// ---------- สมุดสะสมของนักเรียน ----------
export async function account(env, url, user) {
  requireUser(user);
  const db = env.DB;
  const sid = Number(url.searchParams.get('student'));
  need(sid, 'ไม่ระบุนักเรียน');
  need(await canSeeStudent(db, user, sid), 'ไม่มีสิทธิ์ดูข้อมูลนี้', 403);
  const s = await one(db, `SELECT s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, s.photo_url AS photo,
      (SELECT c.label FROM enrollments e JOIN classrooms c ON c.id = e.classroom_id JOIN academic_terms t ON t.id = e.term_id AND t.is_current = 1 WHERE e.student_id = s.id) AS room
    FROM students s WHERE s.id = ?`, sid);
  need(s, 'ไม่พบนักเรียน', 404);
  const term = await currentTerm(db);
  const rows = await all(db, `SELECT w.id, w.type_name, w.unit, w.qty, w.points, w.on_date, w.note, w.status, w.batch, w.term_id, u.display_name AS by
    FROM waste_deposits w LEFT JOIN users u ON u.id = w.by_user WHERE w.student_id = ? ORDER BY w.on_date DESC, w.id DESC LIMIT 500`, sid);
  const ok = rows.filter((t) => t.status === 'ok');
  const byType = {};
  for (const t of ok) { const o = (byType[`${t.type_name}|${t.unit}`] ||= { name: t.type_name, unit: t.unit, qty: 0 }); o.qty += t.qty; }
  return json({
    student: s, rows, can_keep: isKeeper(user),
    points_term: ok.filter((t) => t.term_id === term?.id).reduce((a, t) => a + t.points, 0),
    points_all: ok.reduce((a, t) => a + t.points, 0),
    times: new Set(ok.map((t) => t.batch)).size,
    by_type: Object.values(byType).map((o) => ({ ...o, qty: q3(o.qty) })),
  });
}

// ---------- รายการล่าสุด (หน้ารับฝาก) ----------
export async function recent(env, url, user) {
  keeperOnly(user);
  const date = url.searchParams.get('date') || todayTH();
  need(isDate(date), 'วันที่ไม่ถูกต้อง');
  const rows = await all(env.DB, `SELECT w.id, w.type_name, w.unit, w.qty, w.points, w.status, w.batch, w.created_at,
      s.id AS sid, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, u.display_name AS by
    FROM waste_deposits w JOIN students s ON s.id = w.student_id LEFT JOIN users u ON u.id = w.by_user
    WHERE w.on_date = ? ORDER BY w.id DESC LIMIT 300`, date);
  return json({ date, rows });
}

// ---------- รายงาน ----------
export async function report(env, url, user) {
  requireUser(user);
  need(hasRole(user, ...VIEW), 'สำหรับผู้ดูแลธนาคารขยะ / ผู้บริหาร', 403);
  const db = env.DB;
  const term = await termOr400(db);
  const from = url.searchParams.get('from') || term.starts_on;
  const to = url.searchParams.get('to') || todayTH();
  need(isDate(from) && isDate(to) && from <= to, 'ช่วงวันที่ไม่ถูกต้อง');
  const [byType, byRoom, top, tot, don] = await db.batch([
    db.prepare(`SELECT type_name AS name, unit, SUM(qty) AS qty, COUNT(DISTINCT student_id) AS students
      FROM waste_deposits WHERE status = 'ok' AND on_date BETWEEN ? AND ? GROUP BY type_name, unit ORDER BY qty DESC`).bind(from, to),
    db.prepare(`SELECT c.id, c.label AS room, SUM(w.points) AS points, COUNT(DISTINCT w.student_id) AS students, COUNT(DISTINCT w.batch) AS times,
        SUM(CASE WHEN w.unit = 'กก.' THEN w.qty ELSE 0 END) AS kg
      FROM waste_deposits w JOIN enrollments e ON e.student_id = w.student_id AND e.term_id = ? JOIN classrooms c ON c.id = e.classroom_id LEFT JOIN grade_levels gl ON gl.code = c.grade_code
      WHERE w.status = 'ok' AND w.on_date BETWEEN ? AND ? GROUP BY c.id ORDER BY gl.sort_order, c.room_no`).bind(term.id, from, to),
    db.prepare(`SELECT s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, c.label AS room,
        SUM(w.points) AS points, SUM(CASE WHEN w.unit = 'กก.' THEN w.qty ELSE 0 END) AS kg, COUNT(DISTINCT w.batch) AS times
      FROM waste_deposits w JOIN students s ON s.id = w.student_id LEFT JOIN enrollments e ON e.student_id = s.id AND e.term_id = ? LEFT JOIN classrooms c ON c.id = e.classroom_id
      WHERE w.status = 'ok' AND w.on_date BETWEEN ? AND ? GROUP BY s.id ORDER BY kg DESC, points DESC LIMIT 20`).bind(term.id, from, to),
    db.prepare(`SELECT SUM(points) AS points, COUNT(DISTINCT student_id) AS students, COUNT(DISTINCT on_date) AS days, COUNT(DISTINCT batch) AS times,
        SUM(CASE WHEN unit = 'กก.' THEN qty ELSE 0 END) AS kg FROM waste_deposits WHERE status = 'ok' AND on_date BETWEEN ? AND ?`).bind(from, to),
    db.prepare(`SELECT SUM(CASE WHEN unit = 'กก.' THEN qty ELSE 0 END) AS kg, COUNT(DISTINCT batch) AS times FROM waste_donations WHERE status = 'ok' AND on_date BETWEEN ? AND ?`).bind(from, to),
  ]);
  const r2 = (rows) => rows.map((r) => ({ ...r, qty: r.qty != null ? q3(r.qty) : undefined, kg: r.kg != null ? Math.round(r.kg * 100) / 100 : undefined }));
  const t = tot.results[0] || {};
  const d = don.results[0] || {};
  return json({
    term, from, to,
    total: { points: t.points || 0, students: t.students || 0, days: t.days || 0, times: t.times || 0, kg: Math.round((t.kg || 0) * 100) / 100 },
    donated: { kg: Math.round((d.kg || 0) * 100) / 100, times: d.times || 0 },
    stock: await stockOf(db),
    by_type: r2(byType.results), by_room: r2(byRoom.results), top: r2(top.results),
  });
}

// ---------- นำเข้ารายการฝากจากไฟล์ ----------
export async function importDeposits(env, req, user) {
  keeperOnly(user);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const rows = Array.isArray(b.rows) ? b.rows : [];
  need(rows.length && rows.length <= 1000, 'ไฟล์ต้องมี 1–1000 แถว');
  need(rows.every(isObj), 'ข้อมูลแถวไม่ถูกต้อง');
  const codes = [...new Set(rows.map((r) => String(r.code || '').trim()).filter(Boolean))];
  const studs = [];
  for (const c of chunk(codes, 90)) studs.push(...await all(db, `SELECT s.id, s.student_code FROM students s JOIN enrollments e ON e.student_id = s.id AND e.term_id = ?
      WHERE s.status = 'active' AND s.student_code IN (${c.map(() => '?').join(',')})`, term.id, ...c));
  const S = new Map(studs.map((s) => [s.student_code, s.id]));
  const T = new Map((await all(db, 'SELECT id, name FROM waste_types WHERE enabled = 1')).map((t) => [t.name.trim(), t.id]));
  const errors = [];
  const groups = new Map();
  rows.forEach((r, i) => {
    const code = String(r.code || '').trim();
    const sid = S.get(code);
    const tid = T.get(String(r.type || '').trim());
    const qty = Number(String(r.qty || '').replace(/,/g, ''));
    const date = String(r.date || '').trim() || todayTH();
    if (!sid) errors.push(`แถว ${i + 2}: ไม่พบนักเรียน "${code}"`);
    else if (!tid) errors.push(`แถว ${i + 2}: ไม่พบประเภทขยะ "${r.type || ''}"`);
    else if (!(qty > 0 && qty <= 1000)) errors.push(`แถว ${i + 2}: ปริมาณไม่ถูกต้อง "${r.qty || ''}"`);
    else if (!isDate(date) || date > todayTH() || date < term.starts_on) errors.push(`แถว ${i + 2}: วันที่ไม่ถูกต้อง "${r.date}" (ใช้รูปแบบ 2026-12-31)`);
    else { const k = `${sid}|${date}`; (groups.get(k) || groups.set(k, []).get(k)).push({ type_id: tid, qty }); }
  });
  if (b.dry_run || errors.length) return json({ ok: !errors.length, dry_run: true, deposits: groups.size, lines: rows.length - errors.length, errors: errors.slice(0, 50), error_count: errors.length });
  let points = 0;
  for (const [k, items] of groups) {
    const [sid, date] = k.split('|');
    points += (await depositOne(db, term, user, Number(sid), items, date, 'นำเข้าจากไฟล์', null)).points;
  }
  await audit(db, user.id, 'waste.import', 'waste_deposits', null, undefined, { deposits: groups.size, points });
  return json({ ok: true, deposits: groups.size, points });
}
