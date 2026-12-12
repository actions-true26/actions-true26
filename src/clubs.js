// ชุมนุม (กิจกรรมพัฒนาผู้เรียน) — แทนโปรเจกต์ Club ของระบบเดิม
//   งานกิจกรรม (activity) เปิด/ปิดรับสมัคร สร้าง/นำเข้าชุมนุม จัดนักเรียนเข้าได้ทุกเวลา
//   ครูสร้างชุมนุมของตนได้ (เป็นครูที่ปรึกษา) · นักเรียน/ผู้ปกครองเลือกเองช่วงเปิดรับสมัคร 1 คน 1 ชุมนุม/ภาคเรียน
//   ครูที่ปรึกษาเช็คชื่อรายครั้ง + ประเมิน ผ/มผ (เข้าร่วม 80% ขึ้นไปเสนอ ผ)
import { all, one, run, audit, currentTerm, getSetting, setSetting } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { HttpError, json, need, readJson, isDate, todayTH } from './util.js';
import { notify, familyOf } from './requests.js';

const MANAGE = ['activity', 'director', 'deputy'];
const PASS_PCT = 80;
const PRESENT = [1, 3, 6];
const fullName = (s) => `${s.prefix || ''}${s.first_name} ${s.last_name}`;
const isManager = (u) => hasRole(u, ...MANAGE);
const canEditAll = (u) => hasRole(u, 'activity');

async function termOr400(db) {
  const t = await currentTerm(db);
  need(t, 'ยังไม่มีภาคเรียนปัจจุบัน');
  return t;
}
async function regState(db, term) {
  const s = (await getSetting(db, 'club_reg')) || {};
  const open = s.term_id === term.id && !!s.open && (!s.until || s.until >= new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' '));
  return { open, until: s.term_id === term.id ? s.until || null : null, set: s.term_id === term.id && !!s.open };
}
async function myStudents(db, user) {
  if (user.kind === 'student') return (await all(db, 'SELECT id FROM students WHERE user_id = ?', user.id)).map((r) => r.id);
  if (user.kind === 'guardian') return (await all(db, 'SELECT student_id AS id FROM guardians WHERE user_id = ?', user.id)).map((r) => r.id);
  return [];
}
const CLUB_SQL = `SELECT c.*, (SELECT COUNT(*) FROM club_members m WHERE m.club_id = c.id) AS n,
    (SELECT GROUP_CONCAT(u.display_name, ', ') FROM club_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.club_id = c.id) AS teachers,
    (SELECT GROUP_CONCAT(ct.user_id) FROM club_teachers ct WHERE ct.club_id = c.id) AS tids,
    (SELECT COUNT(*) FROM club_sessions s WHERE s.club_id = c.id) AS sessions
  FROM clubs c`;
const clubOut = (c) => ({ ...c, tids: String(c.tids || '').split(',').filter(Boolean).map(Number), grades: c.grades ? c.grades.split(',') : [], seats: Math.max(0, c.capacity - c.n) });

async function clubFor(db, id, user, write) {
  const c = await one(db, `${CLUB_SQL} WHERE c.id = ?`, id);
  need(c, 'ไม่พบชุมนุม', 404);
  const o = clubOut(c);
  o.mine = o.tids.includes(user.id);
  if (write) need(o.mine || canEditAll(user), 'แก้ไขได้เฉพาะครูที่ปรึกษาชุมนุมหรืองานกิจกรรม', 403);
  else need(o.mine || isManager(user), 'ดูได้เฉพาะครูที่ปรึกษาชุมนุมหรืองานกิจกรรม', 403);
  return o;
}

// ---------- รายการชุมนุม (ทุกบทบาท) ----------
export async function list(env, url, user) {
  requireUser(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null, clubs: [] });
  const clubs = (await all(db, `${CLUB_SQL} WHERE c.term_id = ? ORDER BY c.name`, term.id)).map(clubOut);
  const reg = await regState(db, term);
  const grades = await all(db, 'SELECT code, label FROM grade_levels ORDER BY sort_order');
  const out = { term, reg, clubs, grades, can_manage: isManager(user), can_edit_all: canEditAll(user), can_create: user.kind === 'staff', pass_pct: PASS_PCT };
  if (user.kind === 'staff') {
    out.mine = clubs.filter((c) => c.tids.includes(user.id)).map((c) => c.id);
  } else {
    const ids = await myStudents(db, user);
    out.students = [];
    for (const sid of ids) {
      const s = await one(db, `SELECT s.id, s.prefix, s.first_name, s.last_name, c.label AS classroom, c.grade_code, m.club_id, m.result
          FROM students s LEFT JOIN enrollments e ON e.student_id = s.id AND e.term_id = ? LEFT JOIN classrooms c ON c.id = e.classroom_id
          LEFT JOIN club_members m ON m.student_id = s.id AND m.term_id = ? WHERE s.id = ?`, term.id, term.id, sid);
      if (!s) continue;
      const att = s.club_id ? await memberAtt(db, s.club_id, sid) : null;
      out.students.push({ id: s.id, name: fullName(s), classroom: s.classroom, grade: s.grade_code, club_id: s.club_id, result: s.result, att });
    }
  }
  return json(out);
}

