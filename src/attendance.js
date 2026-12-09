// เช็กชื่อ: ช่วง 0 = เข้าแถว, 1-12 = คาบ  (แทนรหัสเซลล์ j6A1B2 ของระบบเดิม)
import { all, one, run, audit, currentTerm } from './db.js';
import { hasRole, requireUser } from './auth.js';
import { HttpError, json, need, readJson, isDate, todayTH } from './util.js';
import { listClassrooms } from './admin.js';

async function isHomeroomTeacher(db, userId, classroomId) {
  return !!(await one(db, 'SELECT 1 FROM classroom_teachers WHERE classroom_id = ? AND user_id = ?', classroomId, userId));
}

// เข้าแถว: ครูประจำชั้น/งานกิจการนักเรียน/ผู้ดูแล   คาบเรียน: ครูทุกคน (ยังไม่มีตารางสอนในรุ่นนี้)
async function canMark(db, user, classroomId, slot) {
  if (hasRole(user, 'discipline')) return true;
  if (slot === 0) return isHomeroomTeacher(db, user.id, classroomId);
  return user.roles.includes('teacher');
}

export async function me(env, user) {
  requireUser(user);
  const term = await currentTerm(env.DB);
  const homerooms = term
    ? await all(
        env.DB,
        'SELECT c.id, c.label FROM classroom_teachers ct JOIN classrooms c ON c.id = ct.classroom_id WHERE ct.user_id = ? AND c.term_id = ?',
        user.id,
        term.id,
      )
    : [];
  return json({ user, term, homerooms, today: todayTH() });
}

export async function classrooms(env, user) {
  requireUser(user);
  const term = await currentTerm(env.DB);
  if (!term) return json({ term: null, classrooms: [] });
  const list = await listClassrooms(env, term.id);
  const mine = new Set((await all(env.DB, 'SELECT classroom_id FROM classroom_teachers WHERE user_id = ?', user.id)).map((r) => r.classroom_id));
  const slots = await all(env.DB, 'SELECT slot, label, starts, ends FROM period_slots WHERE term_id = ? ORDER BY slot', term.id);
  return json({ term, slots, classrooms: list.map((c) => ({ ...c, mine: mine.has(c.id) })) });
}

export async function sheet(env, url, user) {
  requireUser(user);
  const classroomId = Number(url.searchParams.get('classroom_id'));
  const date = url.searchParams.get('date') || todayTH();
  const slot = Number(url.searchParams.get('slot') || 0);
  need(classroomId && isDate(date) && Number.isInteger(slot), 'ข้อมูลไม่ครบ');
  const room = await one(env.DB, 'SELECT c.*, t.id AS term_id FROM classrooms c JOIN academic_terms t ON t.id = c.term_id WHERE c.id = ?', classroomId);
  need(room, 'ไม่พบห้องเรียน', 404);

  const students = await all(
    env.DB,
    `SELECT s.id, s.student_code, s.prefix, s.first_name, s.last_name, e.number
       FROM enrollments e JOIN students s ON s.id = e.student_id
      WHERE e.classroom_id = ? AND s.status = 'active'
      ORDER BY e.number IS NULL, e.number, s.student_code`,
    classroomId,
  );
  const session = await one(env.DB, 'SELECT id, taken_by, taken_at FROM attendance_sessions WHERE classroom_id = ? AND on_date = ? AND slot = ?', classroomId, date, slot);
  const marks = session ? await all(env.DB, 'SELECT student_id, code, note FROM attendance_marks WHERE session_id = ?', session.id) : [];
  const holiday = await one(env.DB, 'SELECT label FROM holidays WHERE term_id = ? AND on_date = ?', room.term_id, date);
  const codes = await all(env.DB, 'SELECT code, label, short, counts_as FROM attendance_codes WHERE enabled = 1 ORDER BY code');
  return json({
    classroom: { id: room.id, label: room.label },
    date,
    slot,
    holiday: holiday?.label || null,
    can_mark: await canMark(env.DB, user, classroomId, slot),
    session,
    codes,
    students,
    marks,
  });
}

