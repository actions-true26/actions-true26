// คะแนนเก็บรายวิชา + ปพ.5 (SGS Score) — ยึดหลักของ EClassRoom เดิม (ClassRoomActions2026)
//   ช่องคะแนนตั้งได้รายวิชา×ห้อง: ชื่อ เต็ม รอบ (1 ก่อน/กลางภาค · 2 หลัง/ปลายภาค) เปิดใช้ ช่องย่อย (×mul ÷div)
//   ค่าเริ่มต้น: ก่อนกลางภาค 35 · กลางภาค 20 · หลังกลางภาค 25 · ปฏิบัติ 10 (ปิด) · ปลายภาค 20
//   มาเรียน = มา/สาย/ยอดเยี่ยม (1, 3, 6) · ต่ำกว่า 80% = มส
import { all, one, run, audit, currentTerm } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { HttpError, json, need, readJson } from './util.js';
import { notify } from './requests.js';

export const DEFAULT_COMPONENTS = [['ก่อนกลางภาค', 35, 1, 1], ['กลางภาค', 20, 1, 1], ['หลังกลางภาค', 25, 2, 1], ['ปฏิบัติ', 10, 2, 0], ['ปลายภาค', 20, 2, 1]];
export const ATT_OK = [1, 3, 6];
export const ATT_MIN = 80;
const GRADES = [[80, '4'], [75, '3.5'], [70, '3'], [65, '2.5'], [60, '2'], [55, '1.5'], [50, '1'], [0, '0']];
export const gradeOf = (pct) => GRADES.find(([min]) => pct >= min)[1];

const staffOnly = (user) => { requireUser(user); need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403); };
const isOffice = (user) => hasRole(user, 'academic', 'registrar', 'director');

async function courseOf(db, term, sub, cid, user, write = false) {
  need(Number.isInteger(sub) && Number.isInteger(cid), 'ไม่พบรายวิชา', 404);
  const c = await one(db, `SELECT sb.id AS sub, sb.code, sb.name, COALESCE(sb.grade_code, cl.grade_code) AS grade, cl.id AS cid, cl.label AS room,
      (SELECT GROUP_CONCAT(DISTINCT t.teacher_id) FROM timetable_entries t WHERE t.term_id = ? AND t.subject_id = sb.id AND t.classroom_id = cl.id) AS tids,
      (SELECT COUNT(*) FROM timetable_entries t WHERE t.term_id = ? AND t.subject_id = sb.id AND t.classroom_id = cl.id) AS per_week
    FROM subjects sb, classrooms cl WHERE sb.id = ? AND cl.id = ? AND sb.term_id = ?`, term.id, term.id, sub, cid, term.id);
  need(c && c.per_week > 0, 'ไม่พบรายวิชานี้ในตารางสอนภาคเรียนปัจจุบัน', 404);
  const tids = String(c.tids || '').split(',').filter(Boolean).map(Number);
  const mine = tids.includes(user.id);
  need(mine || isOffice(user), 'ดู/กรอกคะแนนได้เฉพาะรายวิชาที่ท่านสอน', 403);
  if (write) need(mine || hasRole(user, 'academic'), 'แก้ไขคะแนนได้เฉพาะครูผู้สอน (หรืองานวัดผล)', 403);
  return { ...c, tids, mine };
}

async function ensureDefaults(db, sub, cid) {
  const n = (await one(db, 'SELECT COUNT(*) AS n FROM score_components WHERE subject_id = ? AND classroom_id = ?', sub, cid)).n;
  if (n) return;
  await db.batch(DEFAULT_COMPONENTS.map(([name, max, round, en], i) => db.prepare('INSERT INTO score_components (subject_id, classroom_id, name, max_score, round, sort, enabled) VALUES (?, ?, ?, ?, ?, ?, ?)').bind(sub, cid, name, max, round, i + 1, en)));
}

const r2 = (x) => Math.round(x * 100) / 100;

