// คำร้องลา / ขอออกนอกโรงเรียนของนักเรียน + การแจ้งเตือน (กระดิ่ง)
//   ผู้ปกครอง/นักเรียนยื่น → ครูประจำชั้นอนุมัติ (ฝ่ายปกครอง/ผู้บริหารอนุมัติแทนได้)
//   ลาที่อนุมัติแล้ว: หน้าเช็คชื่อเติม "ลากิจ/ลาป่วย" ให้คนนั้นอัตโนมัติ (ครูยังแก้ได้)
//   ขอออก: ประตู/ฝ่ายปกครองกด "ออกแล้ว" / "กลับแล้ว" ผู้ปกครองได้รับแจ้งทุกขั้น
import { all, one, run, audit, currentTerm } from './db.js';
import { requireUser } from './auth.js';
import { unreadCount as chatUnread } from './chat.js';
import { json, need, readJson, isDate, isTime, todayTH, addDays } from './util.js';

export const REQ_KINDS = { sick: 'ลาป่วย', personal: 'ลากิจ', exit: 'ขอออกนอกโรงเรียน' };
export const REQ_CODE = { sick: 5, personal: 4 };
const OFFICE = ['admin', 'director', 'deputy', 'discipline'];
const GATE = ['admin', 'director', 'deputy', 'discipline', 'gate'];
const has = (u, list) => (u.roles || []).some((r) => list.includes(r));
const fullName = (s) => `${s.prefix || ''}${s.first_name} ${s.last_name}`;

// ---------- การแจ้งเตือน ----------
export async function notify(db, userIds, { kind, title, body = null, link = null }) {
  const ids = [...new Set((userIds || []).filter((x) => Number.isInteger(x) && x > 0))];
  if (!ids.length) return;
  const st = db.prepare('INSERT INTO notifications (user_id, kind, title, body, link) VALUES (?, ?, ?, ?, ?)');
  for (let i = 0; i < ids.length; i += 50) await db.batch(ids.slice(i, i + 50).map((u) => st.bind(u, kind, String(title).slice(0, 140), body ? String(body).slice(0, 300) : null, link)));
}
// ผู้ใช้ทุกคนที่ควรรู้เรื่องของนักเรียนคนนี้ (บัญชีนักเรียน + ผู้ปกครองทุกคน)
export async function familyOf(db, studentId) {
  const s = await one(db, 'SELECT user_id FROM students WHERE id = ?', studentId);
  const g = await all(db, 'SELECT user_id FROM guardians WHERE student_id = ?', studentId);
  return [s?.user_id, ...g.map((r) => r.user_id)].filter(Boolean);
}
async function homeroomOf(db, studentId) {
  const term = await currentTerm(db);
  if (!term) return { room: null, teachers: [] };
  const room = await one(db, 'SELECT c.id, c.label, e.number FROM enrollments e JOIN classrooms c ON c.id = e.classroom_id WHERE e.student_id = ? AND e.term_id = ?', studentId, term.id);
  const teachers = room ? (await all(db, 'SELECT user_id FROM classroom_teachers WHERE classroom_id = ?', room.id)).map((r) => r.user_id) : [];
  return { room, teachers };
}

export async function notiList(env, url, user) {
  requireUser(user);
  const items = await all(env.DB, 'SELECT id, kind, title, body, link, created_at, read_at FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 60', user.id);
  const unread = (await one(env.DB, 'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', user.id)).n;
  return json({ items, unread });
}
export async function notiCount(env, user) {
  requireUser(user);
  const n = (await one(env.DB, 'SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', user.id)).n;
  // ล้างของเก่าเกิน 90 วันทีละน้อย (ไม่ต้องตั้งงานตามเวลา)
  if (Math.random() < 0.02) await run(env.DB, "DELETE FROM notifications WHERE created_at < datetime('now', '-90 days')");
  return json({ unread: n, chat: await chatUnread(env.DB, user.id) });
}
export async function notiRead(env, req, user) {
  requireUser(user);
  const b = await readJson(req);
  if (b.all) await run(env.DB, "UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL", user.id);
  else {
    const ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isInteger).slice(0, 100);
    need(ids.length, 'ไม่มีรายการ');
    await run(env.DB, `UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL AND id IN (${ids.map(() => '?').join(',')})`, user.id, ...ids);
  }
  return json({ ok: true });
}

