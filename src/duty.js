// หัวใจครู — คะแนนการปฏิบัติหน้าที่ของครู
//   เช็คชื่อรายคาบ + เช็คเข้าแถวห้องประจำชั้น (มาจากระบบเช็คชื่อ) + เวรครู (ตารางเวร + ลงเวร)
//   งานเวร (duty) / ผอ. / รอง จัดตารางเวร ลงเวรแทนได้ และดูสรุปทุกคน · ครูดูของตนเอง และกด "ลงเวร" ได้ในวันที่มีเวร
import { all, one, run, audit, currentTerm } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { json, need, readJson, isDate, isTime, todayTH, chunk } from './util.js';
import { teacherStats } from './stats.js';

const MANAGE = ['duty', 'director', 'deputy'];
const isManager = (u) => hasRole(u, ...MANAGE);
const STATUS = ['done', 'absent', 'leave', 'swap'];
export const WEIGHTS = { period: 40, hr: 30, duty: 30 };
const wd = (d) => { const x = new Date(d + 'T00:00:00Z').getUTCDay(); return x === 0 ? 7 : x; };
const nowHM = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16);
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

function staffOnly(user) {
  requireUser(user);
  need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403);
}
async function termOr400(db) {
  const t = await currentTerm(db);
  need(t, 'ยังไม่มีภาคเรียนปัจจุบัน');
  return t;
}
function range(url, term) {
  const today = todayTH();
  let to = url.searchParams.get('to') || today;
  let from = url.searchParams.get('from') || term.starts_on;
  need(isDate(from) && isDate(to) && from <= to, 'ช่วงวันที่ไม่ถูกต้อง');
  if (from < term.starts_on) from = term.starts_on;
  if (to > today) to = today;
  if (term.ends_on && to > term.ends_on) to = term.ends_on;
  return [from, to < from ? from : to];
}

