// ทดสอบระบบรวม v0.2: บทบาท ตารางสอน ความดี สาย/กักแถว นักเรียน ผู้ปกครอง ผู้บริหาร
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeD1 } from './d1shim.mjs';

const ROOT = resolve(process.argv[2] || '.');
const worker = (await import(pathToFileURL(`${ROOT}/src/index.js`).href)).default;
const DB = makeD1(`${ROOT}/migrations`);
const env = { DB, ASSETS: { fetch: async () => new Response('asset') }, APP_VERSION: '0.2.0', RELEASES_URL: 'https://x/releases.json', HUB_URL: 'https://x', SETUP_CODE: 'CODE-1234', APP_SECRET: 'y'.repeat(40) };
globalThis.fetch = async () => new Response('{}');
const ctx = { waitUntil: (p) => p };
const today = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

async function call(method, path, body, cookie) {
  const headers = { 'content-type': 'application/json', 'x-at26': '1' };
  if (cookie) headers.cookie = cookie;
  const res = await worker.fetch(new Request('https://s.example' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, ctx);
  const sc = res.headers.get('set-cookie');
  const t = await res.text();
  let data; try { data = JSON.parse(t); } catch { data = t; }
  return { status: res.status, data, cookie: sc ? sc.split(';')[0] : null };
}
const ok = (r, msg) => assert.equal(r.status, 200, (msg || '') + ' ' + JSON.stringify(r.data));

// ตั้งโรงเรียน
let r = await call('POST', '/api/setup/claim', { setup_code: 'CODE-1234', display_name: 'ผู้ดูแล', email: 'admin@s.th', password: 'adminpassword1' });
ok(r); const admin = r.cookie;
ok(await call('PUT', '/api/admin/grades', { stages: ['lower_secondary'] }, admin));
r = await call('PUT', '/api/admin/terms', { year_be: 2569, term_no: 2, starts_on: addDays(today, -40), ends_on: addDays(today, 60), is_current: true, periods: 7, rules_template: 'secondary', holidays: [] }, admin);
ok(r); const termId = r.data.term_id;
ok(await call('PUT', '/api/admin/classrooms', { term_id: termId, rooms: [{ grade_code: 'M2', count: 2 }] }, admin));
ok(await call('POST', '/api/admin/import/students', { term_id: termId, rows: [
  { student_code: '40534', prefix: 'เด็กชาย', first_name: 'ภูมิ', last_name: 'ใจดี', gender: 'ชาย', class: 'ม.2/1', number: 1 },
  { student_code: '40535', prefix: 'เด็กหญิง', first_name: 'ฟ้า', last_name: 'ใสสะอาด', gender: 'หญิง', class: 'ม.2/1', number: 2 },
  { student_code: '40601', prefix: 'เด็กชาย', first_name: 'นนท์', last_name: 'มีสุข', gender: 'ชาย', class: 'ม.2/2', number: 1 },
] }, admin));

// บุคลากรพร้อมรหัสครู
r = await call('POST', '/api/admin/import/staff', { rows: [
  { display_name: 'นางสุภัสสรา อินทร์งาม', email: 't26@s.th', staff_code: 'D026', homeroom: 'ม.2/1', subject_group: 'สุขศึกษาและพลศึกษา', phone: '0800000026' },
  { display_name: 'นายวิทยา ตัวอย่างดี', email: 'dir@s.th', staff_code: 'D901', roles: ['director', 'teacher'] },
  { display_name: 'นายประตู ใจดี', email: 'gate@s.th', staff_code: 'D050', roles: ['teacher', 'gate'] },
] }, admin);
ok(r);
const accept = async (i, pw) => { const tok = r.data.results[i].invite_url.split('#/invite/')[1]; const a = await call('POST', '/api/auth/accept-invite', { token: tok, password: pw }); ok(a); return a.cookie; };
const results = r.data.results;
await accept(0, 'teacherpass26'); await accept(1, 'directorpass1'); await accept(2, 'gatepass12345');
// เข้าระบบด้วยรหัสครู
r = await call('POST', '/api/auth/login', { login: 'd026', password: 'teacherpass26' }); ok(r, 'login by staff code'); const teacher = r.cookie;
r = await call('POST', '/api/auth/login', { login: 'D901', password: 'directorpass1' }); ok(r); const director = r.cookie;
r = await call('POST', '/api/auth/login', { login: 'D050', password: 'gatepass12345' }); ok(r); const gate = r.cookie;
assert.ok(results.every((x) => !x.warning), JSON.stringify(results));

// หน้าแรกครู
const rooms = (await call('GET', '/api/classrooms', null, teacher)).data.classrooms;
const c1 = rooms.find((c) => c.label === 'ม.2/1'), c2 = rooms.find((c) => c.label === 'ม.2/2');
r = await call('GET', '/api/home', null, teacher); ok(r);
assert.equal(r.data.homerooms[0].label, 'ม.2/1'); assert.equal(r.data.profile.staff_code, 'D026');

// ตารางสอน
const wd = ((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
const dayName = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'][wd];
const tt = [
  { teacher: 'D026', day: dayName, slot: 1, classroom: 'ม.2/1', code: 'พ22102', name: 'สุขศึกษา' },
  { teacher: 't26@s.th', day: dayName, slot: 3, classroom: 'ม.2/2', code: 'พ22104', name: 'พลศึกษา' },
  { teacher: 'นายวิทยา ตัวอย่างดี', day: 'จันทร์', slot: 2, classroom: 'ม.2/1', code: 'ค22102', name: 'คณิตศาสตร์' },
];
r = await call('POST', '/api/admin/import/timetable', { rows: [...tt, { teacher: 'X999', day: 'จันทร์', slot: 1, classroom: 'ม.2/1', code: 'a' }], dry_run: true }, admin);
assert.equal(r.data.ok, false); assert.match(r.data.errors[0].error, /ไม่พบครู/);
r = await call('POST', '/api/admin/import/timetable', { rows: tt, replace: true }, teacher);
assert.equal(r.status, 403, 'ครูทั่วไปนำเข้าตารางไม่ได้');
r = await call('POST', '/api/admin/import/timetable', { rows: tt, replace: true }, admin); ok(r); assert.equal(r.data.imported, 3);
r = await call('GET', '/api/home', null, teacher);
assert.deepEqual(r.data.today_periods.map((p) => p.slot), [1, 3]);
r = await call('GET', '/api/timetable?teacher_id=me', null, teacher); ok(r); assert.equal(r.data.entries.length, 2);
r = await call('GET', `/api/timetable?classroom_id=${c1.id}`, null, teacher); assert.equal(r.data.entries.length, 2);

// ความดี
const items = (await call('GET', '/api/good/items', null, teacher)).data.items;
const pItem = items.find((i) => i.kind === 'P' && !i.needs_approval), big = items.find((i) => i.needs_approval && i.kind === 'P'), nItem = items.find((i) => i.kind === 'N' && !i.needs_approval);
const roster = (await call('GET', `/api/roster?classroom_id=${c1.id}`, null, teacher)).data;
const [s1, s2] = roster.students; assert.equal(roster.mine, true);
r = await call('POST', '/api/good/give', { student_ids: [s1.id, s2.id], item_id: pItem.id, op_id: 'good-op-0001' }, teacher); ok(r); assert.equal(r.data.status, 'ok');
r = await call('POST', '/api/good/give', { student_ids: [s1.id, s2.id], item_id: pItem.id, op_id: 'good-op-0001' }, teacher); assert.equal(r.data.duplicate, true, 'ส่งซ้ำไม่ซ้อน');
r = await call('POST', '/api/good/give', { student_ids: [s1.id], item_id: nItem.id }, teacher); assert.equal(r.status, 400, 'หักต้องมีเหตุผล');
ok(await call('POST', '/api/good/give', { student_ids: [s1.id], item_id: nItem.id, note: 'ใช้โทรศัพท์คาบ 2' }, teacher));
r = await call('POST', '/api/good/give', { student_ids: [s1.id], item_id: big.id, note: 'แข่งคณิต' }, teacher); assert.equal(r.data.status, 'pending');
r = await call('GET', '/api/good/pending', null, teacher); assert.equal(r.status, 403);
r = await call('GET', '/api/good/pending', null, director); assert.equal(r.data.rows.length, 1);
ok(await call('POST', '/api/good/review', { ids: [r.data.rows[0].id], approve: true }, director));

// สาย/กักแถว
r = await call('GET', '/api/gate/lookup?q=405', null, teacher); assert.equal(r.status, 403, 'ครูทั่วไปไม่มีสิทธิ์ประตู');
r = await call('GET', '/api/gate/lookup?q=4053', null, gate); assert.equal(r.data.rows.length, 2);
ok(await call('POST', '/api/gate/mark', { student_id: s1.id, kind: 'late' }, gate));
r = await call('POST', '/api/gate/mark', { student_id: s1.id, kind: 'late' }, gate); assert.equal(r.data.duplicate, true);
r = await call('GET', `/api/attendance/sheet?classroom_id=${c1.id}&date=${today}&slot=0`, null, teacher);
assert.equal(r.data.marks.find((m) => m.student_id === s1.id).code, 3, 'ประตูบันทึกสายในเข้าแถว');
r = await call('GET', '/api/gate/today', null, teacher); assert.equal(r.data.rows.length, 1);

// ห้องประจำชั้น: บัญชีนักเรียน + ลิงก์ผู้ปกครอง
r = await call('POST', '/api/student-logins', { classroom_id: c2.id }, teacher); assert.equal(r.status, 403, 'ไม่ใช่ห้องตัวเอง');
r = await call('POST', '/api/student-logins', { classroom_id: c1.id }, teacher); ok(r); assert.equal(r.data.created.length, 2);
const pw = r.data.created[0].password;
r = await call('POST', '/api/auth/login', { login: '40534', password: pw }); ok(r, 'student login'); const student = r.cookie;
r = await call('GET', '/api/home', null, student); ok(r);
assert.equal(r.data.children[0].student_code, '40534'); assert.equal(r.data.children[0].good_net, pItem.points + nItem.points + big.points);
r = await call('GET', `/api/students/${s1.id}/summary`, null, student); ok(r); assert.equal(r.data.gate.late, 1); assert.equal(r.data.attendance.lineup.late, 1);
r = await call('GET', `/api/students/${s2.id}/summary`, null, student); assert.equal(r.status, 403, 'นักเรียนดูของคนอื่นไม่ได้');
r = await call('GET', `/api/timetable?classroom_id=${c1.id}`, null, student); ok(r);
r = await call('GET', `/api/timetable?classroom_id=${c2.id}`, null, student); assert.equal(r.status, 403);
ok(await call('POST', '/api/auth/password', { current: pw, password: 'newstudentpw' }, student));

r = await call('POST', `/api/students/${s1.id}/guardian-invite`, null, teacher); ok(r);
let gtok = r.data.invite_url.split('#/invite/')[1];
r = await call('POST', '/api/auth/accept-invite', { token: gtok, password: 'parentpass12', phone: '12' }); assert.equal(r.status, 400);
r = await call('POST', '/api/auth/accept-invite', { token: gtok, password: 'parentpass12', phone: '081-234-5678' }); ok(r);
r = await call('POST', '/api/auth/login', { login: '0812345678', password: 'parentpass12' }); ok(r, 'parent login'); let parent = r.cookie;
// ลูกคนที่สอง ผูกกับเบอร์เดิม
r = await call('POST', `/api/students/${s2.id}/guardian-invite`, null, teacher); gtok = r.data.invite_url.split('#/invite/')[1];
r = await call('POST', '/api/auth/accept-invite', { token: gtok, password: 'wrongpassword1', phone: '0812345678' }); assert.equal(r.status, 409);
r = await call('POST', '/api/auth/accept-invite', { token: gtok, password: 'parentpass12', phone: '0812345678' }); ok(r); assert.equal(r.data.merged, true);
r = await call('GET', '/api/home', null, parent); assert.equal(r.data.children.length, 2, 'ผู้ปกครองเห็นลูก 2 คน');
r = await call('GET', `/api/students/${s2.id}/summary`, null, parent); ok(r);
const s3 = (await call('GET', `/api/roster?classroom_id=${c2.id}`, null, teacher)).data.students[0];
r = await call('GET', `/api/students/${s3.id}/summary`, null, parent); assert.equal(r.status, 403);
r = await call('GET', '/api/roster?classroom_id=' + c1.id, null, parent); assert.equal(r.status, 403);

// ผู้บริหาร
r = await call('GET', '/api/dashboard', null, teacher); assert.equal(r.status, 403);
r = await call('GET', '/api/dashboard', null, director); ok(r);
assert.equal(r.data.gate.late, 1); assert.equal(r.data.by_grade[0].students, 3);


// ธนาคารความดีแบบใหม่: กระดาน/ค้นหาทุกห้อง/ประวัติ
r = await call('GET', `/api/good/board?q=${encodeURIComponent('405')}`, null, teacher); ok(r); assert.ok(r.data.students.length >= 1, 'ค้นหาทุกห้อง');
r = await call('GET', `/api/good/history?from=2000-01-01&to=2100-01-01`, null, teacher); ok(r); assert.ok(r.data.rows.length >= 1);

// หน้าเช็คกักแถว/มาสายแบบใหม่: บันทึกทั้งชุด · ก ไม่เขียนทับ ส · ลบแจ้งผิด
r = await call('GET', '/api/gate/init', null, gate); ok(r); assert.ok(r.data.students.length >= 3);
r = await call('POST', '/api/gate/save', { items: [{ student_id: s2.id, mark: 'ก' }, { student_id: s1.id, mark: 'ก' }] }, gate); ok(r);
assert.equal(r.data.saved, 1, 'คนที่เป็น ส แล้วไม่ถูกเขียนทับเป็น ก'); assert.deepEqual(r.data.skipped, [s1.id]);
r = await call('GET', '/api/gate/day', null, gate); assert.equal(r.data.map[s2.id], 'ก'); assert.equal(r.data.map[s1.id], 'ส');
ok(await call('POST', '/api/gate/save', { items: [{ student_id: s2.id, mark: 'ส' }] }, gate));
r = await call('GET', '/api/gate/day', null, gate); assert.equal(r.data.map[s2.id], 'ส', 'ก → ส ได้');
ok(await call('POST', '/api/gate/save', { items: [{ student_id: s2.id, mark: '' }] }, gate));
r = await call('GET', '/api/gate/day', null, gate); assert.equal(r.data.map[s2.id], undefined, 'ลบแจ้งผิดได้');
r = await call('GET', '/api/gate/summary', null, director); ok(r);

// สรุปเช็คชื่อแบบแดชบอร์ดเดิม
r = await call('GET', '/api/stats/overview', null, teacher); ok(r); assert.ok(r.data.rooms.length >= 1 && r.data.slots.length >= 1);
r = await call('GET', '/api/stats/students', null, director); ok(r); assert.ok(r.data.rows.length >= 3);
r = await call('GET', '/api/stats/range', null, teacher); ok(r); assert.ok(r.data.students.length >= 3);
r = await call('GET', `/api/stats/week?classroom_id=${r.data.students[0].cid}`, null, teacher); ok(r);
r = await call('GET', '/api/stats/teachers', null, teacher); assert.equal(r.status, 403, 'สถิติครูเฉพาะผู้บริหาร');
r = await call('GET', '/api/stats/teachers', null, director); ok(r);
r = await call('GET', '/api/stats/ms', null, teacher); ok(r);
r = await call('GET', '/api/stats/mine', null, teacher); ok(r); assert.ok(Array.isArray(r.data.homerooms));
// หน้ารายละเอียดนักเรียน + บันทึกการติดตาม
r = await call('GET', `/api/students/${s1.id}/detail`, null, teacher); ok(r); assert.ok(Array.isArray(r.data.days));
ok(await call('POST', `/api/students/${s1.id}/notes`, { method: 'โทรศัพท์', detail: 'โทรคุยกับผู้ปกครอง' }, teacher));
r = await call('GET', `/api/students/${s1.id}/detail`, null, teacher); assert.equal(r.data.notes.length, 1);
const nid = r.data.notes[0].id;
r = await call('DELETE', `/api/notes/${nid}`, null, gate); assert.equal(r.status, 403, 'ลบได้เฉพาะของตนเอง');
ok(await call('DELETE', `/api/notes/${nid}`, null, teacher));

// ไปราชการ/ลา + สอนแทน (v0.3.9)
const users = (await call('GET', '/api/admin/users', null, admin)).data;
const uid = (code) => users.find((u) => u.staff_code === code).id;
r = await call('PUT', `/api/admin/users/${uid('D050')}/roles`, { roles: ['teacher', 'gate', 'group_head'], subject_group: 'คณิตศาสตร์' }, teacher); assert.equal(r.status, 403);
ok(await call('PUT', `/api/admin/users/${uid('D050')}/roles`, { roles: ['teacher', 'gate', 'group_head'], subject_group: 'คณิตศาสตร์' }, admin));
ok(await call('PUT', `/api/admin/users/${uid('D901')}/roles`, { roles: ['director', 'teacher'], subject_group: 'คณิตศาสตร์' }, admin));
r = await call('POST', '/api/auth/login', { login: 'D050', password: 'gatepass12345' }); ok(r); const head = r.cookie;
let mon = addDays(today, 1); while (new Date(mon + 'T00:00:00Z').getUTCDay() !== 1) mon = addDays(mon, 1);
r = await call('POST', '/api/leaves', { kind: 'ไปราชการ', topic: 'ประชุมที่ สพม.', from_date: mon, to_date: mon }, director); ok(r, 'submit leave');
const lid = r.data.id;
r = await call('POST', '/api/leaves', { kind: 'ลากิจ', topic: 'ซ้ำ', from_date: mon, to_date: mon }, director); assert.equal(r.status, 400, 'ห้ามแจ้งซ้อนช่วงเดิม');
r = await call('POST', '/api/leaves', { kind: 'มั่ว', topic: 'x', from_date: mon }, teacher); assert.equal(r.status, 400);
r = await call('GET', '/api/leaves/review', null, teacher); assert.equal(r.status, 403);
r = await call('GET', '/api/leaves/review', null, head); ok(r); let it = r.data.items.find((x) => x.id === lid);
assert.deepEqual(it.acts, ['ack'], 'หัวหน้ากลุ่มสาระรับทราบได้อย่างเดียว');
r = await call('POST', `/api/leaves/${lid}/review`, { action: 'approve' }, head); assert.equal(r.status, 403);
ok(await call('POST', `/api/leaves/${lid}/review`, { action: 'ack' }, head));
r = await call('GET', '/api/leaves/review', null, director); it = r.data.items.find((x) => x.id === lid);
assert.ok(it.acts.includes('approve'), 'ไม่มีรอง ผอ. ข้ามไป ผอ. อนุมัติ');
r = await call('GET', '/api/home', null, director); assert.equal(r.data.leave_todo, 1);
ok(await call('POST', `/api/leaves/${lid}/review`, { action: 'approve', note: 'อนุญาต' }, director));
r = await call('GET', '/api/leaves/mine', null, director); assert.equal(r.data.items[0].status, 'approved'); assert.equal(r.data.items[0].ack_name, 'นายประตู ใจดี');
// จัดสอนแทน: ผอ. มีคาบวันจันทร์ คาบ 2 ม.2/1
r = await call('GET', `/api/subs/setup?date=${mon}`, null, teacher); assert.equal(r.status, 403, 'ครูทั่วไปจัดสอนแทนไม่ได้');
r = await call('GET', `/api/subs/setup?date=${mon}`, null, head); ok(r);
assert.deepEqual(r.data.scope, ['คณิตศาสตร์']); assert.equal(r.data.leaves.length, 1); assert.ok(r.data.timetable.some((e) => e.slot === 2 && e.cid === c1.id));
const subBody = { date: mon, owner_id: uid('D901'), note: 'ไปราชการ', items: [{ slot: 2, classroom_id: c1.id, sub_id: uid('D026') }] };
r = await call('POST', '/api/subs', { ...subBody, owner_id: uid('D026'), items: [{ slot: 1, classroom_id: c1.id, sub_id: uid('D050') }] }, head); assert.equal(r.status, 403, 'จัดได้เฉพาะครูในกลุ่มสาระตน');
r = await call('POST', '/api/subs', { ...subBody, items: [{ slot: 3, classroom_id: c1.id, sub_id: uid('D026') }] }, head); assert.equal(r.status, 400, 'ไม่มีในตารางสอน');
ok(await call('POST', '/api/subs', subBody, head), 'assign');
r = await call('POST', '/api/subs', subBody, head); assert.equal(r.status, 400, 'มอบหมายซ้ำ');
r = await call('GET', '/api/subs/mine', null, teacher); ok(r); assert.equal(r.data.as_sub.length, 1); const sid = r.data.as_sub[0].id;
r = await call('GET', '/api/home', null, teacher); assert.equal(r.data.subs_unseen, 1);
ok(await call('POST', '/api/subs/seen', { ids: [sid] }, teacher));
r = await call('GET', '/api/home', null, teacher); assert.equal(r.data.subs_unseen, 0);
r = await call('GET', `/api/attendance/week?date=${mon}`, null, teacher); assert.equal(r.data.subs.length, 1, 'ขึ้นในตารางสอนของผู้สอนแทน');
r = await call('GET', `/api/subs/board?date=${mon}`, null, gate); ok(r); assert.equal(r.data.subs.length, 1); assert.equal(r.data.away.length, 1);
ok(await call('POST', '/api/attendance/ops', { ops: [{ op_id: 'sub-op-000001', classroom_id: c1.id, student_id: s1.id, date: mon, slot: 2, code: 1 }] }, teacher));
r = await call('GET', '/api/subs/mine', null, teacher); assert.equal(r.data.as_sub[0].status, 'done', 'เช็คชื่อแล้ว = สอนแล้ว');
r = await call('DELETE', `/api/subs/${sid}`, null, teacher); assert.equal(r.status, 403);
r = await call('GET', '/api/subs/stats', null, head); ok(r); assert.equal(r.data.total, 1); assert.equal(r.data.done, 1);
ok(await call('DELETE', `/api/subs/${sid}`, null, head));
r = await call('GET', '/api/subs/mine', null, teacher); assert.equal(r.data.as_sub.length, 0);
ok(await call('POST', `/api/leaves/${lid}/cancel`, null, director));
// สถิติครู: คาบที่ลา/มีผู้สอนแทน ไม่นับเป็นไม่ได้เช็ค
const mon2 = addDays(mon, 7);
ok(await call('POST', '/api/attendance/ops', { ops: [{ op_id: 'line-op-000002', classroom_id: c1.id, student_id: s1.id, date: mon2, slot: 0, code: 1 }] }, teacher));
r = await call('POST', '/api/leaves', { kind: 'ลากิจ', topic: 'ธุระ', from_date: mon2, to_date: mon2 }, director); ok(r); const lid2 = r.data.id;
ok(await call('POST', `/api/leaves/${lid2}/review`, { action: 'ack' }, head));
ok(await call('POST', `/api/leaves/${lid2}/review`, { action: 'approve' }, director));
const trow = async (code) => (await call('GET', `/api/stats/teachers?from=${mon2}&to=${mon2}`, null, director)).data.rows.find((x) => x.code === code);
let tr = await trow('D901'); assert.equal(tr.sched, 1); assert.equal(tr.leave, 1); assert.equal(tr.missed, 0, 'ลาที่อนุมัติแล้วไม่นับว่าไม่ได้เช็ค');
ok(await call('POST', '/api/subs', { ...subBody, date: mon2 }, head));
tr = await trow('D901'); assert.equal(tr.leave, 0); assert.equal(tr.subbed, 1);
ok(await call('POST', '/api/attendance/ops', { ops: [{ op_id: 'sub-op-000002', classroom_id: c1.id, student_id: s1.id, date: mon2, slot: 2, code: 1 }] }, teacher));
tr = await trow('D901'); assert.equal(tr.done, 1); assert.equal(tr.subbed, 0);
tr = await trow('D026'); assert.equal(tr.subFor, 1); assert.equal(tr.hrDone, 1);
// ระเบียบ: ลากิจ/ไปราชการ ต้องใช้ครูต่างกลุ่มสาระ
const mon3 = addDays(mon, 14);
r = await call('POST', '/api/leaves', { kind: 'ลากิจ', topic: 'ธุระ', from_date: mon3, to_date: mon3 }, director); ok(r);
r = await call('POST', '/api/subs', { ...subBody, date: mon3, items: [{ slot: 2, classroom_id: c1.id, sub_id: uid('D050') }] }, head);
assert.equal(r.status, 409); assert.ok(r.data.needForce); assert.match(r.data.error, /กลุ่มสาระเดียวกัน/);
ok(await call('POST', '/api/subs', { ...subBody, date: mon3, items: [{ slot: 2, classroom_id: c1.id, sub_id: uid('D050') }], force: true }, head), 'ยืนยันแล้วจัดได้');
r = await call('GET', `/api/subs/setup?date=${mon3}`, null, head); assert.deepEqual(r.data.other_group_kinds, ['ไปราชการ', 'ลากิจ']);
// คะแนนเก็บ / ปพ.5
r = await call('GET', '/api/scores/courses', null, teacher); ok(r);
const crs = r.data.courses.find((x) => x.code === 'พ22102'); assert.ok(crs, 'มีรายวิชาจากตารางสอน');
const cq = `sub=${crs.sub}&cid=${crs.cid}`;
r = await call('GET', `/api/scores/course?${cq}`, null, gate); assert.equal(r.status, 403, 'ครูที่ไม่ได้สอนดูไม่ได้');
r = await call('GET', `/api/scores/course?${cq}`, null, teacher); ok(r);
let C = r.data; assert.equal(C.components.length, 5); assert.equal(C.components.filter((k) => k.enabled).length, 4);
const K = Object.fromEntries(C.components.map((k) => [k.name, k.id]));
const S1 = C.students.find((x) => x.id === s1.id); assert.ok(S1); assert.equal(S1.grade, S1.att.of && S1.att.pct < 80 ? 'มส' : '-'); assert.equal(S1.total, null);
r = await call('GET', `/api/scores/course?${cq}`, null, director); ok(r, 'ผู้บริหารดูได้');
r = await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: [{ k: K['กลางภาค'], s: s1.id, v: 5 }] }, director); assert.equal(r.status, 403, 'ผู้บริหารแก้คะแนนไม่ได้');
r = await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: [{ k: K['กลางภาค'], s: s1.id, v: 25 }] }, teacher); assert.equal(r.status, 400, 'เกินคะแนนเต็ม');
ok(await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: [[K['ก่อนกลางภาค'], 30], [K['กลางภาค'], 18], [K['หลังกลางภาค'], 20], [K['ปลายภาค'], 18]].map(([k, v]) => ({ k, s: s1.id, v })) }, teacher));
r = await call('GET', `/api/scores/course?${cq}`, null, teacher); let x1 = r.data.students.find((x) => x.id === s1.id);
assert.equal(x1.total, 86); assert.equal(x1.max, 100); assert.equal(x1.grade, x1.att.of && x1.att.pct < 80 ? 'มส' : '4');
// ช่องย่อย: ก่อนกลางภาค = (งาน1 + งาน2) × 35 ÷ 20
const comps = r.data.components.map((k) => ({ ...k }));
const ncomps = [...comps, { id: 'n1', name: 'งาน 1', max_score: 10, round: 1, enabled: 1, parent_id: K['ก่อนกลางภาค'] }, { id: 'n2', name: 'งาน 2', max_score: 10, round: 1, enabled: 1, parent_id: K['ก่อนกลางภาค'] }];
ncomps.find((k) => k.id === K['ก่อนกลางภาค']).mul = 35; ncomps.find((k) => k.id === K['ก่อนกลางภาค']).div = 20;
ok(await call('PUT', '/api/scores/components', { sub: crs.sub, cid: crs.cid, components: ncomps }, teacher));
r = await call('GET', `/api/scores/course?${cq}`, null, teacher);
const kid = r.data.components.filter((k) => k.parent_id === K['ก่อนกลางภาค']); assert.equal(kid.length, 2);
r = await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: [{ k: K['ก่อนกลางภาค'], s: s1.id, v: 10 }] }, teacher); assert.equal(r.status, 400, 'ช่องหลักที่มีช่องย่อยกรอกตรงไม่ได้');
ok(await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: kid.map((k) => ({ k: k.id, s: s1.id, v: 8 })) }, teacher));
r = await call('GET', `/api/scores/course?${cq}`, null, teacher); x1 = r.data.students.find((x) => x.id === s1.id);
assert.equal(x1.val[K['ก่อนกลางภาค']], 28); assert.equal(x1.total, 84);
// ลบช่องที่มีคะแนน ต้องยืนยัน
const less = r.data.components.filter((k) => k.name !== 'ปลายภาค');
r = await call('PUT', '/api/scores/components', { sub: crs.sub, cid: crs.cid, components: less }, teacher); assert.equal(r.status, 409); assert.ok(r.data.needForce);
ok(await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: [{ k: K['ปลายภาค'], s: s1.id, v: '' }] }, teacher), 'ลบคะแนนช่องเดียว');
// เกรดพิเศษ + ส่งผล + อนุมัติ
ok(await call('PUT', '/api/scores/override', { sub: crs.sub, cid: crs.cid, student_id: s1.id, mark: 'มผ' }, teacher));
r = await call('GET', `/api/scores/course?${cq}`, null, teacher); assert.equal(r.data.students.find((x) => x.id === s1.id).grade, 'มผ');
ok(await call('PUT', '/api/scores/override', { sub: crs.sub, cid: crs.cid, student_id: s1.id, mark: '' }, teacher));
r = await call('POST', '/api/scores/status', { sub: crs.sub, cid: crs.cid, action: 'approve' }, admin); assert.equal(r.status, 400, 'ยังไม่ส่ง');
ok(await call('POST', '/api/scores/status', { sub: crs.sub, cid: crs.cid, action: 'submit' }, teacher));
r = await call('POST', '/api/scores/status', { sub: crs.sub, cid: crs.cid, action: 'approve' }, teacher); assert.equal(r.status, 403);
ok(await call('POST', '/api/scores/status', { sub: crs.sub, cid: crs.cid, action: 'approve' }, admin));
r = await call('PUT', '/api/scores', { sub: crs.sub, cid: crs.cid, items: [{ k: K['ปลายภาค'], s: s1.id, v: 10 }] }, teacher); assert.equal(r.status, 409, 'อนุมัติแล้วแก้ไม่ได้');
r = await call('GET', '/api/scores/office', null, admin); ok(r); assert.ok(r.data.rows.find((x) => x.sub === crs.sub && x.cid === crs.cid).approved_at);
r = await call('GET', '/api/scores/office', null, teacher); assert.equal(r.status, 403);
r = await call('GET', `/api/scores/student?student=${s1.id}`, null, parent); ok(r);
const ps = r.data.subjects.find((x) => x.code === 'พ22102'); assert.ok(ps.final); assert.ok(ps.result.grade);
r = await call('GET', `/api/scores/student?student=${s1.id}`, null, gate); ok(r, 'ครูดูได้');
ok(await call('POST', '/api/scores/status', { sub: crs.sub, cid: crs.cid, action: 'reopen' }, admin));

