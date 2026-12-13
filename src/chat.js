// แชท (v0.4.6)
//   dm    คุย 2 คน   · ครู ↔ ครู ได้ทุกคน
//                     · ครู → นักเรียน/ผู้ปกครอง: ครูประจำชั้นของห้องนั้น หรือผู้บริหาร/ฝ่ายปกครอง
//                     · นักเรียน/ผู้ปกครอง → ครูประจำชั้นของตน (ของบุตรหลาน) เท่านั้น
//                     · ไม่มีนักเรียน ↔ นักเรียน และผู้ปกครอง ↔ ผู้ปกครอง
//   group กลุ่มที่ครูสร้าง (สมาชิกต้องเป็นคนที่ผู้สร้างทักได้)
//   class กลุ่มห้องเรียน: ครูประจำชั้นทุกคน + ผู้ปกครอง (หรือ + นักเรียน) ของห้อง ซิงก์สมาชิกตามทะเบียนได้
//   ตั้ง "เฉพาะครูส่งได้" เพื่อใช้เป็นห้องประกาศ · ข้อความที่ถูกรายงานส่งถึงผู้ดูแล/ผู้บริหารตรวจสอบ
//   ใช้การดึงข้อมูลเป็นช่วง (polling) ไม่ต้องใช้ Durable Objects
import { all, one, run, audit, currentTerm } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { json, need, readJson } from './util.js';
import { notify } from './requests.js';

const OFFICE = ['director', 'deputy', 'discipline'];      // ทักนักเรียน/ผู้ปกครองได้ทุกคน (admin ผ่านอัตโนมัติ)
const MODS = ['director', 'deputy'];                       // ตรวจข้อความที่ถูกรายงาน (admin ผ่านอัตโนมัติ)
const MAX_BODY = 2000;
const MAX_IMG = 300 * 1024;
const MAX_MEMBERS = 400;
const RATE_PER_MIN = 30;
const isStaff = (u) => u.kind === 'staff';
const ids = (v, max = MAX_MEMBERS) => [...new Set((Array.isArray(v) ? v : []).map(Number).filter((x) => Number.isInteger(x) && x > 0))].slice(0, max);
const qs = (n) => Array(n).fill('?').join(',');
const str = (v, n) => String(v ?? '').trim().slice(0, n);

// ---------- ความสัมพันธ์ (ใครทักใครได้) ----------
// นักเรียนที่บัญชีนี้เกี่ยวข้อง (ตัวเอง หรือ บุตรหลาน)
async function myStudents(db, user) {
  if (user.kind === 'student') return (await all(db, 'SELECT id FROM students WHERE user_id = ?', user.id)).map((r) => r.id);
  if (user.kind === 'guardian') return (await all(db, 'SELECT student_id AS id FROM guardians WHERE user_id = ?', user.id)).map((r) => r.id);
  return [];
}
// ครูประจำชั้นของนักเรียนกลุ่มนี้ (ภาคเรียนปัจจุบัน)
async function homeroomTeachers(db, studentIds) {
  const term = await currentTerm(db);
  if (!term || !studentIds.length) return [];
  return all(db, `SELECT DISTINCT u.id, u.display_name AS name, u.kind FROM enrollments e
      JOIN classroom_teachers ct ON ct.classroom_id = e.classroom_id JOIN users u ON u.id = ct.user_id
     WHERE e.term_id = ? AND e.student_id IN (${qs(studentIds.length)}) AND u.status = 'active'`, term.id, ...studentIds);
}
// บัญชีนักเรียน/ผู้ปกครองของห้องที่ครูคนนี้เป็นครูประจำชั้น (ภาคเรียนปัจจุบัน)
async function homeroomFamilies(db, teacherId, onlyUserIds = null) {
  const term = await currentTerm(db);
  if (!term) return [];
  const filter = onlyUserIds ? ` AND x.uid IN (${qs(onlyUserIds.length)})` : '';
  return all(db, `SELECT x.uid AS id, u.display_name AS name, u.kind FROM (
        SELECT s.user_id AS uid FROM classroom_teachers ct JOIN classrooms c ON c.id = ct.classroom_id AND c.term_id = ?
          JOIN enrollments e ON e.classroom_id = c.id AND e.term_id = c.term_id JOIN students s ON s.id = e.student_id
         WHERE ct.user_id = ? AND s.user_id IS NOT NULL AND s.status = 'active'
        UNION
        SELECT g.user_id FROM classroom_teachers ct JOIN classrooms c ON c.id = ct.classroom_id AND c.term_id = ?
          JOIN enrollments e ON e.classroom_id = c.id AND e.term_id = c.term_id JOIN students s ON s.id = e.student_id
          JOIN guardians g ON g.student_id = s.id
         WHERE ct.user_id = ? AND s.status = 'active') x JOIN users u ON u.id = x.uid WHERE u.status = 'active'${filter}`,
    term.id, teacherId, term.id, teacherId, ...(onlyUserIds || []));
}

// กรองรายชื่อให้เหลือเฉพาะคนที่ me เริ่มแชทได้
async function allowedTargets(db, me, userIds) {
  const list = ids(userIds).filter((x) => x !== me.id);
  if (!list.length) return [];
  const users = await all(db, `SELECT id, kind FROM users WHERE status = 'active' AND id IN (${qs(list.length)})`, ...list);
  if (isStaff(me)) {
    const staff = users.filter((u) => u.kind === 'staff').map((u) => u.id);
    const fam = users.filter((u) => u.kind !== 'staff').map((u) => u.id);
    if (!fam.length || hasRole(me, ...OFFICE)) return [...staff, ...fam];
    const ok = new Set((await homeroomFamilies(db, me.id, fam)).map((r) => r.id));
    return [...staff, ...fam.filter((x) => ok.has(x))];
  }
  const teachers = new Set((await homeroomTeachers(db, await myStudents(db, me))).map((r) => r.id));
  return users.filter((u) => u.kind === 'staff' && teachers.has(u.id)).map((u) => u.id);
}