// วันที่ลาทั้งวัน (อนุมัติแล้ว) ของครูแต่ละคน → Set ของวันที่
async function leaveDays(db, from, to) {
  const out = new Map();
  const rows = await all(db, "SELECT user_id, from_date, to_date FROM staff_leaves WHERE status = 'approved' AND slots IS NULL AND to_date >= ? AND from_date <= ?", from, to);
  for (const r of rows) {
    const s = out.get(r.user_id) || new Set();
    for (let d = r.from_date < from ? from : r.from_date; d <= r.to_date && d <= to; d = next(d)) s.add(d);
    out.set(r.user_id, s);
  }
  return out;
}
const next = (d) => new Date(Date.parse(d + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);

// เวรของครูแต่ละคนในช่วงวันที่ (นับเฉพาะวันที่โรงเรียนเปิดเรียนจริง = มีการเช็คเข้าแถว)
async function dutyStats(db, term, dayList) {
  const out = new Map();
  if (!dayList.length) return out;
  const [roster, checks, lv] = await Promise.all([
    all(db, 'SELECT r.user_id, r.weekday, r.duty_id FROM duty_roster r JOIN duty_types t ON t.id = r.duty_id AND t.enabled = 1 WHERE r.term_id = ?', term.id),
    all(db, 'SELECT user_id, duty_id, on_date, status FROM duty_checks WHERE on_date BETWEEN ? AND ?', dayList[0], dayList[dayList.length - 1]),
    leaveDays(db, dayList[0], dayList[dayList.length - 1]),
  ]);
  const ck = new Map(checks.map((c) => [`${c.user_id}|${c.duty_id}|${c.on_date}`, c.status]));
  const byW = {};
  for (const d of dayList) (byW[wd(d)] ||= []).push(d);
  for (const r of roster) {
    const o = out.get(r.user_id) || { need: 0, done: 0, absent: 0, excused: 0, open: 0 };
    for (const d of byW[r.weekday] || []) {
      o.need++;
      const st = ck.get(`${r.user_id}|${r.duty_id}|${d}`);
      if (st === 'done') o.done++;
      else if (st === 'leave' || st === 'swap' || (!st && lv.get(r.user_id)?.has(d))) o.excused++;
      else if (st === 'absent') o.absent++;
      else o.open++; // ยังไม่ได้ลงเวร (นับเป็นไม่ได้ปฏิบัติ)
    }
    out.set(r.user_id, o);
  }
  return out;
}

// คะแนนหัวใจ: ถ่วงน้ำหนักเฉพาะด้านที่ครูคนนั้นมีงาน แล้วแปลงเป็นหัวใจ 0–5 ดวง (ครึ่งดวงได้)
export function heartScore(p) {
  let w = 0, s = 0;
  for (const k of Object.keys(WEIGHTS)) if (p[k] != null) { w += WEIGHTS[k]; s += WEIGHTS[k] * p[k]; }
  if (!w) return { score: null, hearts: null };
  const score = Math.round((s / w) * 10) / 10;
  return { score, hearts: Math.round(score / 10) / 2 };
}

async function buildRows(db, term, from, to) {
  const ts = await teacherStats(db, term, from, to);
  const [duty, goods] = await Promise.all([
    dutyStats(db, term, ts.dayList),
    all(db, "SELECT given_by AS id, COUNT(*) AS n FROM good_logs WHERE term_id = ? AND status = 'ok' AND points > 0 AND source = 'teacher' AND on_date BETWEEN ? AND ? GROUP BY given_by", term.id, from, to),
  ]);
  const G = new Map(goods.map((g) => [g.id, g.n]));
  const rows = ts.rows.map((r) => {
    const d = duty.get(r.id) || { need: 0, done: 0, absent: 0, excused: 0, open: 0 };
    const p = {
      period: pct(r.done, r.sched - r.leave - r.subbed),
      hr: pct(r.hrDone, r.hrNeed - r.hrLeave),
      duty: pct(d.done, d.need - d.excused),
    };
    return { id: r.id, name: r.name, code: r.code, grp: r.grp, photo: r.photo, rooms: r.rooms,
      sched: r.sched, done: r.done, leave: r.leave, subbed: r.subbed, missed: r.missed, subFor: r.subFor,
      hrNeed: r.hrNeed, hrDone: r.hrDone, hrLeave: r.hrLeave, duty: d, good: G.get(r.id) || 0, pct: p, ...heartScore(p) };
  });
  return { days: ts.days, rows };
}

// ---------- สรุปหัวใจครู ----------
export async function summary(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null });
  const [from, to] = range(url, term);
  const all_ = url.searchParams.get('all') === '1';
  if (all_) need(isManager(user), 'ดูสรุปของครูทุกคนได้เฉพาะงานเวร / ผู้บริหาร', 403);
  const { days, rows } = await buildRows(db, term, from, to);
  const out = { term, from, to, days, weights: WEIGHTS, can_manage: isManager(user) };
  if (all_) out.rows = rows.filter((r) => r.score != null || r.good || r.subFor);
  else {
    out.me = rows.find((r) => r.id === user.id) || null;
    out.my_duties = await all(db, `SELECT r.weekday, t.id AS duty_id, t.name, t.place, t.starts, t.ends FROM duty_roster r JOIN duty_types t ON t.id = r.duty_id
      WHERE r.term_id = ? AND r.user_id = ? AND t.enabled = 1 ORDER BY r.weekday, t.sort_order`, term.id, user.id);
    out.my_checks = await all(db, `SELECT c.on_date, c.status, c.at_time, c.note, t.name FROM duty_checks c JOIN duty_types t ON t.id = c.duty_id
      WHERE c.user_id = ? AND c.on_date BETWEEN ? AND ? ORDER BY c.on_date DESC LIMIT 60`, user.id, from, to);
  }
  return json(out);
}

