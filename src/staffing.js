// ครูแจ้งไปราชการ/ลา + จัดครูสอนแทน — ยึดขั้นตอนของระบบเดิม (Codeleave.gs / Codemanage.gs)
//   ครูแจ้ง (รอรับทราบ) → หัวหน้ากลุ่มสาระรับทราบ → รอง ผอ. เห็นชอบ → ผอ. อนุมัติ
//   ไม่มีหัวหน้ากลุ่มสาระ → รอง ผอ./ผอ. รับทราบแทน · ไม่มีรอง ผอ. → ข้ามขั้นเห็นชอบ · ไม่มี ผอ. → ผู้ดูแลระบบอนุมัติแทน
//   หัวหน้ากลุ่มสาระ/ผู้ช่วยจัดสอนแทน จัดสอนแทนได้เฉพาะครูในกลุ่มสาระตน · ผู้บริหาร/งานตารางสอน จัดได้ทุกกลุ่ม
import { all, one, run, audit, currentTerm } from './db.js';
import { requireUser } from './auth.js';
import { HttpError, json, need, readJson, isDate, todayTH, addDays } from './util.js';
import { notify } from './requests.js';

export const LEAVE_KINDS = ['ไปราชการ', 'อบรม/สัมมนา', 'ลาป่วย', 'ลากิจ', 'อื่น ๆ'];
// ระเบียบโรงเรียน: ครูลากิจ / ไปราชการ ต้องให้ครูต่างกลุ่มสาระสอนแทน
export const OTHER_GROUP_KINDS = ['ไปราชการ', 'ลากิจ'];
const ACTIVE = "('pending','ack','endorsed','approved')";
const wd = (d) => { const x = new Date(d + 'T00:00:00Z').getUTCDay(); return x === 0 ? 7 : x; };

const staffOnly = (user) => {
  requireUser(user);
  need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403);
};
const groupOf = async (db, userId) => (await one(db, 'SELECT subject_group FROM staff_profiles WHERE user_id = ?', userId))?.subject_group || '';

// สิทธิ์ของผู้ใช้: all = จัดได้ทุกกลุ่ม, groups = กลุ่มสาระที่จัด/รับทราบได้
async function levelOf(db, user) {
  const r = user.roles;
  const admin = r.includes('admin');
  const director = r.includes('director');
  const deputy = r.includes('deputy');
  const head = r.includes('group_head');
  const helper = r.includes('sub_helper');
  const tt = r.includes('timetable');
  const g = head || helper ? await groupOf(db, user.id) : '';
  return {
    admin, director, deputy, head, helper,
    assignAll: admin || director || deputy || tt,
    groups: g ? [g] : [],
    canAssign: admin || director || deputy || tt || ((head || helper) && !!g),
    canReview: admin || director || deputy || head,
  };
}

// ---------- ไปราชการ / ลา ----------
const leaveRow = (r) => ({ ...r, slots: r.slots ? r.slots.split(',').map(Number) : [] });
const LEAVE_SQL = `SELECT l.*, u.display_name AS name, COALESCE(p.subject_group, '') AS grp,
       ua.display_name AS ack_name, ud.display_name AS dep_name, up.display_name AS appr_name
  FROM staff_leaves l JOIN users u ON u.id = l.user_id LEFT JOIN staff_profiles p ON p.user_id = l.user_id
  LEFT JOIN users ua ON ua.id = l.ack_by LEFT JOIN users ud ON ud.id = l.dep_by LEFT JOIN users up ON up.id = l.appr_by`;

