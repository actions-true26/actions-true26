// งานทะเบียน: ค้นหานักเรียน · เปลี่ยนสถานะ (ย้ายออก/จบ/ออกกลางคัน/กลับมาเรียน) · รายชื่อสำหรับส่งออก
//   นำเข้าจาก DMC ใช้ /api/admin/import/students (เทียบข้อมูลเดิมก่อนนำเข้า)
//   ส่งออกผลการเรียนสำหรับ SGS ใช้ /api/scores/sgs
import { all, one, run, audit, currentTerm } from './db.js';
import { requireRole } from './auth.js';
import { json, need, readJson } from './util.js';

export const STATUS = { active: 'กำลังศึกษา', moved: 'ย้ายออก', graduated: 'จบการศึกษา', left: 'ออกกลางคัน' };

export async function students(env, url, user) {
  requireRole(user, 'admin', 'registrar', 'director');
  const db = env.DB;
  const term = await currentTerm(db);
  const q = String(url.searchParams.get('q') || '').trim().slice(0, 60);
  const st = url.searchParams.get('status') || '';
  const cid = Number(url.searchParams.get('classroom_id')) || null;
  need(!st || STATUS[st], 'สถานะไม่ถูกต้อง');
  const w = [];
  const a = [];
  if (q) { w.push("(s.student_code LIKE ? OR s.first_name LIKE ? OR s.last_name LIKE ? OR (s.first_name || ' ' || s.last_name) LIKE ?)"); a.push(`${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  if (st) { w.push('s.status = ?'); a.push(st); }
  if (cid) { w.push('e.classroom_id = ?'); a.push(cid); }
  const rows = await all(db, `SELECT s.id, s.student_code AS code, s.prefix, s.first_name, s.last_name, s.gender, s.status, c.label AS room, c.grade_code, c.room_no, e.number,
      (SELECT COUNT(*) FROM guardians g WHERE g.student_id = s.id) AS guardians, s.user_id IS NOT NULL AS has_login
    FROM students s LEFT JOIN enrollments e ON e.student_id = s.id AND e.term_id = ? LEFT JOIN classrooms c ON c.id = e.classroom_id
    LEFT JOIN grade_levels gl ON gl.code = c.grade_code
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY s.status != 'active', gl.sort_order, c.room_no, e.number, s.student_code LIMIT ${q || st || cid ? 3000 : 6000}`, term?.id || 0, ...a);
  const counts = await all(db, 'SELECT status, COUNT(*) AS n FROM students GROUP BY status');
  const rooms = term ? await all(db, 'SELECT c.id, c.label FROM classrooms c LEFT JOIN grade_levels gl ON gl.code = c.grade_code WHERE c.term_id = ? ORDER BY gl.sort_order, c.room_no', term.id) : [];
  return json({ term, status: STATUS, counts: Object.fromEntries(counts.map((c) => [c.status, c.n])), rooms, students: rows });
}

export async function setStatus(env, req, user, id) {
  requireRole(user, 'admin', 'registrar');
  const db = env.DB;
  const { status, note } = await readJson(req);
  need(STATUS[status], 'สถานะไม่ถูกต้อง');
  const s = await one(db, 'SELECT id, student_code, status, user_id FROM students WHERE id = ?', id);
  need(s, 'ไม่พบนักเรียน', 404);
  if (s.status === status) return json({ ok: true, same: true });
  await run(db, 'UPDATE students SET status = ? WHERE id = ?', status, id);
  // นักเรียนที่ไม่ได้กำลังศึกษา: ปิดการเข้าระบบของบัญชีนักเรียน (บัญชีผู้ปกครองยังดูประวัติได้)
  if (s.user_id) await run(db, "UPDATE users SET status = ? WHERE id = ? AND kind = 'student'", status === 'active' ? 'active' : 'disabled', s.user_id);
  await audit(db, user.id, 'student.status', 'students', id, { status: s.status }, { status, note: String(note || '').slice(0, 200) || null });
  return json({ ok: true });
}