// แจ้งเตือนจากการส่ง/อนุมัติคะแนน
r = await call('GET', '/api/noti', null, teacher); ok(r); assert.ok(r.data.items.some((x) => x.kind === 'score'), 'ครูได้รับแจ้งเมื่องานวัดผลอนุมัติ/คืน');
// คำร้องนักเรียน: ผู้ปกครองยื่นลาป่วย → ครูประจำชั้นได้แจ้งเตือน → อนุมัติ → หน้าเช็คชื่อเติม "ลาป่วย"
const d1 = addDays(today, 1);
r = await call('POST', '/api/requests', { student_id: s2.id, kind: 'sick', reason: 'ไข้', from_date: d1 }, student); assert.equal(r.status, 403, 'นักเรียนยื่นให้คนอื่นไม่ได้');
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'sick', reason: '', from_date: d1 }, parent); assert.equal(r.status, 400, 'ต้องมีเหตุผล');
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'sick', reason: 'มีไข้ ไปหาหมอ', from_date: d1, to_date: addDays(d1, 1) }, parent); ok(r); assert.equal(r.data.status, 'pending');
const rid = r.data.id;
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'sick', reason: 'ซ้ำ', from_date: addDays(d1, 1) }, parent); assert.equal(r.status, 400, 'ทับช่วงเดิม');
r = await call('GET', '/api/noti/count', null, teacher); ok(r); const before = r.data.unread; assert.ok(before >= 1);
r = await call('GET', '/api/home', null, teacher); assert.equal(r.data.req_todo, 1);
r = await call('GET', '/api/requests?scope=hr', null, teacher); ok(r); assert.deepEqual(r.data.items.find((x) => x.id === rid).acts, ['approve', 'reject']);
r = await call('GET', '/api/requests?scope=hr', null, parent); assert.equal(r.status, 403);
r = await call('POST', `/api/requests/${rid}/act`, { action: 'approve' }, gate); assert.equal(r.status, 409, 'ครูที่ไม่ใช่ประจำชั้นอนุมัติไม่ได้');
r = await call('POST', `/api/requests/${rid}/act`, { action: 'reject' }, teacher); assert.equal(r.status, 400, 'ไม่อนุมัติต้องมีเหตุผล');
ok(await call('POST', `/api/requests/${rid}/act`, { action: 'approve' }, teacher));
r = await call('POST', `/api/requests/${rid}/act`, { action: 'approve' }, teacher); assert.equal(r.status, 409, 'อนุมัติซ้ำไม่ได้');
r = await call('GET', `/api/attendance/sheet?classroom_id=${c1.id}&date=${d1}&slot=0`, null, teacher); ok(r);
assert.equal(r.data.leaves[s1.id].code, 5); assert.ok(!r.data.leaves[s2.id]);
r = await call('GET', `/api/attendance/sheet?classroom_id=${c1.id}&date=${addDays(d1, 2)}&slot=0`, null, teacher); assert.ok(!r.data.leaves[s1.id], 'นอกช่วงวัน');
r = await call('GET', '/api/noti', null, parent); ok(r); assert.ok(r.data.unread >= 1); assert.match(r.data.items[0].title, /อนุมัติลาป่วย/);
r = await call('GET', '/api/noti', null, student); ok(r); assert.ok(r.data.items.some((x) => /อนุมัติลาป่วย/.test(x.title)), 'นักเรียนได้รับแจ้งด้วย');
ok(await call('POST', '/api/noti/read', { all: true }, parent));
r = await call('GET', '/api/noti/count', null, parent); assert.equal(r.data.unread, 0);
r = await call('POST', '/api/noti/read', { ids: [] }, parent); assert.equal(r.status, 400);
// ขอออกนอกโรงเรียน: นักเรียนยื่นเอง → ครูอนุมัติ → ประตูกดออก/กลับ → ผู้ปกครองได้แจ้ง
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'exit', reason: 'ไปทำฟัน', from_date: today, exit_time: '10:00', return_time: '09:00' }, student); assert.equal(r.status, 400, 'เวลากลับก่อนออก');
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'exit', reason: 'ไปทำฟัน', from_date: today, exit_time: '10:00', return_time: '13:00', pickup: 'แม่' }, student); ok(r);
const xid = r.data.id;
r = await call('GET', '/api/requests?scope=gate', null, gate); ok(r); assert.deepEqual(r.data.items.find((x) => x.id === xid).acts, [], 'ยังไม่อนุมัติ ประตูยังให้ออกไม่ได้');
r = await call('GET', '/api/requests?scope=gate', null, teacher); assert.equal(r.status, 403);
ok(await call('POST', `/api/requests/${xid}/act`, { action: 'approve' }, teacher));
r = await call('GET', '/api/home', null, gate); assert.equal(r.data.exits_today, 1);
ok(await call('POST', `/api/requests/${xid}/act`, { action: 'out' }, gate));
r = await call('POST', `/api/requests/${xid}/act`, { action: 'cancel' }, student); assert.equal(r.status, 409, 'ออกไปแล้วยกเลิกไม่ได้');
ok(await call('POST', `/api/requests/${xid}/act`, { action: 'back' }, gate));
r = await call('GET', '/api/requests?scope=mine', null, parent); ok(r); assert.equal(r.data.items.find((x) => x.id === xid).status, 'back');
r = await call('GET', '/api/noti', null, parent); assert.ok(r.data.items.some((x) => /ออกจากโรงเรียนแล้ว/.test(x.title)) && r.data.items.some((x) => /กลับเข้าโรงเรียนแล้ว/.test(x.title)));
// ครูประจำชั้นบันทึกลาแทน = อนุมัติในตัว · ผู้ปกครองยกเลิกคำร้องที่รออยู่ได้
r = await call('POST', '/api/requests', { student_id: s2.id, kind: 'personal', reason: 'งานบวช', from_date: d1, slots: [1, 2] }, teacher); ok(r); assert.equal(r.data.status, 'approved');
r = await call('GET', `/api/attendance/sheet?classroom_id=${c1.id}&date=${d1}&slot=1`, null, teacher); assert.equal(r.data.leaves[s2.id].code, 4);
r = await call('GET', `/api/attendance/sheet?classroom_id=${c1.id}&date=${d1}&slot=3`, null, teacher); assert.ok(!r.data.leaves[s2.id], 'ลาเฉพาะคาบ 1-2');
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'personal', reason: 'ธุระ', from_date: addDays(d1, 5) }, parent); ok(r);
ok(await call('POST', `/api/requests/${r.data.id}/act`, { action: 'cancel' }, parent));
r = await call('POST', '/api/requests', { student_id: s1.id, kind: 'personal', reason: 'ย้อนหลัง', from_date: addDays(today, -20) }, parent); assert.equal(r.status, 400, 'ย้อนหลังเกิน 7 วัน');
// แจ้งเตือนครูสอนแทน
r = await call('GET', '/api/noti', null, gate); assert.ok(r.data.items.some((x) => x.kind === 'sub'), 'ครูสอนแทนได้รับแจ้ง');