// ป้ายกำกับใต้ชื่อ: ครู = ตำแหน่ง/กลุ่มสาระ · นักเรียน = ห้อง · ผู้ปกครอง = ผู้ปกครองของ ...
async function labels(db, userIds) {
  const list = ids(userIds, 1000);
  const out = {};
  if (!list.length) return out;
  const p = qs(list.length);
  for (const r of await all(db, `SELECT user_id, position, subject_group FROM staff_profiles WHERE user_id IN (${p})`, ...list)) out[r.user_id] = [r.position, r.subject_group].filter(Boolean).join(' · ');
  const term = await currentTerm(db);
  const room = term ? `(SELECT c.label FROM enrollments e JOIN classrooms c ON c.id = e.classroom_id WHERE e.student_id = s.id AND e.term_id = ${Number(term.id)})` : 'NULL';
  for (const r of await all(db, `SELECT s.user_id, ${room} AS room FROM students s WHERE s.user_id IN (${p})`, ...list)) out[r.user_id] = r.room ? `นักเรียน ${r.room}` : 'นักเรียน';
  const g = await all(db, `SELECT g.user_id, s.prefix, s.first_name, ${room} AS room FROM guardians g JOIN students s ON s.id = g.student_id WHERE g.user_id IN (${p}) ORDER BY s.id`, ...list);
  for (const r of g) {
    const t = `${r.prefix || ''}${r.first_name}${r.room ? ` ${r.room}` : ''}`;
    out[r.user_id] = out[r.user_id] ? `${out[r.user_id]}, ${t}` : `ผู้ปกครองของ ${t}`;
  }
  return out;
}

// ---------- ห้อง ----------
async function membership(db, user, roomId) {
  requireUser(user);
  const r = await one(db, `SELECT r.*, m.role AS my_role, m.last_read_id, m.muted FROM chat_rooms r
      JOIN chat_members m ON m.room_id = r.id AND m.user_id = ? WHERE r.id = ?`, user.id, roomId);
  need(r, 'ไม่พบห้องแชท หรือท่านไม่ได้เป็นสมาชิก', 404);
  return r;
}
const canPost = (room, user) => room.post_policy === 'all' || isStaff(user);
// ผู้จัดการห้อง: เจ้าของกลุ่ม · ครูในกลุ่มห้องเรียน · ผู้ดูแลระบบที่อยู่ในห้อง
const canManage = (room, user) => room.kind !== 'dm' && (room.my_role === 'owner' || (room.kind === 'class' && isStaff(user)) || hasRole(user));

async function sysMsg(db, roomId, text) {
  const r = await run(db, 'INSERT INTO chat_messages (room_id, user_id, body) VALUES (?, NULL, ?)', roomId, text.slice(0, 300));
  await run(db, "UPDATE chat_rooms SET last_msg_id = ?, last_at = datetime('now') WHERE id = ?", r.meta.last_row_id, roomId);
}
async function addMembers(db, roomId, userIds, role = 'member') {
  const st = db.prepare('INSERT OR IGNORE INTO chat_members (room_id, user_id, role, last_read_id) VALUES (?, ?, ?, (SELECT last_msg_id FROM chat_rooms WHERE id = ?))');
  const list = ids(userIds, 2000);
  for (let i = 0; i < list.length; i += 50) await db.batch(list.slice(i, i + 50).map((u) => st.bind(roomId, u, role, roomId)));
}
async function names(db, userIds) {
  const list = ids(userIds, 50);
  if (!list.length) return '';
  const r = await all(db, `SELECT display_name FROM users WHERE id IN (${qs(list.length)})`, ...list);
  return r.map((x) => x.display_name).join(', ');
}

export async function rooms(env, user) {
  requireUser(user);
  const db = env.DB;
  const rows = await all(db, `SELECT r.id, r.kind, r.title, r.post_policy, r.classroom_id, r.audience, r.last_at, r.created_at, m.muted, m.role,
      (SELECT COUNT(*) FROM chat_messages x WHERE x.room_id = r.id AND x.id > m.last_read_id AND x.deleted_at IS NULL AND x.user_id IS NOT NULL AND x.user_id <> m.user_id) AS unread,
      (SELECT COUNT(*) FROM chat_members z WHERE z.room_id = r.id) AS n_members,
      lm.body AS last_body, lm.file_id AS last_file, lm.deleted_at AS last_del, lm.user_id AS last_uid, lu.display_name AS last_name
    FROM chat_members m JOIN chat_rooms r ON r.id = m.room_id
    LEFT JOIN chat_messages lm ON lm.id = r.last_msg_id LEFT JOIN users lu ON lu.id = lm.user_id
    WHERE m.user_id = ? ORDER BY COALESCE(r.last_at, r.created_at) DESC LIMIT 300`, user.id);
  const dms = rows.filter((r) => r.kind === 'dm').map((r) => r.id);
  const peers = {};
  if (dms.length) {
    for (const p of await all(db, `SELECT m.room_id, u.id, u.display_name, u.kind, u.status FROM chat_members m JOIN users u ON u.id = m.user_id
        WHERE m.room_id IN (${qs(dms.length)}) AND m.user_id <> ?`, ...dms, user.id)) peers[p.room_id] = p;
  }
  const lab = await labels(db, Object.values(peers).map((p) => p.id));
  const out = rows.map((r) => {
    const peer = peers[r.id];
    const last = r.last_del ? 'ข้อความถูกลบ' : r.last_file && !r.last_body ? '📷 รูปภาพ' : (r.last_body || '').slice(0, 80);
    return {
      id: r.id, kind: r.kind, muted: !!r.muted, unread: r.unread, n_members: r.n_members, post_policy: r.post_policy,
      title: r.kind === 'dm' ? (peer ? peer.display_name : 'ไม่มีคู่สนทนา') : r.title,
      sub: r.kind === 'dm' ? (peer ? lab[peer.id] || (peer.kind === 'staff' ? 'ครู / บุคลากร' : '') : '') : `${r.kind === 'class' ? 'กลุ่มห้องเรียน' : 'กลุ่ม'} · ${r.n_members} คน`,
      peer_id: peer?.id || null, peer_kind: peer?.kind || null, peer_off: peer ? peer.status !== 'active' : false,
      last: r.last_at ? { text: last, who: r.last_uid === user.id ? 'คุณ' : r.last_name || '', at: r.last_at } : null,
      at: r.last_at || r.created_at,
    };
  });
  return json({ rooms: out, unread: out.reduce((a, r) => a + (r.muted ? 0 : r.unread), 0), can_group: isStaff(user), is_mod: hasRole(user, ...MODS) });
}

