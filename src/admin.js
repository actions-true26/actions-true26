// ตั้งค่าครั้งแรก + หน้าผู้ดูแล: ค่าตั้งโรงเรียน ปฏิทิน ห้องเรียน นำเข้ารายชื่อ ผู้ใช้ สุขภาพระบบ
import { all, one, run, audit, getMeta, setMeta, getSetting, setSetting, currentTerm, schemaVersion } from './db.js';
import { setPassword, createSession, createInvite, requireRole, checkPasswordStrength } from './auth.js';
import { GRADE_TEMPLATES, RULE_TEMPLATES, defaultSlots } from './templates.js';
import { HttpError, json, need, readJson, safeEqual, encryptSecret, isDate, isTime, chunk, scrub } from './util.js';

const SETUP_STEPS = ['school', 'calendar', 'classes', 'import', 'done'];

// ---------- ตั้งค่าครั้งแรก ----------
export async function setupStatus(env) {
  const claimed = await getMeta(env.DB, 'setup_claimed_at');
  const step = (await getMeta(env.DB, 'setup_step')) || (claimed ? 'school' : 'claim');
  return json({
    claimed: !!claimed,
    step,
    done: step === 'done',
    secrets_ok: !!(env.SETUP_CODE && env.SETUP_CODE.length >= 8 && env.APP_SECRET && env.APP_SECRET.length >= 32),
    // บอกเฉพาะว่าครบหรือสั้นไป (ไม่เปิดเผยค่า) ให้ผู้ติดตั้งรู้ว่าต้องแก้ตัวไหน
    secrets: { SETUP_CODE: secretState(env.SETUP_CODE, 8), APP_SECRET: secretState(env.APP_SECRET, 32) },
    version: env.APP_VERSION,
  });
}
const secretState = (v, min) => (!v ? 'missing' : String(v).length < min ? 'too_short' : 'ok');