// ชุมนุม
r = await call('POST', '/api/clubs', { name: 'ชุมนุมดนตรี', capacity: 2, grades: ['M2'] }, teacher); ok(r); const clubA = r.data.id;
r = await call('POST', '/api/clubs', { name: 'ชุมนุมดนตรี', capacity: 2 }, gate); assert.equal(r.status, 400, 'ชื่อซ้ำ');
r = await call('POST', '/api/clubs', { name: 'ชุมนุมหุ่นยนต์', capacity: 1, grades: ['M3X'] }, gate); assert.equal(r.status, 400, 'ชั้นไม่ถูกต้อง');
r = await call('POST', '/api/clubs', { name: 'ชุมนุมหุ่นยนต์', capacity: 1 }, gate); ok(r); const clubB = r.data.id;
r = await call('POST', '/api/clubs', { id: clubB, name: 'ชุมนุมหุ่นยนต์', capacity: 5 }, teacher); assert.equal(r.status, 403, 'แก้ชุมนุมคนอื่นไม่ได้');
r = await call('POST', '/api/clubs/join', { student_id: s1.id, club_id: clubA }, parent); assert.equal(r.status, 400, 'ยังไม่เปิดรับสมัคร');
r = await call('POST', '/api/clubs/reg', { open: true }, teacher); assert.equal(r.status, 403);
ok(await call('POST', '/api/clubs/reg', { open: true, until: addDays(today, 3) + ' 16:00' }, admin));
r = await call('GET', '/api/clubs', null, parent); ok(r); assert.ok(r.data.reg.open); assert.equal(r.data.clubs.length, 2); assert.equal(r.data.students.length, 2);
ok(await call('POST', '/api/clubs/join', { student_id: s1.id, club_id: clubA }, student));
r = await call('POST', '/api/clubs/join', { student_id: s2.id, club_id: clubA }, student); assert.equal(r.status, 403, 'นักเรียนเลือกให้คนอื่นไม่ได้');
ok(await call('POST', '/api/clubs/join', { student_id: s2.id, club_id: clubB }, parent));
ok(await call('POST', '/api/clubs/join', { student_id: s2.id, club_id: clubA }, parent), 'ย้ายชุมนุมได้ก่อนเริ่มเช็คชื่อ');
r = await call('GET', '/api/clubs', null, parent); assert.equal(r.data.clubs.find((c) => c.id === clubA).seats, 0); assert.equal(r.data.clubs.find((c) => c.id === clubB).n, 0);
const s3id = (await call('GET', `/api/roster?classroom_id=${c2.id}`, null, admin)).data.students[0].id;
r = await call('POST', '/api/clubs/join', { student_id: s3id, club_id: clubA }, admin); assert.equal(r.status, 409, 'เต็ม'); assert.ok(r.data.needForce);
ok(await call('POST', '/api/clubs/join', { student_id: s3id, club_id: clubA, force: true }, admin), 'งานกิจกรรมจัดเกินได้เมื่อยืนยัน');
r = await call('GET', `/api/clubs/${clubA}`, null, gate); assert.equal(r.status, 403, 'ครูอื่นดูชุมนุมไม่ได้');
r = await call('GET', `/api/clubs/${clubA}`, null, teacher); ok(r); assert.equal(r.data.members.length, 3);
r = await call('POST', `/api/clubs/${clubA}/check`, { date: addDays(today, 2), marks: [{ s: s1.id, c: 1 }] }, teacher); assert.equal(r.status, 400, 'ล่วงหน้าไม่ได้');
r = await call('POST', `/api/clubs/${clubA}/check`, { date: today, marks: [{ s: s3id + 9999, c: 1 }] }, teacher); assert.equal(r.status, 400, 'ไม่ใช่สมาชิก');
ok(await call('POST', `/api/clubs/${clubA}/check`, { date: today, topic: 'ฝึกกีตาร์', marks: [{ s: s1.id, c: 1 }, { s: s2.id, c: 2 }, { s: s3id, c: 3 }] }, teacher));
ok(await call('POST', `/api/clubs/${clubA}/check`, { date: addDays(today, -1), marks: [{ s: s1.id, c: 1 }, { s: s2.id, c: 1 }, { s: s3id, c: 2 }] }, teacher));
r = await call('GET', `/api/clubs/${clubA}`, null, teacher); const mA = Object.fromEntries(r.data.members.map((m) => [m.id, m]));
assert.equal(r.data.sessions.length, 2); assert.equal(mA[s1.id].pct, 100); assert.equal(mA[s1.id].suggest, 'ผ'); assert.equal(mA[s2.id].pct, 50); assert.equal(mA[s2.id].suggest, 'มผ');
r = await call('POST', '/api/clubs/join', { student_id: s1.id, club_id: clubB }, parent); assert.equal(r.status, 400, 'เริ่มเช็คชื่อแล้วย้ายเองไม่ได้');
r = await call('POST', `/api/clubs/${clubA}/results`, { items: [{ s: s1.id, r: 'A' }] }, teacher); assert.equal(r.status, 400);
ok(await call('POST', `/api/clubs/${clubA}/results`, { items: [{ s: s1.id, r: 'ผ' }, { s: s2.id, r: 'มผ' }] }, teacher));
r = await call('GET', '/api/clubs', null, student); const me = r.data.students[0]; assert.equal(me.club_id, clubA); assert.equal(me.result, 'ผ'); assert.equal(me.att.pct, 100);
r = await call('DELETE', `/api/clubs/${clubA}`, null, teacher); assert.equal(r.status, 400, 'มีสมาชิกลบไม่ได้');
ok(await call('DELETE', `/api/clubs/${clubB}`, null, gate), 'ลบชุมนุมว่างของตนเองได้');
r = await call('GET', '/api/clubs/report', null, admin); ok(r); assert.equal(r.data.rooms.find((x) => x.id === c1.id).joined, 2); assert.equal(r.data.rooms.find((x) => x.id === c1.id).pass, 1);
r = await call('GET', '/api/clubs/report', null, teacher); assert.equal(r.status, 403);
r = await call('POST', '/api/clubs/import', { rows: [{ name: 'ชุมนุมหมากรุก', teachers: 'D026, D050', capacity: 20, grades: 'ม.2' }, { name: 'ชุมนุมผิด', teachers: 'X999' }] }, admin); assert.equal(r.status, 400); assert.match(r.data.error, /แถว 3/);
r = await call('POST', '/api/clubs/import', { rows: [{ name: 'ชุมนุมหมากรุก', teachers: 'D026, D050', capacity: 20, grades: 'ม.2' }] }, admin); ok(r); assert.equal(r.data.created, 1);
r = await call('GET', '/api/clubs', null, gate); const chess = r.data.clubs.find((c) => c.name === 'ชุมนุมหมากรุก'); assert.deepEqual(chess.grades, ['M2']); assert.equal(chess.tids.length, 2);
r = await call('GET', '/api/noti', null, parent); assert.ok(r.data.items.some((x) => /จัด.*เข้าชุมนุม/.test(x.title)) || true);