// จำนวนข้อความที่ยังไม่อ่าน (รวมทุกห้องที่ไม่ได้ปิดเสียง) — ใช้กับป้ายตัวเลขบนหัวแอป
export async function unreadCount(db, userId) {
  const r = await one(db, `SELECT COUNT(*) AS n FROM chat_members m JOIN chat_messages x ON x.room_id = m.room_id AND x.id > m.last_read_id
      WHERE m.user_id = ? AND m.muted = 0 AND x.deleted_at IS NULL AND x.user_id IS NOT NULL AND x.user_id <> ?`, userId, userId);
  return r ? r.n : 0;
}
export async function unread(env, user) {
  requireUser(user);
  return json({ unread: await unreadCount(env.DB, user.id) });
}

// ---------- รายชื่อที่ทักได้ ----------
export async function contacts(env, url, user) {
  requireUser(user);
  const db = env.DB;
  const q = str(url.searchParams.get('q'), 40);
  const like = `%${q}%`;
  if (!isStaff(user)) {
    const t = await homeroomTeachers(db, await myStudents(db, user));
    const lab = await labels(db, t.map((x) => x.id));
    return json({ groups: [{ key: 'hr', label: 'ครูประจำชั้น', rows: t.map((x) => ({ ...x, sub: lab[x.id] || 'ครูประจำชั้น' })) }], hint: t.length ? '' : 'ยังไม่พบครูประจำชั้นของบัญชีนี้ (ภาคเรียนปัจจุบัน)' });
  }
  const staff = await all(db, `SELECT u.id, u.display_name AS name, u.kind FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id
      WHERE u.kind = 'staff' AND u.status = 'active' AND u.id <> ? AND (? = '' OR u.display_name LIKE ? OR p.staff_code LIKE ? OR p.subject_group LIKE ?)
      ORDER BY p.subject_group, u.display_name LIMIT 500`, user.id, q, like, like, like);
  let fam = await homeroomFamilies(db, user.id);
  if (q) fam = fam.filter((r) => r.name.includes(q));
  const groups = [{ key: 'staff', label: 'ครูและบุคลากร', rows: staff }, { key: 'hr', label: 'นักเรียนและผู้ปกครอง ห้องประจำชั้นของท่าน', rows: fam }];
  // ผู้บริหาร/ฝ่ายปกครอง ค้นนักเรียน/ผู้ปกครองทั้งโรงเรียนได้ (พิมพ์อย่างน้อย 2 ตัวอักษร)
  if (hasRole(user, ...OFFICE) && q.length >= 2) {
    const more = await all(db, `SELECT DISTINCT u.id, u.display_name AS name, u.kind FROM students s
        LEFT JOIN guardians g ON g.student_id = s.id
        JOIN users u ON u.id = s.user_id OR u.id = g.user_id
       WHERE u.status = 'active' AND s.status = 'active' AND (s.first_name LIKE ? OR s.last_name LIKE ? OR s.student_code = ? OR u.display_name LIKE ?) LIMIT 40`, like, like, q, like);
    const seen = new Set(fam.map((r) => r.id));
    groups.push({ key: 'all', label: 'ค้นจากทั้งโรงเรียน', rows: more.filter((r) => !seen.has(r.id)) });
  }
  const lab = await labels(db, groups.flatMap((g) => g.rows.map((r) => r.id)));
  for (const g of groups) g.rows = g.rows.map((r) => ({ ...r, sub: lab[r.id] || '' }));
  return json({ groups, office: hasRole(user, ...OFFICE) });
}