async function memberAtt(db, clubId, sid) {
  const total = (await one(db, 'SELECT COUNT(*) AS n FROM club_sessions WHERE club_id = ?', clubId)).n;
  const rows = await all(db, 'SELECT m.code, COUNT(*) AS n FROM club_marks m JOIN club_sessions s ON s.id = m.session_id WHERE s.club_id = ? AND m.student_id = ? GROUP BY m.code', clubId, sid);
  const ok = rows.filter((r) => PRESENT.includes(r.code)).reduce((a, r) => a + r.n, 0);
  return { of: total, ok, pct: total ? Math.round((ok / total) * 1000) / 10 : null };
}

// ---------- สร้าง/แก้ไขชุมนุม ----------
function readClub(b) {
  const name = String(b.name || '').trim().slice(0, 80);
  need(name, 'กรุณาระบุชื่อชุมนุม');
  const capacity = Number(b.capacity);
  need(Number.isInteger(capacity) && capacity >= 1 && capacity <= 500, 'จำนวนรับต้องเป็น 1-500 คน');
  const grades = [...new Set((Array.isArray(b.grades) ? b.grades : String(b.grades || '').split(/[,\s]+/)).map((g) => String(g).trim()).filter(Boolean))];
  need(['open', 'full', 'closed'].includes(b.status || 'open'), 'สถานะไม่ถูกต้อง');
  return { name, capacity, grades: grades.length ? grades.join(',') : null, detail: String(b.detail || '').trim().slice(0, 400) || null, place: String(b.place || '').trim().slice(0, 80) || null, status: b.status || 'open' };
}
async function teacherIds(db, list) {
  const out = [];
  for (const v of list) {
    const k = String(v).trim();
    if (!k) continue;
    const r = /^\d+$/.test(k) && (await one(db, "SELECT id FROM users WHERE id = ? AND kind = 'staff'", Number(k)))
      || (await one(db, 'SELECT user_id AS id FROM staff_profiles WHERE staff_code = ? COLLATE NOCASE', k))
      || (await one(db, "SELECT id FROM users WHERE kind = 'staff' AND display_name = ?", k));
    need(r, `ไม่พบครู ${k}`);
    out.push(r.id);
  }
  return [...new Set(out)];
}

export async function save(env, req, user) {
  requireUser(user);
  need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const c = readClub(b);
  const gradeCodes = new Set((await all(db, 'SELECT code FROM grade_levels')).map((r) => r.code));
  if (c.grades) need(c.grades.split(',').every((g) => gradeCodes.has(g)), 'ระดับชั้นไม่ถูกต้อง');
  let tids = await teacherIds(db, Array.isArray(b.teachers) ? b.teachers : []);
  if (!canEditAll(user)) tids = [...new Set([user.id, ...tids])];
  need(tids.length, 'ต้องมีครูที่ปรึกษาอย่างน้อย 1 คน');
  const dupe = await one(db, 'SELECT id FROM clubs WHERE term_id = ? AND name = ? AND id != ?', term.id, c.name, Number(b.id) || 0);
  need(!dupe, 'มีชุมนุมชื่อนี้แล้วในภาคเรียนนี้');
  let id = Number(b.id) || 0;
  if (id) {
    const cur = await clubFor(db, id, user, true);
    need(c.capacity >= cur.n, `มีสมาชิกแล้ว ${cur.n} คน จำนวนรับต้องไม่น้อยกว่านี้`);
    await run(db, 'UPDATE clubs SET name = ?, detail = ?, place = ?, capacity = ?, grades = ?, status = ? WHERE id = ?', c.name, c.detail, c.place, c.capacity, c.grades, c.status, id);
  } else {
    id = (await run(db, 'INSERT INTO clubs (term_id, name, detail, place, capacity, grades, status, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', term.id, c.name, c.detail, c.place, c.capacity, c.grades, c.status, user.id)).meta.last_row_id;
  }
  await db.batch([db.prepare('DELETE FROM club_teachers WHERE club_id = ?').bind(id), ...tids.map((t) => db.prepare('INSERT INTO club_teachers (club_id, user_id) VALUES (?, ?)').bind(id, t))]);
  await audit(db, user.id, b.id ? 'club.update' : 'club.create', 'clubs', id, null, { ...c, teachers: tids });
  return json({ ok: true, id });
}