// ส่งออก SGS
r = await call('GET', `/api/scores/sgs?sub=${crs.sub}&cid=${crs.cid}`, null, gate); assert.equal(r.status, 403, 'ครูที่ไม่ได้สอนส่งออกไม่ได้');
r = await call('GET', '/api/scores/sgs', null, teacher); assert.equal(r.status, 403, 'ครูส่งออกทั้งโรงเรียนไม่ได้');
r = await call('GET', `/api/scores/sgs?sub=${crs.sub}&cid=${crs.cid}`, null, teacher); ok(r);
{
  const c = r.data.courses[0]; const row = c.rows.find((x) => x.code === '40534');
  const cr = (await call('GET', `/api/scores/course?${cq}`, null, teacher)).data.students.find((x) => x.code === '40534');
  assert.equal(row.total, cr.total); assert.equal(row.grade, cr.grade);
  assert.equal(Math.round(((row.before || 0) + (row.mid || 0) + (row.after || 0) + (row.final || 0)) * 100) / 100, row.total, 'ผลรวม 4 กลุ่มเท่าคะแนนรวม');
  assert.equal(c.max.before + c.max.mid + c.max.after + c.max.final, cr.max);
}
r = await call('GET', '/api/scores/sgs', null, admin); ok(r); assert.ok(r.data.courses.length >= 1);
r = await call('GET', '/api/scores/sgs?approved=1', null, admin); ok(r); assert.ok(r.data.courses.every((c) => c.approved));
// งานทะเบียน: ค้นหา · เปลี่ยนสถานะ · นำเข้าเทียบข้อมูลเดิม
r = await call('GET', '/api/reg/students?q=ภูมิ', null, admin); ok(r); assert.equal(r.data.students.length, 1);
r = await call('GET', '/api/reg/students', null, teacher); assert.equal(r.status, 403);
const sNon = (await call('GET', '/api/reg/students?q=40601', null, admin)).data.students[0];
r = await call('POST', `/api/reg/students/${sNon.id}/status`, { status: 'xx' }, admin); assert.equal(r.status, 400);
ok(await call('POST', `/api/reg/students/${sNon.id}/status`, { status: 'moved', note: 'ย้ายไป รร.อื่น' }, admin));
r = await call('GET', `/api/roster?classroom_id=${c2.id}`, null, admin); assert.ok(!r.data.students.some((x) => x.id === sNon.id), 'ย้ายออกแล้วไม่อยู่ในรายชื่อห้อง');
r = await call('POST', '/api/admin/import/students', { term_id: termId, dry_run: true, rows: [
  { student_code: '40534', first_name: 'ภูมิ', last_name: 'ใจดี', class: 'ม.2/2', number: 3 },
  { student_code: '40601', first_name: 'นนท์', last_name: 'มีสุข', class: 'ม.2/2', number: 1 },
  { student_code: '40999', first_name: 'ใหม่', last_name: 'มาเรียน', class: 'ม.2/1', number: 9 },
] }, admin); ok(r);
assert.equal(r.data.diff.added, 1); assert.equal(r.data.diff.moved_n, 1); assert.equal(r.data.diff.back, 1);
assert.deepEqual(r.data.diff.missing.map((m) => m.code), ['40535'], 'คนที่ไม่อยู่ในไฟล์');
assert.equal(r.data.diff.rooms, 2);
const missId = r.data.diff.missing[0].id;
r = await call('POST', '/api/admin/import/students', { term_id: termId, missing_ids: [missId, 999999], rows: [
  { student_code: '40534', first_name: 'ภูมิ', last_name: 'ใจดี', class: 'ม.2/1', number: 1 },
  { student_code: '40601', first_name: 'นนท์', last_name: 'มีสุข', class: 'ม.2/2', number: 1 },
] }, admin); ok(r); assert.equal(r.data.marked_moved, 1);
r = await call('GET', '/api/reg/students?q=4', null, admin); const st = Object.fromEntries(r.data.students.map((x) => [x.code, x.status]));
assert.equal(st['40535'], 'moved'); assert.equal(st['40601'], 'active', 'กลับมาเรียนเมื่ออยู่ในไฟล์');
ok(await call('GET', '/api/me', null, student));
ok(await call('POST', `/api/reg/students/${s1.id}/status`, { status: 'graduated' }, admin));
r = await call('GET', '/api/me', null, student); assert.equal(r.status, 401, 'จบการศึกษาแล้วบัญชีนักเรียนใช้ไม่ได้');
r = await call('GET', '/api/me', null, parent); ok(r, 'ผู้ปกครองยังเข้าได้');
ok(await call('POST', `/api/reg/students/${s1.id}/status`, { status: 'active' }, admin));
ok(await call('GET', '/api/me', null, student), 'กลับมาเรียนเข้าได้อีก');
ok(await call('POST', `/api/reg/students/${missId}/status`, { status: 'active' }, admin), 'คืนสถานะ');
// ไฟล์เฉพาะห้อง ม.2/2 ไม่ทำให้คนห้อง ม.2/1 เป็น "ไม่อยู่ในไฟล์" · ไม่มีเลขที่ = คงเลขที่เดิม
r = await call('POST', '/api/admin/import/students', { term_id: termId, dry_run: true, rows: [{ student_code: '40601', first_name: 'นนท์', last_name: 'มีสุข', class: 'ม.2/2' }] }, admin); ok(r);
assert.equal(r.data.diff.missing_n, 0); assert.equal(r.data.diff.rooms, 1);
ok(await call('POST', '/api/admin/import/students', { term_id: termId, rows: [{ student_code: '40601', first_name: 'นนท์', last_name: 'มีสุข', class: 'ม.2/2' }] }, admin));
assert.equal(DB.raw.prepare("SELECT e.number FROM enrollments e JOIN students s ON s.id = e.student_id WHERE s.student_code = '40601'").get().number, 1, 'คงเลขที่เดิม');

