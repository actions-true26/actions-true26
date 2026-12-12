// เช็กชื่อ: ช่วง 0 = เข้าแถว, 1-12 = คาบ  (แทนรหัสเซลล์ j6A1B2 ของระบบเดิม)
import { all, one, run, audit, currentTerm } from './db.js';
import { hasRole, requireUser } from './auth.js';
import { HttpError, json, need, readJson, isDate, todayTH, chunk } from './util.js';
import { listClassrooms } from './admin.js';
import { markDoneStmt } from './staffing.js';
import { leavesFor } from './requests.js';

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
  const codes = await all(env.DB, 'SELECT code, label, short, counts_as, enabled FROM attendance_codes ORDER BY code');
  const weekday = new Date(date + 'T00:00:00Z').getUTCDay() || 7;
  const info = slot === 0
    ? { subject: 'เข้าแถว', teacher: (await all(env.DB, 'SELECT u.display_name FROM classroom_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.classroom_id = ?', classroomId)).map((r) => r.display_name).join(', ') }
    : await one(
        env.DB,
        `SELECT s.code || ' ' || s.name AS subject, u.display_name AS teacher FROM timetable_entries t
           LEFT JOIN subjects s ON s.id = t.subject_id LEFT JOIN users u ON u.id = t.teacher_id
          WHERE t.term_id = ? AND t.classroom_id = ? AND t.weekday = ? AND t.slot = ? LIMIT 1`,
        room.term_id, classroomId, weekday, slot,
      );
  const slotRow = await one(env.DB, 'SELECT label, starts, ends FROM period_slots WHERE term_id = ? AND slot = ?', room.term_id, slot);
  // สถิติสะสมทั้งภาคเรียนรายคน (เข้าแถว หรือ คาบเรียนทุกวิชา) ใช้ในหน้าสรุปหลังบันทึกแบบระบบเดิม
  const term = await one(env.DB, 'SELECT starts_on, ends_on FROM academic_terms WHERE id = ?', room.term_id);
  const statRows = await all(
    env.DB,
    `SELECT m.student_id, m.code, COUNT(*) AS n FROM attendance_marks m JOIN attendance_sessions a ON a.id = m.session_id
      WHERE a.on_date BETWEEN ? AND ? AND ${slot === 0 ? 'a.slot = 0' : 'a.slot > 0'}
        AND m.student_id IN (SELECT student_id FROM enrollments WHERE classroom_id = ?)
      GROUP BY m.student_id, m.code`,
    term.starts_on, term.ends_on, classroomId,
  );
  const stats = {};
  for (const r of statRows) (stats[r.student_id] ||= {})[r.code] = r.n;
  return json({
    info: info || null,
    stats,
    slot_info: slotRow || null,
    classroom: { id: room.id, label: room.label },
    date,
    slot,
    holiday: holiday?.label || null,
    can_mark: await canMark(env.DB, user, classroomId, slot),
    session,
    codes,
    students,
    marks,
    leaves: await leavesFor(env.DB, classroomId, date, slot),
  });
}