export async function remove(env, user, id) {
  requireUser(user);
  const db = env.DB;
  const c = await clubFor(db, id, user, true);
  need(!c.n, `ชุมนุมนี้มีสมาชิก ${c.n} คน ย้ายสมาชิกออกก่อนจึงลบได้`);
  need(!c.sessions, 'ชุมนุมนี้มีการเช็คชื่อแล้ว ลบไม่ได้ (ตั้งสถานะ "ปิด" แทน)');
  await db.batch([db.prepare('DELETE FROM club_teachers WHERE club_id = ?').bind(id), db.prepare('DELETE FROM clubs WHERE id = ?').bind(id)]);
  await audit(db, user.id, 'club.delete', 'clubs', id, { name: c.name }, null);
  return json({ ok: true });
}

// นำเข้าชุมนุมจากไฟล์ (มีไฟล์ตัวอย่าง): ชื่อชุมนุม, รหัสครูที่ปรึกษา (หลายคนคั่นด้วย ,), จำนวนรับ, ระดับชั้น, สถานที่, รายละเอียด
export async function importClubs(env, req, user) {
  requireUser(user);
  need(canEditAll(user), 'สำหรับงานกิจกรรมพัฒนาผู้เรียน', 403);
  const db = env.DB;
  const term = await termOr400(db);
  const { rows } = await readJson(req);
  need(Array.isArray(rows) && rows.length && rows.length <= 300, 'ไม่มีข้อมูล หรือเกิน 300 แถว');
  need(rows.every((r) => r && typeof r === 'object' && !Array.isArray(r)), 'ข้อมูลแถวไม่ถูกต้อง');
  const gradeMap = new Map((await all(db, 'SELECT code, label FROM grade_levels')).flatMap((g) => [[g.code.toUpperCase(), g.code], [g.label, g.code]]));
  const errors = [];
  const ok = [];
  for (const [i, r] of rows.entries()) {
    const ln = `แถว ${i + 2}`;
    try {
      const grades = String(r.grades || '').split(/[,\s]+/).filter(Boolean).map((g) => { const c = gradeMap.get(g.toUpperCase()) || gradeMap.get(g); need(c, `ไม่รู้จักชั้น ${g}`); return c; });
      const c = readClub({ ...r, capacity: Number(r.capacity || 30), grades });
      const tids = await teacherIds(db, String(r.teachers || '').split(/[,;]+/));
      need(tids.length, 'ต้องมีรหัสครูที่ปรึกษา');
      ok.push({ c, tids });
    } catch (e) { errors.push(`${ln}: ${e.message}`); }
  }
  if (errors.length) throw new HttpError(400, errors.slice(0, 15).join('\n') + (errors.length > 15 ? `\n…อีก ${errors.length - 15} แถว` : ''));
  let created = 0, updated = 0;
  for (const { c, tids } of ok) {
    const cur = await one(db, 'SELECT id FROM clubs WHERE term_id = ? AND name = ?', term.id, c.name);
    let id = cur?.id;
    if (id) { await run(db, 'UPDATE clubs SET detail = ?, place = ?, capacity = MAX(capacity, ?), grades = ? WHERE id = ?', c.detail, c.place, c.capacity, c.grades, id); updated++; }
    else { id = (await run(db, 'INSERT INTO clubs (term_id, name, detail, place, capacity, grades, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)', term.id, c.name, c.detail, c.place, c.capacity, c.grades, user.id)).meta.last_row_id; created++; }
    await db.batch([db.prepare('DELETE FROM club_teachers WHERE club_id = ?').bind(id), ...tids.map((t) => db.prepare('INSERT INTO club_teachers (club_id, user_id) VALUES (?, ?)').bind(id, t))]);
  }
  await audit(db, user.id, 'club.import', 'clubs', null, null, { created, updated });
  return json({ ok: true, created, updated });
}