// ---------- คำร้องของนักเรียน ----------
const REQ_SQL = `SELECT r.*, s.student_code, s.prefix, s.first_name, s.last_name, c.id AS classroom_id, c.label AS classroom, e.number,
    uc.display_name AS by_name, uc.kind AS by_kind, ur.display_name AS rev_name, uo.display_name AS out_name, ub.display_name AS back_name
  FROM student_requests r JOIN students s ON s.id = r.student_id
  LEFT JOIN enrollments e ON e.student_id = s.id AND e.term_id = (SELECT id FROM academic_terms WHERE is_current = 1 ORDER BY year_be DESC, term_no DESC LIMIT 1)
  LEFT JOIN classrooms c ON c.id = e.classroom_id
  JOIN users uc ON uc.id = r.created_by LEFT JOIN users ur ON ur.id = r.reviewed_by
  LEFT JOIN users uo ON uo.id = r.out_by LEFT JOIN users ub ON ub.id = r.back_by`;
const rowOut = (r) => ({ ...r, name: fullName(r), kind_label: REQ_KINDS[r.kind], slots: r.slots ? r.slots.split(',').map(Number) : [] });

async function myStudents(db, user) {
  if (user.kind === 'student') return (await all(db, 'SELECT id FROM students WHERE user_id = ?', user.id)).map((r) => r.id);
  if (user.kind === 'guardian') return (await all(db, 'SELECT student_id AS id FROM guardians WHERE user_id = ?', user.id)).map((r) => r.id);
  return [];
}
async function canAct(db, user, r, action) {
  if (action === 'cancel') return r.created_by === user.id || (await myStudents(db, user)).includes(r.student_id);
  if (user.kind !== 'staff') return false;
  if (action === 'out' || action === 'back') return has(user, GATE) || (await homeroomOf(db, r.student_id)).teachers.includes(user.id);
  return has(user, OFFICE) || (await homeroomOf(db, r.student_id)).teachers.includes(user.id);
}

function readBody(b) {
  const kind = String(b.kind || '');
  need(REQ_KINDS[kind], 'เลือกประเภทคำร้อง');
  const reason = String(b.reason || '').trim().slice(0, 200);
  need(reason, 'กรุณาระบุเหตุผล');
  const from = String(b.from_date || '');
  const to = kind === 'exit' ? from : String(b.to_date || from);
  need(isDate(from) && isDate(to), 'รูปแบบวันที่ไม่ถูกต้อง');
  need(to >= from, 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
  need(to <= addDays(from, 30), 'ลาได้ครั้งละไม่เกิน 30 วัน');
  need(from >= addDays(todayTH(), -7), 'ยื่นย้อนหลังได้ไม่เกิน 7 วัน');
  need(from <= addDays(todayTH(), 60), 'ยื่นล่วงหน้าได้ไม่เกิน 60 วัน');
  const out = { kind, reason, from, to, slots: null, exit_time: null, return_time: null, pickup: null };
  if (kind === 'exit') {
    need(isTime(b.exit_time), 'ระบุเวลาออก');
    need(!b.return_time || isTime(b.return_time), 'เวลากลับไม่ถูกต้อง');
    need(!b.return_time || b.return_time > b.exit_time, 'เวลากลับต้องหลังเวลาออก');
    out.exit_time = b.exit_time;
    out.return_time = b.return_time || null;
    out.pickup = String(b.pickup || '').trim().slice(0, 80) || null;
  } else {
    const slots = [...new Set((Array.isArray(b.slots) ? b.slots : []).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 12))].sort((a, c) => a - c);
    out.slots = slots.length && from === to ? slots.join(',') : null;
  }
  return out;
}