export async function setupClaim(env, request) {
  need(env.SETUP_CODE && env.SETUP_CODE.length >= 8, 'ยังไม่ได้ตั้งค่า SETUP_CODE ใน Cloudflare (Settings → Variables and Secrets)', 500);
  need(env.APP_SECRET && env.APP_SECRET.length >= 32, 'ยังไม่ได้ตั้งค่า APP_SECRET (อย่างน้อย 32 ตัวอักษร)', 500);
  need(!(await getMeta(env.DB, 'setup_claimed_at')), 'ระบบนี้ตั้งค่าผู้ดูแลไปแล้ว', 409);

  const b = await readJson(request);
  need(b.setup_code && safeEqual(String(b.setup_code).trim(), env.SETUP_CODE), 'รหัสติดตั้งไม่ถูกต้อง', 403);
  need(b.display_name && b.email, 'กรอกชื่อและอีเมลผู้ดูแล');
  checkPasswordStrength(b.password);

  const res = await run(env.DB, "INSERT INTO users (kind, display_name, email) VALUES ('staff', ?, ?)", b.display_name.trim(), b.email.trim().toLowerCase());
  const userId = res.meta.last_row_id;
  await setPassword(env.DB, userId, b.email, b.password);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO user_roles (user_id, role_key) VALUES (?, 'admin'), (?, 'teacher')").bind(userId, userId),
  ]);
  await setMeta(env.DB, 'setup_claimed_at', new Date().toISOString());
  await setMeta(env.DB, 'setup_step', 'school');
  await setMeta(env.DB, 'installed_version', env.APP_VERSION);
  await audit(env.DB, userId, 'setup.claim', 'users', userId);

  // แจ้ง actions.info ว่าติดตั้งแล้ว (ส่งแค่รหัสติดตั้งและรุ่น ไม่มีข้อมูลบุคคล) ถ้าล้มเหลวก็ไม่เป็นไร
  try {
    if (env.HUB_URL) {
      await fetch(`${env.HUB_URL}/api/installs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ install_key: env.SETUP_CODE, version: env.APP_VERSION, origin: new URL(request.url).origin }),
      });
    }
  } catch {}

  const cookie = await createSession(env, request, userId);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

export async function setupStep(env, request, user) {
  requireRole(user, 'admin');
  const { step } = await readJson(request);
  need(SETUP_STEPS.includes(step), 'ขั้นตอนไม่ถูกต้อง');
  await setMeta(env.DB, 'setup_step', step);
  return json({ ok: true, step });
}

// ---------- ค่าตั้งโรงเรียน ----------
const PUBLIC_KEYS = ['school', 'schedule', 'features', 'github_repo'];

export async function getSettings(env, user) {
  const rows = await all(env.DB, 'SELECT key, value FROM settings');
  const out = {};
  for (const r of rows) if (PUBLIC_KEYS.includes(r.key)) out[r.key] = JSON.parse(r.value);
  const g = await getSetting(env.DB, 'auth.google');
  out.login = { google: !!(g && g.client_id && g.client_secret_enc), google_hd: g?.hd || null };
  if (user?.roles.includes('admin')) out.auth_google = g ? { client_id: g.client_id, hd: g.hd || '', has_secret: !!g.client_secret_enc } : null;
  return out;
}

export async function putSettings(env, request, user) {
  requireRole(user, 'admin');
  const b = await readJson(request);
  if (b.school) {
    need(b.school.name, 'กรอกชื่อโรงเรียน');
    await setSetting(env.DB, 'school', {
      name: String(b.school.name).trim(),
      code: String(b.school.code || '').trim(),
      province: String(b.school.province || '').trim(),
      logo_url: String(b.school.logo_url || '').trim(),
    }, user.id);
  }
  if (b.schedule) {
    need(!b.schedule.lineup_time || isTime(b.schedule.lineup_time), 'เวลาเข้าแถวต้องเป็นรูปแบบ HH:MM');
    await setSetting(env.DB, 'schedule', { lineup_time: b.schedule.lineup_time || '07:50' }, user.id);
  }
  if (b.github_repo !== undefined) {
    need(b.github_repo === '' || /^[\w.-]+\/[\w.-]+$/.test(b.github_repo), 'ชื่อ repo ต้องอยู่ในรูป owner/repo');
    await setSetting(env.DB, 'github_repo', b.github_repo, user.id);
  }
  if (b.auth_google) {
    const prev = (await getSetting(env.DB, 'auth.google')) || {};
    const next = { client_id: String(b.auth_google.client_id || '').trim(), hd: String(b.auth_google.hd || '').trim().toLowerCase(), client_secret_enc: prev.client_secret_enc };
    if (b.auth_google.client_secret) next.client_secret_enc = await encryptSecret(String(b.auth_google.client_secret).trim(), env.APP_SECRET);
    await setSetting(env.DB, 'auth.google', next, user.id);
  }
  return json({ ok: true, settings: await getSettings(env, user) });
}

// ---------- ระดับชั้น ----------
export async function listGrades(env) {
  return json(await all(env.DB, 'SELECT * FROM grade_levels ORDER BY sort_order'));
}

export async function putGrades(env, request, user) {
  requireRole(user, 'admin');
  const { stages } = await readJson(request); // เช่น ['primary','lower_secondary']
  need(Array.isArray(stages) && stages.length, 'เลือกระดับชั้นอย่างน้อย 1 ระดับ');
  const rows = [];
  for (const s of ['kindergarten', 'primary', 'lower_secondary', 'upper_secondary']) if (stages.includes(s)) rows.push(...GRADE_TEMPLATES[s]);
  const used = await all(env.DB, 'SELECT DISTINCT grade_code FROM classrooms');
  const keep = new Set(rows.map((r) => r[0]));
  const missing = used.filter((u) => !keep.has(u.grade_code));
  need(!missing.length, `ยังมีห้องเรียนของ ${missing.map((m) => m.grade_code).join(', ')} อยู่ ลบห้องก่อน`, 409);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM grade_levels WHERE code NOT IN (SELECT DISTINCT grade_code FROM classrooms)'),
    ...rows.map((r, i) =>
      env.DB.prepare('INSERT INTO grade_levels (code, label, stage, sort_order) VALUES (?, ?, ?, ?) ON CONFLICT(code) DO UPDATE SET label = excluded.label, sort_order = excluded.sort_order')
        .bind(r[0], r[1], r[2], i + 1)),
  ]);
  await audit(env.DB, user.id, 'grades.set', 'grade_levels', null, undefined, stages);
  return listGrades(env);
}

// ---------- ภาคเรียน คาบ วันหยุด เกณฑ์ ----------
export async function listTerms(env) {
  const terms = await all(env.DB, 'SELECT * FROM academic_terms ORDER BY year_be DESC, term_no DESC');
  for (const t of terms) {
    t.slots = await all(env.DB, 'SELECT slot, label, starts, ends FROM period_slots WHERE term_id = ? ORDER BY slot', t.id);
    t.holidays = await all(env.DB, 'SELECT on_date, label FROM holidays WHERE term_id = ? ORDER BY on_date', t.id);
  }
  return json(terms);
}

export async function putTerm(env, request, user) {
  requireRole(user, 'admin', 'timetable');
  const b = await readJson(request);
  const year = Number(b.year_be), termNo = Number(b.term_no);
  need(year >= 2560 && year <= 2700, 'ปีการศึกษาต้องเป็น พ.ศ. เช่น 2570');
  need([1, 2, 3].includes(termNo), 'ภาคเรียนต้องเป็น 1, 2 หรือ 3');
  need(isDate(b.starts_on) && isDate(b.ends_on) && b.starts_on < b.ends_on, 'วันเปิด-ปิดภาคไม่ถูกต้อง');
  const slots = b.slots?.length ? b.slots : defaultSlots(Number(b.periods || 8), b.lineup_time || '07:50');
  for (const s of slots) need(Number.isInteger(s.slot) && s.slot >= 0 && s.slot <= 12 && isTime(s.starts) && isTime(s.ends), `เวลาคาบ ${s.slot} ไม่ถูกต้อง`);
  for (const h of b.holidays || []) need(isDate(h.on_date) && h.label, 'วันหยุดต้องมีวันที่และชื่อ');

  await run(
    env.DB,
    `INSERT INTO academic_terms (year_be, term_no, starts_on, ends_on) VALUES (?, ?, ?, ?)
     ON CONFLICT(year_be, term_no) DO UPDATE SET starts_on = excluded.starts_on, ends_on = excluded.ends_on`,
    year, termNo, b.starts_on, b.ends_on,
  );
  const term = await one(env.DB, 'SELECT id FROM academic_terms WHERE year_be = ? AND term_no = ?', year, termNo);
  const stmts = [
    env.DB.prepare('DELETE FROM period_slots WHERE term_id = ?').bind(term.id),
    ...slots.map((s) => env.DB.prepare('INSERT INTO period_slots (term_id, slot, label, starts, ends) VALUES (?, ?, ?, ?, ?)').bind(term.id, s.slot, s.label || (s.slot ? `คาบ ${s.slot}` : 'เข้าแถว'), s.starts, s.ends)),
    env.DB.prepare('DELETE FROM holidays WHERE term_id = ?').bind(term.id),
    ...(b.holidays || []).map((h) => env.DB.prepare('INSERT INTO holidays (term_id, on_date, label) VALUES (?, ?, ?)').bind(term.id, h.on_date, h.label)),
  ];
  if (b.is_current) {
    stmts.push(env.DB.prepare('UPDATE academic_terms SET is_current = (id = ?)').bind(term.id));
  }
  const tpl = RULE_TEMPLATES[b.rules_template] || null;
  if (tpl) {
    for (const kind of ['goodness', 'late', 'detention']) {
      stmts.push(env.DB.prepare('INSERT INTO rule_sets (term_id, kind, rules) VALUES (?, ?, ?) ON CONFLICT(term_id, kind) DO UPDATE SET rules = excluded.rules').bind(term.id, kind, JSON.stringify(tpl[kind])));
    }
  }
  await env.DB.batch(stmts);
  await audit(env.DB, user.id, 'term.save', 'academic_terms', term.id, undefined, { year, termNo, starts_on: b.starts_on, ends_on: b.ends_on });
  return json({ ok: true, term_id: term.id });
}

// ---------- ห้องเรียน ----------
export async function listClassrooms(env, termId) {
  return all(
    env.DB,
    `SELECT c.id, c.label, c.grade_code, c.room_no, g.sort_order,
            (SELECT COUNT(*) FROM enrollments e JOIN students s ON s.id = e.student_id
              WHERE e.classroom_id = c.id AND s.status = 'active') AS students,
            (SELECT group_concat(u.display_name, ', ') FROM classroom_teachers ct JOIN users u ON u.id = ct.user_id
              WHERE ct.classroom_id = c.id) AS teachers
       FROM classrooms c JOIN grade_levels g ON g.code = c.grade_code
      WHERE c.term_id = ? ORDER BY g.sort_order, c.room_no`,
    termId,
  );
}

export async function putClassrooms(env, request, user) {
  requireRole(user, 'admin', 'registrar');
  const { term_id, rooms } = await readJson(request); // rooms: [{grade_code, count}]
  const term = await one(env.DB, 'SELECT id FROM academic_terms WHERE id = ?', term_id);
  need(term, 'ไม่พบภาคเรียน');
  const grades = Object.fromEntries((await all(env.DB, 'SELECT code, label FROM grade_levels')).map((g) => [g.code, g.label]));
  const stmts = [];
  for (const r of rooms || []) {
    need(grades[r.grade_code], `ไม่มีระดับชั้น ${r.grade_code}`);
    const n = Number(r.count);
    need(Number.isInteger(n) && n >= 0 && n <= 30, 'จำนวนห้องต้องเป็น 0-30');
    for (let i = 1; i <= n; i++) {
      stmts.push(env.DB.prepare('INSERT OR IGNORE INTO classrooms (term_id, grade_code, room_no, label) VALUES (?, ?, ?, ?)').bind(term.id, r.grade_code, i, `${grades[r.grade_code]}/${i}`));
    }
  }
  for (const c of chunk(stmts, 50)) await env.DB.batch(c);
  await audit(env.DB, user.id, 'classrooms.create', 'classrooms', term.id, undefined, rooms);
  return json(await listClassrooms(env, term.id));
}

// ---------- นำเข้ารายชื่อนักเรียน ----------
// rows: [{student_code, prefix, first_name, last_name, gender, class: 'ม.4/2', number}]
export async function importStudents(env, request, user) {
  requireRole(user, 'admin', 'registrar');
  const { term_id, rows, dry_run, missing_ids } = await readJson(request);
  const term = await one(env.DB, 'SELECT id FROM academic_terms WHERE id = ?', term_id);
  need(term, 'ไม่พบภาคเรียน');
  need(Array.isArray(rows) && rows.length && rows.length <= 5000, 'ไม่มีข้อมูล หรือเกิน 5,000 แถว');
  need(rows.every((r) => r && typeof r === 'object' && !Array.isArray(r)), 'ข้อมูลแถวไม่ถูกต้อง');

  const rooms = Object.fromEntries(
    (await all(env.DB, 'SELECT id, label FROM classrooms WHERE term_id = ?', term.id)).map((c) => [c.label.replace(/\s/g, ''), c.id]),
  );
  const errors = [];
  const seen = new Set();
  const clean = [];
  rows.forEach((r, i) => {
    const line = i + 2; // แถว 1 คือหัวตาราง
    const code = String(r.student_code || '').trim();
    const cls = String(r.class || '').replace(/\s/g, '');
    if (!code) return errors.push({ line, error: 'ไม่มีเลขประจำตัว' });
    if (seen.has(code)) return errors.push({ line, error: `เลขประจำตัวซ้ำ ${code}` });
    seen.add(code);
    if (!r.first_name || !r.last_name) return errors.push({ line, error: 'ไม่มีชื่อหรือนามสกุล' });
    if (!rooms[cls]) return errors.push({ line, error: `ไม่พบห้อง ${r.class}` });
    const g = String(r.gender || '').trim();
    const gender = /^(m|ช|ชาย|male|1)$/i.test(g) ? 'M' : /^(f|ญ|หญิง|female|2)$/i.test(g) ? 'F' : null;
    clean.push({ code, prefix: String(r.prefix || '').trim(), first: String(r.first_name).trim(), last: String(r.last_name).trim(), gender, room: rooms[cls], number: Number(r.number) || null });
  });
  // เทียบกับข้อมูลเดิม: ใหม่ / ย้ายห้อง / ไม่อยู่ในไฟล์ (อาจย้ายออก)
  const roomName = Object.fromEntries(Object.entries(rooms).map(([k, v]) => [v, k]));
  const cur = await all(env.DB, `SELECT s.id, s.student_code AS code, COALESCE(s.prefix, '') || s.first_name || ' ' || s.last_name AS name, s.status, e.classroom_id AS room, e.number
      FROM students s LEFT JOIN enrollments e ON e.student_id = s.id AND e.term_id = ?`, term.id);
  const byCode = new Map(cur.map((c) => [c.code, c]));
  const added = clean.filter((s) => !byCode.has(s.code)).length;
  const moved = clean.filter((s) => { const c = byCode.get(s.code); return c && c.room && c.room !== s.room; }).map((s) => ({ code: s.code, name: byCode.get(s.code).name, from: roomName[byCode.get(s.code).room] || '', to: roomName[s.room] }));
  const back = clean.filter((s) => byCode.get(s.code) && byCode.get(s.code).status !== 'active').length;
  // เทียบเฉพาะห้องที่มีในไฟล์ (ไฟล์บางชั้น/บางห้อง ไม่ทำให้คนห้องอื่นกลายเป็น "ไม่อยู่ในไฟล์")
  const fileRooms = new Set(clean.map((s) => s.room));
  const missing = cur.filter((c) => c.room && fileRooms.has(c.room) && c.status === 'active' && !seen.has(c.code)).map((c) => ({ id: c.id, code: c.code, name: c.name, room: roomName[c.room] || '' }));
  if (dry_run || errors.length) return json({ ok: !errors.length, valid: clean.length, errors: errors.slice(0, 200), diff: { added, moved: moved.slice(0, 300), moved_n: moved.length, back, missing: missing.slice(0, 500), missing_n: missing.length, rooms: fileRooms.size } });

  const stmts = [];
  for (const s of clean) {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO students (student_code, prefix, first_name, last_name, gender) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(student_code) DO UPDATE SET prefix = excluded.prefix, first_name = excluded.first_name,
           last_name = excluded.last_name, gender = excluded.gender, status = 'active'`,
      ).bind(s.code, s.prefix, s.first, s.last, s.gender),
      env.DB.prepare(
        `INSERT INTO enrollments (student_id, term_id, classroom_id, number)
         SELECT id, ?, ?, ? FROM students WHERE student_code = ?
         ON CONFLICT(student_id, term_id) DO UPDATE SET number = CASE WHEN excluded.number IS NULL AND enrollments.classroom_id = excluded.classroom_id THEN enrollments.number ELSE excluded.number END,
           classroom_id = excluded.classroom_id`,
      ).bind(term.id, s.room, s.number, s.code),
    );
  }
  // คนที่ไม่อยู่ในไฟล์และผู้ใช้เลือกให้เป็น "ย้ายออก"
  const missSet = new Set(missing.map((m) => m.id));
  const mark = (Array.isArray(missing_ids) ? missing_ids : []).map(Number).filter((id) => missSet.has(id));
  for (const id of mark) stmts.push(env.DB.prepare("UPDATE students SET status = 'moved' WHERE id = ?").bind(id), env.DB.prepare("UPDATE users SET status = 'disabled' WHERE kind = 'student' AND id = (SELECT user_id FROM students WHERE id = ?)").bind(id));
  // คนที่กลับมาเรียน (เคยย้ายออก) เปิดบัญชีนักเรียนคืน
  for (const s of clean) if (byCode.get(s.code) && byCode.get(s.code).status !== 'active') stmts.push(env.DB.prepare("UPDATE users SET status = 'active' WHERE kind = 'student' AND status = 'disabled' AND id = (SELECT user_id FROM students WHERE student_code = ?)").bind(s.code));
  for (const c of chunk(stmts, 50)) await env.DB.batch(c);
  await audit(env.DB, user.id, 'students.import', 'students', term.id, undefined, { count: clean.length, added, moved: moved.length, marked_moved: mark.length });
  return json({ ok: true, imported: clean.length, added, moved: moved.length, marked_moved: mark.length });
}