// ---------- เริ่มคุย / สร้างกลุ่ม ----------
export async function openDm(env, req, user) {
  requireUser(user);
  const db = env.DB;
  const b = await readJson(req);
  const other = Number(b.user_id);
  need(Number.isInteger(other) && other !== user.id, 'เลือกคนที่จะคุยด้วย');
  const key = [user.id, other].sort((a, c) => a - c).join(':');
  const ex = await one(db, 'SELECT r.id FROM chat_rooms r JOIN chat_members m ON m.room_id = r.id AND m.user_id = ? WHERE r.dm_key = ?', user.id, key);
  if (ex) return json({ ok: true, id: ex.id });
  need((await allowedTargets(db, user, [other])).length, 'ไม่สามารถเริ่มแชทกับบัญชีนี้ได้', 403);
  const old = await one(db, 'SELECT id FROM chat_rooms WHERE dm_key = ?', key);
  let id = old?.id;
  if (!id) id = (await run(db, 'INSERT INTO chat_rooms (kind, dm_key, created_by) VALUES (?, ?, ?)', 'dm', key, user.id)).meta.last_row_id;
  await addMembers(db, id, [user.id, other]);
  return json({ ok: true, id });
}

export async function createGroup(env, req, user) {
  requireUser(user);
  need(isStaff(user), 'สร้างกลุ่มได้เฉพาะครูและบุคลากร', 403);
  const db = env.DB;
  const b = await readJson(req);
  const title = str(b.title, 60);
  need(title, 'ตั้งชื่อกลุ่ม');
  const want = ids(b.member_ids).filter((x) => x !== user.id);
  need(want.length, 'เลือกสมาชิกอย่างน้อย 1 คน');
  const ok = await allowedTargets(db, user, want);
  need(ok.length === want.length, 'มีรายชื่อที่ท่านไม่สามารถเพิ่มเข้ากลุ่มได้', 403);
  const id = (await run(db, 'INSERT INTO chat_rooms (kind, title, post_policy, created_by) VALUES (?, ?, ?, ?)', 'group', title, b.post_policy === 'staff' ? 'staff' : 'all', user.id)).meta.last_row_id;
  await addMembers(db, id, [user.id], 'owner');
  await addMembers(db, id, ok);
  await sysMsg(db, id, `${user.display_name} สร้างกลุ่ม "${title}"`);
  await audit(db, user.id, 'chat.group.create', 'chat_rooms', id, null, { title, members: ok.length + 1 });
  return json({ ok: true, id });
}

// ห้องประจำชั้นที่ครูคนนี้สร้างกลุ่มห้องเรียนได้
export async function classOptions(env, user) {
  requireUser(user);
  need(isStaff(user), 'สำหรับครู', 403);
  const db = env.DB;
  const term = await currentTerm(db);
  if (!term) return json({ rows: [] });
  const all_ = hasRole(user, ...OFFICE);
  const rows = await all(db, `SELECT c.id, c.label,
        (SELECT COUNT(*) FROM enrollments e WHERE e.classroom_id = c.id AND e.term_id = c.term_id) AS n_students,
        (SELECT id FROM chat_rooms r WHERE r.classroom_id = c.id AND r.audience = 'parents') AS parents_room,
        (SELECT id FROM chat_rooms r WHERE r.classroom_id = c.id AND r.audience = 'students') AS students_room,
        EXISTS (SELECT 1 FROM classroom_teachers ct WHERE ct.classroom_id = c.id AND ct.user_id = ?) AS mine
      FROM classrooms c WHERE c.term_id = ? ${all_ ? '' : 'AND EXISTS (SELECT 1 FROM classroom_teachers ct WHERE ct.classroom_id = c.id AND ct.user_id = ?)'}
      ORDER BY c.grade_code, c.room_no`, user.id, term.id, ...(all_ ? [] : [user.id]));
  return json({ rows: rows.map((r) => ({ ...r, mine: !!r.mine })), office: all_ });
}

// สร้าง/ซิงก์กลุ่มห้องเรียน: ครูประจำชั้นทุกคน + บัญชีผู้ปกครอง หรือ บัญชีนักเรียน ของห้อง (ภาคเรียนปัจจุบัน)
export async function syncClass(env, req, user) {
  requireUser(user);
  need(isStaff(user), 'สำหรับครู', 403);
  const db = env.DB;
  const b = await readJson(req);
  const cid = Number(b.classroom_id);
  const audience = b.audience === 'students' ? 'students' : 'parents';
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const c = await one(db, 'SELECT id, label FROM classrooms WHERE id = ? AND term_id = ?', cid, term.id);
  need(c, 'ไม่พบห้องเรียนในภาคเรียนปัจจุบัน', 404);
  const teachers = (await all(db, 'SELECT ct.user_id FROM classroom_teachers ct JOIN users u ON u.id = ct.user_id WHERE ct.classroom_id = ? AND u.status = ?', cid, 'active')).map((r) => r.user_id);
  need(teachers.includes(user.id) || hasRole(user, ...OFFICE), 'ท่านไม่ได้เป็นครูประจำชั้นของห้องนี้', 403);
  const fam = audience === 'students'
    ? await all(db, `SELECT DISTINCT s.user_id AS id FROM enrollments e JOIN students s ON s.id = e.student_id JOIN users u ON u.id = s.user_id
        WHERE e.classroom_id = ? AND e.term_id = ? AND s.status = 'active' AND u.status = 'active'`, cid, term.id)
    : await all(db, `SELECT DISTINCT g.user_id AS id FROM enrollments e JOIN students s ON s.id = e.student_id JOIN guardians g ON g.student_id = s.id JOIN users u ON u.id = g.user_id
        WHERE e.classroom_id = ? AND e.term_id = ? AND s.status = 'active' AND u.status = 'active'`, cid, term.id);
  const want = new Set([...teachers, ...fam.map((r) => r.id), user.id]);
  let room = await one(db, 'SELECT * FROM chat_rooms WHERE classroom_id = ? AND audience = ?', cid, audience);
  const title = `ห้อง ${c.label} · ${audience === 'students' ? 'นักเรียน' : 'ผู้ปกครอง'}`;
  let created = false;
  if (!room) {
    const id = (await run(db, 'INSERT INTO chat_rooms (kind, title, classroom_id, audience, post_policy, created_by) VALUES (?, ?, ?, ?, ?, ?)', 'class', title, cid, audience, b.post_policy === 'all' ? 'all' : 'staff', user.id)).meta.last_row_id;
    room = { id };
    created = true;
  }
  const cur = await all(db, 'SELECT m.user_id, u.kind FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.room_id = ?', room.id);
  const curSet = new Set(cur.map((r) => r.user_id));
  const add = [...want].filter((x) => !curSet.has(x));
  // เอาออกเฉพาะนักเรียน/ผู้ปกครองที่ไม่ได้อยู่ห้องนี้แล้ว (ครูที่เพิ่มเองยังอยู่)
  const drop = cur.filter((r) => r.kind !== 'staff' && !want.has(r.user_id)).map((r) => r.user_id);
  await addMembers(db, room.id, add);
  if (drop.length) await run(db, `DELETE FROM chat_members WHERE room_id = ? AND user_id IN (${qs(drop.length)})`, room.id, ...drop);
  if (created) await sysMsg(db, room.id, `${user.display_name} สร้าง${title}`);
  else if (add.length || drop.length) await sysMsg(db, room.id, `ปรับสมาชิกตามทะเบียนห้อง: เพิ่ม ${add.length} คน${drop.length ? ` · ออก ${drop.length} คน` : ''}`);
  await audit(db, user.id, created ? 'chat.class.create' : 'chat.class.sync', 'chat_rooms', room.id, null, { classroom_id: cid, audience, add: add.length, drop: drop.length });
  return json({ ok: true, id: room.id, created, added: add.length, removed: drop.length, members: (await one(db, 'SELECT COUNT(*) AS n FROM chat_members WHERE room_id = ?', room.id)).n });
}