// รับชุดการเช็กชื่อ (ส่งซ้ำได้ ไม่ซ้อน): ops = [{op_id, classroom_id, date, slot, student_id, code, note}]
// ทำงานเป็นชุด: จำนวนคำสั่งฐานข้อมูลคงที่ต่อห้อง/คาบ ไม่โตตามจำนวนนักเรียน (กันชนเพดานคำสั่งต่อคำขอของ Workers)
export async function submitOps(env, request, user) {
  requireUser(user);
  const db = env.DB;
  const { ops } = await readJson(request);
  need(Array.isArray(ops) && ops.length <= 500, 'ส่งได้ครั้งละไม่เกิน 500 รายการ');
  const codes = new Set((await all(db, 'SELECT code FROM attendance_codes WHERE enabled = 1')).map((c) => c.code));
  const results = new Map();
  const fail = (op, msg) => results.set(op.op_id, { op_id: op.op_id, status: 'error', error: msg });

  // 1) ตรวจรูปแบบ + ตัดรายการซ้ำในชุดเดียวกัน
  const seen = new Set();
  let list = [];
  for (const op of ops) {
    if (!op || typeof op.op_id !== 'string' || op.op_id.length < 8 || op.op_id.length > 64) { results.set(String(op?.op_id), { op_id: op?.op_id, status: 'error', error: 'op_id ไม่ถูกต้อง' }); continue; }
    if (seen.has(op.op_id)) continue;
    seen.add(op.op_id);
    op.classroom_id = Number(op.classroom_id); op.student_id = Number(op.student_id); op.code = Number(op.code);
    if (!isDate(op.date) || !Number.isInteger(op.slot) || op.slot < 0 || op.slot > 12) { fail(op, 'วันหรือคาบไม่ถูกต้อง'); continue; }
    if (!codes.has(op.code)) { fail(op, 'สถานะไม่ถูกต้อง'); continue; }
    list.push(op);
  }

  // 2) สิทธิ์ (ต่อห้อง/คาบ) + นักเรียนอยู่ในห้อง (ต่อห้อง)
  const allowed = new Map();
  const roster = new Map();
  for (const op of list) {
    const k = `${op.classroom_id}|${op.slot}`;
    if (!allowed.has(k)) allowed.set(k, await canMark(db, user, op.classroom_id, op.slot));
    if (!roster.has(op.classroom_id)) roster.set(op.classroom_id, new Set((await all(db, 'SELECT student_id FROM enrollments WHERE classroom_id = ?', op.classroom_id)).map((r) => r.student_id)));
  }
  list = list.filter((op) => {
    if (!allowed.get(`${op.classroom_id}|${op.slot}`)) return fail(op, 'ไม่มีสิทธิ์เช็กชื่อห้อง/คาบนี้'), false;
    if (!roster.get(op.classroom_id).has(op.student_id)) return fail(op, 'นักเรียนไม่อยู่ในห้องนี้'), false;
    return true;
  });

  // 3) รายการที่เคยรับแล้ว
  const done = new Set();
  for (const part of chunk(list, 90)) {
    const rows = await all(db, `SELECT op_id FROM applied_ops WHERE op_id IN (${part.map(() => '?').join(',')})`, ...part.map((o) => o.op_id));
    rows.forEach((r) => done.add(r.op_id));
  }
  for (const op of list) if (done.has(op.op_id)) results.set(op.op_id, { op_id: op.op_id, status: 'duplicate' });
  list = list.filter((op) => !done.has(op.op_id));

  // 4) รอบเช็ก (ห้อง/วัน/คาบ)
  const keys = [...new Map(list.map((op) => [`${op.classroom_id}|${op.date}|${op.slot}`, op])).values()];
  const sessions = new Map();
  if (keys.length) {
    await db.batch(keys.map((op) => db.prepare('INSERT OR IGNORE INTO attendance_sessions (classroom_id, on_date, slot, taken_by) VALUES (?, ?, ?, ?)').bind(op.classroom_id, op.date, op.slot, user.id)));
    const got = await db.batch(keys.map((op) => db.prepare('SELECT id FROM attendance_sessions WHERE classroom_id = ? AND on_date = ? AND slot = ?').bind(op.classroom_id, op.date, op.slot)));
    keys.forEach((op, i) => sessions.set(`${op.classroom_id}|${op.date}|${op.slot}`, got[i].results[0].id));
  }

  // 5) บันทึกทั้งชุด
  const touched = new Map();
  const stmts = [];
  for (const op of list) {
    const sid = sessions.get(`${op.classroom_id}|${op.date}|${op.slot}`);
    stmts.push(db.prepare('INSERT OR IGNORE INTO applied_ops (op_id) VALUES (?)').bind(op.op_id));
    stmts.push(
      db.prepare(
        `INSERT INTO attendance_marks (session_id, student_id, code, note, marked_by, client_op_id) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(session_id, student_id) DO UPDATE SET code = excluded.code, note = excluded.note,
           marked_by = excluded.marked_by, marked_at = datetime('now'), client_op_id = excluded.client_op_id`,
      ).bind(sid, op.student_id, op.code, op.note ? String(op.note).slice(0, 200) : null, user.id, op.op_id),
    );
    touched.set(sid, (touched.get(sid) || 0) + 1);
    results.set(op.op_id, { op_id: op.op_id, status: 'ok' });
  }
  // บันทึกการแก้ 1 แถวต่อ 1 รอบเช็ก (ไม่บันทึกทีละคน)
  // คาบที่ได้รับมอบหมายสอนแทน และเช็คชื่อแล้ว → สอนแล้ว
  for (const op of keys) if (op.slot > 0 && touched.has(sessions.get(`${op.classroom_id}|${op.date}|${op.slot}`))) stmts.push(markDoneStmt(db, user.id, op.classroom_id, op.date, op.slot));
  for (const [sid, n] of touched) {
    stmts.push(db.prepare("UPDATE attendance_sessions SET taken_by = ?, taken_at = datetime('now') WHERE id = ?").bind(user.id, sid));
    stmts.push(db.prepare('INSERT INTO audit_log (user_id, action, entity, entity_id, after) VALUES (?, ?, ?, ?, ?)').bind(user.id, 'attendance.mark', 'attendance_sessions', String(sid), JSON.stringify({ count: n })));
  }
  for (const part of chunk(stmts, 200)) await db.batch(part);
  if (touched.size) await run(db, "DELETE FROM applied_ops WHERE applied_at < datetime('now', '-30 days')");
  return json({ results: ops.map((op) => results.get(op?.op_id) || results.get(String(op?.op_id)) || { op_id: op?.op_id, status: 'duplicate' }) });
}

