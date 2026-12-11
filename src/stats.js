// สรุปเช็คชื่อแบบแดชบอร์ดของระบบเดิม (Dashboard.html ของ Actions2026)
// คำนวณด้วย GROUP BY ไม่กี่คำสั่ง เพื่อไม่ให้เกินเวลาของ Worker แม้มีนักเรียนหลายพันคน
import { all, one, currentTerm } from './db.js';
import { requireUser } from './auth.js';
import { json, need, isDate, todayTH } from './util.js';

const staffOnly = (user) => {
  requireUser(user);
  need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403);
};
const wd = (d) => { const x = new Date(d + 'T00:00:00Z').getUTCDay(); return x === 0 ? 7 : x; };

// ภาพรวมวันเดียว + สะสมทั้งภาคเรียนถึงวันนั้น (เสาธง และรายคาบ)
export async function overview(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null });
  const date = url.searchParams.get('date') || todayTH();
  need(isDate(date), 'วันที่ไม่ถูกต้อง');
  const [rooms, grades, slots, day, cum, days, per, tt, hol] = await db.batch([
    db.prepare(`SELECT c.id, c.label, c.grade_code AS grade, c.room_no,
                       (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.classroom_id = c.id AND e.term_id = c.term_id AND s.status = 'active') AS total
                  FROM classrooms c LEFT JOIN grade_levels gl ON gl.code = c.grade_code
                 WHERE c.term_id = ? ORDER BY gl.sort_order, c.room_no`).bind(term.id),
    db.prepare('SELECT code, label FROM grade_levels ORDER BY sort_order'),
    db.prepare('SELECT slot, label, starts, ends FROM period_slots WHERE term_id = ? ORDER BY slot').bind(term.id),
    // เสาธงวันนี้ รายห้อง × สถานะ
    db.prepare(`SELECT a.classroom_id AS cid, a.taken_at, u.display_name AS by, m.code, COUNT(m.student_id) AS n
                  FROM attendance_sessions a LEFT JOIN users u ON u.id = a.taken_by LEFT JOIN attendance_marks m ON m.session_id = a.id
                 WHERE a.on_date = ? AND a.slot = 0 GROUP BY a.classroom_id, m.code`).bind(date),
    // เสาธงสะสมทั้งภาคเรียน รายห้อง × สถานะ
    db.prepare(`SELECT a.classroom_id AS cid, m.code, COUNT(*) AS n
                  FROM attendance_sessions a JOIN attendance_marks m ON m.session_id = a.id
                 WHERE a.slot = 0 AND a.on_date BETWEEN ? AND ? GROUP BY a.classroom_id, m.code`).bind(term.starts_on, date),
    db.prepare(`SELECT COUNT(DISTINCT on_date) AS n FROM attendance_sessions WHERE slot = 0 AND on_date BETWEEN ? AND ?`).bind(term.starts_on, date),
    // รายคาบของวันนี้
    db.prepare(`SELECT a.classroom_id AS cid, a.slot, u.display_name AS by,
                       SUM(CASE WHEN m.code = 2 THEN 1 ELSE 0 END) AS absent, SUM(CASE WHEN m.code IN (3, 7) THEN 1 ELSE 0 END) AS late, COUNT(m.student_id) AS n
                  FROM attendance_sessions a LEFT JOIN users u ON u.id = a.taken_by LEFT JOIN attendance_marks m ON m.session_id = a.id
                 WHERE a.on_date = ? AND a.slot > 0 GROUP BY a.id`).bind(date),
    db.prepare(`SELECT t.classroom_id AS cid, t.slot, sb.code, sb.name, u.display_name AS teacher
                  FROM timetable_entries t LEFT JOIN subjects sb ON sb.id = t.subject_id LEFT JOIN users u ON u.id = t.teacher_id
                 WHERE t.term_id = ? AND t.weekday = ?`).bind(term.id, wd(date)),
    db.prepare('SELECT label FROM holidays WHERE term_id = ? AND on_date = ?').bind(term.id, date),
  ]);
  const pack = (rows) => {
    const o = {};
    for (const r of rows) { const x = (o[r.cid] ||= { c: {} }); if (r.code != null) x.c[r.code] = r.n; if (r.by) { x.by = r.by; x.at = r.taken_at; } }
    return o;
  };
  return json({
    term, date, weekday: wd(date), holiday: hol.results[0]?.label || null,
    rooms: rooms.results, grades: grades.results, slots: slots.results,
    day: pack(day.results), cum: pack(cum.results), days: days.results[0]?.n || 0,
    periods: per.results, timetable: tt.results,
  });
}

// สรุปเสาธงสะสมรายนักเรียน (แท็บ "ขาดเข้าแถว" และค้นหารายบุคคล)
export async function students(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ rows: [] });
  const to = url.searchParams.get('to') || todayTH();
  need(isDate(to), 'วันที่ไม่ถูกต้อง');
  const [list, marks] = await db.batch([
    db.prepare(`SELECT s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, s.photo_url AS photo,
                       c.id AS cid, c.label AS room, e.number AS no
                  FROM enrollments e JOIN students s ON s.id = e.student_id JOIN classrooms c ON c.id = e.classroom_id LEFT JOIN grade_levels gl ON gl.code = c.grade_code
                 WHERE e.term_id = ? AND s.status = 'active' ORDER BY gl.sort_order, c.room_no, e.number`).bind(term.id),
    db.prepare(`SELECT m.student_id AS sid, m.code, COUNT(*) AS n
                  FROM attendance_sessions a JOIN attendance_marks m ON m.session_id = a.id
                 WHERE a.slot = 0 AND a.on_date BETWEEN ? AND ? GROUP BY m.student_id, m.code`).bind(term.starts_on, to),
  ]);
  const by = new Map();
  for (const r of marks.results) { const o = by.get(r.sid) || {}; o[r.code] = r.n; by.set(r.sid, o); }
  return json({ term, to, rows: list.results.map((s) => ({ ...s, c: by.get(s.id) || {} })) });
}