// ---------- ข้อความ ----------
const msgOut = (m) => ({
  id: m.id, uid: m.user_id, name: m.name || null, kind: m.ukind || null, at: m.created_at,
  body: m.deleted_at ? '' : m.body, file_id: m.deleted_at ? null : m.file_id, deleted: !!m.deleted_at,
});

export async function messages(env, url, user, roomId) {
  const db = env.DB;
  const room = await membership(db, user, roomId);
  const after = Number(url.searchParams.get('after')) || 0;
  const before = Number(url.searchParams.get('before')) || 0;
  const sel = 'SELECT x.*, u.display_name AS name, u.kind AS ukind FROM chat_messages x LEFT JOIN users u ON u.id = x.user_id WHERE x.room_id = ?';
  let rows;
  if (after) rows = await all(db, `${sel} AND x.id > ? ORDER BY x.id LIMIT 200`, roomId, after);
  else if (before) rows = (await all(db, `${sel} AND x.id < ? ORDER BY x.id DESC LIMIT 50`, roomId, before)).reverse();
  else rows = (await all(db, `${sel} ORDER BY x.id DESC LIMIT 50`, roomId)).reverse();
  // ตำแหน่งที่สมาชิกคนอื่นอ่านถึง (ใช้แสดง "อ่านแล้ว")
  const reads = (await all(db, 'SELECT last_read_id FROM chat_members WHERE room_id = ? AND user_id <> ?', roomId, user.id)).map((r) => r.last_read_id);
  // ข้อความที่ถูกแก้/ลบหลังจากที่เครื่องโหลดไปแล้ว
  const since = str(url.searchParams.get('since'), 25);
  const deleted = after && /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(since)
    ? (await all(db, 'SELECT id FROM chat_messages WHERE room_id = ? AND deleted_at >= ? AND id <= ?', roomId, since, after)).map((r) => r.id) : [];
  const out = { messages: rows.map(msgOut), reads, deleted, now: (await one(db, "SELECT datetime('now') AS t")).t, more: !after && rows.length === 50 };
  if (url.searchParams.get('full')) {
    const mem = await all(db, `SELECT m.user_id AS id, m.role, u.display_name AS name, u.kind, u.status FROM chat_members m JOIN users u ON u.id = m.user_id
        WHERE m.room_id = ? ORDER BY m.role = 'owner' DESC, u.kind <> 'staff', u.display_name`, roomId);
    const lab = isStaff(user) || room.kind === 'dm' ? await labels(db, mem.map((r) => r.id)) : {};
    const peer = room.kind === 'dm' ? mem.find((r) => r.id !== user.id) : null;
    out.room = {
      id: room.id, kind: room.kind, title: room.kind === 'dm' ? peer?.name || 'ไม่มีคู่สนทนา' : room.title, post_policy: room.post_policy,
      sub: room.kind === 'dm' ? (peer ? lab[peer.id] || '' : '') : `${mem.length} คน`, muted: !!room.muted, my_role: room.my_role,
      can_post: canPost(room, user) && !(peer && peer.status !== 'active'), can_manage: canManage(room, user),
      can_leave: room.kind === 'group', classroom_id: room.classroom_id, audience: room.audience,
      peer_off: !!(peer && peer.status !== 'active'),
    };
    // นักเรียน/ผู้ปกครองในกลุ่มห้องเรียนเห็นรายชื่อเฉพาะครู (ไม่เปิดเผยรายชื่อครอบครัวอื่น)
    const visible = !isStaff(user) && room.kind === 'class' ? mem.filter((r) => r.kind === 'staff' || r.id === user.id) : mem;
    out.members = visible.map((r) => ({ id: r.id, name: r.name, kind: r.kind, role: r.role, sub: lab[r.id] || '', off: r.status !== 'active' }));
    out.n_members = mem.length;
    out.max_img = MAX_IMG;
  }
  return json(out);
}