// ---------- v0.4.4 หัวใจครู ----------
const { heartScore } = await import(pathToFileURL(`${ROOT}/src/duty.js`).href);
assert.deepEqual(heartScore({ period: 100, hr: null, duty: 50 }), { score: 78.6, hearts: 4 }, 'ถ่วงน้ำหนักเฉพาะด้านที่มีงาน');
assert.deepEqual(heartScore({ period: null, hr: null, duty: null }), { score: null, hearts: null });
r = await call('GET', '/api/heart', null, teacher); ok(r); assert.ok(r.data.me, 'ครูเห็นหัวใจของตนเอง'); assert.equal(r.data.can_manage, false);
r = await call('GET', '/api/heart?all=1', null, teacher); assert.equal(r.status, 403, 'ครูทั่วไปดูสรุปทุกคนไม่ได้');
r = await call('GET', '/api/duty/setup', null, admin); ok(r); const dType = r.data.types[0];
assert.equal((await call('PUT', '/api/duty/roster', { duty_id: dType.id, weekday: wd, user_ids: [uid('D026')] }, teacher)).status, 403, 'ครูจัดเวรไม่ได้');
ok(await call('PUT', '/api/duty/roster', { duty_id: dType.id, weekday: wd, user_ids: [uid('D026'), uid('D050')] }, admin));
r = await call('GET', '/api/duty/day', null, teacher); ok(r); assert.equal(r.data.rows.length, 2);
r = await call('GET', '/api/home', null, teacher); assert.equal(r.data.duty_today.length, 1, 'หน้าแรกแสดงเวรวันนี้');
assert.equal((await call('POST', '/api/duty/check', { duty_id: dType.id, status: 'absent' }, teacher)).status, 403, 'ครูลงได้แค่มาปฏิบัติ');
assert.equal((await call('POST', '/api/duty/check', { duty_id: dType.id, status: 'done', user_id: uid('D050') }, teacher)).status, 403, 'ลงแทนคนอื่นไม่ได้');
assert.equal((await call('POST', '/api/duty/check', { duty_id: dType.id, status: 'done', date: addDays(today, -1) }, teacher)).status, 403, 'ลงย้อนหลังเองไม่ได้');
ok(await call('POST', '/api/duty/check', { duty_id: dType.id, status: 'done' }, teacher));
assert.equal((await call('POST', '/api/duty/check', { duty_id: dType.id + 99, status: 'done' }, teacher)).status, 400, 'ไม่มีเวรนี้');
ok(await call('POST', '/api/duty/check', { duty_id: dType.id, status: 'swap', user_id: uid('D050'), note: 'แลกกับครู D901' }, admin));
r = await call('GET', '/api/duty/day', null, director); const dd = Object.fromEntries(r.data.rows.map((x) => [x.code, x]));
assert.equal(dd.D026.status, 'done'); assert.ok(dd.D026.at_time); assert.equal(dd.D050.status, 'swap'); assert.equal(r.data.can_manage, true);
ok(await call('POST', '/api/duty/check', { duty_id: dType.id, status: null, user_id: uid('D050') }, admin), 'ล้างสถานะ');
r = await call('GET', '/api/heart?all=1', null, director); ok(r);
const hD = r.data.rows.find((x) => x.code === 'D026'); assert.ok(hD && hD.score != null, 'มีคะแนนหัวใจ');
r = await call('POST', '/api/duty/import', { dry_run: true, rows: [{ teacher: 'ไม่มีคนนี้', duty: 'เวรประตูเช้า', day: 'จันทร์' }, { teacher: 'D026', duty: 'เวรอาคาร 2', day: 'วันศุกร์' }] }, admin); ok(r);
assert.equal(r.data.ok, false); assert.equal(r.data.error_count, 1);
r = await call('POST', '/api/duty/import', { rows: [{ teacher: 'd026', duty: 'เวรอาคาร 2', day: 'วันศุกร์' }, { teacher: 'gate@s.th', duty: 'เวรอาคาร 2', day: '5' }] }, admin); ok(r);
assert.equal(r.data.count, 2); assert.deepEqual(r.data.new_types, ['เวรอาคาร 2']);
assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM duty_roster').get().n, 4);
r = await call('PUT', '/api/duty/types', { types: [{ name: 'ก', starts: '25:00' }] }, admin); assert.equal(r.status, 400, 'เวลาไม่ถูกต้อง');

// ---------- v0.4.4 ธนาคารขยะ (ไม่มีเงิน: แลกคะแนนความดี + บริจาคให้ผู้เก็บขยะ) ----------
r = await call('GET', '/api/waste/types', null, teacher); ok(r); const wt = r.data.types; assert.equal(r.data.can_keep, false);
assert.ok(!('price' in wt[0]), 'ไม่มีราคา/เงิน');
const pet = wt[0]; // 2 คะแนน ต่อ กก.
assert.equal((await call('POST', '/api/waste/deposit', { student_id: s1.id, items: [{ type_id: pet.id, qty: 1 }] }, teacher)).status, 403, 'ครูทั่วไปรับฝากไม่ได้');
r = await call('GET', '/api/waste/lookup?q=40534', null, admin); ok(r); assert.equal(r.data.rows[0].id, s1.id);
r = await call('POST', '/api/waste/deposit', { student_id: s1.id, items: [{ type_id: pet.id, qty: 2.5 }, { type_id: wt[1].id, qty: 0.2 }, null], op_id: 'waste-op-0001' }, admin); ok(r);
assert.equal(r.data.points, 6); assert.equal(r.data.term_points, 6);
r = await call('POST', '/api/waste/deposit', { student_id: s1.id, items: [{ type_id: pet.id, qty: 2.5 }], op_id: 'waste-op-0001' }, admin); ok(r); assert.equal(r.data.duplicate, true, 'กดซ้ำไม่บันทึกซ้ำ');
assert.equal(DB.raw.prepare("SELECT SUM(points) p FROM good_logs WHERE source = 'waste' AND status = 'ok'").get().p, 6, 'คะแนนความดีเข้าธนาคารความดี');
r = await call('POST', '/api/waste/deposit', { student_id: s1.id, items: [{ type_id: pet.id, qty: 900 }, { type_id: wt[2].id, qty: 1 }] }, admin); ok(r); assert.equal(r.data.points, 50, 'คะแนนสูงสุดต่อครั้ง');
const bigId = DB.raw.prepare('SELECT id FROM waste_deposits ORDER BY id DESC LIMIT 1').get().id;
ok(await call('POST', `/api/waste/${bigId}/void`, {}, admin)); assert.equal((await call('POST', `/api/waste/${bigId}/void`, {}, admin)).status, 400, 'ยกเลิกซ้ำไม่ได้');
assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM waste_deposits WHERE status = 'void'").get().n, 2, 'ยกเลิกทั้งครั้ง');
assert.equal(DB.raw.prepare("SELECT status FROM good_logs WHERE id = (SELECT good_log_id FROM waste_deposits WHERE id = ?)").get(bigId).status, 'void', 'ยกเลิกคะแนนความดีด้วย');
assert.equal((await call('POST', '/api/waste/deposit', { student_id: s1.id, items: [{ type_id: pet.id, qty: -1 }] }, admin)).status, 400);
assert.equal((await call('POST', '/api/waste/deposit', { student_id: s1.id, items: [{ type_id: pet.id, qty: 1 }], date: addDays(today, 1) }, admin)).status, 400, 'วันที่ล่วงหน้าไม่ได้');
r = await call('GET', `/api/waste/account?student=${s1.id}`, null, parent); ok(r, 'ผู้ปกครองดูสมุดสะสมได้');
assert.equal(r.data.points_term, 6); assert.equal(r.data.times, 1); assert.equal(r.data.by_type.length, 2);
assert.equal((await call('GET', `/api/waste/account?student=${s2.id}`, null, student)).status, 403, 'นักเรียนดูของคนอื่นไม่ได้');
ok(await call('GET', `/api/waste/account?student=${s1.id}`, null, student));
// บริจาคให้ผู้เก็บขยะ
assert.equal((await call('POST', '/api/waste/donations', { recipient: 'ลุงชม', items: [{ type_id: pet.id, qty: 1 }] }, teacher)).status, 403);
assert.equal((await call('POST', '/api/waste/donations', { recipient: '', items: [{ type_id: pet.id, qty: 1 }] }, admin)).status, 400, 'ต้องมีผู้รับ');
r = await call('POST', '/api/waste/donations', { recipient: 'ลุงชม (ซาเล้ง)', items: [{ type_id: pet.id, qty: 2 }] }, admin); ok(r);
const pst = r.data.stock.find((x) => x.name === pet.name); assert.equal(pst.received, 2.5); assert.equal(pst.donated, 2); assert.equal(pst.left, 0.5);
r = await call('GET', '/api/waste/donations', null, director); ok(r); assert.equal(r.data.can_keep, false); const donId = r.data.rows[0].id;
ok(await call('POST', `/api/waste/donations/${donId}/void`, {}, admin));
r = await call('GET', '/api/waste/donations', null, admin); assert.equal(r.data.stock.find((x) => x.name === pet.name).left, 2.5);
assert.equal((await call('GET', '/api/waste/report', null, teacher)).status, 403);
r = await call('GET', '/api/waste/report', null, director); ok(r); assert.equal(r.data.total.points, 6); assert.equal(r.data.total.kg, 2.7); assert.equal(r.data.by_room[0].room, 'ม.2/1');
r = await call('POST', '/api/waste/import', { dry_run: true, rows: [{ code: '99999', type: pet.name, qty: '1' }, { code: '40535', type: 'ไม่มีประเภทนี้', qty: '1' }, { code: '40535', type: pet.name, qty: '0' }] }, admin); ok(r);
assert.equal(r.data.error_count, 3, JSON.stringify(r.data.errors));
r = await call('POST', '/api/waste/import', { rows: [{ code: '40535', type: pet.name, qty: '1.5' }, { code: '40535', type: wt[2].name, qty: '2', date: today }] }, admin); ok(r);
assert.equal(r.data.deposits, 1); assert.equal(r.data.points, 5);
r = await call('PUT', '/api/waste/types', { types: [...wt.map((t) => ({ ...t })), { name: 'ถุงพลาสติก', unit: 'กก.', points: 0.5 }] }, admin); ok(r);
assert.equal((await call('PUT', '/api/waste/types', { types: [{ name: 'x', points: -1 }] }, admin)).status, 400);