function readLeaveBody(body) {
  const kind = String(body.kind || '');
  need(LEAVE_KINDS.includes(kind), 'เลือกประเภทไม่ถูกต้อง');
  const topic = String(body.topic || '').trim().slice(0, 120);
  need(topic, 'กรุณาระบุเรื่อง/สถานที่');
  const from = String(body.from_date || '');
  const to = String(body.to_date || from);
  need(isDate(from) && isDate(to), 'รูปแบบวันที่ไม่ถูกต้อง');
  need(to >= from, 'วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่ม');
  need(to <= addDays(from, 120), 'ช่วงวันที่ยาวเกิน 120 วัน');
  need(from >= addDays(todayTH(), -7), 'แจ้งย้อนหลังได้ไม่เกิน 7 วัน');
  const slots = [...new Set((Array.isArray(body.slots) ? body.slots : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 12))].sort((a, b) => a - b);
  return { kind, topic, from, to, slots: slots.length && from === to ? slots.join(',') : null };
}

export async function myLeaves(env, user) {
  staffOnly(user);
  const rows = await all(env.DB, `${LEAVE_SQL} WHERE l.user_id = ? AND l.to_date >= ? ORDER BY l.from_date DESC LIMIT 100`, user.id, addDays(todayTH(), -120));
  const term = await currentTerm(env.DB);
  const slots = term ? await all(env.DB, 'SELECT slot, label, starts, ends FROM period_slots WHERE term_id = ? AND slot > 0 ORDER BY slot', term.id) : [];
  return json({ kinds: LEAVE_KINDS, items: rows.map(leaveRow), slots, today: todayTH() });
}

export async function submitLeave(env, req, user) {
  staffOnly(user);
  const b = readLeaveBody(await readJson(req));
  const dup = await one(env.DB, `SELECT id FROM staff_leaves WHERE user_id = ? AND status IN ${ACTIVE} AND from_date <= ? AND to_date >= ?`, user.id, b.to, b.from);
  need(!dup, 'มีรายการที่แจ้งไว้ทับช่วงวันที่นี้แล้ว (แก้ไขรายการเดิมแทน)');
  const r = await run(env.DB, 'INSERT INTO staff_leaves (user_id, kind, topic, from_date, to_date, slots) VALUES (?, ?, ?, ?, ?, ?)', user.id, b.kind, b.topic, b.from, b.to, b.slots);
  await audit(env.DB, user.id, 'leave.submit', 'staff_leaves', r.meta.last_row_id, null, b);
  return json({ ok: true, id: r.meta.last_row_id });
}

export async function updateLeave(env, req, user, id) {
  staffOnly(user);
  const r = await one(env.DB, 'SELECT * FROM staff_leaves WHERE id = ?', id);
  need(r && r.user_id === user.id, 'ไม่พบรายการ', 404);
  need(r.status === 'pending', 'แก้ไขได้เฉพาะรายการที่ยังรอรับทราบ');
  const b = readLeaveBody(await readJson(req));
  await run(env.DB, 'UPDATE staff_leaves SET kind = ?, topic = ?, from_date = ?, to_date = ?, slots = ? WHERE id = ?', b.kind, b.topic, b.from, b.to, b.slots, id);
  await audit(env.DB, user.id, 'leave.update', 'staff_leaves', id, { kind: r.kind, from: r.from_date, to: r.to_date }, b);
  return json({ ok: true });
}

export async function cancelLeave(env, user, id) {
  staffOnly(user);
  const r = await one(env.DB, 'SELECT * FROM staff_leaves WHERE id = ?', id);
  need(r && r.user_id === user.id, 'ไม่พบรายการ', 404);
  need(['pending', 'ack', 'endorsed', 'approved'].includes(r.status), 'รายการนี้ปิดไปแล้ว');
  await run(env.DB, "UPDATE staff_leaves SET status = 'cancelled' WHERE id = ?", id);
  await audit(env.DB, user.id, 'leave.cancel', 'staff_leaves', id, { status: r.status }, { status: 'cancelled' });
  return json({ ok: true });
}

async function chainInfo(db) {
  const rows = await all(db, `SELECT ur.role_key, COALESCE(p.subject_group, '') AS grp FROM user_roles ur JOIN users u ON u.id = ur.user_id
    LEFT JOIN staff_profiles p ON p.user_id = ur.user_id WHERE ur.role_key IN ('deputy','director','group_head') AND u.status != 'disabled'`);
  return {
    dep: rows.some((r) => r.role_key === 'deputy'),
    dir: rows.some((r) => r.role_key === 'director'),
    heads: new Set(rows.filter((r) => r.role_key === 'group_head' && r.grp).map((r) => r.grp)),
  };
}