// ---------- เวรของวัน ----------
export async function day(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await termOr400(db);
  const date = url.searchParams.get('date') || todayTH();
  need(isDate(date), 'วันที่ไม่ถูกต้อง');
  const [hol, rows] = await Promise.all([
    one(db, 'SELECT label FROM holidays WHERE term_id = ? AND on_date = ?', term.id, date),
    all(db, `SELECT t.id AS duty_id, t.name, t.place, t.starts, t.ends, u.id AS user_id, u.display_name AS teacher, sp.staff_code AS code, sp.photo_url AS photo,
        c.status, c.at_time, c.note, cb.display_name AS checked_by,
        (SELECT l.kind FROM staff_leaves l WHERE l.user_id = u.id AND l.status = 'approved' AND ? BETWEEN l.from_date AND l.to_date LIMIT 1) AS on_leave
      FROM duty_roster r JOIN duty_types t ON t.id = r.duty_id AND t.enabled = 1 JOIN users u ON u.id = r.user_id LEFT JOIN staff_profiles sp ON sp.user_id = u.id
      LEFT JOIN duty_checks c ON c.on_date = ? AND c.duty_id = r.duty_id AND c.user_id = r.user_id LEFT JOIN users cb ON cb.id = c.checked_by
      WHERE r.term_id = ? AND r.weekday = ? ORDER BY t.sort_order, t.id, sp.staff_code`, date, date, term.id, wd(date)),
  ]);
  return json({ date, weekday: wd(date), holiday: hol?.label || null, today: todayTH(), can_manage: isManager(user), rows });
}

export async function check(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const date = b.date || todayTH();
  need(isDate(date) && date <= todayTH() && date >= term.starts_on, 'วันที่ต้องอยู่ในภาคเรียนนี้และไม่เกินวันนี้');
  const dutyId = Number(b.duty_id);
  const uid = Number(b.user_id || user.id);
  need(STATUS.includes(b.status) || b.status === null, 'สถานะไม่ถูกต้อง');
  const mgr = isManager(user);
  if (!mgr) {
    need(uid === user.id, 'ลงเวรได้เฉพาะของตนเอง', 403);
    need(date === todayTH(), 'ลงเวรได้เฉพาะวันนี้ ถ้าลืมให้แจ้งงานเวร', 403);
    need(b.status === 'done', 'ลงได้เฉพาะ "มาปฏิบัติ"', 403);
  }
  const r = await one(db, 'SELECT 1 FROM duty_roster WHERE term_id = ? AND duty_id = ? AND weekday = ? AND user_id = ?', term.id, dutyId, wd(date), uid);
  need(r, 'ไม่มีเวรนี้ในวันดังกล่าว');
  const note = String(b.note || '').trim().slice(0, 200) || null;
  const before = await one(db, 'SELECT status, note FROM duty_checks WHERE on_date = ? AND duty_id = ? AND user_id = ?', date, dutyId, uid);
  if (b.status === null) {
    need(mgr, 'ไม่มีสิทธิ์', 403);
    await run(db, 'DELETE FROM duty_checks WHERE on_date = ? AND duty_id = ? AND user_id = ?', date, dutyId, uid);
  } else {
    const t = !mgr || (b.status === 'done' && date === todayTH()) ? nowHM() : null;
    await run(db, `INSERT INTO duty_checks (on_date, duty_id, user_id, status, at_time, note, checked_by) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(on_date, duty_id, user_id) DO UPDATE SET status = excluded.status, at_time = COALESCE(duty_checks.at_time, excluded.at_time),
        note = excluded.note, checked_by = excluded.checked_by, updated_at = datetime('now')`, date, dutyId, uid, b.status, t, note, user.id);
  }
  await audit(db, user.id, 'duty.check', 'duty_checks', `${date}|${dutyId}|${uid}`, before || undefined, { status: b.status, note });
  return json({ ok: true });
}