// ---------- ผู้ใช้ (ครู/บุคลากร) ----------
export async function listUsers(env, user) {
  requireRole(user, 'admin');
  const users = await all(
    env.DB,
    `SELECT u.id, u.display_name, u.email, u.status,
            (SELECT group_concat(role_key) FROM user_roles r WHERE r.user_id = u.id) AS roles,
            (SELECT group_concat(provider) FROM auth_identities a WHERE a.user_id = u.id) AS logins,
            p.staff_code, COALESCE(p.subject_group, '') AS subject_group, p.position
       FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id WHERE u.kind = 'staff' ORDER BY p.subject_group, u.display_name`,
  );
  return json(users.map((u) => ({ ...u, roles: u.roles ? u.roles.split(',') : [], logins: u.logins ? u.logins.split(',') : [] })));
}

// rows: [{display_name, email, roles?: ['teacher'], homeroom?: 'ม.4/2'}]
export async function importStaff(env, request, user) {
  requireRole(user, 'admin');
  const { rows } = await readJson(request);
  need(Array.isArray(rows) && rows.length && rows.length <= 500, 'ไม่มีข้อมูล หรือเกิน 500 คน');
  need(rows.every((r) => r && typeof r === 'object' && !Array.isArray(r)), 'ข้อมูลแถวไม่ถูกต้อง');
  const term = await currentTerm(env.DB);
  const rooms = term
    ? Object.fromEntries((await all(env.DB, 'SELECT id, label FROM classrooms WHERE term_id = ?', term.id)).map((c) => [c.label.replace(/\s/g, ''), c.id]))
    : {};
  const validRoles = new Set((await all(env.DB, 'SELECT key FROM roles')).map((r) => r.key));
  const origin = new URL(request.url).origin;
  const results = [];
  for (const r of rows) {
    const email = String(r.email || '').trim().toLowerCase();
    if (!r.display_name || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
      results.push({ email, error: 'ชื่อหรืออีเมลไม่ถูกต้อง' });
      continue;
    }
    let u = await one(env.DB, 'SELECT id, status FROM users WHERE email = ? COLLATE NOCASE', email);
    if (!u) {
      const res = await run(env.DB, "INSERT INTO users (kind, display_name, email, status) VALUES ('staff', ?, ?, 'invited')", String(r.display_name).trim(), email);
      u = { id: res.meta.last_row_id, status: 'invited' };
    }
    const code = String(r.staff_code || '').trim();
    if (code || r.position || r.subject_group || r.phone) {
      const clash = code ? await one(env.DB, 'SELECT user_id FROM staff_profiles WHERE staff_code = ? COLLATE NOCASE AND user_id <> ?', code, u.id) : null;
      if (clash) results.push({ email, warning: `รหัสครู ${code} ซ้ำกับคนอื่น ไม่ได้บันทึกรหัส` });
      await run(
        env.DB,
        `INSERT INTO staff_profiles (user_id, staff_code, position, subject_group, phone) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET staff_code = COALESCE(excluded.staff_code, staff_code), position = COALESCE(excluded.position, position),
           subject_group = COALESCE(excluded.subject_group, subject_group), phone = COALESCE(excluded.phone, phone)`,
        u.id, code && !clash ? code : null, r.position || null, r.subject_group || null, r.phone || null,
      );
    }
    const roles = (r.roles && r.roles.length ? r.roles : ['teacher']).filter((k) => validRoles.has(k) && k !== 'admin');
    const stmts = roles.map((k) => env.DB.prepare('INSERT OR IGNORE INTO user_roles (user_id, role_key) VALUES (?, ?)').bind(u.id, k));
    const room = r.homeroom ? rooms[String(r.homeroom).replace(/\s/g, '')] : null;
    if (r.homeroom && !room) results.push({ email, warning: `ไม่พบห้อง ${r.homeroom}` });
    if (room) stmts.push(env.DB.prepare('INSERT OR IGNORE INTO classroom_teachers (classroom_id, user_id) VALUES (?, ?)').bind(room, u.id));
    if (stmts.length) await env.DB.batch(stmts);
    const invite_url = u.status === 'invited' ? await createInvite(env.DB, u.id, origin) : null;
    results.push({ email, id: u.id, invite_url });
  }
  await audit(env.DB, user.id, 'staff.import', 'users', null, undefined, { count: rows.length });
  return json({ ok: true, results });
}