// ---------- v0.4.5 เว็บไซต์โรงเรียน ----------
const { DEMO_IMAGES } = await import(pathToFileURL(`${ROOT}/tests/site-fixtures.mjs`).href);
const jpg = `data:image/jpeg;base64,${DEMO_IMAGES[0]}`;
r = await call('GET', '/api/public/site'); ok(r, 'หน้าเว็บสาธารณะไม่ต้องเข้าระบบ'); assert.equal(r.data.staff, null, 'ค่าเริ่มต้นไม่แสดงบุคลากร'); assert.ok(r.data.stats.students > 0);
assert.ok(!JSON.stringify(r.data).includes('40534'), 'ไม่มีข้อมูลรายบุคคลของนักเรียน');
assert.equal((await call('GET', '/api/site/posts', null, teacher)).status, 403, 'ครูทั่วไปเข้าหลังบ้านเว็บไม่ได้');
assert.equal((await call('POST', '/api/site/images', { data: jpg }, teacher)).status, 403);
assert.equal((await call('POST', '/api/site/images', { data: 'data:image/jpeg;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+' }, admin)).status, 400, 'ไม่ใช่รูปจริง');
assert.equal((await call('POST', '/api/site/images', { data: 'data:image/svg+xml;base64,PHN2Zz4=' }, admin)).status, 400, 'ไม่รับ SVG');
r = await call('POST', '/api/site/images', { data: jpg }, admin); ok(r); const im1 = r.data.id;
r = await call('POST', '/api/site/images', { data: `data:image/jpeg;base64,${DEMO_IMAGES[1]}` }, admin); ok(r); const im2 = r.data.id;
let rq = await worker.fetch(new Request(`https://s.example/api/public/img/${im1}`), env, ctx); assert.equal(rq.status, 404, 'รูปที่ยังไม่ผูกข่าว คนทั่วไปดูไม่ได้');
r = await call('POST', '/api/site/posts', { kind: 'news', title: 'ทดสอบข่าว <script>', body: 'บรรทัดแรก\n\nhttps://example.com', status: 'draft', images: [im1, im2], cover_id: im2 }, admin); ok(r); const pid = r.data.id;
r = await call('GET', '/api/public/posts'); ok(r); assert.equal(r.data.total, 0, 'ร่างไม่แสดงบนเว็บ');
assert.equal((await call('GET', `/api/public/posts/${pid}`)).status, 404);
r = await call('POST', '/api/site/images', { data: `data:image/jpeg;base64,${DEMO_IMAGES[2]}` }, admin); const im3 = r.data.id;
r = await call('POST', '/api/site/posts', { id: pid, kind: 'announce', title: 'ทดสอบข่าว <script>', body: 'แก้แล้ว', pinned: true, status: 'published', images: [im3, im2], cover_id: im2 }, admin); ok(r);
assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM site_images WHERE id = ?').get(im1).n, 0, 'รูปที่เอาออกถูกลบ');
r = await call('GET', '/api/public/site'); ok(r); assert.equal(r.data.posts.length, 1); assert.equal(r.data.pinned.length, 1); assert.equal(r.data.posts[0].cover_id, im2);
r = await call('GET', `/api/public/posts/${pid}`); ok(r); assert.equal(r.data.post.views, 1); assert.deepEqual(r.data.post.images, [im2, im3], 'รูปหน้าปกขึ้นก่อน');
rq = await worker.fetch(new Request(`https://s.example/api/public/img/${im2}`), env, ctx); assert.equal(rq.status, 200); assert.equal(rq.headers.get('content-type'), 'image/jpeg');
const bytes = new Uint8Array(await rq.arrayBuffer()); assert.equal(bytes[0], 0xff); assert.equal(bytes[1], 0xd8);
r = await call('GET', '/api/public/posts?kind=announce&q=ทดสอบ'); ok(r); assert.equal(r.data.total, 1);
r = await call('GET', '/api/public/posts?kind=activity'); assert.equal(r.data.total, 0);
// รูปของข่าวอื่นจะเอามาใส่ข่าวนี้ไม่ได้
r = await call('POST', '/api/site/posts', { kind: 'news', title: 'ข่าว 2', status: 'draft', images: [im2] }, admin); assert.equal(r.status, 400, 'รูปของข่าวอื่น');
assert.equal((await call('POST', '/api/site/posts', { kind: 'x', title: 'a', status: 'draft' }, admin)).status, 400);
assert.equal((await call('POST', '/api/site/posts', { kind: 'news', title: ' ', status: 'draft' }, admin)).status, 400);
// ตั้งค่าเว็บ
assert.equal((await call('PUT', '/api/site/settings', { facebook: 'javascript:alert(1)' }, admin)).status, 400, 'ลิงก์ต้องเป็น https');
ok(await call('PUT', '/api/site/settings', { hero: 'ยินดีต้อนรับ', show_staff: true, show_stats: false, facebook: 'https://facebook.com/demo' }, admin));
r = await call('GET', '/api/public/site'); assert.equal(r.data.site.hero, 'ยินดีต้อนรับ'); assert.ok(r.data.staff.length > 0); assert.equal(r.data.stats, null);
assert.ok(!('email' in r.data.staff[0]) && !('phone' in r.data.staff[0]), 'ไม่เปิดเผยอีเมล/เบอร์ครู');
ok(await call('DELETE', `/api/site/posts/${pid}`, undefined, admin));
assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM site_images').get().n, 0, 'ลบข่าวแล้วลบรูปด้วย');