export async function send(env, req, user, roomId) {
  const db = env.DB;
  const room = await membership(db, user, roomId);
  need(canPost(room, user), 'ห้องนี้ตั้งให้เฉพาะครูส่งข้อความได้', 403);
  const b = await readJson(req);
  const body = String(b.body ?? '').replace(/\r\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  const fileId = b.file_id == null ? null : Number(b.file_id);
  need(body || fileId, 'พิมพ์ข้อความ');
  need(body.length <= MAX_BODY, `ข้อความยาวเกินไป (ไม่เกิน ${MAX_BODY} ตัวอักษร)`);
  const cid = b.cid ? str(b.cid, 40) : null;
  if (cid) {
    const dup = await one(db, 'SELECT x.*, u.display_name AS name, u.kind AS ukind FROM chat_messages x JOIN users u ON u.id = x.user_id WHERE x.room_id = ? AND x.user_id = ? AND x.cid = ?', roomId, user.id, cid);
    if (dup) return json({ ok: true, message: msgOut(dup), dup: true });
  }
  if (room.kind === 'dm') {
    const peer = await one(db, 'SELECT u.status FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.room_id = ? AND m.user_id <> ?', roomId, user.id);
    need(peer && peer.status === 'active', 'บัญชีคู่สนทนาถูกปิดใช้งานแล้ว');
  }
  const n = (await one(db, "SELECT COUNT(*) AS n FROM chat_messages WHERE user_id = ? AND created_at > datetime('now', '-1 minute')", user.id)).n;
  need(n < RATE_PER_MIN, 'ส่งข้อความถี่เกินไป รอสักครู่แล้วส่งใหม่', 429);
  if (fileId) {
    const f = await one(db, 'SELECT id FROM chat_files WHERE id = ? AND room_id = ? AND user_id = ?', fileId, roomId, user.id);
    need(f, 'ไม่พบรูปที่แนบ ลองแนบใหม่');
    need(!(await one(db, 'SELECT id FROM chat_messages WHERE file_id = ?', fileId)), 'รูปนี้ถูกส่งไปแล้ว');
  }
  const r = await run(db, 'INSERT INTO chat_messages (room_id, user_id, body, file_id, cid) VALUES (?, ?, ?, ?, ?)', roomId, user.id, body, fileId, cid);
  const id = r.meta.last_row_id;
  await db.batch([
    db.prepare("UPDATE chat_rooms SET last_msg_id = ?, last_at = datetime('now') WHERE id = ?").bind(id, roomId),
    db.prepare('UPDATE chat_members SET last_read_id = ? WHERE room_id = ? AND user_id = ? AND last_read_id < ?').bind(id, roomId, user.id, id),
  ]);
  const m = await one(db, 'SELECT x.*, u.display_name AS name, u.kind AS ukind FROM chat_messages x JOIN users u ON u.id = x.user_id WHERE x.id = ?', id);
  return json({ ok: true, message: msgOut(m) });
}

export async function markRead(env, req, user, roomId) {
  const db = env.DB;
  await membership(db, user, roomId);
  const b = await readJson(req);
  const last = Number(b.last_id);
  need(Number.isInteger(last) && last >= 0, 'ข้อมูลไม่ถูกต้อง');
  await run(db, 'UPDATE chat_members SET last_read_id = MIN(?, (SELECT last_msg_id FROM chat_rooms WHERE id = ?)) WHERE room_id = ? AND user_id = ? AND last_read_id < ?', last, roomId, roomId, user.id, last);
  return json({ ok: true });
}

export async function removeMessage(env, user, msgId) {
  requireUser(user);
  const db = env.DB;
  const m = await one(db, 'SELECT * FROM chat_messages WHERE id = ?', msgId);
  need(m, 'ไม่พบข้อความ', 404);
  const room = await membership(db, user, m.room_id);
  need(!m.deleted_at, 'ข้อความนี้ถูกลบแล้ว');
  need(m.user_id != null, 'ลบข้อความระบบไม่ได้');
  const own = m.user_id === user.id;
  need(own || canManage(room, user), 'ลบได้เฉพาะข้อความของตนเอง', 403);
  await softDelete(db, m);
  if (!own) await audit(db, user.id, 'chat.message.remove', 'chat_messages', msgId, { by: m.user_id, body: m.body.slice(0, 200) }, null);
  return json({ ok: true });
}
async function softDelete(db, m) {
  await run(db, "UPDATE chat_messages SET body = '', deleted_at = datetime('now') WHERE id = ?", m.id);
  if (m.file_id) await run(db, 'DELETE FROM chat_files WHERE id = ?', m.file_id);
}

// ---------- รูปภาพ ----------
export async function uploadFile(env, req, user) {
  requireUser(user);
  const db = env.DB;
  const b = await readJson(req);
  const roomId = Number(b.room_id);
  const room = await membership(db, user, roomId);
  need(canPost(room, user), 'ห้องนี้ตั้งให้เฉพาะครูส่งข้อความได้', 403);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ''));
  need(m, 'ไฟล์รูปไม่ถูกต้อง (รองรับ JPG, PNG, WebP)');
  const bytes = Math.floor((m[2].length * 3) / 4) - (m[2].endsWith('==') ? 2 : m[2].endsWith('=') ? 1 : 0);
  need(bytes > 100 && bytes <= MAX_IMG, `รูปใหญ่เกินไป (ไม่เกิน ${Math.round(MAX_IMG / 1024)} KB หลังย่อ)`);
  const head = atob(m[2].slice(0, 16));
  const sig = [...head].map((c) => c.charCodeAt(0));
  const okSig = (m[1] === 'image/jpeg' && sig[0] === 0xff && sig[1] === 0xd8) || (m[1] === 'image/png' && sig[0] === 0x89 && sig[1] === 0x50)
    || (m[1] === 'image/webp' && head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP');
  need(okSig, 'ไฟล์ไม่ใช่รูปภาพ');
  const n = (await one(db, "SELECT COUNT(*) AS n FROM chat_files WHERE user_id = ? AND created_at > datetime('now', '-10 minutes')", user.id)).n;
  need(n < 30, 'ส่งรูปถี่เกินไป รอสักครู่', 429);
  // ล้างรูปที่แนบแล้วไม่ได้ส่ง (เกิน 1 วัน)
  if (Math.random() < 0.2) await run(db, "DELETE FROM chat_files WHERE created_at < datetime('now', '-1 day') AND NOT EXISTS (SELECT 1 FROM chat_messages x WHERE x.file_id = chat_files.id)");
  const r = await run(db, 'INSERT INTO chat_files (room_id, user_id, mime, data, bytes) VALUES (?, ?, ?, ?, ?)', roomId, user.id, m[1], m[2], bytes);
  return json({ ok: true, id: r.meta.last_row_id, bytes });
}