// คำนวณคะแนนรวม/เกรดรายคน (ใช้ทั้งหน้ากรอกคะแนน ปพ.5 และหน้าของนักเรียน)
export function compute(comps, scoreMap, att, overrides) {
  const on = comps.filter((c) => c.enabled);
  const top = on.filter((c) => !c.parent_id);
  const kids = (id) => on.filter((c) => c.parent_id === id);
  const maxTotal = top.reduce((a, c) => a + c.max_score, 0);
  return (sid) => {
    const val = {};
    let total = 0;
    let missing = 0;
    for (const c of top) {
      const ch = kids(c.id);
      let v;
      if (ch.length) {
        const vals = ch.map((k) => scoreMap.get(`${k.id}|${sid}`));
        v = vals.some((x) => x == null) ? null : Math.min(c.max_score, r2((vals.reduce((a, x) => a + x, 0) * c.mul) / (c.div || 1)));
        ch.forEach((k) => (val[k.id] = scoreMap.get(`${k.id}|${sid}`) ?? null));
      } else v = scoreMap.get(`${c.id}|${sid}`) ?? null;
      val[c.id] = v;
      if (v == null) missing++;
      else total += v;
    }
    total = missing === top.length ? null : r2(total);
    const pct = maxTotal ? (total / maxTotal) * 100 : 0;
    const a = att.get(sid) || { ok: 0 };
    const attPct = att.sessions ? Math.round((a.ok / att.sessions) * 1000) / 10 : null;
    const ms = att.sessions > 0 && attPct < ATT_MIN;
    const ov = overrides.get(sid);
    const grade = ov ? ov.mark : ms ? 'มส' : missing === top.length ? '-' : missing ? 'ร' : gradeOf(Math.round(pct));
    return { val, total, max: maxTotal, missing, grade, att: { ok: a.ok, of: att.sessions, pct: attPct, absent: a.absent || 0, leave: a.leave || 0 }, override: ov?.mark || null };
  };
}

async function attendanceOf(db, term, sub, cid) {
  const [sess, marks] = await db.batch([
    db.prepare(`SELECT COUNT(DISTINCT a.id) AS n FROM attendance_sessions a JOIN timetable_entries t ON t.classroom_id = a.classroom_id AND t.slot = a.slot AND CAST(strftime('%w', a.on_date) AS INTEGER) = t.weekday % 7
                 WHERE t.term_id = ? AND t.subject_id = ? AND a.classroom_id = ? AND a.on_date BETWEEN ? AND ?`).bind(term.id, sub, cid, term.starts_on, term.ends_on),
    db.prepare(`SELECT m.student_id AS sid, m.code, COUNT(DISTINCT a.id) AS n FROM attendance_sessions a JOIN timetable_entries t ON t.classroom_id = a.classroom_id AND t.slot = a.slot AND CAST(strftime('%w', a.on_date) AS INTEGER) = t.weekday % 7
                  JOIN attendance_marks m ON m.session_id = a.id
                 WHERE t.term_id = ? AND t.subject_id = ? AND a.classroom_id = ? AND a.on_date BETWEEN ? AND ? GROUP BY m.student_id, m.code`).bind(term.id, sub, cid, term.starts_on, term.ends_on),
  ]);
  const att = new Map();
  att.sessions = sess.results[0]?.n || 0;
  for (const m of marks.results) {
    const o = att.get(m.sid) || { ok: 0, absent: 0, leave: 0 };
    if (ATT_OK.includes(m.code)) o.ok += m.n;
    if (m.code === 2) o.absent += m.n;
    if (m.code === 4 || m.code === 5) o.leave += m.n;
    att.set(m.sid, o);
  }
  return att;
}

// รายวิชาของฉัน (งานวัดผล/ผู้บริหาร เลือกดูครูคนอื่นได้)
export async function courses(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null, courses: [] });
  const t = url.searchParams.get('teacher');
  const tid = t && t !== 'me' ? Number(t) : user.id;
  need(tid === user.id || isOffice(user), 'ดูได้เฉพาะรายวิชาของตนเอง', 403);
  const rows = await all(db, `SELECT t.subject_id AS sub, t.classroom_id AS cid, sb.code, sb.name, c.label AS room, COUNT(*) AS per_week,
      (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.classroom_id = t.classroom_id AND e.term_id = ? AND s.status = 'active') AS n,
      (SELECT COUNT(*) FROM score_components k WHERE k.subject_id = t.subject_id AND k.classroom_id = t.classroom_id AND k.enabled = 1 AND NOT EXISTS (SELECT 1 FROM score_components x WHERE x.parent_id = k.id AND x.enabled = 1)) AS comps,
      (SELECT COUNT(*) FROM scores sc JOIN score_components k ON k.id = sc.component_id WHERE k.subject_id = t.subject_id AND k.classroom_id = t.classroom_id AND k.enabled = 1 AND sc.score IS NOT NULL) AS filled,
      cs.submitted_at, cs.approved_at
    FROM timetable_entries t JOIN subjects sb ON sb.id = t.subject_id JOIN classrooms c ON c.id = t.classroom_id LEFT JOIN grade_levels gl ON gl.code = c.grade_code
    LEFT JOIN course_status cs ON cs.subject_id = t.subject_id AND cs.classroom_id = t.classroom_id
    WHERE t.term_id = ? AND t.teacher_id = ? GROUP BY t.subject_id, t.classroom_id ORDER BY sb.code, gl.sort_order, c.room_no`, term.id, term.id, tid);
  const who = await one(db, 'SELECT u.display_name AS name, COALESCE(p.subject_group, \'\') AS grp FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id WHERE u.id = ?', tid);
  const teachers = isOffice(user) ? await all(db, 'SELECT DISTINCT u.id, u.display_name AS name FROM timetable_entries t JOIN users u ON u.id = t.teacher_id WHERE t.term_id = ? AND t.subject_id IS NOT NULL ORDER BY u.display_name', term.id) : [];
  return json({ term, teacher: { id: tid, ...who }, teachers, courses: rows.map((r) => ({ ...r, need: r.comps * r.n })) });
}