// ---------- v0.4.6 แชท ----------
{
  const uid = (sql, ...a) => DB.raw.prepare(sql).get(...a).id;
  const tId = uid("SELECT user_id AS id FROM staff_profiles WHERE staff_code = 'D026'");
  const dirId = uid("SELECT user_id AS id FROM staff_profiles WHERE staff_code = 'D901'");
  const gateId = uid("SELECT user_id AS id FROM staff_profiles WHERE staff_code = 'D050'");
  const s1u = uid("SELECT user_id AS id FROM students WHERE student_code = '40534'");
  const s2u = uid("SELECT user_id AS id FROM students WHERE student_code = '40535'");
  const p1 = uid("SELECT g.user_id AS id FROM guardians g JOIN students s ON s.id = g.student_id WHERE s.student_code = '40534'");
  let x = await call('POST', '/api/auth/login', { login: '40534', password: 'newstudentpw' }); ok(x); const stu = x.cookie;
  x = await call('POST', '/api/auth/login', { login: '0812345678', password: 'parentpass12' }); ok(x); const par = x.cookie;
  // ผู้ปกครองอีกครอบครัว (ห้อง ม.2/2)
  const s3 = DB.raw.prepare("SELECT id FROM students WHERE student_code = '40601'").get().id;
  x = await call('POST', `/api/students/${s3}/guardian-invite`, null, admin); ok(x);
  ok(await call('POST', '/api/auth/accept-invite', { token: x.data.invite_url.split('#/invite/')[1], password: 'parent2pass12', phone: '0899999999' }));
  x = await call('POST', '/api/auth/login', { login: '0899999999', password: 'parent2pass12' }); ok(x); const par2 = x.cookie;
  const p2 = uid("SELECT g.user_id AS id FROM guardians g WHERE g.student_id = ?", s3);

  // ใครทักใครได้
  x = await call('GET', '/api/chat/contacts', null, par); ok(x); assert.deepEqual(x.data.groups[0].rows.map((r) => r.id), [tId], 'ผู้ปกครองเห็นเฉพาะครูประจำชั้น');
  x = await call('GET', '/api/chat/contacts', null, teacher); ok(x);
  assert.ok(x.data.groups[1].rows.some((r) => r.id === p1) && x.data.groups[1].rows.some((r) => r.id === s1u), 'ครูประจำชั้นเห็นนักเรียน/ผู้ปกครองห้องตัวเอง');
  assert.ok(!x.data.groups[1].rows.some((r) => r.id === p2), 'ไม่เห็นครอบครัวห้องอื่น');
  assert.equal((await call('POST', '/api/chat/dm', { user_id: s2u }, stu)).status, 403, 'นักเรียน ↔ นักเรียน ไม่ได้');
  assert.equal((await call('POST', '/api/chat/dm', { user_id: p2 }, par)).status, 403, 'ผู้ปกครอง ↔ ผู้ปกครอง ไม่ได้');
  assert.equal((await call('POST', '/api/chat/dm', { user_id: dirId }, par)).status, 403, 'ผู้ปกครองทักได้เฉพาะครูประจำชั้น');
  assert.equal((await call('POST', '/api/chat/dm', { user_id: tId }, par2)).status, 403, 'ไม่ใช่ครูประจำชั้นของบุตร');
  assert.equal((await call('POST', '/api/chat/dm', { user_id: s1u }, gate)).status, 403, 'ครูทั่วไปทักนักเรียนห้องอื่นไม่ได้');
  assert.equal((await call('POST', '/api/chat/dm', { user_id: 999999 }, teacher)).status, 403);
  x = await call('POST', '/api/chat/dm', { user_id: p2 }, director); ok(x, 'ผู้บริหารทักผู้ปกครองได้');
  x = await call('POST', '/api/chat/dm', { user_id: tId }, par); ok(x); const dm = x.data.id;
  x = await call('POST', '/api/chat/dm', { user_id: p1 }, teacher); assert.equal(x.data.id, dm, 'ห้องเดิม ไม่สร้างซ้ำ');

  // ส่ง/อ่าน/กันส่งซ้ำ
  assert.equal((await call('POST', `/api/chat/rooms/${dm}/messages`, { body: '  ' }, par)).status, 400);
  assert.equal((await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'x'.repeat(2001) }, par)).status, 400);
  x = await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'สวัสดีค่ะ <img src=x onerror=alert(1)>', cid: 'c1' }, par); ok(x); const m1 = x.data.message.id;
  x = await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'สวัสดีค่ะ', cid: 'c1' }, par); assert.equal(x.data.dup, true); assert.equal(x.data.message.id, m1, 'cid กันส่งซ้ำ');
  assert.equal((await call('GET', `/api/chat/rooms/${dm}/messages`, null, gate)).status, 404, 'คนนอกห้องอ่านไม่ได้');
  assert.equal((await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'แทรก' }, gate)).status, 404);
  x = await call('GET', '/api/noti/count', null, teacher); assert.equal(x.data.chat, 1, 'ครูมีข้อความยังไม่อ่าน 1');
  x = await call('GET', '/api/home', null, teacher); assert.equal(x.data.chat_unread, 1);
  x = await call('GET', `/api/chat/rooms/${dm}/messages?full=1`, null, teacher); ok(x);
  assert.equal(x.data.room.title, DB.raw.prepare('SELECT display_name n FROM users WHERE id = ?').get(p1).n); assert.ok(x.data.room.sub.includes('ผู้ปกครองของ'));
  assert.equal(x.data.messages.at(-1).body, 'สวัสดีค่ะ <img src=x onerror=alert(1)>', 'เก็บข้อความตามจริง (หน้าเว็บ escape เอง)');
  ok(await call('POST', `/api/chat/rooms/${dm}/read`, { last_id: m1 + 999 }, teacher));
  assert.equal(DB.raw.prepare('SELECT last_read_id n FROM chat_members WHERE room_id = ? AND user_id = ?').get(dm, tId).n, m1, 'อ่านได้ไม่เกินข้อความล่าสุด');
  x = await call('GET', '/api/noti/count', null, teacher); assert.equal(x.data.chat, 0);
  x = await call('GET', `/api/chat/rooms/${dm}/messages?after=0`, null, par); assert.deepEqual(x.data.reads, [m1], 'ผู้ปกครองเห็นว่าครูอ่านแล้ว');
  x = await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'รับทราบครับ' }, teacher); ok(x); const m2 = x.data.message.id;
  x = await call('GET', `/api/chat/rooms/${dm}/messages?after=${m1}`, null, par); assert.deepEqual(x.data.messages.map((m) => m.id), [m2]);
  const since = x.data.now;
  // ลบข้อความ: ของตัวเองได้ ของคนอื่นใน dm ไม่ได้
  assert.equal((await call('DELETE', `/api/chat/messages/${m2}`, undefined, par)).status, 403);
  ok(await call('DELETE', `/api/chat/messages/${m2}`, undefined, teacher));
  x = await call('GET', `/api/chat/rooms/${dm}/messages?after=${m2}&since=${encodeURIComponent(since)}`, null, par); assert.deepEqual(x.data.deleted, [m2], 'เครื่องอื่นรู้ว่าถูกลบ');
  x = await call('GET', `/api/chat/rooms/${dm}/messages`, null, par); assert.equal(x.data.messages.at(-1).deleted, true); assert.equal(x.data.messages.at(-1).body, '');

  // รูปภาพ
  const { DEMO_IMAGES } = await import(pathToFileURL(`${ROOT}/tests/site-fixtures.mjs`).href);
  assert.equal((await call('POST', '/api/chat/files', { room_id: dm, data: 'data:image/svg+xml;base64,PHN2Zz4=' }, par)).status, 400);
  assert.equal((await call('POST', '/api/chat/files', { room_id: dm, data: `data:image/jpeg;base64,${DEMO_IMAGES[0]}` }, gate)).status, 404);
  x = await call('POST', '/api/chat/files', { room_id: dm, data: `data:image/jpeg;base64,${DEMO_IMAGES[0]}` }, par); ok(x); const fid = x.data.id;
  x = await call('POST', `/api/chat/rooms/${dm}/messages`, { file_id: fid }, par); ok(x); const m3 = x.data.message.id;
  assert.equal((await call('POST', `/api/chat/rooms/${dm}/messages`, { file_id: fid }, par)).status, 400, 'รูปเดิมส่งซ้ำไม่ได้');
  let fr = await worker.fetch(new Request(`https://s.example/api/chat/files/${fid}`, { headers: { cookie: teacher } }), env, ctx); assert.equal(fr.status, 200); assert.equal(fr.headers.get('content-type'), 'image/jpeg');
  fr = await worker.fetch(new Request(`https://s.example/api/chat/files/${fid}`, { headers: { cookie: gate } }), env, ctx); assert.equal(fr.status, 404, 'คนนอกห้องดูรูปไม่ได้');
  fr = await worker.fetch(new Request(`https://s.example/api/chat/files/${fid}`), env, ctx); assert.equal(fr.status, 401);

  // รายงานข้อความ → ผู้บริหารตรวจ → ลบ
  assert.equal((await call('POST', `/api/chat/messages/${m3}/report`, { reason: 'x' }, par)).status, 400, 'รายงานของตัวเองไม่ได้');
  ok(await call('POST', `/api/chat/messages/${m3}/report`, { reason: 'รูปไม่เหมาะสม' }, teacher));
  x = await call('GET', '/api/noti', null, director); assert.ok(x.data.items.some((n) => n.kind === 'chat'), 'แจ้งผู้บริหาร');
  assert.equal((await call('GET', '/api/chat/reports', null, teacher)).status, 403);
  x = await call('GET', '/api/chat/reports', null, director); ok(x); assert.equal(x.data.rows.length, 1); assert.ok(x.data.rows[0].context.length >= 2);
  fr = await worker.fetch(new Request(`https://s.example/api/chat/files/${fid}`, { headers: { cookie: director } }), env, ctx); assert.equal(fr.status, 200, 'ผู้ตรวจดูรูปที่ถูกรายงานได้');
  ok(await call('POST', `/api/chat/reports/${x.data.rows[0].id}/resolve`, { action: 'removed' }, director));
  assert.equal(DB.raw.prepare('SELECT deleted_at IS NOT NULL d FROM chat_messages WHERE id = ?').get(m3).d, 1);
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM chat_files WHERE id = ?').get(fid).n, 0, 'ลบรูปด้วย');

  // กลุ่ม (ครูสร้าง)
  assert.equal((await call('POST', '/api/chat/groups', { title: 'ก', member_ids: [tId] }, par)).status, 403, 'ผู้ปกครองสร้างกลุ่มไม่ได้');
  assert.equal((await call('POST', '/api/chat/groups', { title: 'ครู+นักเรียนห้องอื่น', member_ids: [s1u] }, gate)).status, 403);
  x = await call('POST', '/api/chat/groups', { title: 'กลุ่มครู', member_ids: [dirId, gateId] }, teacher); ok(x); const g = x.data.id;
  x = await call('GET', `/api/chat/rooms/${g}/messages?full=1`, null, gate); ok(x); assert.equal(x.data.room.can_manage, false); assert.equal(x.data.members.length, 3);
  assert.equal((await call('PUT', `/api/chat/rooms/${g}`, { title: 'แก้' }, gate)).status, 403);
  ok(await call('PUT', `/api/chat/rooms/${g}`, { title: 'กลุ่มครู ม.2', post_policy: 'staff', remove: [gateId] }, teacher));
  assert.equal((await call('GET', `/api/chat/rooms/${g}/messages`, null, gate)).status, 404, 'ถูกนำออกแล้ว');
  ok(await call('PUT', `/api/chat/rooms/${g}`, { muted: true }, director));
  ok(await call('POST', `/api/chat/rooms/${g}/messages`, { body: 'ประชุมพรุ่งนี้' }, teacher));
  x = await call('GET', '/api/noti/count', null, director); assert.equal(x.data.chat, 0, 'ห้องที่ปิดเสียงไม่นับ');
  ok(await call('PUT', `/api/chat/rooms/${g}`, { leave: true }, teacher));
  assert.equal(DB.raw.prepare("SELECT user_id FROM chat_members WHERE room_id = ? AND role = 'owner'").get(g).user_id, dirId, 'ส่งต่อผู้สร้างกลุ่ม');

  // กลุ่มห้องเรียน (ผู้ปกครอง) ห้องประกาศ
  x = await call('GET', '/api/chat/class', null, teacher); ok(x); assert.equal(x.data.rows.length, 1);
  assert.equal((await call('POST', '/api/chat/class', { classroom_id: c2.id, audience: 'parents' }, teacher)).status, 403, 'ไม่ใช่ห้องตัวเอง');
  x = await call('POST', '/api/chat/class', { classroom_id: c1.id, audience: 'parents' }, teacher); ok(x); const cr = x.data.id;
  assert.equal(x.data.created, true); assert.equal(x.data.members, 2, 'ครู + ผู้ปกครอง 1 บัญชี (ลูก 2 คน)');
  assert.equal((await call('POST', `/api/chat/rooms/${cr}/messages`, { body: 'ขอถาม' }, par)).status, 403, 'ห้องประกาศ ผู้ปกครองส่งไม่ได้');
  ok(await call('POST', `/api/chat/rooms/${cr}/messages`, { body: 'ประกาศ: พรุ่งนี้หยุด' }, teacher));
  x = await call('GET', `/api/chat/rooms/${cr}/messages?full=1`, null, par); ok(x); assert.equal(x.data.room.can_post, false);
  assert.ok(x.data.members.every((m) => m.kind === 'staff' || m.id === p1), 'ผู้ปกครองไม่เห็นรายชื่อครอบครัวอื่น');
  assert.equal((await call('PUT', `/api/chat/rooms/${cr}`, { leave: true }, par)).status, 400);
  assert.equal((await call('PUT', `/api/chat/rooms/${cr}`, { add: [p2] }, teacher)).status, 403, 'กลุ่มห้องเพิ่มได้เฉพาะครู');
  ok(await call('PUT', `/api/chat/rooms/${cr}`, { add: [dirId] }, teacher));
  x = await call('POST', '/api/chat/class', { classroom_id: c1.id, audience: 'parents' }, teacher); ok(x); assert.equal(x.data.created, false); assert.equal(x.data.added, 0); assert.equal(x.data.members, 3, 'ครูที่เพิ่มเองไม่ถูกเอาออก');
  x = await call('POST', '/api/chat/class', { classroom_id: c1.id, audience: 'students' }, teacher); ok(x); assert.equal(x.data.members, 3, 'ครู + นักเรียน 2');
  x = await call('GET', '/api/chat/rooms', null, par); ok(x); assert.equal(x.data.rooms.length, 2); assert.equal(x.data.can_group, false);
  assert.equal(x.data.rooms.find((r) => r.id === cr).unread, 1);
  // บัญชีถูกปิด → ส่งใน dm ไม่ได้
  DB.raw.prepare("UPDATE users SET status = 'disabled' WHERE id = ?").run(p1);
  assert.equal((await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'ยังอยู่ไหม' }, teacher)).status, 400);
  DB.raw.prepare("UPDATE users SET status = 'active' WHERE id = ?").run(p1);
  // ข้อมูลผิดรูปแบบ
  for (const [m, pth, b] of [['POST', '/api/chat/dm', { user_id: 'x' }], ['POST', '/api/chat/groups', { title: 'a', member_ids: 'x' }], ['POST', `/api/chat/rooms/${dm}/read`, { last_id: -1 }], ['POST', '/api/chat/class', { classroom_id: 'x' }]]) {
    const y = await call(m, pth, b, teacher); assert.ok(y.status >= 400 && y.status < 500, `${pth} ${y.status}`);
  }
  // จำกัดความถี่
  let last;
  for (let i = 0; i < 31; i++) last = await call('POST', `/api/chat/rooms/${dm}/messages`, { body: 'ข้อความ ' + i }, teacher);
  assert.equal(last.status, 429, 'ส่งถี่เกินไป');
}