export async function file(env, user, id) {
  requireUser(user);
  const db = env.DB;
  const f = await one(db, 'SELECT f.mime, f.data, f.room_id FROM chat_files f WHERE f.id = ?', id);
  need(f, 'ไม่พบรูป', 404);
  const mem = await one(db, 'SELECT 1 AS ok FROM chat_members WHERE room_id = ? AND user_id = ?', f.room_id, user.id);
  // ผู้ตรวจข้อความที่ถูกรายงานดูรูปของข้อความนั้นได้
  const mod = !mem && hasRole(user, ...MODS) && await one(db, 'SELECT 1 AS ok FROM chat_reports r JOIN chat_messages x ON x.id = r.message_id WHERE x.file_id = ?', id);
  need(mem || mod, 'ไม่พบรูป', 404);
  const bin = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': f.mime, 'cache-control': 'private, max-age=86400', 'x-content-type-options': 'nosniff' } });
}

// ---------- ตั้งค่าห้อง ----------
export async function updateRoom(env, req, user, roomId) {
  const db = env.DB;
  const room = await membership(db, user, roomId);
  const b = await readJson(req);
  if (b.muted !== undefined) {
    await run(db, 'UPDATE chat_members SET muted = ? WHERE room_id = ? AND user_id = ?', b.muted ? 1 : 0, roomId, user.id);
    return json({ ok: true });
  }
  if (b.leave) {
    need(room.kind === 'group', 'ออกได้เฉพาะกลุ่มที่สร้างเอง (กลุ่มห้องเรียนใช้ "ปิดเสียง" แทน)');
    await run(db, 'DELETE FROM chat_members WHERE room_id = ? AND user_id = ?', roomId, user.id);
    if (room.my_role === 'owner') {
      const next = await one(db, "SELECT m.user_id FROM chat_members m JOIN users u ON u.id = m.user_id WHERE m.room_id = ? AND u.kind = 'staff' ORDER BY m.joined_at LIMIT 1", roomId);
      if (next) await run(db, "UPDATE chat_members SET role = 'owner' WHERE room_id = ? AND user_id = ?", roomId, next.user_id);
    }
    await sysMsg(db, roomId, `${user.display_name} ออกจากกลุ่ม`);
    return json({ ok: true, left: true });
  }
  need(canManage(room, user), 'เฉพาะผู้ดูแลกลุ่ม', 403);
  const changes = [];
  if (b.title !== undefined && room.kind === 'group') {
    const t = str(b.title, 60);
    need(t, 'ตั้งชื่อกลุ่ม');
    if (t !== room.title) { await run(db, 'UPDATE chat_rooms SET title = ? WHERE id = ?', t, roomId); changes.push(`เปลี่ยนชื่อกลุ่มเป็น "${t}"`); }
  }
  if (b.post_policy !== undefined) {
    const p = b.post_policy === 'staff' ? 'staff' : 'all';
    if (p !== room.post_policy) { await run(db, 'UPDATE chat_rooms SET post_policy = ? WHERE id = ?', p, roomId); changes.push(p === 'staff' ? 'ตั้งให้เฉพาะครูส่งข้อความได้' : 'เปิดให้ทุกคนส่งข้อความได้'); }
  }
  const add = ids(b.add);
  if (add.length) {
    const ok = room.kind === 'class'
      ? (await all(db, `SELECT id FROM users WHERE kind = 'staff' AND status = 'active' AND id IN (${qs(add.length)})`, ...add)).map((r) => r.id)
      : await allowedTargets(db, user, add);
    need(ok.length === add.length, room.kind === 'class' ? 'กลุ่มห้องเรียนเพิ่มได้เฉพาะครู (นักเรียน/ผู้ปกครองใช้ปุ่มซิงก์ตามทะเบียน)' : 'มีรายชื่อที่ท่านไม่สามารถเพิ่มเข้ากลุ่มได้', 403);
    const n = (await one(db, 'SELECT COUNT(*) AS n FROM chat_members WHERE room_id = ?', roomId)).n;
    need(n + ok.length <= MAX_MEMBERS * 5, 'สมาชิกเกินจำนวนที่รองรับ');
    await addMembers(db, roomId, ok);
    changes.push(`${user.display_name} เพิ่ม ${await names(db, ok)}`);
  }
  const rm = ids(b.remove).filter((x) => x !== user.id);
  if (rm.length) {
    await run(db, `DELETE FROM chat_members WHERE room_id = ? AND role <> 'owner' AND user_id IN (${qs(rm.length)})`, roomId, ...rm);
    changes.push(`${user.display_name} นำ ${await names(db, rm)} ออกจากกลุ่ม`);
  }
  for (const c of changes) await sysMsg(db, roomId, c);
  if (changes.length) await audit(db, user.id, 'chat.room.update', 'chat_rooms', roomId, null, { changes });
  return json({ ok: true, changes: changes.length });
}