// ---------- จัดตารางเวร ----------
export async function setup(env, user) {
  staffOnly(user);
  need(isManager(user), 'สำหรับงานเวร / ผู้บริหาร', 403);
  const db = env.DB;
  const term = await termOr400(db);
  const [types, roster, staff] = await db.batch([
    db.prepare('SELECT * FROM duty_types ORDER BY sort_order, id'),
    db.prepare('SELECT duty_id, weekday, user_id FROM duty_roster WHERE term_id = ?').bind(term.id),
    db.prepare(`SELECT u.id, u.display_name AS name, sp.staff_code AS code, sp.subject_group AS grp FROM users u JOIN staff_profiles sp ON sp.user_id = u.id
      WHERE u.kind = 'staff' AND u.status = 'active' ORDER BY sp.subject_group, sp.staff_code`),
  ]);
  return json({ term, types: types.results, roster: roster.results, staff: staff.results, can_edit: hasRole(user, 'duty') });
}

export async function putTypes(env, req, user) {
  staffOnly(user);
  need(hasRole(user, 'duty', 'director'), 'สำหรับงานเวร', 403);
  const db = env.DB;
  const { types } = await readJson(req);
  need(Array.isArray(types) && types.length <= 40 && types.every((t) => t && typeof t === 'object'), 'รายการเวรไม่ถูกต้อง');
  const seen = new Set();
  const stmts = [];
  types.forEach((t, i) => {
    const name = String(t.name || '').trim().slice(0, 60);
    need(name, 'ต้องมีชื่อเวร');
    need(!seen.has(name), `ชื่อเวรซ้ำ: ${name}`);
    seen.add(name);
    for (const k of ['starts', 'ends']) need(!t[k] || isTime(t[k]), `เวลาไม่ถูกต้อง (${name})`);
    const v = [name, String(t.place || '').trim().slice(0, 80) || null, t.starts || null, t.ends || null, t.enabled === false || t.enabled === 0 ? 0 : 1, i + 1];
    if (t.id) stmts.push(db.prepare('UPDATE duty_types SET name = ?, place = ?, starts = ?, ends = ?, enabled = ?, sort_order = ? WHERE id = ?').bind(...v, Number(t.id)));
    else stmts.push(db.prepare('INSERT INTO duty_types (name, place, starts, ends, enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?)').bind(...v));
  });
  if (stmts.length) await db.batch(stmts);
  await audit(db, user.id, 'duty.types', 'duty_types', null, undefined, { n: types.length });
  return json({ ok: true });
}