// ---------- เปิด/ปิดรับสมัคร ----------
export async function setReg(env, req, user) {
  requireUser(user);
  need(canEditAll(user), 'สำหรับงานกิจกรรมพัฒนาผู้เรียน', 403);
  const term = await termOr400(env.DB);
  const b = await readJson(req);
  const until = b.until ? String(b.until).replace('T', ' ').slice(0, 16) : null;
  need(!until || /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(until), 'วันเวลาปิดรับสมัครไม่ถูกต้อง');
  await setSetting(env.DB, 'club_reg', { term_id: term.id, open: !!b.open, until }, user.id);
  return json({ ok: true, reg: await regState(env.DB, term) });
}

// ---------- สมัคร / ย้าย / ถอน ----------
export async function join(env, req, user) {
  requireUser(user);
  const db = env.DB;
  const term = await termOr400(db);
  const b = await readJson(req);
  const sid = Number(b.student_id);
  const clubId = b.club_id == null || b.club_id === '' ? null : Number(b.club_id);
  need(Number.isInteger(sid) && sid > 0, 'เลือกนักเรียน');
  const staffAssign = user.kind === 'staff';
  if (staffAssign) need(canEditAll(user), 'จัดนักเรียนเข้าชุมนุมได้เฉพาะงานกิจกรรม', 403);
  else {
    need((await myStudents(db, user)).includes(sid), 'เลือกชุมนุมได้เฉพาะนักเรียนของบัญชีนี้', 403);
    need((await regState(db, term)).open, 'ยังไม่เปิดรับสมัครชุมนุม หรือปิดรับสมัครแล้ว');
  }
  const stu = await one(db, `SELECT s.prefix, s.first_name, s.last_name, c.grade_code FROM students s JOIN enrollments e ON e.student_id = s.id AND e.term_id = ? JOIN classrooms c ON c.id = e.classroom_id WHERE s.id = ? AND s.status = 'active'`, term.id, sid);
  need(stu, 'นักเรียนไม่มีห้องเรียนในภาคเรียนนี้');
  const cur = await one(db, 'SELECT club_id FROM club_members WHERE term_id = ? AND student_id = ?', term.id, sid);
  if (cur && !staffAssign) {
    const marked = await one(db, 'SELECT 1 FROM club_marks m JOIN club_sessions s ON s.id = m.session_id WHERE s.club_id = ? AND m.student_id = ? LIMIT 1', cur.club_id, sid);
    need(!marked, 'ชุมนุมเดิมเริ่มเช็คชื่อแล้ว ย้ายเองไม่ได้ ติดต่องานกิจกรรม');
  }
  if (clubId === null) {
    need(cur, 'ยังไม่ได้อยู่ชุมนุมใด');
    await run(db, 'DELETE FROM club_members WHERE term_id = ? AND student_id = ?', term.id, sid);
    await audit(db, user.id, 'club.leave', 'club_members', sid, { club_id: cur.club_id }, null);
    return json({ ok: true });
  }
  if (cur?.club_id === clubId) return json({ ok: true, same: true });
  // ล็อกที่นั่ง: เช็คจำนวน + เพิ่มในคำสั่งเดียว กันสมัครพร้อมกันจนเกิน
  const c = await one(db, 'SELECT id, name, capacity, grades, status FROM clubs WHERE id = ? AND term_id = ?', clubId, term.id);
  need(c, 'ไม่พบชุมนุม', 404);
  if (!staffAssign) {
    need(c.status === 'open', 'ชุมนุมนี้ปิดรับสมัคร');
    need(!c.grades || c.grades.split(',').includes(stu.grade_code), 'ชุมนุมนี้ไม่รับระดับชั้นของนักเรียน');
  }
  const force = staffAssign && b.force;
  if (cur) await run(db, 'DELETE FROM club_members WHERE term_id = ? AND student_id = ?', term.id, sid);
  const r = await run(db, `INSERT INTO club_members (term_id, student_id, club_id, joined_by)
      SELECT ?, ?, ?, ? WHERE ? OR (SELECT COUNT(*) FROM club_members WHERE club_id = ?) < ?`, term.id, sid, clubId, user.id, force ? 1 : 0, clubId, c.capacity);
  if (!r.meta.changes) {
    if (cur) await run(db, 'INSERT INTO club_members (term_id, student_id, club_id, joined_by) VALUES (?, ?, ?, ?)', term.id, sid, cur.club_id, user.id);
    throw new HttpError(409, `ชุมนุม${c.name}เต็มแล้ว`, staffAssign ? { needForce: true } : {});
  }
  await audit(db, user.id, 'club.join', 'club_members', sid, cur ? { club_id: cur.club_id } : null, { club_id: clubId });
  if (staffAssign) await notify(db, await familyOf(db, sid), { kind: 'sys', title: `งานกิจกรรมจัด ${fullName(stu)} เข้าชุมนุม${c.name}`, link: '#/club' });
  return json({ ok: true });
}