export async function create(env, req, user) {
  requireUser(user);
  const db = env.DB;
  const body = await readJson(req);
  const sid = Number(body.student_id);
  need(Number.isInteger(sid) && sid > 0, 'เลือกนักเรียน');
  const { room, teachers } = await homeroomOf(db, sid);
  if (user.kind === 'staff') need(teachers.includes(user.id) || has(user, OFFICE), 'ยื่นแทนได้เฉพาะครูประจำชั้นหรือฝ่ายปกครอง', 403);
  else need((await myStudents(db, user)).includes(sid), 'ยื่นคำร้องได้เฉพาะนักเรียนของบัญชีนี้', 403);
  const b = readBody(body);
  const dup = await one(db, "SELECT id FROM student_requests WHERE student_id = ? AND kind = ? AND status IN ('pending','approved','out') AND from_date <= ? AND to_date >= ?", sid, b.kind, b.to, b.from);
  need(!dup, 'มีคำร้องประเภทนี้ทับช่วงวันที่นี้แล้ว');
  // ครูประจำชั้น/ฝ่ายปกครองยื่นแทน = อนุมัติในตัว
  const auto = user.kind === 'staff';
  const r = await run(db, `INSERT INTO student_requests (student_id, kind, reason, from_date, to_date, slots, exit_time, return_time, pickup, status, created_by, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ${auto ? "datetime('now')" : 'NULL'})`,
    sid, b.kind, b.reason, b.from, b.to, b.slots, b.exit_time, b.return_time, b.pickup, auto ? 'approved' : 'pending', user.id, auto ? user.id : null);
  const id = r.meta.last_row_id;
  await audit(db, user.id, 'request.create', 'student_requests', id, null, { ...b, student_id: sid });
  const s = await one(db, 'SELECT prefix, first_name, last_name FROM students WHERE id = ?', sid);
  const when = b.from === b.to ? b.from : `${b.from} ถึง ${b.to}`;
  if (auto) await notify(db, await familyOf(db, sid), { kind: 'req', title: `ครูบันทึก${REQ_KINDS[b.kind]}ให้ ${fullName(s)}`, body: `${when} · ${b.reason}`, link: '#/req' });
  else await notify(db, teachers, { kind: 'req', title: `คำร้อง${REQ_KINDS[b.kind]} ${fullName(s)} ${room ? room.label : ''}`, body: `${when}${b.exit_time ? ` เวลา ${b.exit_time}` : ''} · ${b.reason}`, link: '#/req?t=hr' });
  return json({ ok: true, id, status: auto ? 'approved' : 'pending' });
}

export async function list(env, url, user) {
  requireUser(user);
  const db = env.DB;
  const scope = url.searchParams.get('scope') || (user.kind === 'staff' ? 'hr' : 'mine');
  const today = todayTH();
  const term = await currentTerm(db);
  let rows = [];
  const out = { scope, today, kinds: REQ_KINDS, can_office: has(user, OFFICE), can_gate: has(user, GATE) };
  if (scope === 'mine') {
    const ids = await myStudents(db, user);
    out.students = ids.length ? (await all(db, `SELECT id, prefix, first_name, last_name FROM students WHERE id IN (${ids.map(() => '?').join(',')})`, ...ids)).map((s) => ({ id: s.id, name: fullName(s) })) : [];
    if (ids.length) rows = await all(db, `${REQ_SQL} WHERE r.student_id IN (${ids.map(() => '?').join(',')}) ORDER BY r.id DESC LIMIT 100`, ...ids);
  } else {
    need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403);
    const myRooms = term ? (await all(db, 'SELECT c.id, c.label FROM classroom_teachers ct JOIN classrooms c ON c.id = ct.classroom_id WHERE ct.user_id = ? AND c.term_id = ?', user.id, term.id)) : [];
    out.rooms = myRooms;
    if (scope === 'hr') {
      const all_ = has(user, OFFICE) && url.searchParams.get('all') === '1';
      if (!all_ && !myRooms.length) { out.items = []; out.note = 'ท่านไม่ได้เป็นครูประจำชั้นในภาคเรียนนี้'; return json(out); }
      const w = all_ ? '1=1' : `c.id IN (${myRooms.map(() => '?').join(',')})`;
      rows = await all(db, `${REQ_SQL} WHERE ${w} AND (r.status = 'pending' OR r.to_date >= ?) ORDER BY r.status != 'pending', r.from_date DESC, r.id DESC LIMIT 200`, ...(all_ ? [] : myRooms.map((r) => r.id)), addDays(today, -14));
      if (term && myRooms.length && !all_) {
        out.students = await all(db, `SELECT s.id, s.prefix, s.first_name, s.last_name, e.number, c.label AS classroom FROM enrollments e JOIN students s ON s.id = e.student_id JOIN classrooms c ON c.id = e.classroom_id
           WHERE e.classroom_id IN (${myRooms.map(() => '?').join(',')}) AND s.status = 'active' ORDER BY c.label, e.number`, ...myRooms.map((r) => r.id));
        out.students = out.students.map((s) => ({ id: s.id, name: fullName(s), number: s.number, classroom: s.classroom }));
      }
    } else if (scope === 'gate') {
      need(has(user, GATE), 'สำหรับงานประตู/ฝ่ายปกครอง', 403);
      const date = isDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today;
      out.date = date;
      rows = await all(db, `${REQ_SQL} WHERE r.kind = 'exit' AND r.from_date = ? AND r.status IN ('pending','approved','out','back') ORDER BY r.exit_time, r.id`, date);
    } else need(false, 'ไม่รู้จักมุมมองนี้');
  }
  out.items = rows.map(rowOut);
  for (const it of out.items) it.acts = await actsFor(db, user, it);
  return json(out);
}

