// โรงเรียนตัวอย่าง (ข้อมูลสมมติทั้งหมด) สำหรับลองระบบในเครื่องและหน้าเดโม
// บัญชี: ผู้ดูแล admin@demo.local · ครู D026 (ประจำชั้น ม.5/1) · ผอ. D901 · ประตู D050 · นักเรียน 20534 · ผู้ปกครอง 0812345678
// รหัสผ่านทุกบัญชี: demo123456
import { hashPassword } from '../src/util.js';

import { DEMO_IMAGES } from './site-fixtures.mjs';

const PW = 'demo123456';
let rs = 20260611;
const rnd = () => ((rs = (rs * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = (a) => a[Math.floor(rnd() * a.length)];
const FIRST_M = ['ภูมิ', 'ธนกร', 'ณัฐวุฒิ', 'กิตติพัฒน์', 'ปัณณวัฒน์', 'ศุภกร', 'อนันต์', 'ชยพล', 'ธีรภัทร', 'วรเมธ', 'พีรพัฒน์', 'ก้องภพ', 'สิรวิชญ์', 'ปกรณ์', 'ภาคิน'];
const FIRST_F = ['ฟ้าใส', 'ปิยธิดา', 'ณัฐณิชา', 'กมลชนก', 'ศิริวรรณ', 'พิมพ์ชนก', 'ชนิดา', 'อรอุมา', 'ธนพร', 'สุพิชญา', 'เบญญาภา', 'กัญญาณัฐ', 'วริศรา', 'ปภาวี', 'ญาดา'];
const LAST = ['ใจดี', 'มีสุข', 'ศรีงาม', 'แสงทอง', 'บุญมา', 'ทองดี', 'คำแก้ว', 'สายสุวรรณ', 'พรหมมา', 'ชัยมงคล', 'อินทร์แก้ว', 'สมบูรณ์', 'ศรีสว่าง', 'วงศ์ดี', 'รุ่งเรือง'];
const GROUPS = [['ภาษาไทย', 'ท', 'ภาษาไทย'], ['คณิตศาสตร์', 'ค', 'คณิตศาสตร์'], ['วิทยาศาสตร์และเทคโนโลยี', 'ว', 'วิทยาศาสตร์'], ['สังคมศึกษาฯ', 'ส', 'สังคมศึกษา'], ['สุขศึกษาและพลศึกษา', 'พ', 'สุขศึกษา'], ['ศิลปะ', 'ศ', 'ศิลปะ'], ['การงานอาชีพ', 'ง', 'การงานอาชีพ'], ['ภาษาต่างประเทศ', 'อ', 'ภาษาอังกฤษ']];

export async function seed(worker, env) {
  const db = env.DB;
  const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
  const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  let cookie = null;
  const call = async (method, path, body) => {
    const r = await worker.fetch(new Request('https://localhost' + path, { method, headers: { 'content-type': 'application/json', 'x-at26': '1', ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
    const sc = r.headers.get('set-cookie');
    if (sc && !cookie) cookie = sc.split(';')[0];
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(path + ': ' + JSON.stringify(data));
    return data;
  };
  await call('POST', '/api/setup/claim', { setup_code: env.SETUP_CODE, display_name: 'ผู้ดูแลระบบ', email: 'admin@demo.local', password: PW });
  await call('PUT', '/api/admin/settings', { school: { name: 'โรงเรียนตัวอย่างวิทยา', code: '0000000000', province: 'ตัวอย่าง' } });
  await call('PUT', '/api/admin/grades', { stages: ['lower_secondary', 'upper_secondary'] });
  const t = await call('PUT', '/api/admin/terms', { year_be: 2569, term_no: 2, starts_on: addDays(today, -45), ends_on: addDays(today, 75), is_current: true, periods: 7, lineup_time: '07:50', rules_template: 'secondary', holidays: [] });
  const grades = ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'];
  await call('PUT', '/api/admin/classrooms', { term_id: t.term_id, rooms: grades.map((g) => ({ grade_code: g, count: 3 })) });

  // นักเรียน 18 ห้อง ห้องละ 28-34 คน
  const rows = [];
  let code = 21001;
  for (let lv = 1; lv <= 6; lv++) for (let rm = 1; rm <= 3; rm++) {
    const n = 28 + Math.floor(rnd() * 7);
    for (let no = 1; no <= n; no++) {
      const f = rnd() < 0.5;
      rows.push({ student_code: String(lv === 2 && rm === 1 && no === 1 ? 20534 : code++), prefix: lv <= 3 ? (f ? 'เด็กหญิง' : 'เด็กชาย') : (f ? 'นางสาว' : 'นาย'), first_name: pick(f ? FIRST_F : FIRST_M), last_name: pick(LAST), gender: f ? 'หญิง' : 'ชาย', class: `ม.${lv}/${rm}`, number: no });
    }
  }
  await call('POST', '/api/admin/import/students', { term_id: t.term_id, rows });

  // ครู 36 คน + ผู้บริหาร + เจ้าหน้าที่ประตู
  const staff = [
    { display_name: 'นายวิทยา ตัวอย่างดี', email: 'd901@demo.local', staff_code: 'D901', position: 'ผู้อำนวยการ', roles: ['director', 'teacher'] },
    { display_name: 'นางสาวกานดา รองดี', email: 'd902@demo.local', staff_code: 'D902', position: 'รองผู้อำนวยการ', roles: ['director', 'timetable', 'registrar', 'duty', 'waste', 'web', 'teacher'] },
    { display_name: 'นายประตู มั่นคง', email: 'd050@demo.local', staff_code: 'D050', position: 'ครู', subject_group: 'กิจการนักเรียน', roles: ['teacher', 'gate', 'discipline', 'waste'] },
  ];
  let k = 1;
  for (let lv = 1; lv <= 6; lv++) for (let rm = 1; rm <= 3; rm++) for (let j = 0; j < 2; j++) {
    const f = rnd() < 0.6;
    const g = GROUPS[(k - 1) % GROUPS.length];
    const id = 'D' + String(k).padStart(3, '0');
    staff.push({ display_name: id === 'D026' ? 'นางสุภัสสรา อินทร์งาม' : `${f ? 'นาง' : 'นาย'}${pick(f ? FIRST_F : FIRST_M)} ${pick(LAST)}`, email: id.toLowerCase() + '@demo.local', staff_code: id, position: pick(['ครู', 'ครูชำนาญการ', 'ครูชำนาญการพิเศษ']), subject_group: g[0], phone: '08000000' + String(k).padStart(2, '0'), homeroom: `ม.${lv}/${rm}`, roles: ['teacher'] });
    k++;
  }
  await call('POST', '/api/admin/import/staff', { rows: staff });
  const users = db.raw.prepare("SELECT u.id, sp.staff_code, sp.subject_group FROM users u JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.kind = 'staff'").all();
  const hash = await hashPassword(PW);
  for (const u of users) {
    db.raw.prepare("INSERT OR IGNORE INTO auth_identities (user_id, provider, subject, secret) SELECT id, 'password', email, ? FROM users WHERE id = ?").run(hash, u.id);
    db.raw.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(u.id);
  }

  // ตารางสอน: ครูสอนตามกลุ่มสาระ
  const teachersBy = {};
  for (const u of users) if (/^D0\d\d$/.test(u.staff_code) && u.staff_code !== 'D050') (teachersBy[u.subject_group] ||= []).push(u.staff_code);
  const DAYS = ['จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];
  const tt = [];
  const busy = new Set();
  for (let lv = 1; lv <= 6; lv++) for (let rm = 1; rm <= 3; rm++) for (let d = 0; d < 5; d++) for (let p = 1; p <= 7; p++) {
    if (d === 2 && p === 7) { continue; }
    for (let tries = 0; tries < 8; tries++) {
      const g = GROUPS[Math.floor(rnd() * GROUPS.length)];
      const tc = pick(teachersBy[g[0]] || ['D026']);
      if (busy.has(`${tc}|${d}|${p}`)) continue;
      busy.add(`${tc}|${d}|${p}`);
      const term = '2';
      tt.push({ teacher: tc, day: DAYS[d], slot: p, classroom: `ม.${lv}/${rm}`, code: `${g[1]}${lv <= 3 ? 2 : 3}${lv <= 3 ? lv : lv - 3}10${term}`, name: g[2] });
      break;
    }
  }
  await call('POST', '/api/admin/import/timetable', { rows: tt, replace: true });

  // ประวัติย้อนหลัง 20 วันทำการ: เข้าแถว + ความดี + มาสาย
  const studs = db.raw.prepare('SELECT s.id, e.classroom_id FROM students s JOIN enrollments e ON e.student_id = s.id').all();
  const byRoom = {};
  for (const s of studs) (byRoom[s.classroom_id] ||= []).push(s.id);
  const homeroom = Object.fromEntries(db.raw.prepare('SELECT classroom_id, MIN(user_id) AS u FROM classroom_teachers GROUP BY classroom_id').all().map((r) => [r.classroom_id, r.u]));
  const items = db.raw.prepare('SELECT * FROM good_items WHERE needs_approval = 0').all();
  const gateUser = users.find((u) => u.staff_code === 'D050').id;
  const ins = {
    sess: db.raw.prepare('INSERT INTO attendance_sessions (classroom_id, on_date, slot, taken_by, taken_at) VALUES (?, ?, 0, ?, ?)'),
    mark: db.raw.prepare('INSERT INTO attendance_marks (session_id, student_id, code, marked_by) VALUES (?, ?, ?, ?)'),
    good: db.raw.prepare("INSERT INTO good_logs (term_id, student_id, item_id, label, points, note, on_date, status, given_by) VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', ?)"),
    gate: db.raw.prepare('INSERT OR IGNORE INTO gate_logs (term_id, student_id, on_date, kind, at_time, recorded_by) VALUES (?, ?, ?, ?, ?, ?)'),
  };
  const d026Room = db.raw.prepare("SELECT ct.classroom_id AS c FROM classroom_teachers ct JOIN staff_profiles sp ON sp.user_id = ct.user_id WHERE sp.staff_code = 'D026'").get()?.c;
  db.raw.exec('BEGIN');
  let day = today, done = 0;
  while (done < 20) {
    const wd = new Date(day + 'T00:00:00Z').getUTCDay();
    if (wd >= 1 && wd <= 5) {
      for (const [cid, ids] of Object.entries(byRoom)) {
        if (day === today && (Number(cid) % 6 === 0 || Number(cid) === d026Room)) continue; // วันนี้ยังเช็คไม่ครบทุกห้อง
        const sid = ins.sess.run(Number(cid), day, homeroom[cid], day + ' 00:55:00').lastInsertRowid;
        for (const s of ids) {
          const x = rnd();
          const c = x < 0.9 ? 1 : x < 0.94 ? 3 : x < 0.97 ? 2 : x < 0.99 ? 5 : 4;
          ins.mark.run(sid, s, c, homeroom[cid]);
          if (c === 3) ins.gate.run(t.term_id, s, day, rnd() < 0.8 ? 'late' : 'detention', '08:0' + Math.floor(rnd() * 9), gateUser);
          if (rnd() < 0.06) { const it = pick(items); ins.good.run(t.term_id, s, it.id, it.label, it.points, it.kind === 'N' ? 'บันทึกตัวอย่าง' : null, day, homeroom[cid]); }
        }
      }
      done++;
    }
    day = addDays(day, -1);
  }
  db.raw.exec('COMMIT');

  // บัญชีนักเรียนตัวอย่าง + ผู้ปกครอง
  const stu = db.raw.prepare("SELECT id, prefix, first_name, last_name FROM students WHERE student_code = '20534'").get();
  const uid = db.raw.prepare("INSERT INTO users (kind, display_name, status) VALUES ('student', ?, 'active')").run(`${stu.prefix}${stu.first_name} ${stu.last_name}`).lastInsertRowid;
  db.raw.prepare('UPDATE students SET user_id = ? WHERE id = ?').run(uid, stu.id);
  db.raw.prepare("INSERT INTO auth_identities (user_id, provider, subject, secret) VALUES (?, 'password', 'stu:20534', ?)").run(uid, hash);
  const gid = db.raw.prepare("INSERT INTO users (kind, display_name, status) VALUES ('guardian', 'นางมาลี ใจดี', 'active')").run().lastInsertRowid;
  db.raw.prepare("INSERT INTO guardians (student_id, user_id, relation) VALUES (?, ?, 'มารดา')").run(stu.id, gid);
  db.raw.prepare("INSERT INTO auth_identities (user_id, provider, subject, secret) VALUES (?, 'password', 'phone:0812345678', ?)").run(gid, hash);
  // ชุมนุมตัวอย่าง: 12 ชุมนุม เปิดรับสมัคร · นักเรียนส่วนใหญ่มีชุมนุมแล้ว (20534 ยังไม่มี ให้ลองเลือกเอง)
  {
    const t = db.raw.prepare('SELECT id, starts_on FROM academic_terms WHERE is_current = 1').get();
    const NAMES = ['ดนตรีสากล', 'นาฏศิลป์', 'หุ่นยนต์', 'ภาษาจีนสนุก', 'หมากล้อม', 'ถ่ายภาพ', 'วอลเลย์บอล', 'ฟุตซอล', 'วิทยาศาสตร์น่ารู้', 'คนรักษ์ป่า', 'อาหารไทย', 'ยุวบรรณารักษ์'];
    const tchs = db.raw.prepare("SELECT user_id FROM staff_profiles WHERE staff_code LIKE 'D0%' ORDER BY staff_code").all().map((r) => r.user_id);
    const d026 = db.raw.prepare("SELECT user_id FROM staff_profiles WHERE staff_code = 'D026'").get().user_id;
    const studs = db.raw.prepare("SELECT e.student_id AS id, s.student_code FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.term_id = ?").all(t.id);
    const cap = Math.ceil((studs.length * 0.9) / NAMES.length) + 5;
    db.raw.exec('BEGIN');
    const clubIds = NAMES.map((n, i) => {
      const id = db.raw.prepare("INSERT INTO clubs (term_id, name, place, capacity, grades, detail) VALUES (?, ?, ?, ?, ?, ?)").run(t.id, 'ชุมนุม' + n, `อาคาร ${1 + (i % 4)}`, cap, i === 2 ? 'M4,M5,M6' : i === 4 ? 'M1,M2,M3' : null, i % 3 ? null : 'กิจกรรมทุกวันพุธ คาบ 7').lastInsertRowid;
      db.raw.prepare('INSERT INTO club_teachers (club_id, user_id) VALUES (?, ?)').run(id, i === 0 ? d026 : tchs[(i * 5) % tchs.length]);
      return Number(id);
    });
    const mem = db.raw.prepare('INSERT INTO club_members (term_id, student_id, club_id) VALUES (?, ?, ?)');
    const grades = new Map(db.raw.prepare('SELECT e.student_id AS id, c.grade_code AS g FROM enrollments e JOIN classrooms c ON c.id = e.classroom_id WHERE e.term_id = ?').all(t.id).map((r) => [r.id, r.g]));
    const cnt = new Map();
    for (const st of studs) {
      if (st.student_code === '20534' || rnd() < 0.08) continue;
      const okC = clubIds.filter((c, i) => (cnt.get(c) || 0) < cap - 3 && !(i === 2 && !/M[456]/.test(grades.get(st.id))) && !(i === 4 && !/M[123]/.test(grades.get(st.id))));
      if (!okC.length) continue;
      const c = okC[Math.floor(rnd() * okC.length)];
      mem.run(t.id, st.id, c); cnt.set(c, (cnt.get(c) || 0) + 1);
    }
    // เช็คชื่อชุมนุมของ D026 ย้อนหลัง 4 ครั้ง
    const ms = db.raw.prepare('SELECT student_id FROM club_members WHERE club_id = ?').all(clubIds[0]).map((r) => r.student_id);
    for (let w = 1; w <= 4; w++) {
      const on = addDays(today, -7 * w);
      if (on < t.starts_on) break;
      const sid = db.raw.prepare('INSERT INTO club_sessions (club_id, on_date, topic, taken_by) VALUES (?, ?, ?, ?)').run(clubIds[0], on, ['ทำความรู้จักเครื่องดนตรี', 'คอร์ดพื้นฐาน', 'ฝึกจังหวะ', 'ซ้อมวง'][w - 1], d026).lastInsertRowid;
      for (const s2 of ms) db.raw.prepare('INSERT INTO club_marks (session_id, student_id, code) VALUES (?, ?, ?)').run(sid, s2, rnd() < 0.88 ? 1 : rnd() < 0.5 ? 2 : 3);
    }
    db.raw.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('club_reg', ?)").run(JSON.stringify({ term_id: t.id, open: true, until: null }));
    // เวรครู: เวรละ 2–3 คนต่อวัน + ลงเวรย้อนหลัง (ส่วนใหญ่มา)
    const dts = db.raw.prepare('SELECT id FROM duty_types ORDER BY sort_order').all().map((r) => r.id);
    const ros = [];
    let k = 0;
    for (const dt of dts) for (let w = 1; w <= 5; w++) {
      const n = dt === dts[1] ? 3 : 2;
      for (let j = 0; j < n; j++) { const u = tchs[(k++ * 7) % tchs.length]; ros.push([dt, w, u]); db.raw.prepare('INSERT OR IGNORE INTO duty_roster (term_id, duty_id, weekday, user_id) VALUES (?, ?, ?, ?)').run(t.id, dt, w, u); }
    }
    db.raw.prepare('INSERT OR IGNORE INTO duty_roster (term_id, duty_id, weekday, user_id) VALUES (?, ?, ?, ?)').run(t.id, dts[0], ((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1, d026);
    const days = db.raw.prepare('SELECT DISTINCT on_date AS d FROM attendance_sessions WHERE slot = 0 AND on_date < ?').all(today).map((r) => r.d);
    for (const d of days) {
      const w = ((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
      for (const [dt, rw, u] of ros) if (rw === w) {
        const x = rnd();
        if (x < 0.1) continue;
        db.raw.prepare('INSERT OR IGNORE INTO duty_checks (on_date, duty_id, user_id, status, at_time) VALUES (?, ?, ?, ?, ?)').run(d, dt, u, x < 0.85 ? 'done' : x < 0.93 ? 'leave' : 'absent', x < 0.85 ? '07:' + String(Math.floor(rnd() * 50) + 5).padStart(2, '0') : null);
      }
    }
    // ธนาคารขยะ: นักเรียนบางส่วนนำขยะมาฝากทุกวันศุกร์ (แลกคะแนนความดี) + ส่งมอบให้ผู้เก็บขยะเดือนละครั้ง
    const wts = db.raw.prepare('SELECT * FROM waste_types ORDER BY sort_order').all();
    const keeper = db.raw.prepare("SELECT user_id FROM staff_profiles WHERE staff_code = 'D050'").get().user_id;
    const fri = days.filter((d) => new Date(d + 'T00:00:00Z').getUTCDay() === 5);
    const savers = studs.filter((st, i) => st.student_code === '20534' || i % 9 === 0);
    let bn = 0;
    for (const d of fri) for (const st of savers) {
      if (rnd() < 0.35) continue;
      const lines = wts.filter(() => rnd() < 0.45).map((w) => ({ w, q: Math.round((0.2 + rnd() * (w.points > 2 ? 0.6 : 3)) * 10) / 10 }));
      if (!lines.length) continue;
      const pts = Math.min(50, Math.round(lines.reduce((a, l) => a + l.q * l.w.points, 0)));
      const gid = pts ? db.raw.prepare("INSERT INTO good_logs (term_id, student_id, label, points, note, on_date, status, given_by, source) VALUES (?, ?, ?, ?, ?, ?, 'ok', ?, 'waste')")
        .run(t.id, st.id, `ฝากธนาคารขยะ (${lines.map((l) => l.w.name).join(', ')})`.slice(0, 120), pts, lines.map((l) => `${l.w.name} ${l.q} ${l.w.unit}`).join(', '), d, keeper).lastInsertRowid : null;
      const batch = 'seed' + ++bn;
      lines.forEach((l, i) => db.raw.prepare("INSERT INTO waste_deposits (term_id, student_id, type_id, type_name, unit, qty, points, good_log_id, batch, on_date, by_user) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        .run(t.id, st.id, l.w.id, l.w.name, l.w.unit, l.q, i ? 0 : pts, gid, batch, d, keeper));
    }
    if (fri.length > 1) {
      const on = fri[Math.floor(fri.length / 2)];
      const got = db.raw.prepare("SELECT type_id, type_name, unit, SUM(qty) q FROM waste_deposits WHERE on_date <= ? GROUP BY type_id").all(on);
      for (const g of got) db.raw.prepare("INSERT INTO waste_donations (on_date, recipient, type_id, type_name, unit, qty, batch, by_user) VALUES (?, 'ลุงสมชาย (ซาเล้ง)', ?, ?, ?, ?, 'seed-don1', ?)").run(on, g.type_id, g.type_name, g.unit, Math.round(g.q * 10) / 10, keeper);
    }

    // เว็บไซต์: ข้อมูลโรงเรียนตัวอย่าง + ข่าว 5 เรื่อง (รูปสังเคราะห์)
    db.raw.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('site', ?)").run(JSON.stringify({
      hero: 'โรงเรียนคุณธรรม มุ่งพัฒนาผู้เรียนให้เก่ง ดี มีความสุข', motto: 'ความรู้คู่คุณธรรม',
      about: 'โรงเรียนสาธิตตัวอย่างนี้เป็นข้อมูลสมมติสำหรับทดลองใช้ระบบ ActionsTrue26\n\nเปิดสอนตั้งแต่ชั้นมัธยมศึกษาปีที่ 1 ถึง 6',
      vision: 'ผู้เรียนมีคุณภาพตามมาตรฐาน มีคุณธรรม และใช้เทคโนโลยีอย่างสร้างสรรค์', mission: '1. พัฒนาผู้เรียนให้มีคุณภาพ\n2. ส่งเสริมคุณธรรมจริยธรรม\n3. พัฒนาครูให้เป็นมืออาชีพ',
      identity: 'ยิ้ม ไหว้ ทักทาย', address: '99 หมู่ 9 ตำบลตัวอย่าง อำเภอเมือง จังหวัดตัวอย่าง 00000', phone: '045-000-000', email: 'demo@school.example',
      facebook: '', website: '', map_url: '', show_staff: true, show_stats: true }));
    const web = db.raw.prepare("SELECT user_id FROM staff_profiles WHERE staff_code = 'D902'").get().user_id;
    const POSTS = [
      ['announce', 'ประกาศรับสมัครนักเรียน ปีการศึกษา 2570 (ตัวอย่าง)', 'โรงเรียนเปิดรับสมัครนักเรียนชั้น ม.1 และ ม.4\n\nรายละเอียดเป็นข้อมูลตัวอย่างสำหรับทดลองระบบ', 1, [0]],
      ['activity', 'กิจกรรมวันพ่อแห่งชาติ (ตัวอย่าง)', 'นักเรียนร่วมกิจกรรมเทิดพระเกียรติ จัดนิทรรศการ และบำเพ็ญประโยชน์รอบโรงเรียน', 0, [1, 2, 3]],
      ['news', 'ธนาคารขยะ ส่งมอบขยะรีไซเคิลให้ผู้เก็บขยะ (ตัวอย่าง)', 'นักเรียนนำขยะรีไซเคิลมาฝากแลกคะแนนความดี และโรงเรียนรวบรวมบริจาคให้ผู้เก็บขยะในชุมชน', 0, [2]],
      ['news', 'ผลการแข่งขันทักษะวิชาการ (ตัวอย่าง)', 'ขอแสดงความยินดีกับนักเรียนที่ได้รับรางวัลในการแข่งขันทักษะวิชาการระดับเขตพื้นที่', 0, [3, 0]],
      ['news', 'ร่างข่าวยังไม่เผยแพร่ (ตัวอย่าง)', 'ข่าวนี้เป็นร่าง จะไม่แสดงบนเว็บไซต์', 0, []],
    ];
    POSTS.forEach(([kind, title, body, pin, ims], i) => {
      const pub = i < 4;
      const at = addDays(today, -i * 3) + ' 09:00:00';
      const pid = db.raw.prepare('INSERT INTO site_posts (kind, title, body, pinned, status, published_at, author_id, views) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(kind, title, body, pin, pub ? 'published' : 'draft', pub ? at : null, web, pub ? 20 + i * 7 : 0).lastInsertRowid;
      const ids = ims.map((k, j) => db.raw.prepare('INSERT INTO site_images (post_id, mime, data, bytes, sort_order, by_user) VALUES (?, ?, ?, ?, ?, ?)')
        .run(pid, 'image/jpeg', DEMO_IMAGES[k], Math.floor(DEMO_IMAGES[k].length * 0.75), j, web).lastInsertRowid);
      if (ids.length) db.raw.prepare('UPDATE site_posts SET cover_id = ? WHERE id = ?').run(ids[0], pid);
    });

    // แชทตัวอย่าง: กลุ่มห้องเรียนของ 20534 (ครูประจำชั้น + ผู้ปกครอง) · แชทครูประจำชั้น ↔ ผู้ปกครอง · กลุ่มครู
    {
      const term = db.raw.prepare('SELECT id FROM academic_terms WHERE is_current = 1').get();
      const room = db.raw.prepare('SELECT c.id, c.label FROM enrollments e JOIN classrooms c ON c.id = e.classroom_id WHERE e.student_id = ? AND e.term_id = ?').get(stu.id, term.id);
      const hrs = db.raw.prepare('SELECT user_id FROM classroom_teachers WHERE classroom_id = ?').all(room.id).map((r) => r.user_id);
      const sid = (c) => db.raw.prepare('SELECT user_id FROM staff_profiles WHERE staff_code = ?').get(c).user_id;
      const adminId = db.raw.prepare("SELECT id FROM users WHERE email = 'admin@demo.local'").get().id;
      const mkRoom = (kind, title, extra = {}) => db.raw.prepare('INSERT INTO chat_rooms (kind, title, dm_key, classroom_id, audience, post_policy, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(kind, title, extra.dm_key || null, extra.classroom_id || null, extra.audience || null, extra.post_policy || 'all', extra.by || null).lastInsertRowid;
      const mem = (r, u, role = 'member') => db.raw.prepare('INSERT OR IGNORE INTO chat_members (room_id, user_id, role) VALUES (?, ?, ?)').run(r, u, role);
      const say = (r, u, body, ago) => {
        const id = db.raw.prepare("INSERT INTO chat_messages (room_id, user_id, body, created_at) VALUES (?, ?, ?, datetime('now', ?))").run(r, u, body, `-${ago} minutes`).lastInsertRowid;
        db.raw.prepare("UPDATE chat_rooms SET last_msg_id = ?, last_at = datetime('now', ?) WHERE id = ?").run(id, `-${ago} minutes`, r);
        if (u) db.raw.prepare('UPDATE chat_members SET last_read_id = ? WHERE room_id = ? AND user_id = ?').run(id, r, u);
        return id;
      };
      const hr = hrs[0];
      const cr = mkRoom('class', `ห้อง ${room.label} · ผู้ปกครอง`, { classroom_id: room.id, audience: 'parents', post_policy: 'staff', by: hr });
      hrs.forEach((u) => mem(cr, u, u === hr ? 'owner' : 'member'));
      mem(cr, gid);
      say(cr, null, `สร้างกลุ่มห้อง ${room.label} · ผู้ปกครอง`, 3000);
      say(cr, hr, 'เรียนผู้ปกครองทุกท่าน กลุ่มนี้ใช้แจ้งข่าวของห้องเรียน (ข้อมูลตัวอย่าง)', 2990);
      say(cr, hr, 'วันศุกร์นี้นักเรียนแต่งกายชุดลูกเสือ-เนตรนารี และนำสมุดพกมาด้วยครับ', 200);
      const dm = mkRoom('dm', null, { dm_key: [hr, gid].sort((a, b) => a - b).join(':'), by: gid });
      mem(dm, hr); mem(dm, gid);
      say(dm, gid, 'สวัสดีค่ะคุณครู วันนี้ลูกมีไข้ ขอลาป่วย 1 วันนะคะ', 400);
      say(dm, hr, 'รับทราบครับ ขอให้หายไว ๆ นะครับ ยื่นใบลาในแอปได้เลยครับ', 390);
      say(dm, gid, 'ขอบคุณค่ะ', 60);
      const d026 = sid('D026'), d902 = sid('D902'), d901 = sid('D901');
      const g = mkRoom('group', 'ครูประจำชั้น ม.5 (ตัวอย่าง)', { by: d026 });
      [[d026, 'owner'], [d902], [d901], [adminId]].forEach(([u, r]) => mem(g, u, r || 'member'));
      say(g, null, 'สร้างกลุ่ม "ครูประจำชั้น ม.5 (ตัวอย่าง)"', 1500);
      say(g, d026, 'แจ้งประชุมครูประจำชั้น ม.5 วันพุธ 15.30 น. ห้องประชุม 1', 1400);
      say(g, d902, 'รับทราบค่ะ', 1300);
      say(g, d901, 'ฝากเตรียมข้อมูลนักเรียนเสี่ยง มส. มาด้วยครับ', 30);
    }

    // สลิปเงินเดือนตัวอย่าง (ตัวเลขสมมุติ): เดือนก่อน = เผยแพร่แล้ว · เดือนนี้ = ฉบับร่าง · D050 เป็นงานการเงิน
    {
      const sid = (c) => db.raw.prepare('SELECT user_id FROM staff_profiles WHERE staff_code = ?').get(c).user_id;
      db.raw.prepare("INSERT OR IGNORE INTO user_roles (user_id, role_key) VALUES (?, 'finance')").run(sid('D050'));
      const staff = db.raw.prepare("SELECT u.id FROM users u WHERE u.kind = 'staff' AND u.status = 'active' ORDER BY u.id").all();
      const items = [{ name: 'เงินเดือน', kind: 'in' }, { name: 'เงินวิทยฐานะ', kind: 'in' }, { name: 'เงินช่วยค่าครองชีพ', kind: 'in' }, { name: 'ภาษี', kind: 'out' }, { name: 'กบข.', kind: 'out' }, { name: 'สหกรณ์ออมทรัพย์', kind: 'out' }, { name: 'ฌกส.', kind: 'out' }];
      const now = new Date(Date.now() + 7 * 3600e3);
      const ym = (d) => d.toISOString().slice(0, 7);
      const prev = ym(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15)));
      const fin = sid('D050');
      for (const [period, status] of [[prev, 'published'], [ym(now), 'draft']]) {
        const bid = db.raw.prepare("INSERT INTO salary_batches (period, title, pay_date, items, status, created_by, published_by, published_at) VALUES (?, 'เงินเดือน', ?, ?, ?, ?, ?, CASE WHEN ? = 'published' THEN datetime('now') END)")
          .run(period, `${period}-27`, JSON.stringify(items), status, fin, status === 'published' ? fin : null, status).lastInsertRowid;
        staff.forEach((u, i) => {
          const base = (15000 + ((u.id * 7919) % 30) * 1000) * 100;
          const a = [base, i % 3 === 0 ? 350000 : 0, base < 1800000 ? 100000 : 0, Math.round(base * 0.03), Math.round(base * 0.03), (i % 4) * 100000, 12000];
          const g = a[0] + a[1] + a[2], d = a[3] + a[4] + a[5] + a[6];
          db.raw.prepare('INSERT INTO salary_slips (batch_id, user_id, amounts, gross, deduct, net) VALUES (?, ?, ?, ?, ?, ?)').run(bid, u.id, JSON.stringify(a), g, d, g - d);
        });
      }
    }
    db.raw.exec('COMMIT');
  }
  await call('POST', '/api/setup/step', { step: 'done' });
}