// ---------- ในชุมนุม: สมาชิก + เช็คชื่อ + ผล ----------
export async function detail(env, url, user, id) {
  requireUser(user);
  const db = env.DB;
  const term = await termOr400(db);
  const c = await clubFor(db, id, user, false);
  const date = isDate(url.searchParams.get('date')) ? url.searchParams.get('date') : todayTH();
  const members = await all(db, `SELECT s.id, s.student_code, s.prefix, s.first_name, s.last_name, cl.label AS classroom, e.number, m.result
      FROM club_members m JOIN students s ON s.id = m.student_id
      LEFT JOIN enrollments e ON e.student_id = s.id AND e.term_id = m.term_id LEFT JOIN classrooms cl ON cl.id = e.classroom_id
     WHERE m.club_id = ? ORDER BY cl.grade_code, cl.room_no, e.number`, id);
  const sessions = await all(db, 'SELECT id, on_date, topic, taken_at FROM club_sessions WHERE club_id = ? ORDER BY on_date', id);
  const marks = await all(db, 'SELECT m.session_id, m.student_id, m.code FROM club_marks m JOIN club_sessions s ON s.id = m.session_id WHERE s.club_id = ?', id);
  const ses = sessions.find((s) => s.on_date === date);
  const byStu = new Map();
  for (const m of marks) { const x = byStu.get(m.student_id) || { ok: 0, n: 0, codes: {} }; x.n++; if (PRESENT.includes(m.code)) x.ok++; x.codes[m.session_id] = m.code; byStu.set(m.student_id, x); }
  const codes = await all(db, 'SELECT code, label, short FROM attendance_codes WHERE enabled = 1 AND code IN (1,2,3,4,5) ORDER BY code');
  return json({
    term, date, club: c, codes, pass_pct: PASS_PCT, sessions,
    today: ses ? { id: ses.id, topic: ses.topic, marks: Object.fromEntries(marks.filter((m) => m.session_id === ses.id).map((m) => [m.student_id, m.code])) } : null,
    members: members.map((s) => {
      const x = byStu.get(s.id) || { ok: 0, codes: {} };
      const pct = sessions.length ? Math.round((x.ok / sessions.length) * 1000) / 10 : null;
      return { id: s.id, code: s.student_code, name: fullName(s), classroom: s.classroom, number: s.number, result: s.result, ok: x.ok, of: sessions.length, pct, suggest: pct == null ? null : pct >= PASS_PCT ? 'ผ' : 'มผ', codes: x.codes };
    }),
  });
}

export async function check(env, req, user, id) {
  requireUser(user);
  const db = env.DB;
  const c = await clubFor(db, id, user, true);
  const b = await readJson(req);
  need(isDate(b.date), 'รูปแบบวันที่ไม่ถูกต้อง');
  need(b.date <= todayTH(), 'เช็คชื่อล่วงหน้าไม่ได้');
  const term = await termOr400(db);
  need(b.date >= term.starts_on && b.date <= term.ends_on, 'วันที่อยู่นอกภาคเรียนปัจจุบัน');
  const marks = Array.isArray(b.marks) ? b.marks : [];
  need(marks.length && marks.length <= 500, 'ไม่มีรายชื่อที่เช็ค');
  const mem = new Set((await all(db, 'SELECT student_id FROM club_members WHERE club_id = ?', id)).map((r) => r.student_id));
  const ok = new Set([1, 2, 3, 4, 5]);
  for (const m of marks) need(mem.has(Number(m.s)) && ok.has(Number(m.c)), 'มีรายชื่อหรือสถานะไม่ถูกต้อง');
  await run(db, `INSERT INTO club_sessions (club_id, on_date, topic, taken_by) VALUES (?, ?, ?, ?)
      ON CONFLICT (club_id, on_date) DO UPDATE SET topic = excluded.topic, taken_by = excluded.taken_by, taken_at = datetime('now')`, id, b.date, String(b.topic || '').trim().slice(0, 120) || null, user.id);
  const sid = (await one(db, 'SELECT id FROM club_sessions WHERE club_id = ? AND on_date = ?', id, b.date)).id;
  const st = db.prepare(`INSERT INTO club_marks (session_id, student_id, code) VALUES (?, ?, ?) ON CONFLICT (session_id, student_id) DO UPDATE SET code = excluded.code`);
  for (let i = 0; i < marks.length; i += 50) await db.batch(marks.slice(i, i + 50).map((m) => st.bind(sid, Number(m.s), Number(m.c))));
  await audit(db, user.id, 'club.check', 'club_sessions', sid, null, { club: c.name, date: b.date, n: marks.length });
  return json({ ok: true, session_id: sid });
}