// รับชุดการเช็กชื่อ (ส่งซ้ำได้ ไม่ซ้อน): ops = [{op_id, classroom_id, date, slot, student_id, code, note}]
export async function submitOps(env, request, user) {
  requireUser(user);
  const { ops } = await readJson(request);
  need(Array.isArray(ops) && ops.length <= 500, 'ส่งได้ครั้งละไม่เกิน 500 รายการ');
  const codes = new Set((await all(env.DB, 'SELECT code FROM attendance_codes WHERE enabled = 1')).map((c) => c.code));
  const allowed = new Map();
  const sessions = new Map();
  const touched = new Map();
  const results = [];

  for (const op of ops) {
    const key = `${op.classroom_id}|${op.date}|${op.slot}`;
    try {
      need(typeof op.op_id === 'string' && op.op_id.length >= 8 && op.op_id.length <= 64, 'op_id ไม่ถูกต้อง');
      need(isDate(op.date) && Number.isInteger(op.slot) && op.slot >= 0 && op.slot <= 12, 'วันหรือคาบไม่ถูกต้อง');
      need(codes.has(Number(op.code)), 'สถานะไม่ถูกต้อง');
      if (!allowed.has(key)) allowed.set(key, await canMark(env.DB, user, Number(op.classroom_id), op.slot));
      if (!allowed.get(key)) throw new HttpError(403, 'ไม่มีสิทธิ์เช็กชื่อห้อง/คาบนี้');

      const enrolled = await one(env.DB, 'SELECT 1 FROM enrollments WHERE student_id = ? AND classroom_id = ?', op.student_id, op.classroom_id);
      need(enrolled, 'นักเรียนไม่อยู่ในห้องนี้');
      const fresh = await run(env.DB, 'INSERT OR IGNORE INTO applied_ops (op_id) VALUES (?)', op.op_id);
      if (!fresh.meta.changes) {
        results.push({ op_id: op.op_id, status: 'duplicate' });
        continue;
      }

      if (!sessions.has(key)) {
        await run(
          env.DB,
          'INSERT OR IGNORE INTO attendance_sessions (classroom_id, on_date, slot, taken_by) VALUES (?, ?, ?, ?)',
          op.classroom_id, op.date, op.slot, user.id,
        );
        const s = await one(env.DB, 'SELECT id FROM attendance_sessions WHERE classroom_id = ? AND on_date = ? AND slot = ?', op.classroom_id, op.date, op.slot);
        sessions.set(key, s.id);
      }
      await run(
        env.DB,
        `INSERT INTO attendance_marks (session_id, student_id, code, note, marked_by, client_op_id) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, student_id) DO UPDATE SET code = excluded.code, note = excluded.note,
           marked_by = excluded.marked_by, marked_at = datetime('now'), client_op_id = excluded.client_op_id`,
        sessions.get(key), op.student_id, Number(op.code), op.note ? String(op.note).slice(0, 200) : null, user.id, op.op_id,
      );
      touched.set(sessions.get(key), (touched.get(sessions.get(key)) || 0) + 1);
      results.push({ op_id: op.op_id, status: 'ok' });
    } catch (e) {
      results.push({ op_id: op.op_id, status: 'error', error: e.message });
    }
  }
  // บันทึกการแก้ 1 แถวต่อ 1 รอบเช็ก (ไม่บันทึกทีละคน)
  for (const [sessionId, n] of touched) {
    await run(env.DB, "UPDATE attendance_sessions SET taken_by = ?, taken_at = datetime('now') WHERE id = ?", user.id, sessionId);
    await audit(env.DB, user.id, 'attendance.mark', 'attendance_sessions', sessionId, undefined, { count: n });
  }
  await run(env.DB, "DELETE FROM applied_ops WHERE applied_at < datetime('now', '-30 days')");
  return json({ results });
}

// สรุปรายวันของโรงเรียน (เข้าแถว หรือคาบที่เลือก)
export async function dailyReport(env, url, user) {
  requireUser(user);
  const date = url.searchParams.get('date') || todayTH();
  const slot = Number(url.searchParams.get('slot') || 0);
  need(isDate(date), 'วันที่ไม่ถูกต้อง');
  const term = await currentTerm(env.DB);
  if (!term) return json({ date, rows: [] });
  const onlyMine = !hasRole(user, 'director', 'registrar', 'discipline');
  const rows = await all(
    env.DB,
    `SELECT c.id, c.label,
            (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id
              WHERE e.classroom_id = c.id AND s.status = 'active') AS total,
            a.id AS session_id, a.taken_at, u.display_name AS taken_by,
            SUM(CASE WHEN k.counts_as = 'present' THEN 1 ELSE 0 END) AS present,
            SUM(CASE WHEN k.counts_as = 'absent'  THEN 1 ELSE 0 END) AS absent,
            SUM(CASE WHEN k.counts_as = 'late'    THEN 1 ELSE 0 END) AS late,
            SUM(CASE WHEN k.counts_as = 'leave'   THEN 1 ELSE 0 END) AS leave
       FROM classrooms c
       JOIN grade_levels g ON g.code = c.grade_code
       LEFT JOIN attendance_sessions a ON a.classroom_id = c.id AND a.on_date = ? AND a.slot = ?
       LEFT JOIN users u ON u.id = a.taken_by
       LEFT JOIN attendance_marks m ON m.session_id = a.id
       LEFT JOIN attendance_codes k ON k.code = m.code
      WHERE c.term_id = ? ${onlyMine ? 'AND c.id IN (SELECT classroom_id FROM classroom_teachers WHERE user_id = ?)' : ''}
      GROUP BY c.id ORDER BY g.sort_order, c.room_no`,
    ...(onlyMine ? [date, slot, term.id, user.id] : [date, slot, term.id]),
  );
  return json({ date, slot, rows });
}