// หน้ารายวิชา: ช่องคะแนน + นักเรียน + คะแนน + เวลาเรียน + ผลที่คำนวณแล้ว
export async function course(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const sub = Number(url.searchParams.get('sub'));
  const cid = Number(url.searchParams.get('cid'));
  const c = await courseOf(db, term, sub, cid, user);
  await ensureDefaults(db, sub, cid);
  const [comps, students, sc, ov, st, teachers, school, others] = await db.batch([
    db.prepare('SELECT id, name, max_score, round, sort, enabled, parent_id, mul, div FROM score_components WHERE subject_id = ? AND classroom_id = ? ORDER BY round, sort, id').bind(sub, cid),
    db.prepare(`SELECT s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, e.number AS no
                  FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.classroom_id = ? AND e.term_id = ? AND s.status = 'active' ORDER BY e.number, s.student_code`).bind(cid, term.id),
    db.prepare('SELECT sc.component_id AS k, sc.student_id AS s, sc.score FROM scores sc JOIN score_components k ON k.id = sc.component_id WHERE k.subject_id = ? AND k.classroom_id = ?').bind(sub, cid),
    db.prepare('SELECT student_id AS s, mark, note FROM grade_overrides WHERE subject_id = ?').bind(sub),
    db.prepare('SELECT cs.*, u1.display_name AS sub_name, u2.display_name AS appr_name FROM course_status cs LEFT JOIN users u1 ON u1.id = cs.submitted_by LEFT JOIN users u2 ON u2.id = cs.approved_by WHERE subject_id = ? AND classroom_id = ?').bind(sub, cid),
    db.prepare(`SELECT GROUP_CONCAT(display_name, ', ') AS names FROM users WHERE id IN (SELECT DISTINCT teacher_id FROM timetable_entries WHERE term_id = ? AND subject_id = ? AND classroom_id = ?)`).bind(term.id, sub, cid),
    db.prepare("SELECT value FROM settings WHERE key = 'school'"),
    db.prepare(`SELECT DISTINCT t.classroom_id AS cid, c.label AS room FROM timetable_entries t JOIN classrooms c ON c.id = t.classroom_id WHERE t.term_id = ? AND t.subject_id = ? AND t.classroom_id != ? AND t.teacher_id = ? ORDER BY c.label`).bind(term.id, sub, cid, user.id),
  ]);
  const att = await attendanceOf(db, term, sub, cid);
  const map = new Map(sc.results.map((r) => [`${r.k}|${r.s}`, r.score]));
  const ovm = new Map(ov.results.map((r) => [r.s, r]));
  const calc = compute(comps.results, map, att, ovm);
  let schoolName = '';
  try { schoolName = JSON.parse(school.results[0]?.value || '{}').name || ''; } catch {}
  return json({
    term, course: { sub, cid, code: c.code, name: c.name, room: c.room, per_week: c.per_week, teachers: teachers.results[0]?.names || '', mine: c.mine, can_edit: c.mine || hasRole(user, 'academic') },
    school: schoolName, sessions: att.sessions, att_min: ATT_MIN, components: comps.results, status: st.results[0] || null,
    students: students.results.map((s) => ({ ...s, ...calc(s.id) })), other_rooms: others.results,
  });
}