// ตารางของฉันรายสัปดาห์ + สถานะเช็กแล้ว/ยัง (แบบหน้าตารางสอนในหน้าเช็กชื่อของระบบเดิม)
export async function myWeek(env, url, user) {
  requireUser(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null, days: [], entries: [] });
  const base = url.searchParams.get('date') || todayTH();
  need(isDate(base), 'วันที่ไม่ถูกต้อง');
  const d0 = new Date(base + 'T00:00:00Z');
  const dow = d0.getUTCDay() || 7;
  const days = [];
  for (let i = 1; i <= 5; i++) days.push(new Date(d0.getTime() + (i - dow) * 86400e3).toISOString().slice(0, 10));
  const slots = await all(db, 'SELECT slot, label, starts, ends FROM period_slots WHERE term_id = ? ORDER BY slot', term.id);
  const lineup = await all(db, 'SELECT c.id AS classroom_id, c.label FROM classroom_teachers ct JOIN classrooms c ON c.id = ct.classroom_id WHERE ct.user_id = ? AND c.term_id = ?', user.id, term.id);
  const tt = await all(
    db,
    `SELECT t.weekday, t.slot, t.classroom_id, c.label, s.code AS subject_code, s.name AS subject_name
       FROM timetable_entries t JOIN classrooms c ON c.id = t.classroom_id LEFT JOIN subjects s ON s.id = t.subject_id
      WHERE t.term_id = ? AND t.teacher_id = ? ORDER BY t.weekday, t.slot`,
    term.id, user.id,
  );
  const rooms = [...new Set([...lineup.map((r) => r.classroom_id), ...tt.map((r) => r.classroom_id)])];
  const taken = rooms.length
    ? await all(db, `SELECT classroom_id, on_date, slot FROM attendance_sessions WHERE on_date BETWEEN ? AND ? AND classroom_id IN (${rooms.map(() => '?').join(',')})`, days[0], days[4], ...rooms)
    : [];
  const holidays = await all(db, 'SELECT on_date, label FROM holidays WHERE term_id = ? AND on_date BETWEEN ? AND ?', term.id, days[0], days[4]);
  // สอนแทน: คาบที่ได้รับมอบหมาย (แสดงในตารางสอนของครูผู้สอนแทน) และคาบของฉันที่มีคนสอนแทน
  const subs = await all(db, `SELECT s.id, s.on_date, s.slot, s.classroom_id, c.label, sb.code AS subject_code, s.status, s.sub_id, s.owner_id,
      uo.display_name AS owner_name, us.display_name AS sub_name
      FROM substitutions s JOIN classrooms c ON c.id = s.classroom_id LEFT JOIN subjects sb ON sb.id = s.subject_id
      JOIN users uo ON uo.id = s.owner_id JOIN users us ON us.id = s.sub_id
     WHERE s.on_date BETWEEN ? AND ? AND s.status != 'cancelled' AND (s.sub_id = ? OR s.owner_id = ?)`, days[0], days[4], user.id, user.id);
  if (subs.length) {
    const sr = [...new Set(subs.map((x) => x.classroom_id))].filter((id) => !rooms.includes(id));
    if (sr.length) taken.push(...(await all(db, `SELECT classroom_id, on_date, slot FROM attendance_sessions WHERE on_date BETWEEN ? AND ? AND classroom_id IN (${sr.map(() => '?').join(',')})`, days[0], days[4], ...sr)));
  }
  return json({ term, today: todayTH(), days, slots, lineup, entries: tt, subs, taken: taken.map((t) => `${t.classroom_id}|${t.on_date}|${t.slot}`), holidays });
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