function leaveActs(r, lv, ex) {
  if (!['pending', 'ack', 'endorsed'].includes(r.status)) return [];
  const headExists = ex.heads.has(r.grp);
  const canAck = lv.admin || (lv.head && lv.groups.includes(r.grp)) || ((lv.deputy || lv.director) && !headExists);
  const canEndorse = lv.admin || lv.deputy;
  const canApprove = lv.director || (lv.admin && !ex.dir);
  const acts = [];
  if (r.status === 'pending' && canAck) acts.push('ack');
  if (r.status === 'ack' && ex.dep && canEndorse) acts.push('endorse');
  if (canApprove && (r.status === 'endorsed' || (r.status === 'ack' && !ex.dep))) acts.push('approve');
  if (canApprove) acts.push('reject');
  return acts;
}

export async function reviewList(env, url, user) {
  staffOnly(user);
  const lv = await levelOf(env.DB, user);
  need(lv.canReview, 'สำหรับหัวหน้ากลุ่มสาระ / รอง ผอ. / ผอ.', 403);
  let from = url.searchParams.get('from');
  let to = url.searchParams.get('to');
  if (!isDate(from)) from = addDays(todayTH(), -7);
  if (!isDate(to)) to = addDays(todayTH(), 60);
  if (to > addDays(from, 400)) to = addDays(from, 400);
  const ex = await chainInfo(env.DB);
  let rows = (await all(env.DB, `${LEAVE_SQL} WHERE l.to_date >= ? AND l.from_date <= ? ORDER BY l.from_date LIMIT 500`, from, to)).map(leaveRow);
  const onlyGroup = !(lv.admin || lv.director || lv.deputy);
  if (onlyGroup) rows = rows.filter((r) => lv.groups.includes(r.grp));
  const items = rows.map((r) => ({ ...r, acts: leaveActs(r, lv, ex) }));
  return json({ from, to, items, groups: [...new Set(items.map((r) => r.grp).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th')), chain: { deputy: ex.dep, director: ex.dir } });
}

export async function reviewLeave(env, req, user, id) {
  staffOnly(user);
  const { action, note } = await readJson(req);
  need(['ack', 'endorse', 'approve', 'reject'].includes(action), 'คำสั่งไม่ถูกต้อง');
  const lv = await levelOf(env.DB, user);
  const r = await one(env.DB, `${LEAVE_SQL} WHERE l.id = ?`, id);
  need(r, 'ไม่พบรายการ', 404);
  need(r.status !== 'cancelled', 'รายการนี้ครูยกเลิกแล้ว');
  need(leaveActs(r, lv, await chainInfo(env.DB)).includes(action), 'ท่านไม่มีสิทธิ์ทำรายการนี้ในขั้นตอนปัจจุบัน', 403);
  const n = String(note || '').trim().slice(0, 200) || null;
  const db = env.DB;
  if (action === 'ack') await run(db, "UPDATE staff_leaves SET status = 'ack', ack_by = ?, ack_at = datetime('now') WHERE id = ?", user.id, id);
  else if (action === 'endorse') await run(db, "UPDATE staff_leaves SET status = 'endorsed', dep_by = ?, dep_at = datetime('now'), dep_note = ? WHERE id = ?", user.id, n, id);
  else await run(db, "UPDATE staff_leaves SET status = ?, appr_by = ?, appr_at = datetime('now'), review_note = ? WHERE id = ?", action === 'approve' ? 'approved' : 'rejected', user.id, n, id);
  await audit(db, user.id, 'leave.' + action, 'staff_leaves', id, { status: r.status }, { note: n });
  const lbl = { ack: 'หัวหน้ากลุ่มสาระรับทราบ', endorse: 'รอง ผอ. เห็นชอบ', approve: 'ผอ. อนุมัติ', reject: 'ไม่อนุมัติ' }[action] || action;
  await notify(db, [r.user_id].filter((u) => u !== user.id), { kind: 'leave', title: `${r.kind}: ${lbl}`, body: `${r.topic} · ${r.from_date}${r.to_date !== r.from_date ? ' ถึง ' + r.to_date : ''}${n ? ' · ' + n : ''}`, link: '#/leave' });
  return json({ ok: true });
}

// ---------- จัดครูสอนแทน ----------
const SUB_SQL = `SELECT s.id, s.on_date, s.slot, s.classroom_id, c.label AS room, sb.code AS subject_code, sb.name AS subject_name,
       s.owner_id, uo.display_name AS owner_name, COALESCE(po.subject_group, '') AS grp, s.sub_id, us.display_name AS sub_name,
       s.note, s.status, s.seen_at, s.created_at, ub.display_name AS by_name
  FROM substitutions s JOIN classrooms c ON c.id = s.classroom_id LEFT JOIN subjects sb ON sb.id = s.subject_id
  JOIN users uo ON uo.id = s.owner_id JOIN users us ON us.id = s.sub_id LEFT JOIN users ub ON ub.id = s.assigned_by
  LEFT JOIN staff_profiles po ON po.user_id = s.owner_id`;

async function teachers(db) {
  return all(db, `SELECT u.id, u.display_name AS name, COALESCE(p.subject_group, '') AS grp, p.staff_code AS code
    FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id
   WHERE u.kind = 'staff' AND u.status != 'disabled' AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role_key = 'teacher')
   ORDER BY p.subject_group, u.display_name`);
}

export async function subSetup(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const lv = await levelOf(db, user);
  need(lv.canAssign, 'สำหรับหัวหน้ากลุ่มสาระ / ผู้ช่วยจัดสอนแทน / ผู้บริหาร / งานตารางสอน', 403);
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const date = url.searchParams.get('date') || todayTH();
  need(isDate(date), 'วันที่ไม่ถูกต้อง');
  const month = date.slice(0, 7);
  const [tch, slots, tt, leaves, subs, counts, hol] = await Promise.all([
    teachers(db),
    all(db, 'SELECT slot, label, starts, ends FROM period_slots WHERE term_id = ? AND slot > 0 ORDER BY slot', term.id),
    all(db, `SELECT t.teacher_id AS t, t.slot, t.classroom_id AS cid, c.label AS room, sb.code, sb.name
               FROM timetable_entries t JOIN classrooms c ON c.id = t.classroom_id LEFT JOIN subjects sb ON sb.id = t.subject_id
              WHERE t.term_id = ? AND t.weekday = ? AND t.teacher_id IS NOT NULL`, term.id, wd(date)),
    all(db, `${LEAVE_SQL} WHERE l.status IN ${ACTIVE} AND l.from_date <= ? AND l.to_date >= ? ORDER BY l.from_date`, addDays(date, 60), date),
    all(db, `${SUB_SQL} WHERE s.on_date = ? AND s.status != 'cancelled' ORDER BY s.slot`, date),
    all(db, `SELECT sub_id AS t, COUNT(*) AS n FROM substitutions WHERE status != 'cancelled' AND substr(on_date, 1, 7) = ? GROUP BY sub_id`, month),
    one(db, 'SELECT label FROM holidays WHERE term_id = ? AND on_date = ?', term.id, date),
  ]);
  return json({
    date, weekday: wd(date), today: todayTH(), holiday: hol?.label || null, other_group_kinds: OTHER_GROUP_KINDS,
    scope: lv.assignAll ? null : lv.groups, teachers: tch, slots, timetable: tt,
    leaves: leaves.map(leaveRow), subs, counts: Object.fromEntries(counts.map((c) => [c.t, c.n])),
  });
}

export async function assign(env, req, user) {
  staffOnly(user);
  const db = env.DB;
  const lv = await levelOf(db, user);
  need(lv.canAssign, 'ไม่มีสิทธิ์จัดสอนแทน', 403);
  const term = await currentTerm(db);
  need(term, 'ยังไม่มีภาคเรียนปัจจุบัน');
  const body = await readJson(req);
  const date = String(body.date || '');
  const ownerId = Number(body.owner_id);
  const note = String(body.note || '').trim().slice(0, 200) || null;
  const items = Array.isArray(body.items) ? body.items : [];
  need(isDate(date), 'รูปแบบวันที่ไม่ถูกต้อง');
  const day = wd(date);
  need(day <= 5, 'วันเสาร์-อาทิตย์ไม่มีคาบเรียน');
  need(ownerId, 'กรุณาเลือกครูที่ไม่อยู่');
  need(items.length && items.length <= 12, 'กรุณาเลือกคาบที่ต้องการหาคนสอนแทน');
  need(!(await one(db, 'SELECT 1 FROM holidays WHERE term_id = ? AND on_date = ?', term.id, date)), 'วันนี้เป็นวันหยุด');
  const tch = new Map((await teachers(db)).map((t) => [t.id, t]));
  const owner = tch.get(ownerId);
  need(owner, 'ไม่พบครูที่ไม่อยู่');
  if (!lv.assignAll) need(lv.groups.includes(owner.grp), 'จัดสอนแทนได้เฉพาะครูในกลุ่มสาระของท่าน', 403);
  const tt = await all(db, 'SELECT teacher_id, slot, classroom_id, subject_id FROM timetable_entries WHERE term_id = ? AND weekday = ?', term.id, day);
  const existing = await all(db, "SELECT owner_id, sub_id, slot, classroom_id FROM substitutions WHERE on_date = ? AND status != 'cancelled'", date);
  const leave = await one(db, `SELECT id, kind FROM staff_leaves WHERE user_id = ? AND status IN ${ACTIVE} AND from_date <= ? AND to_date >= ? ORDER BY id DESC`, ownerId, date, date);
  const errors = [];
  const busy = [];
  const rows = [];
  for (const it of items) {
    const slot = Number(it.slot);
    const cid = Number(it.classroom_id);
    const subId = Number(it.sub_id);
    const lb = `คาบ ${slot}`;
    const e = tt.find((x) => x.teacher_id === ownerId && x.slot === slot && x.classroom_id === cid);
    if (!e) { errors.push(`${lb}: ไม่พบในตารางสอนของครูที่ไม่อยู่`); continue; }
    const sub = tch.get(subId);
    if (!sub) { errors.push(`${lb}: กรุณาเลือกครูผู้สอนแทน`); continue; }
    if (subId === ownerId) { errors.push(`${lb}: ครูผู้สอนแทนต้องไม่ใช่ครูที่ไม่อยู่`); continue; }
    if (existing.some((x) => x.owner_id === ownerId && x.slot === slot && x.classroom_id === cid)) { errors.push(`${lb}: มีการมอบหมายแล้ว (ยกเลิกรายการเดิมก่อน)`); continue; }
    const ownBusy = tt.some((x) => x.teacher_id === subId && x.slot === slot);
    const subBusy = existing.some((x) => x.sub_id === subId && x.slot === slot) || rows.some((x) => x.sub_id === subId && x.slot === slot);
    if ((ownBusy || subBusy) && !body.force) busy.push(`${lb}: ${sub.name} ${ownBusy ? 'ติดสอนคาบนี้' : 'ถูกมอบหมายสอนแทนคาบนี้แล้ว'}`);
    if (leave && OTHER_GROUP_KINDS.includes(leave.kind) && owner.grp && sub.grp === owner.grp && !body.force) busy.push(`${lb}: ${sub.name} อยู่กลุ่มสาระเดียวกัน (${leave.kind} ต้องให้ครูต่างกลุ่มสาระสอนแทน)`);
    rows.push({ slot, cid, subject_id: e.subject_id, sub_id: subId });
  }
  if (errors.length) throw new HttpError(400, errors.join('\n'));
  if (busy.length) throw new HttpError(409, busy.join('\n'), { needForce: true });
  await db.batch(rows.map((r) => db.prepare(`INSERT INTO substitutions (term_id, on_date, slot, classroom_id, subject_id, owner_id, sub_id, leave_id, note, assigned_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(term.id, date, r.slot, r.cid, r.subject_id ?? null, ownerId, r.sub_id, leave?.id ?? null, note, user.id)));
  await audit(db, user.id, 'sub.assign', 'substitutions', null, null, { date, owner: ownerId, n: rows.length });
  const per = new Map();
  for (const r of rows) per.set(r.sub_id, [...(per.get(r.sub_id) || []), r.slot]);
  for (const [uid, sl] of per) await notify(db, [uid], { kind: 'sub', title: `ได้รับมอบหมายสอนแทน ${sl.length} คาบ`, body: `วันที่ ${date} คาบ ${sl.sort((a, b) => a - b).join(', ')} แทน ${owner.name || ''}`, link: '#/subs?t=mine' });
  return json({ ok: true, count: rows.length });
}

export async function cancelSub(env, user, id) {
  staffOnly(user);
  const db = env.DB;
  const r = await one(db, `${SUB_SQL} WHERE s.id = ?`, id);
  need(r, 'ไม่พบรายการ', 404);
  need(r.status !== 'cancelled', 'รายการนี้ถูกยกเลิกแล้ว');
  const lv = await levelOf(db, user);
  need(lv.canAssign && (lv.assignAll || lv.groups.includes(r.grp)), 'ยกเลิกได้เฉพาะรายการของกลุ่มสาระที่ท่านจัดได้', 403);
  await run(db, "UPDATE substitutions SET status = 'cancelled', cancelled_by = ?, cancelled_at = datetime('now') WHERE id = ?", user.id, id);
  await audit(db, user.id, 'sub.cancel', 'substitutions', id, { status: r.status }, null);
  return json({ ok: true });
}

// กระดานสอนแทนของโรงเรียน (ครูทุกคนดูได้) + ครูที่ไม่อยู่วันนั้น
export async function board(env, url, user) {
  staffOnly(user);
  const date = url.searchParams.get('date') || todayTH();
  need(isDate(date), 'วันที่ไม่ถูกต้อง');
  const [subs, away] = await Promise.all([
    all(env.DB, `${SUB_SQL} WHERE s.on_date = ? AND s.status != 'cancelled' ORDER BY s.slot, c.label`, date),
    all(env.DB, `${LEAVE_SQL} WHERE l.status IN ${ACTIVE} AND l.from_date <= ? AND l.to_date >= ? ORDER BY u.display_name`, date, date),
  ]);
  const lv = await levelOf(env.DB, user);
  return json({ date, today: todayTH(), subs, away: away.map(leaveRow), can_assign: lv.canAssign, can_review: lv.canReview });
}

// ของฉัน: คาบที่ได้รับมอบหมายไปสอนแทน / คาบของฉันที่มีคนสอนแทน (ย้อนหลัง 7 วันถึงอนาคต)
export async function mine(env, user) {
  staffOnly(user);
  const from = addDays(todayTH(), -7);
  const rows = await all(env.DB, `${SUB_SQL} WHERE s.on_date >= ? AND s.status != 'cancelled' AND (s.sub_id = ? OR s.owner_id = ?) ORDER BY s.on_date, s.slot`, from, user.id, user.id);
  return json({ today: todayTH(), as_sub: rows.filter((r) => r.sub_id === user.id), as_owner: rows.filter((r) => r.owner_id === user.id && r.sub_id !== user.id) });
}

export async function seen(env, req, user) {
  staffOnly(user);
  const { ids } = await readJson(req);
  const list = (Array.isArray(ids) ? ids : []).map(Number).filter(Boolean).slice(0, 100);
  if (list.length) await run(env.DB, `UPDATE substitutions SET seen_at = datetime('now') WHERE sub_id = ? AND seen_at IS NULL AND id IN (${list.map(() => '?').join(',')})`, user.id, ...list);
  return json({ ok: true });
}

// สถิติ/ประวัติสอนแทน
export async function stats(env, url, user) {
  staffOnly(user);
  const lv = await levelOf(env.DB, user);
  need(lv.canAssign || lv.canReview, 'ไม่มีสิทธิ์ดูสถิติสอนแทน', 403);
  let from = url.searchParams.get('from');
  let to = url.searchParams.get('to');
  const term = await currentTerm(env.DB);
  if (!isDate(from)) from = term?.starts_on || addDays(todayTH(), -30);
  if (!isDate(to)) to = term?.ends_on || todayTH();
  let rows = await all(env.DB, `${SUB_SQL} WHERE s.on_date BETWEEN ? AND ? AND s.status != 'cancelled' ORDER BY s.on_date DESC, s.slot LIMIT 3000`, from, to);
  if (!lv.assignAll && !(lv.director || lv.deputy)) rows = rows.filter((r) => lv.groups.includes(r.grp));
  const per = new Map();
  const bump = (id, name, k) => { const x = per.get(id) || { id, name, sub: 0, owner: 0, done: 0 }; x[k]++; per.set(id, x); };
  for (const r of rows) { bump(r.sub_id, r.sub_name, 'sub'); bump(r.owner_id, r.owner_name, 'owner'); if (r.status === 'done') per.get(r.sub_id).done++; }
  return json({ from, to, total: rows.length, done: rows.filter((r) => r.status === 'done').length, people: [...per.values()].sort((a, b) => b.sub - a.sub || a.name.localeCompare(b.name, 'th')), items: rows.slice(0, 500) });
}

// เรียกตอนบันทึกเช็คชื่อ: คาบที่ครูผู้สอนแทนเช็คแล้ว → "สอนแล้ว"
export const markDoneStmt = (db, userId, classroomId, date, slot) =>
  db.prepare("UPDATE substitutions SET status = 'done', seen_at = COALESCE(seen_at, datetime('now')) WHERE sub_id = ? AND classroom_id = ? AND on_date = ? AND slot = ? AND status = 'assigned'")
    .bind(userId, classroomId, date, slot);

// ตัวเลขบนหน้าแรก: สอนแทนที่ยังไม่เปิดดู · คาบสอนแทนวันนี้ · ใบแจ้งไปราชการ/ลา ที่รอท่านดำเนินการ
export async function homeInfo(db, user) {
  const today = todayTH();
  const subs_today = await all(db, `SELECT s.id, s.slot, s.classroom_id, c.label AS classroom, sb.code, sb.name, s.status, uo.display_name AS owner_name, p.starts, p.ends,
      (SELECT a.taken_at FROM attendance_sessions a WHERE a.classroom_id = s.classroom_id AND a.on_date = s.on_date AND a.slot = s.slot) AS taken_at
      FROM substitutions s JOIN classrooms c ON c.id = s.classroom_id LEFT JOIN subjects sb ON sb.id = s.subject_id JOIN users uo ON uo.id = s.owner_id
      LEFT JOIN period_slots p ON p.term_id = s.term_id AND p.slot = s.slot
     WHERE s.sub_id = ? AND s.on_date = ? AND s.status != 'cancelled' ORDER BY s.slot`, user.id, today);
  const unseen = (await one(db, "SELECT COUNT(*) AS n FROM substitutions WHERE sub_id = ? AND on_date >= ? AND status = 'assigned' AND seen_at IS NULL", user.id, today)).n;
  const lv = await levelOf(db, user);
  let leave_todo = 0;
  if (lv.canReview) {
    const ex = await chainInfo(db);
    const rows = await all(db, `${LEAVE_SQL} WHERE l.status IN ('pending','ack','endorsed') AND l.to_date >= ?`, addDays(today, -7));
    leave_todo = rows.filter((r) => leaveActs(r, lv, ex).some((a) => a !== 'reject')).length;
  }
  return { subs_today, subs_unseen: unseen, leave_todo, can_assign: lv.canAssign, can_review: lv.canReview };
}