// บันทึกคะแนน (ทีละหลายช่อง)
export async function save(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const body = await readJson(req);
  const sub = Number(body.sub);
  const cid = Number(body.cid);
  await courseOf(db, term, sub, cid, user, true);
  const st = await one(db, 'SELECT approved_at FROM course_status WHERE subject_id = ? AND classroom_id = ?', sub, cid);
  need(!st?.approved_at || hasRole(user, 'academic'), 'รายวิชานี้งานวัดผลอนุมัติผลแล้ว แก้คะแนนไม่ได้ (ติดต่องานวัดผล)', 409);
  const items = Array.isArray(body.items) ? body.items.slice(0, 3000) : [];
  need(items.length, 'ไม่มีคะแนนที่จะบันทึก');
  const comps = new Map((await all(db, 'SELECT id, max_score, name FROM score_components WHERE subject_id = ? AND classroom_id = ?', sub, cid)).map((c) => [c.id, c]));
  const kids = new Set((await all(db, 'SELECT parent_id FROM score_components WHERE subject_id = ? AND classroom_id = ? AND parent_id IS NOT NULL AND enabled = 1', sub, cid)).map((r) => r.parent_id));
  const studs = new Set((await all(db, "SELECT e.student_id AS id FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.classroom_id = ? AND e.term_id = ? AND s.status = 'active'", cid, term.id)).map((r) => r.id));
  const errors = [];
  const stmts = [];
  for (const it of items) {
    const k = comps.get(Number(it.k));
    const sid = Number(it.s);
    if (!k || !studs.has(sid)) { errors.push('ข้อมูลช่องคะแนนหรือนักเรียนไม่ถูกต้อง'); continue; }
    if (kids.has(k.id)) { errors.push(`ช่อง "${k.name}" คำนวณจากช่องย่อย กรอกตรงไม่ได้`); continue; }
    const raw = it.v;
    if (raw === null || raw === '') { stmts.push(db.prepare('DELETE FROM scores WHERE component_id = ? AND student_id = ?').bind(k.id, sid)); continue; }
    const v = Number(raw);
    if (!Number.isFinite(v) || v < 0 || v > k.max_score) { errors.push(`ช่อง "${k.name}" ต้องเป็น 0–${k.max_score}`); continue; }
    stmts.push(db.prepare(`INSERT INTO scores (component_id, student_id, score, updated_by, updated_at) VALUES (?, ?, ?, ?, datetime('now'))
      ON CONFLICT(component_id, student_id) DO UPDATE SET score = excluded.score, updated_by = excluded.updated_by, updated_at = excluded.updated_at`).bind(k.id, sid, r2(v), user.id));
  }
  if (errors.length) throw new HttpError(400, [...new Set(errors)].slice(0, 5).join('\n'));
  for (let i = 0; i < stmts.length; i += 400) await db.batch(stmts.slice(i, i + 400));
  await audit(db, user.id, 'score.save', 'scores', null, null, { sub, cid, n: stmts.length });
  return json({ ok: true, saved: stmts.length });
}

// ตั้งค่าช่องคะแนน (แทนทั้งชุด · ช่องที่ลบและมีคะแนนอยู่ต้องยืนยัน)
export async function setComponents(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const body = await readJson(req);
  const sub = Number(body.sub);
  const cid = Number(body.cid);
  await courseOf(db, term, sub, cid, user, true);
  const list = Array.isArray(body.components) ? body.components.slice(0, 40) : [];
  need(list.length, 'ต้องมีช่องคะแนนอย่างน้อย 1 ช่อง');
  const old = await all(db, 'SELECT id FROM score_components WHERE subject_id = ? AND classroom_id = ?', sub, cid);
  const oldIds = new Set(old.map((r) => r.id));
  const clean = list.map((c, i) => {
    const name = String(c.name || '').trim().slice(0, 40);
    const max = Number(c.max_score);
    need(name, `ช่องที่ ${i + 1}: ต้องมีชื่อ`);
    need(Number.isFinite(max) && max > 0 && max <= 1000, `ช่อง "${name}": คะแนนเต็มต้องมากกว่า 0`);
    const mul = Number(c.mul ?? 1), div = Number(c.div ?? 1);
    need(mul > 0 && div > 0, `ช่อง "${name}": ตัวคูณ/ตัวหารต้องมากกว่า 0`);
    return { id: oldIds.has(Number(c.id)) ? Number(c.id) : null, tmp: c.id, name, max, round: Number(c.round) === 2 ? 2 : 1, sort: i + 1, enabled: c.enabled ? 1 : 0, parent: c.parent_id ?? null, mul, div };
  });
  const keep = new Set(clean.filter((c) => c.id).map((c) => c.id));
  const drop = [...oldIds].filter((id) => !keep.has(id));
  if (drop.length) {
    const n = (await one(db, `SELECT COUNT(*) AS n FROM scores WHERE score IS NOT NULL AND component_id IN (${drop.map(() => '?').join(',')})`, ...drop)).n;
    if (n && !body.force) throw new HttpError(409, `ช่องที่ลบมีคะแนนกรอกไว้แล้ว ${n} รายการ ถ้าบันทึก คะแนนเหล่านั้นจะหายไป`, { needForce: true });
  }
  // ช่องใหม่ได้ id จริงก่อน แล้วค่อยผูกช่องย่อย
  const idOf = new Map();
  for (const c of clean) {
    if (c.id) { idOf.set(String(c.tmp), c.id); continue; }
    const r = await run(db, 'INSERT INTO score_components (subject_id, classroom_id, name, max_score, round, sort, enabled, mul, div) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', sub, cid, c.name, c.max, c.round, c.sort, c.enabled, c.mul, c.div);
    c.id = r.meta.last_row_id;
    idOf.set(String(c.tmp), c.id);
  }
  const stmts = clean.map((c) => {
    const p = c.parent != null && c.parent !== '' ? idOf.get(String(c.parent)) ?? null : null;
    return db.prepare('UPDATE score_components SET name = ?, max_score = ?, round = ?, sort = ?, enabled = ?, parent_id = ?, mul = ?, div = ? WHERE id = ?').bind(c.name, c.max, c.round, c.sort, c.enabled, p === c.id ? null : p, c.mul, c.div, c.id);
  });
  if (drop.length) {
    const q = drop.map(() => '?').join(',');
    stmts.push(db.prepare(`UPDATE score_components SET parent_id = NULL WHERE parent_id IN (${q})`).bind(...drop));
    stmts.push(db.prepare(`DELETE FROM scores WHERE component_id IN (${q})`).bind(...drop));
    stmts.push(db.prepare(`DELETE FROM score_components WHERE id IN (${q})`).bind(...drop));
  }
  await db.batch(stmts);
  await audit(db, user.id, 'score.components', 'score_components', null, { n: oldIds.size }, { sub, cid, n: clean.length, dropped: drop.length });
  return json({ ok: true });
}