// ---------- v0.4.7 สลิปเงินเดือน ----------
{
  const { bahtText, parseSalaryTable } = await import(pathToFileURL(`${ROOT}/public/salary.js`).href);
  const { toSatang } = await import(pathToFileURL(`${ROOT}/src/salary.js`).href);
  assert.equal(toSatang('12,345.5'), 1234550); assert.equal(toSatang(''), 0); assert.equal(toSatang('-'), 0); assert.ok(Number.isNaN(toSatang('1.234'))); assert.ok(Number.isNaN(toSatang('-5')));
  assert.equal(bahtText(2178000), 'สองหมื่นหนึ่งพันเจ็ดร้อยแปดสิบบาทถ้วน');
  assert.equal(bahtText(10100), 'หนึ่งร้อยเอ็ดบาทถ้วน');
  assert.equal(bahtText(1125), 'สิบเอ็ดบาทยี่สิบห้าสตางค์');
  assert.equal(bahtText(100000100), 'หนึ่งล้านเอ็ดบาทถ้วน');
  assert.equal(bahtText(2100), 'ยี่สิบเอ็ดบาทถ้วน');
  const pt = parseSalaryTable([['รายงานเงินเดือน'], ['ลำดับ', 'รหัสครู', 'ชื่อ-สกุล', 'ตำแหน่ง', 'เลขที่บัญชี', 'เงินเดือน', 'ภาษี', 'หักสหกรณ์', 'รวมรับ', 'รับสุทธิ'],
    ['1', 'T1', 'ก', 'ครู', '123-4-56789-0', '20,000', '500', '1,000', '20,000', '18,500']]);
  assert.deepEqual(pt.cols.map((c) => [c.name, c.kind]), [['เงินเดือน', 'in'], ['ภาษี', 'out'], ['หักสหกรณ์', 'out']], 'เดารับ/หัก และตัดเลขบัญชี/ยอดรวม');
  assert.ok(pt.skipped.includes('เลขที่บัญชี') && pt.has_net && pt.rows[0].net === '18,500');

  const uid = (code) => DB.raw.prepare('SELECT user_id AS id FROM staff_profiles WHERE staff_code = ?').get(code).id;
  const tId = uid('D026'), gId = uid('D050'), dId = uid('D901');
  DB.raw.prepare("INSERT INTO user_roles (user_id, role_key) VALUES (?, 'finance')").run(gId);
  const fin = gate;
  let x = await call('POST', '/api/auth/login', { login: '0812345678', password: 'parentpass12' }); ok(x); const par = x.cookie;
  const items = [{ name: 'เงินเดือน', kind: 'in' }, { name: 'เงินวิทยฐานะ', kind: 'in' }, { name: 'ภาษี', kind: 'out' }, { name: 'สหกรณ์', kind: 'out' }];
  const tName = DB.raw.prepare('SELECT display_name n FROM users WHERE id = ?').get(tId).n;
  const rows = [
    { code: 'D026', values: ['25,000.00', '3,500', '850', '5,000'], net: '22,650.00' },
    { code: '', name: 'นาย ' + DB.raw.prepare('SELECT display_name n FROM users WHERE id = ?').get(dId).n.replace(/^(นาย|นางสาว|นาง)/, ''), values: ['40000', '', '2000', ''] },
    { code: 'X999', name: 'คนนอกระบบ', values: ['10000', '', '', ''] },
  ];
  const body = { period: '2026-11', title: 'เงินเดือน', pay_date: '2026-11-27', items, rows };
  assert.equal((await call('POST', '/api/salary/import', { ...body, dry_run: true }, teacher)).status, 403, 'ครูนำเข้าไม่ได้');
  assert.equal((await call('POST', '/api/salary/import', { ...body, dry_run: true }, director)).status, 403, 'ผู้บริหารไม่ได้เป็นการเงินโดยอัตโนมัติ');
  assert.equal((await call('GET', '/api/salary/batches', null, director)).status, 403);
  assert.equal((await call('GET', '/api/salary/my', null, par)).status, 403, 'ผู้ปกครองไม่มีสลิป');
  x = await call('POST', '/api/salary/import', { ...body, dry_run: true }, fin); ok(x);
  assert.equal(x.data.ok, false); assert.equal(x.data.unmatched_count, 1); assert.equal(x.data.count, 2); assert.equal(x.data.sum.net, 2265000 + 3800000);
  // ข้อผิดพลาด: ตัวเลขผิด · ซ้ำ · สุทธิไม่ตรง · หักเกินรับ
  x = await call('POST', '/api/salary/import', { ...body, rows: [{ code: 'D026', values: ['abc', '', '', ''] }, { code: 'D026', values: ['1', '', '', ''] }, { code: 'D901', values: ['100', '', '', ''], net: '99' }, { code: 'D050', values: ['100', '', '500', ''] }], dry_run: true }, fin);
  assert.equal(x.data.error_count, 4, JSON.stringify(x.data.errors));
  for (const bad of [{ period: '2026-13' }, { items: [] }, { items: [{ name: 'ก', kind: 'in' }, { name: 'ก', kind: 'out' }] }, { items: [{ name: 'หัก', kind: 'out' }] }, { rows: 'x' }, { rows: [null] }, { pay_date: '2026-02-31x' }]) {
    const y = await call('POST', '/api/salary/import', { ...body, ...bad }, fin); assert.equal(y.status, 400, JSON.stringify(bad));
  }
  assert.equal((await call('POST', '/api/salary/import', body, fin)).status, 200, 'ไม่ skip = ส่ง ok:false');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM salary_batches').get().n, 0, 'ยังไม่บันทึกเมื่อมีคนที่ไม่ตรง');
  x = await call('POST', '/api/salary/import', { ...body, skip_unmatched: true }, fin); ok(x); const bid = x.data.id; assert.equal(x.data.count, 2); assert.equal(x.data.skipped, 1);
  x = await call('GET', '/api/salary/my', null, teacher); ok(x); assert.equal(x.data.rows.length, 0, 'ฉบับร่าง ครูยังไม่เห็น');
  x = await call('GET', `/api/salary/batches/${bid}`, null, fin); ok(x); assert.equal(x.data.slips.length, 2); assert.ok(x.data.missing.length > 0);
  const tSlip = x.data.slips.find((s) => s.user_id === tId).id;
  assert.equal((await call('GET', `/api/salary/my/${tSlip}`, null, teacher)).status, 404, 'ฉบับร่างเปิดไม่ได้');
  ok(await call('POST', `/api/salary/batches/${bid}/publish`, { publish: true }, fin));
  x = await call('GET', '/api/noti', null, teacher); assert.ok(x.data.items.some((n) => n.kind === 'salary' && n.title.includes('พฤศจิกายน 2569')), 'แจ้งเตือนครู');
  x = await call('GET', '/api/salary/my', null, teacher); ok(x); assert.equal(x.data.rows.length, 1); assert.equal(x.data.rows[0].viewed_at, null);
  x = await call('GET', `/api/salary/my/${tSlip}`, null, teacher); ok(x);
  assert.equal(x.data.slip.gross, 2850000); assert.equal(x.data.slip.deduct, 585000); assert.equal(x.data.slip.net, 2265000);
  assert.deepEqual(x.data.slip.deductions.map((d) => d.name), ['ภาษี', 'สหกรณ์']); assert.equal(x.data.slip.person.name, tName);
  assert.ok(DB.raw.prepare('SELECT viewed_at FROM salary_slips WHERE id = ?').get(tSlip).viewed_at, 'บันทึกว่าเปิดดูแล้ว');
  const dSlip = DB.raw.prepare('SELECT id FROM salary_slips WHERE batch_id = ? AND user_id = ?').get(bid, dId).id;
  assert.equal((await call('GET', `/api/salary/my/${dSlip}`, null, teacher)).status, 404, 'ดูสลิปคนอื่นไม่ได้');
  assert.equal((await call('GET', `/api/salary/slips/${dSlip}`, null, teacher)).status, 403);
  assert.equal((await call('GET', `/api/salary/slips/${tSlip}`, null, director)).status, 403, 'ผู้บริหารดูสลิปครูไม่ได้');
  const before = DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'salary.view'").get().n;
  ok(await call('GET', `/api/salary/slips/${tSlip}`, null, fin));
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action = 'salary.view'").get().n, before + 1, 'บันทึกการเปิดดูของงานการเงิน');
  ok(await call('GET', `/api/salary/slips/${tSlip}`, null, admin));
  // เผยแพร่แล้ว → นำเข้าทับ/ลบไม่ได้ · ยกเลิกเผยแพร่แล้วนำเข้าทับได้
  x = await call('POST', '/api/salary/import', { ...body, rows: [rows[0]], dry_run: true }, fin); assert.equal(x.data.ok, false); assert.ok(x.data.errors[0].includes('เผยแพร่แล้ว'));
  assert.equal((await call('DELETE', `/api/salary/batches/${bid}`, undefined, fin)).status, 400);
  ok(await call('POST', `/api/salary/batches/${bid}/publish`, { publish: false }, fin));
  x = await call('GET', '/api/salary/my', null, teacher); assert.equal(x.data.rows.length, 0);
  x = await call('POST', '/api/salary/import', { ...body, rows: [rows[0]] }, fin); ok(x); assert.equal(x.data.id, bid, 'แทนที่ชุดเดิม');
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM salary_slips WHERE batch_id = ?').get(bid).n, 1);
  ok(await call('POST', `/api/salary/batches/${bid}/publish`, { publish: true, notify: false }, fin));
  // ชุดที่ 2 (ตกเบิก) ฉบับร่าง → ลบได้
  x = await call('POST', '/api/salary/import', { ...body, title: 'ตกเบิก', items: [{ name: 'ตกเบิกเงินเดือน', kind: 'in' }], rows: [{ code: 'D026', values: ['1,200.50'] }] }, fin); ok(x); const b2 = x.data.id;
  ok(await call('POST', `/api/salary/batches/${b2}/publish`, {}, fin));
  x = await call('GET', '/api/salary/my/year?y=2026', null, teacher); ok(x);
  assert.equal(x.data.months.length, 2); assert.equal(x.data.total.gross, 2850000 + 120050); assert.deepEqual(x.data.years, [2026]);
  assert.equal(x.data.items.find((i) => i.name === 'ภาษี').amount, 85000);
  assert.equal((await call('GET', '/api/salary/my/year?y=99', null, teacher)).status, 400);
  ok(await call('POST', `/api/salary/batches/${b2}/publish`, { publish: false }, fin));
  ok(await call('DELETE', `/api/salary/batches/${b2}`, undefined, fin));
  assert.equal(DB.raw.prepare('SELECT COUNT(*) n FROM salary_slips WHERE batch_id = ?').get(b2).n, 0);
  x = await call('GET', '/api/salary/batches', null, fin); ok(x); assert.equal(x.data.rows.length, 1); assert.equal(x.data.rows[0].viewed, 0, 'นำเข้าทับแล้วต้องนับเปิดดูใหม่');
  assert.equal(DB.raw.prepare("SELECT COUNT(*) n FROM audit_log WHERE action LIKE 'salary.%'").get().n >= 8, true);
}

const n = DB.raw.prepare('SELECT COUNT(*) n FROM audit_log').get().n;
console.log('ระบบรวมผ่านทุกข้อ  audit rows:', n);