export async function delSession(env, user, id, sesId) {
  requireUser(user);
  const db = env.DB;
  await clubFor(db, id, user, true);
  const s = await one(db, 'SELECT id, on_date FROM club_sessions WHERE id = ? AND club_id = ?', sesId, id);
  need(s, 'ไม่พบการเช็คชื่อครั้งนี้', 404);
  await db.batch([db.prepare('DELETE FROM club_marks WHERE session_id = ?').bind(sesId), db.prepare('DELETE FROM club_sessions WHERE id = ?').bind(sesId)]);
  await audit(db, user.id, 'club.check.delete', 'club_sessions', sesId, { date: s.on_date }, null);
  return json({ ok: true });
}

export async function results(env, req, user, id) {
  requireUser(user);
  const db = env.DB;
  await clubFor(db, id, user, true);
  const { items } = await readJson(req);
  need(Array.isArray(items) && items.length && items.length <= 500, 'ไม่มีรายการ');
  const mem = new Set((await all(db, 'SELECT student_id FROM club_members WHERE club_id = ?', id)).map((r) => r.student_id));
  for (const it of items) need(mem.has(Number(it.s)) && ['ผ', 'มผ', '', null].includes(it.r ?? null), 'ข้อมูลผลประเมินไม่ถูกต้อง');
  const st = db.prepare("UPDATE club_members SET result = ?, result_by = ?, result_at = datetime('now') WHERE club_id = ? AND student_id = ?");
  for (let i = 0; i < items.length; i += 50) await db.batch(items.slice(i, i + 50).map((it) => st.bind(it.r || null, user.id, id, Number(it.s))));
  await audit(db, user.id, 'club.result', 'club_members', id, null, { n: items.length });
  return json({ ok: true });
}

// ---------- รายงานงานกิจกรรม: ใครยังไม่มีชุมนุม / สรุปผล ----------
export async function report(env, user) {
  requireUser(user);
  need(isManager(user), 'สำหรับงานกิจกรรมและผู้บริหาร', 403);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null, rooms: [], none: [] });
  const rooms = await all(db, `SELECT c.id, c.label, COUNT(e.student_id) AS n, COUNT(m.student_id) AS joined,
      SUM(CASE WHEN m.result = 'ผ' THEN 1 ELSE 0 END) AS pass, SUM(CASE WHEN m.result = 'มผ' THEN 1 ELSE 0 END) AS fail
    FROM classrooms c LEFT JOIN enrollments e ON e.classroom_id = c.id JOIN students s ON s.id = e.student_id AND s.status = 'active'
    LEFT JOIN club_members m ON m.student_id = e.student_id AND m.term_id = c.term_id
    WHERE c.term_id = ? GROUP BY c.id ORDER BY c.grade_code, c.room_no`, term.id);
  const none = await all(db, `SELECT s.id, s.student_code, s.prefix, s.first_name, s.last_name, c.label AS classroom, e.number
    FROM enrollments e JOIN students s ON s.id = e.student_id AND s.status = 'active' JOIN classrooms c ON c.id = e.classroom_id
    WHERE e.term_id = ? AND NOT EXISTS (SELECT 1 FROM club_members m WHERE m.term_id = e.term_id AND m.student_id = e.student_id)
    ORDER BY c.grade_code, c.room_no, e.number LIMIT 2000`, term.id);
  return json({ term, rooms, none: none.map((s) => ({ id: s.id, code: s.student_code, name: fullName(s), classroom: s.classroom, number: s.number })) });
}