// ใช้ช่องคะแนนชุดเดียวกันกับห้องอื่นที่สอนวิชาเดียวกัน (เฉพาะห้องที่ยังไม่มีคะแนน)
export async function copyComponents(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const body = await readJson(req);
  const sub = Number(body.sub);
  const cid = Number(body.cid);
  await courseOf(db, term, sub, cid, user, true);
  const src = await all(db, 'SELECT id, name, max_score, round, sort, enabled, parent_id, mul, div FROM score_components WHERE subject_id = ? AND classroom_id = ? ORDER BY sort, id', sub, cid);
  const done = [];
  const skipped = [];
  for (const to of (Array.isArray(body.to) ? body.to : []).map(Number).filter((x) => x && x !== cid).slice(0, 30)) {
    await courseOf(db, term, sub, to, user, true);
    const has = (await one(db, 'SELECT COUNT(*) AS n FROM scores sc JOIN score_components k ON k.id = sc.component_id WHERE k.subject_id = ? AND k.classroom_id = ?', sub, to)).n;
    if (has) { skipped.push(to); continue; }
    await run(db, 'DELETE FROM score_components WHERE subject_id = ? AND classroom_id = ?', sub, to);
    const map = new Map();
    for (const c of src) {
      const r = await run(db, 'INSERT INTO score_components (subject_id, classroom_id, name, max_score, round, sort, enabled, mul, div) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)', sub, to, c.name, c.max_score, c.round, c.sort, c.enabled, c.mul, c.div);
      map.set(c.id, r.meta.last_row_id);
    }
    const links = src.filter((c) => c.parent_id).map((c) => db.prepare('UPDATE score_components SET parent_id = ? WHERE id = ?').bind(map.get(c.parent_id), map.get(c.id)));
    if (links.length) await db.batch(links);
    done.push(to);
  }
  await audit(db, user.id, 'score.copy', 'score_components', null, null, { sub, from: cid, done, skipped });
  return json({ ok: true, done, skipped });
}

// เกรดพิเศษรายคน (ร / มส / มผ / ผ) — ว่าง = ยกเลิก
export async function setOverride(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const body = await readJson(req);
  const sub = Number(body.sub);
  const cid = Number(body.cid);
  await courseOf(db, term, sub, cid, user, true);
  const sid = Number(body.student_id);
  need(await one(db, 'SELECT 1 FROM enrollments WHERE student_id = ? AND classroom_id = ? AND term_id = ?', sid, cid, term.id), 'ไม่พบนักเรียนในห้องนี้');
  const mark = body.mark ? String(body.mark) : '';
  if (!mark) await run(db, 'DELETE FROM grade_overrides WHERE subject_id = ? AND student_id = ?', sub, sid);
  else {
    need(['ร', 'มส', 'มผ', 'ผ'].includes(mark), 'เกรดพิเศษไม่ถูกต้อง');
    await run(db, `INSERT INTO grade_overrides (subject_id, student_id, mark, note, updated_by) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(subject_id, student_id) DO UPDATE SET mark = excluded.mark, note = excluded.note, updated_by = excluded.updated_by, updated_at = datetime('now')`, sub, sid, mark, String(body.note || '').slice(0, 120) || null, user.id);
  }
  await audit(db, user.id, 'score.override', 'grade_overrides', sid, null, { sub, mark });
  return json({ ok: true });
}