export async function reinvite(env, request, user, id) {
  requireRole(user, 'admin');
  const u = await one(env.DB, "SELECT id FROM users WHERE id = ? AND kind = 'staff'", id);
  need(u, 'ไม่พบผู้ใช้', 404);
  await run(env.DB, "UPDATE users SET status = 'invited' WHERE id = ? AND status <> 'active'", id);
  return json({ invite_url: await createInvite(env.DB, u.id, new URL(request.url).origin) });
}

export async function setUserStatus(env, request, user, id) {
  requireRole(user, 'admin');
  const { status } = await readJson(request);
  need(['active', 'disabled'].includes(status), 'สถานะไม่ถูกต้อง');
  need(Number(id) !== user.id, 'ปิดบัญชีตัวเองไม่ได้');
  await run(env.DB, 'UPDATE users SET status = ? WHERE id = ?', status, id);
  if (status === 'disabled') await run(env.DB, 'DELETE FROM sessions WHERE user_id = ?', id);
  await audit(env.DB, user.id, 'user.status', 'users', id, undefined, { status });
  return json({ ok: true });
}

// ตั้งค่าบทบาท (แบบเมนู "ตั้งค่าบทบาท" ของระบบเดิม) + กลุ่มสาระของครู
export async function listRoles(env, user) {
  requireRole(user, 'admin');
  return json(await all(env.DB, 'SELECT key, label FROM roles ORDER BY rowid'));
}