async function actsFor(db, user, r) {
  const a = [];
  if (r.status === 'pending') {
    if (await canAct(db, user, r, 'approve')) a.push('approve', 'reject');
    if (await canAct(db, user, r, 'cancel')) a.push('cancel');
  } else if (r.status === 'approved') {
    if (r.kind === 'exit' && r.from_date === todayTH() && (await canAct(db, user, r, 'out'))) a.push('out');
    if (r.from_date >= todayTH() && ((await canAct(db, user, r, 'cancel')) || (user.kind === 'staff' && (await canAct(db, user, r, 'approve'))))) a.push('cancel');
  } else if (r.status === 'out' && r.return_time && (await canAct(db, user, r, 'back'))) a.push('back');
  return a;
}

export async function act(env, req, user, id) {
  requireUser(user);
  const db = env.DB;
  const { action, note } = await readJson(req);
  const r = await one(db, `${REQ_SQL} WHERE r.id = ?`, id);
  need(r, 'ไม่พบคำร้อง', 404);
  const acts = await actsFor(db, user, r);
  need(acts.includes(action), action === 'out' && r.from_date !== todayTH() ? 'บันทึกออกได้เฉพาะวันที่ขอออก' : 'ทำรายการนี้ไม่ได้ในสถานะปัจจุบัน', 409);
  const n = String(note || '').trim().slice(0, 200) || null;
  const set = {
    approve: ["status = 'approved', reviewed_by = ?, reviewed_at = datetime('now'), review_note = ?", [user.id, n]],
    reject: ["status = 'rejected', reviewed_by = ?, reviewed_at = datetime('now'), review_note = ?", [user.id, n]],
    cancel: ["status = 'cancelled', review_note = COALESCE(?, review_note)", [n]],
    out: ["status = ?, out_by = ?, out_at = datetime('now')", [r.return_time ? 'out' : 'back', user.id]],
    back: ["status = 'back', back_by = ?, back_at = datetime('now')", [user.id]],
  }[action];
  need(action !== 'reject' || n, 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
  await run(db, `UPDATE student_requests SET ${set[0]} WHERE id = ? AND status = ?`, ...set[1], id, r.status);
  await audit(db, user.id, `request.${action}`, 'student_requests', id, { status: r.status }, { action, note: n });
  const nm = fullName(r);
  const msg = {
    approve: [`อนุมัติ${REQ_KINDS[r.kind]}แล้ว · ${nm}`, n],
    reject: [`ไม่อนุมัติ${REQ_KINDS[r.kind]} · ${nm}`, n],
    cancel: [`ยกเลิก${REQ_KINDS[r.kind]} · ${nm}`, n],
    out: [`${nm} ออกจากโรงเรียนแล้ว`, `บันทึกโดย ${user.display_name}`],
    back: [`${nm} กลับเข้าโรงเรียนแล้ว`, `บันทึกโดย ${user.display_name}`],
  }[action];
  const fam = await familyOf(db, r.student_id);
  const { teachers } = await homeroomOf(db, r.student_id);
  const to = action === 'cancel' ? [...teachers, ...fam] : action === 'out' || action === 'back' ? [...fam, ...teachers] : [...fam, r.created_by];
  await notify(db, to.filter((u) => u !== user.id), { kind: 'req', title: msg[0], body: msg[1], link: '#/req' });
  return json({ ok: true });
}

// ใช้ในหน้าเช็คชื่อ: นักเรียนที่ลาอนุมัติแล้วในวัน/คาบนี้ → code ที่ควรเติม
export async function leavesFor(db, classroomId, date, slot) {
  const rows = await all(db, `SELECT r.student_id, r.kind, r.slots, r.reason, r.exit_time, r.status FROM student_requests r
      JOIN enrollments e ON e.student_id = r.student_id AND e.classroom_id = ?
     WHERE r.from_date <= ? AND r.to_date >= ? AND r.status IN ('approved','out','back')`, classroomId, date, date);
  const out = {};
  for (const r of rows) {
    if (r.kind === 'exit') { out[r.student_id] = { kind: 'exit', label: `ขอออก ${r.exit_time || ''}`, reason: r.reason, status: r.status }; continue; }
    if (r.slots && !r.slots.split(',').map(Number).includes(slot)) continue;
    out[r.student_id] = { kind: r.kind, code: REQ_CODE[r.kind], label: REQ_KINDS[r.kind], reason: r.reason };
  }
  return out;
}