// ส่งผลการเรียน (ครู) / อนุมัติหรือคืนแก้ (งานวัดผล)
export async function setStatus(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const body = await readJson(req);
  const sub = Number(body.sub);
  const cid = Number(body.cid);
  const c = await courseOf(db, term, sub, cid, user);
  const action = String(body.action || '');
  need(['submit', 'unsubmit', 'approve', 'reopen'].includes(action), 'คำสั่งไม่ถูกต้อง');
  if (action === 'submit' || action === 'unsubmit') need(c.mine, 'ส่งผลได้เฉพาะครูผู้สอน', 403);
  else need(hasRole(user, 'academic'), 'สำหรับงานวัดผล', 403);
  const cur = await one(db, 'SELECT * FROM course_status WHERE subject_id = ? AND classroom_id = ?', sub, cid);
  if (action === 'unsubmit') need(!cur?.approved_at, 'อนุมัติแล้ว ยกเลิกการส่งไม่ได้');
  if (action === 'approve') need(cur?.submitted_at, 'ครูยังไม่ได้ส่งผล');
  const upsert = (sql, ...a) => run(db, `INSERT INTO course_status (subject_id, classroom_id) VALUES (?, ?) ON CONFLICT DO NOTHING`, sub, cid).then(() => run(db, sql, ...a, sub, cid));
  if (action === 'submit') await upsert("UPDATE course_status SET submitted_at = datetime('now'), submitted_by = ? WHERE subject_id = ? AND classroom_id = ?", user.id);
  if (action === 'unsubmit') await upsert('UPDATE course_status SET submitted_at = NULL, submitted_by = NULL WHERE subject_id = ? AND classroom_id = ?');
  if (action === 'approve') await upsert("UPDATE course_status SET approved_at = datetime('now'), approved_by = ? WHERE subject_id = ? AND classroom_id = ?", user.id);
  if (action === 'reopen') await upsert('UPDATE course_status SET approved_at = NULL, approved_by = NULL, submitted_at = NULL, submitted_by = NULL WHERE subject_id = ? AND classroom_id = ?');
  await audit(db, user.id, 'score.' + action, 'course_status', null, null, { sub, cid });
  const what = `${c.code || ''} ${c.name || ''} ${c.room || ''}`.trim();
  if (action === 'submit') {
    const ac = await all(db, "SELECT user_id FROM user_roles WHERE role_key = 'academic'");
    await notify(db, ac.map((r) => r.user_id).filter((u) => u !== user.id), { kind: 'score', title: `ส่งผลการเรียน ${what}`, body: `ส่งโดย ${user.display_name}`, link: `#/score?sub=${sub}&cid=${cid}` });
  } else if (action === 'approve' || action === 'reopen') {
    await notify(db, c.tids.filter((u) => u !== user.id), { kind: 'score', title: action === 'approve' ? `งานวัดผลอนุมัติผล ${what}` : `งานวัดผลคืนให้แก้ไข ${what}`, link: `#/score?sub=${sub}&cid=${cid}` });
  }
  return json({ ok: true });
}

// งานวัดผล: ภาพรวมการส่งผลทุกรายวิชา
export async function office(env, user) {
  staffOnly(user);
  need(isOffice(user), 'สำหรับงานวัดผล / ทะเบียน / ผู้บริหาร', 403);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null, rows: [] });
  const rows = await all(db, `SELECT t.subject_id AS sub, t.classroom_id AS cid, sb.code, sb.name, c.label AS room, GROUP_CONCAT(DISTINCT u.display_name) AS teachers,
      cs.submitted_at, cs.approved_at,
      (SELECT COUNT(*) FROM scores sc JOIN score_components k ON k.id = sc.component_id WHERE k.subject_id = t.subject_id AND k.classroom_id = t.classroom_id AND sc.score IS NOT NULL) AS filled
    FROM timetable_entries t JOIN subjects sb ON sb.id = t.subject_id JOIN classrooms c ON c.id = t.classroom_id LEFT JOIN users u ON u.id = t.teacher_id
    LEFT JOIN grade_levels gl ON gl.code = c.grade_code LEFT JOIN course_status cs ON cs.subject_id = t.subject_id AND cs.classroom_id = t.classroom_id
    WHERE t.term_id = ? GROUP BY t.subject_id, t.classroom_id ORDER BY gl.sort_order, c.room_no, sb.code`, term.id);
  return json({ term, rows });
}