export async function setUserRoles(env, request, user, id) {
  requireRole(user, 'admin');
  const { roles, subject_group } = await readJson(request);
  need(Array.isArray(roles), 'ข้อมูลไม่ถูกต้อง');
  const u = await one(env.DB, "SELECT id FROM users WHERE id = ? AND kind = 'staff'", id);
  need(u, 'ไม่พบผู้ใช้', 404);
  const valid = new Set((await all(env.DB, 'SELECT key FROM roles')).map((r) => r.key));
  const want = [...new Set(roles.filter((k) => valid.has(k)))];
  if (Number(id) === user.id) need(want.includes('admin'), 'ถอดสิทธิ์ผู้ดูแลระบบของตัวเองไม่ได้');
  const before = (await all(env.DB, 'SELECT role_key FROM user_roles WHERE user_id = ?', id)).map((r) => r.role_key);
  const stmts = [env.DB.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(id), ...want.map((k) => env.DB.prepare('INSERT INTO user_roles (user_id, role_key) VALUES (?, ?)').bind(id, k))];
  if (subject_group !== undefined) {
    const g = String(subject_group || '').trim().slice(0, 80) || null;
    stmts.push(env.DB.prepare('INSERT INTO staff_profiles (user_id, subject_group) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET subject_group = excluded.subject_group').bind(id, g));
  }
  await env.DB.batch(stmts);
  await audit(env.DB, user.id, 'user.roles', 'users', id, before, { roles: want, subject_group });
  return json({ ok: true });
}