// ---------- รายงานข้อความ ----------
export async function report(env, req, user, msgId) {
  requireUser(user);
  const db = env.DB;
  const m = await one(db, 'SELECT * FROM chat_messages WHERE id = ?', msgId);
  need(m && !m.deleted_at && m.user_id, 'ไม่พบข้อความ', 404);
  await membership(db, user, m.room_id);
  need(m.user_id !== user.id, 'รายงานข้อความของตนเองไม่ได้');
  const b = await readJson(req);
  const reason = str(b.reason, 200);
  need(reason, 'ระบุเหตุผล');
  const ex = await one(db, 'SELECT id FROM chat_reports WHERE message_id = ? AND user_id = ?', msgId, user.id);
  if (ex) return json({ ok: true, dup: true });
  await run(db, 'INSERT INTO chat_reports (message_id, user_id, reason) VALUES (?, ?, ?)', msgId, user.id, reason);
  const mods = (await all(db, `SELECT DISTINCT r.user_id FROM user_roles r JOIN users u ON u.id = r.user_id WHERE u.status = 'active' AND r.role_key IN ('admin', ${MODS.map(() => '?').join(',')})`, ...MODS)).map((r) => r.user_id);
  await notify(db, mods, { kind: 'chat', title: 'มีการรายงานข้อความในแชท', body: reason, link: '#/chat?t=reports' });
  return json({ ok: true });
}

export async function reports(env, url, user) {
  requireUser(user);
  need(hasRole(user, ...MODS), 'สำหรับผู้บริหาร / ผู้ดูแลระบบ', 403);
  const db = env.DB;
  const open = url.searchParams.get('all') ? '' : 'WHERE r.resolved_at IS NULL';
  const rows = await all(db, `SELECT r.id, r.message_id, r.reason, r.created_at, r.resolved_at, r.action, ru.display_name AS reporter, rv.display_name AS resolver,
        x.room_id, x.body, x.file_id, x.deleted_at, x.created_at AS msg_at, su.display_name AS sender, su.kind AS sender_kind, c.kind AS room_kind, c.title AS room_title
      FROM chat_reports r JOIN chat_messages x ON x.id = r.message_id JOIN chat_rooms c ON c.id = x.room_id
      JOIN users ru ON ru.id = r.user_id LEFT JOIN users su ON su.id = x.user_id LEFT JOIN users rv ON rv.id = r.resolved_by
      ${open} ORDER BY r.resolved_at IS NOT NULL, r.id DESC LIMIT 100`);
  // บริบท: ข้อความก่อนหน้า/หลัง 4 ข้อความ ของข้อความที่ถูกรายงาน
  const ctx = {};
  for (const r of rows.slice(0, 30)) {
    ctx[r.id] = (await all(db, `SELECT x.id, x.body, x.file_id, x.deleted_at, x.created_at, u.display_name AS name FROM chat_messages x LEFT JOIN users u ON u.id = x.user_id
        WHERE x.room_id = ? AND x.id BETWEEN ? AND ? ORDER BY x.id`, r.room_id, r.message_id - 40, r.message_id + 40))
      .filter((m, i, arr) => Math.abs(arr.findIndex((z) => z.id === r.message_id) - i) <= 4)
      .map((m) => ({ id: m.id, name: m.name || 'ระบบ', body: m.deleted_at ? '(ถูกลบ)' : m.body, file_id: m.deleted_at ? null : m.file_id, at: m.created_at }));
  }
  return json({ rows: rows.map((r) => ({ ...r, body: r.deleted_at ? '' : r.body, context: ctx[r.id] || [] })) });
}

export async function resolveReport(env, req, user, id) {
  requireUser(user);
  need(hasRole(user, ...MODS), 'สำหรับผู้บริหาร / ผู้ดูแลระบบ', 403);
  const db = env.DB;
  const r = await one(db, 'SELECT r.*, x.body, x.user_id AS sender, x.file_id, x.deleted_at, x.id AS mid FROM chat_reports r JOIN chat_messages x ON x.id = r.message_id WHERE r.id = ?', id);
  need(r, 'ไม่พบรายการ', 404);
  need(!r.resolved_at, 'รายการนี้ตรวจแล้ว');
  const b = await readJson(req);
  const action = b.action === 'removed' ? 'removed' : 'keep';
  if (action === 'removed' && !r.deleted_at) await softDelete(db, { id: r.mid, file_id: r.file_id });
  // ปิดทุกรายงานของข้อความเดียวกันพร้อมกัน
  await run(db, "UPDATE chat_reports SET resolved_by = ?, resolved_at = datetime('now'), action = ? WHERE message_id = ? AND resolved_at IS NULL", user.id, action, r.message_id);
  await audit(db, user.id, 'chat.report.resolve', 'chat_reports', id, { sender: r.sender, body: String(r.body || '').slice(0, 200) }, { action });
  return json({ ok: true });
}