// นักเรียน/ผู้ปกครอง: คะแนนของตนเองทุกวิชา (แสดงเมื่อครูส่งผลแล้ว หรือครูเปิดให้ดูระหว่างภาค)
export async function studentScores(env, url, user) {
  requireUser(user);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ term: null, subjects: [] });
  let sid = Number(url.searchParams.get('student'));
  if (user.kind === 'student') sid = (await one(db, 'SELECT id FROM students WHERE user_id = ?', user.id))?.id;
  else if (user.kind === 'guardian') need(await one(db, 'SELECT 1 FROM guardians WHERE user_id = ? AND student_id = ?', user.id, sid), 'ไม่พบนักเรียน', 404);
  else need(isOffice(user) || hasRole(user, 'teacher'), 'ไม่มีสิทธิ์', 403);
  need(sid, 'ไม่พบนักเรียน', 404);
  const en = await one(db, 'SELECT classroom_id AS cid FROM enrollments WHERE student_id = ? AND term_id = ?', sid, term.id);
  if (!en) return json({ term, subjects: [] });
  const subs = await all(db, `SELECT DISTINCT t.subject_id AS sub, sb.code, sb.name FROM timetable_entries t JOIN subjects sb ON sb.id = t.subject_id WHERE t.term_id = ? AND t.classroom_id = ? ORDER BY sb.code`, term.id, en.cid);
  const out = [];
  for (const s of subs) {
    const comps = await all(db, 'SELECT id, name, max_score, round, sort, enabled, parent_id, mul, div FROM score_components WHERE subject_id = ? AND classroom_id = ? ORDER BY round, sort, id', s.sub, en.cid);
    if (!comps.length) { out.push({ ...s, components: [], result: null }); continue; }
    const sc = await all(db, 'SELECT component_id AS k, score FROM scores WHERE student_id = ? AND component_id IN (SELECT id FROM score_components WHERE subject_id = ? AND classroom_id = ?)', sid, s.sub, en.cid);
    const ov = await all(db, 'SELECT student_id AS s, mark FROM grade_overrides WHERE subject_id = ? AND student_id = ?', s.sub, sid);
    const st = await one(db, 'SELECT submitted_at, approved_at FROM course_status WHERE subject_id = ? AND classroom_id = ?', s.sub, en.cid);
    const att = await attendanceOf(db, term, s.sub, en.cid);
    const r = compute(comps, new Map(sc.map((x) => [`${x.k}|${sid}`, x.score])), att, new Map(ov.map((x) => [x.s, x])))(sid);
    const final = !!st?.approved_at;
    out.push({ ...s, components: comps.filter((c) => c.enabled), result: { ...r, grade: final ? r.grade : null }, final });
  }
  return json({ term, subjects: out });
}