// ---------- รหัสเช็กชื่อ ----------
export async function listAttendanceCodes(env, user) {
  requireRole(user, 'admin');
  return json(await all(env.DB, 'SELECT * FROM attendance_codes ORDER BY code'));
}

export async function putAttendanceCodes(env, request, user) {
  requireRole(user, 'admin');
  const { codes } = await readJson(request);
  need(Array.isArray(codes), 'ข้อมูลไม่ถูกต้อง');
  await env.DB.batch(
    codes.map((c) => env.DB.prepare('UPDATE attendance_codes SET enabled = ?, label = COALESCE(?, label) WHERE code = ?').bind(c.enabled ? 1 : 0, c.label || null, c.code)),
  );
  await audit(env.DB, user.id, 'attendance_codes.update', 'attendance_codes', null, undefined, codes);
  return json(await all(env.DB, 'SELECT * FROM attendance_codes ORDER BY code'));
}

// ---------- สุขภาพระบบและอัปเดต ----------
async function latestRelease(env) {
  const cached = await getMeta(env.DB, 'release_cache');
  if (cached) {
    const c = JSON.parse(cached);
    if (Date.now() - c.at < 12 * 3600e3) return c.data;
  }
  try {
    const res = await fetch(env.RELEASES_URL, { cf: { cacheTtl: 3600 } });
    if (!res.ok) return null;
    const data = await res.json();
    await setMeta(env.DB, 'release_cache', JSON.stringify({ at: Date.now(), data }));
    return data;
  } catch {
    return null;
  }
}