export async function putRoster(env, req, user) {
  staffOnly(user);
  need(hasRole(user, 'duty', 'director'), 'สำหรับงานเวร', 403);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const dutyId = Number(b.duty_id);
  const w = Number(b.weekday);
  need(w >= 1 && w <= 7, 'วันไม่ถูกต้อง');
  need(await one(db, 'SELECT 1 FROM duty_types WHERE id = ?', dutyId), 'ไม่พบเวรนี้');
  const ids = [...new Set((b.user_ids || []).map(Number).filter(Boolean))];
  need(ids.length <= 30, 'เวรละไม่เกิน 30 คน');
  if (ids.length) {
    const ok = await all(db, `SELECT id FROM users WHERE kind = 'staff' AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
    need(ok.length === ids.length, 'มีรายชื่อที่ไม่ใช่ครู');
  }
  await db.batch([
    db.prepare('DELETE FROM duty_roster WHERE term_id = ? AND duty_id = ? AND weekday = ?').bind(term.id, dutyId, w),
    ...ids.map((u) => db.prepare('INSERT INTO duty_roster (term_id, duty_id, weekday, user_id) VALUES (?, ?, ?, ?)').bind(term.id, dutyId, w, u)),
  ]);
  await audit(db, user.id, 'duty.roster', 'duty_roster', `${dutyId}|${w}`, undefined, { users: ids });
  return json({ ok: true });
}

const DAYS = { 'จันทร์': 1, 'อังคาร': 2, 'พุธ': 3, 'พฤหัส': 4, 'พฤหัสบดี': 4, 'ศุกร์': 5, 'เสาร์': 6, 'อาทิตย์': 7, 'จ': 1, 'อ': 2, 'พ': 3, 'พฤ': 4, 'ศ': 5 };
export const dayNo = (v) => {
  const s = String(v ?? '').trim().replace(/^วัน/, '').replace(/\.$/, '');
  return /^[1-7]$/.test(s) ? Number(s) : DAYS[s] || null;
};

// นำเข้าตารางเวร: แถวละ ครู 1 คน 1 เวร 1 วัน · replace = ล้างตารางเวรเดิมของภาคเรียนก่อน
export async function importRoster(env, req, user) {
  staffOnly(user);
  need(hasRole(user, 'duty', 'director'), 'สำหรับงานเวร', 403);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const rows = Array.isArray(b.rows) ? b.rows : [];
  need(rows.length && rows.length <= 2000, 'ไฟล์ต้องมี 1–2000 แถว');
  need(rows.every((r) => r && typeof r === 'object' && !Array.isArray(r)), 'ข้อมูลแถวไม่ถูกต้อง');
  const [staff, types] = await Promise.all([
    all(db, "SELECT u.id, u.email, u.display_name, sp.staff_code FROM users u LEFT JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.kind = 'staff'"),
    all(db, 'SELECT id, name FROM duty_types'),
  ]);
  const key = new Map();
  for (const s of staff) {
    if (s.staff_code) key.set(s.staff_code.toLowerCase(), s.id);
    if (s.email) key.set(s.email.toLowerCase(), s.id);
    key.set(s.display_name.replace(/\s+/g, ' ').trim().toLowerCase(), s.id);
  }
  const tmap = new Map(types.map((t) => [t.name.trim(), t.id]));
  const errors = [];
  const out = new Set();
  const newTypes = new Set();
  rows.forEach((r, i) => {
    const t = String(r.teacher || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const uid = key.get(t);
    const w = dayNo(r.day);
    const dn = String(r.duty || '').trim().slice(0, 60);
    if (!uid) errors.push(`แถว ${i + 2}: ไม่พบครู "${r.teacher || ''}"`);
    else if (!w) errors.push(`แถว ${i + 2}: วันไม่ถูกต้อง "${r.day || ''}"`);
    else if (!dn) errors.push(`แถว ${i + 2}: ไม่มีชื่อเวร`);
    else { if (!tmap.has(dn)) newTypes.add(dn); out.add(`${dn}\u0001${w}\u0001${uid}`); }
  });
  if (b.dry_run || errors.length) return json({ ok: !errors.length, dry_run: true, count: out.size, new_types: [...newTypes], errors: errors.slice(0, 50), error_count: errors.length });
  let so = types.length;
  for (const n of newTypes) {
    const r = await run(db, 'INSERT INTO duty_types (name, sort_order) VALUES (?, ?)', n, ++so);
    tmap.set(n, r.meta.last_row_id);
  }
  const stmts = [];
  if (b.replace) stmts.push(db.prepare('DELETE FROM duty_roster WHERE term_id = ?').bind(term.id));
  for (const k of out) {
    const [dn, w, uid] = k.split('\u0001');
    stmts.push(db.prepare('INSERT OR IGNORE INTO duty_roster (term_id, duty_id, weekday, user_id) VALUES (?, ?, ?, ?)').bind(term.id, tmap.get(dn), Number(w), Number(uid)));
  }
  for (const c of chunk(stmts, 80)) await db.batch(c);
  await audit(db, user.id, 'duty.import', 'duty_roster', null, undefined, { count: out.size, replace: !!b.replace, new_types: [...newTypes] });
  return json({ ok: true, count: out.size, new_types: [...newTypes] });
}

// เวรวันนี้ของครูคนนี้ (หน้าแรก)
export async function myToday(db, term, user, date) {
  try {
    return await all(db, `SELECT t.id AS duty_id, t.name, t.place, t.starts, t.ends, c.status, c.at_time
      FROM duty_roster r JOIN duty_types t ON t.id = r.duty_id AND t.enabled = 1
      LEFT JOIN duty_checks c ON c.on_date = ? AND c.duty_id = r.duty_id AND c.user_id = r.user_id
      WHERE r.term_id = ? AND r.user_id = ? AND r.weekday = ? ORDER BY t.sort_order`, date, term.id, user.id, wd(date));
  } catch { return []; }
}