// ---------- ส่งออกผลการเรียนสำหรับกรอก/นำเข้า SGS ----------
// รวมช่องคะแนนเป็น 4 กลุ่มตามที่ SGS ใช้: ก่อนกลางภาค · กลางภาค · หลังกลางภาค · ปลายภาค
//   ช่องชื่อ "กลางภาค" = กลางภาค, ช่องชื่อ "ปลายภาค" = ปลายภาค, ช่องอื่นรอบ 1 = ก่อนกลางภาค, รอบ 2 = หลังกลางภาค
export function sgsBucket(c) {
  const n = String(c.name || '').replace(/\s/g, '');
  if (/^(สอบ)?กลางภาค$/.test(n)) return 'mid';
  if (/^(สอบ)?ปลายภาค$/.test(n)) return 'final';
  return c.round === 1 ? 'before' : 'after';
}
export async function sgsExport(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const sub = Number(url.searchParams.get('sub')) || null;
  const cid = Number(url.searchParams.get('cid')) || null;
  const onlyApproved = url.searchParams.get('approved') === '1';
  if (sub && cid) await courseOf(db, term, sub, cid, user);
  else need(isOffice(user), 'ส่งออกทั้งโรงเรียนได้เฉพาะงานวัดผล / ทะเบียน / ผู้บริหาร', 403);
  const w = sub && cid ? 'AND t.subject_id = ? AND t.classroom_id = ?' : cid ? 'AND t.classroom_id = ?' : '';
  const wa = sub && cid ? [sub, cid] : cid ? [cid] : [];
  const [crs, comps, scs, ovs, studs, sess, marks] = await db.batch([
    db.prepare(`SELECT t.subject_id AS sub, t.classroom_id AS cid, sb.code, sb.name, c.label AS room, GROUP_CONCAT(DISTINCT u.display_name) AS teachers, cs.approved_at
      FROM timetable_entries t JOIN subjects sb ON sb.id = t.subject_id JOIN classrooms c ON c.id = t.classroom_id LEFT JOIN users u ON u.id = t.teacher_id
      LEFT JOIN grade_levels gl ON gl.code = c.grade_code LEFT JOIN course_status cs ON cs.subject_id = t.subject_id AND cs.classroom_id = t.classroom_id
      WHERE t.term_id = ? ${w} GROUP BY t.subject_id, t.classroom_id ORDER BY gl.sort_order, c.room_no, sb.code`).bind(term.id, ...wa),
    db.prepare(`SELECT k.* FROM score_components k JOIN subjects sb ON sb.id = k.subject_id WHERE sb.term_id = ? ORDER BY k.round, k.sort, k.id`).bind(term.id),
    db.prepare(`SELECT sc.component_id AS k, sc.student_id AS s, sc.score FROM scores sc JOIN score_components k ON k.id = sc.component_id JOIN subjects sb ON sb.id = k.subject_id WHERE sb.term_id = ?`).bind(term.id),
    db.prepare(`SELECT g.subject_id AS sub, g.student_id AS s, g.mark FROM grade_overrides g JOIN subjects sb ON sb.id = g.subject_id WHERE sb.term_id = ?`).bind(term.id),
    db.prepare(`SELECT e.classroom_id AS cid, s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, e.number AS no
      FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.term_id = ? AND s.status = 'active' ORDER BY e.number IS NULL, e.number, s.student_code`).bind(term.id),
    db.prepare(`SELECT t.subject_id AS sub, a.classroom_id AS cid, COUNT(DISTINCT a.id) AS n FROM attendance_sessions a JOIN timetable_entries t ON t.classroom_id = a.classroom_id AND t.slot = a.slot AND CAST(strftime('%w', a.on_date) AS INTEGER) = t.weekday % 7
      WHERE t.term_id = ? AND t.subject_id IS NOT NULL AND a.on_date BETWEEN ? AND ? GROUP BY t.subject_id, a.classroom_id`).bind(term.id, term.starts_on, term.ends_on),
    db.prepare(`SELECT t.subject_id AS sub, a.classroom_id AS cid, m.student_id AS sid, m.code, COUNT(DISTINCT a.id) AS n FROM attendance_sessions a JOIN timetable_entries t ON t.classroom_id = a.classroom_id AND t.slot = a.slot AND CAST(strftime('%w', a.on_date) AS INTEGER) = t.weekday % 7
      JOIN attendance_marks m ON m.session_id = a.id WHERE t.term_id = ? AND t.subject_id IS NOT NULL AND a.on_date BETWEEN ? AND ? GROUP BY t.subject_id, a.classroom_id, m.student_id, m.code`).bind(term.id, term.starts_on, term.ends_on),
  ]);
  const key = (a, b) => `${a}|${b}`;
  const compBy = new Map();
  for (const k of comps.results) { const x = key(k.subject_id, k.classroom_id); compBy.set(x, [...(compBy.get(x) || []), k]); }
  const scoreMap = new Map(scs.results.map((r) => [key(r.k, r.s), r.score]));
  const ovBy = new Map();
  for (const o of ovs.results) { if (!ovBy.has(o.sub)) ovBy.set(o.sub, new Map()); ovBy.get(o.sub).set(o.s, { mark: o.mark }); }
  const studBy = new Map();
  for (const s of studs.results) studBy.set(s.cid, [...(studBy.get(s.cid) || []), s]);
  const sessBy = new Map(sess.results.map((r) => [key(r.sub, r.cid), r.n]));
  const attBy = new Map();
  for (const m of marks.results) {
    const x = key(m.sub, m.cid);
    if (!attBy.has(x)) attBy.set(x, new Map());
    const mm = attBy.get(x);
    const o = mm.get(m.sid) || { ok: 0, absent: 0, leave: 0 };
    if (ATT_OK.includes(m.code)) o.ok += m.n;
    if (m.code === 2) o.absent += m.n;
    if (m.code === 4 || m.code === 5) o.leave += m.n;
    mm.set(m.sid, o);
  }
  const out = [];
  for (const c of crs.results) {
    if (onlyApproved && !c.approved_at) continue;
    const cs = compBy.get(key(c.sub, c.cid)) || [];
    const att = attBy.get(key(c.sub, c.cid)) || new Map();
    att.sessions = sessBy.get(key(c.sub, c.cid)) || 0;
    const top = cs.filter((k) => k.enabled && !k.parent_id);
    const max = { before: 0, mid: 0, after: 0, final: 0 };
    top.forEach((k) => (max[sgsBucket(k)] += k.max_score));
    const calc = cs.length ? compute(cs, scoreMap, att, ovBy.get(c.sub) || new Map()) : null;
    const rows = (studBy.get(c.cid) || []).map((s) => {
      const r = calc ? calc(s.id) : null;
      const b = { before: null, mid: null, after: null, final: null };
      if (r) for (const k of top) { const v = r.val[k.id]; if (v != null) b[sgsBucket(k)] = r2((b[sgsBucket(k)] || 0) + v); }
      return { no: s.no, code: s.code, name: s.name, ...b, total: r?.total ?? null, grade: r?.grade ?? '-', att: r?.att.pct ?? null };
    });
    out.push({ sub: c.sub, cid: c.cid, code: c.code, name: c.name, room: c.room, teachers: c.teachers, approved: !!c.approved_at, configured: cs.length > 0, max, rows });
  }
  return json({ term, courses: out });
}