const cmpVer = (a, b) => {
  const pa = String(a).split('.').map(Number), pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
};

export async function health(env, user) {
  requireRole(user, 'admin');
  const rel = await latestRelease(env);
  const latest = rel?.latest || null;
  const counts = await one(
    env.DB,
    `SELECT (SELECT COUNT(*) FROM students WHERE status = 'active') AS students,
            (SELECT COUNT(*) FROM users WHERE kind = 'staff' AND status = 'active') AS staff,
            (SELECT COUNT(*) FROM attendance_marks) AS marks,
            (SELECT COUNT(*) FROM error_log WHERE at > datetime('now', '-7 days')) AS errors_7d`,
  );
  const errors = await all(env.DB, "SELECT at, route, message FROM error_log WHERE at > datetime('now', '-7 days') ORDER BY id DESC LIMIT 20");
  const repo = await getSetting(env.DB, 'github_repo', '');
  return json({
    version: env.APP_VERSION,
    schema: await schemaVersion(env.DB),
    latest,
    update_available: !!(latest && cmpVer(latest.version, env.APP_VERSION) > 0),
    update_url: repo ? `https://github.com/${repo}/actions/workflows/update-from-upstream.yml` : null,
    term: await currentTerm(env.DB),
    counts,
    errors,
    secrets_ok: !!(env.SETUP_CODE && env.APP_SECRET && env.APP_SECRET.length >= 32),
  });
}

// ส่งรายงานปัญหาให้ทีมพัฒนา: เฉพาะรุ่น จำนวน และข้อความผิดพลาดที่ตัดข้อมูลบุคคลแล้ว
export async function sendReport(env, request, user) {
  requireRole(user, 'admin');
  const { note } = await readJson(request);
  need(env.HUB_URL, 'ยังไม่ได้ตั้ง HUB_URL', 500);
  const errors = await all(env.DB, "SELECT at, route, message FROM error_log WHERE at > datetime('now', '-7 days') ORDER BY id DESC LIMIT 50");
  const payload = {
    install_key: env.SETUP_CODE,
    version: env.APP_VERSION,
    schema: await schemaVersion(env.DB),
    note: scrub(note).slice(0, 1000),
    errors: errors.map((e) => ({ at: e.at, route: e.route, message: scrub(e.message) })),
  };
  const res = await fetch(`${env.HUB_URL}/api/reports`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) });
  if (!res.ok) throw new HttpError(502, 'ส่งรายงานไม่สำเร็จ ลองใหม่ภายหลัง');
  return json({ ok: true, sent: payload });
}
