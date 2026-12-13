// สลิปเงินเดือน (v0.4.7)
//   งานการเงิน (finance) + ผู้ดูแลระบบ: นำเข้า → ตรวจ → เผยแพร่ · ดูสลิปของคนอื่นได้ (บันทึกประวัติการเปิดดูทุกครั้ง)
//   ครู/บุคลากร: เห็นเฉพาะสลิปของตัวเองที่เผยแพร่แล้ว · สรุปรายปี
//   ผู้บริหารไม่ได้เห็นสลิปของคนอื่นโดยอัตโนมัติ (ต้องได้บทบาทการเงิน)
import { all, one, run, audit, getSetting } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { json, need, readJson } from './util.js';
import { notify } from './requests.js';

const MAX_ITEMS = 40;
const MAX_ROWS = 600;
const MAX_CELL = 10_000_000 * 100;            // 10 ล้านบาท ต่อช่อง (สตางค์)
const isPeriod = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s) && Number(s.slice(0, 4)) >= 2000 && Number(s.slice(0, 4)) <= 2100;
const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s;
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const PREFIX = /^(นาย|นางสาว|นาง|น\.ส\.|ว่าที่\s*ร\.?\s*[ตทอ]\.?|ว่าที่ร้อยตรี|ว่าที่ร้อยโท|ว่าที่ร้อยเอก|ดร\.|ผศ\.|รศ\.|ศ\.)\s*/;
const normName = (s) => { let t = String(s || '').trim(); for (let i = 0; i < 3; i++) t = t.replace(PREFIX, ''); return t.replace(/\s+/g, ''); };

function financeOnly(user) {
  requireUser(user);
  need(hasRole(user, 'finance'), 'สำหรับงานการเงิน / ผู้ดูแลระบบ', 403);
}
function staffOnly(user) {
  requireUser(user);
  need(user.kind === 'staff', 'สำหรับครูและบุคลากร', 403);
}
// "12,345.50" → 1234550 สตางค์ · ว่าง/ขีด = 0 · ผิดรูปแบบ = NaN
export function toSatang(v) {
  const s = String(v ?? '').replace(/[,\s฿]/g, '').replace(/บาท$/, '');
  if (s === '' || s === '-' || s === '–') return 0;
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return NaN;
  const [b, f = ''] = s.split('.');
  return Number(b) * 100 + Number((f + '00').slice(0, 2));
}
const parseItems = (raw) => {
  const items = Array.isArray(raw) ? raw : [];
  return items.map((it) => ({ name: str(it?.name, 60), kind: it?.kind === 'out' ? 'out' : 'in' }));
};
const totals = (items, amounts) => {
  let gross = 0, deduct = 0;
  items.forEach((it, i) => { if (it.kind === 'out') deduct += amounts[i]; else gross += amounts[i]; });
  return { gross, deduct, net: gross - deduct };
};

// ---------- งานการเงิน ----------
export async function batches(env, user) {
  financeOnly(user);
  const rows = await all(env.DB, `SELECT b.id, b.period, b.title, b.pay_date, b.status, b.created_at, b.published_at,
      (SELECT COUNT(*) FROM salary_slips s WHERE s.batch_id = b.id) AS n,
      (SELECT COUNT(*) FROM salary_slips s WHERE s.batch_id = b.id AND s.viewed_at IS NOT NULL) AS viewed,
      (SELECT COALESCE(SUM(net), 0) FROM salary_slips s WHERE s.batch_id = b.id) AS net
    FROM salary_batches b ORDER BY b.period DESC, b.id DESC LIMIT 120`);
  return json({ rows });
}

// จับคู่แถวในไฟล์กับบัญชีครู: รหัสครู → อีเมล → ชื่อ-สกุล (ตัดคำนำหน้า/ช่องว่าง)
async function staffIndex(db) {
  const st = await all(db, `SELECT u.id, u.display_name, lower(u.email) AS email, p.staff_code FROM users u
      LEFT JOIN staff_profiles p ON p.user_id = u.id WHERE u.kind = 'staff' AND u.status <> 'disabled'`);
  const byCode = new Map(), byEmail = new Map(), byName = new Map();
  for (const s of st) {
    if (s.staff_code) byCode.set(s.staff_code.trim().toUpperCase(), s);
    if (s.email) byEmail.set(s.email, s);
    const n = normName(s.display_name);
    byName.set(n, byName.has(n) ? null : s);           // ชื่อซ้ำกัน = ไม่จับคู่ด้วยชื่อ
  }
  return {
    all: st,
    find(r) {
      const code = str(r.code, 40).toUpperCase();
      if (code && byCode.has(code)) return byCode.get(code);
      const email = str(r.email, 120).toLowerCase();
      if (email && byEmail.has(email)) return byEmail.get(email);
      const n = normName(r.name);
      return n ? byName.get(n) || null : null;
    },
  };
}

// นำเข้าชุดสลิป: { period, title, pay_date, note, items:[{name,kind}], rows:[{code,email,name,values:[...]}], dry_run, skip_unmatched }
export async function importBatch(env, req, user) {
  financeOnly(user);
  const db = env.DB;
  const b = await readJson(req);
  const period = str(b.period, 20);
  need(isPeriod(period), 'เลือกเดือนที่จ่าย');
  const title = str(b.title, 60) || 'เงินเดือน';
  const payDate = str(b.pay_date, 20);
  need(!payDate || isDate(payDate), 'วันที่จ่ายไม่ถูกต้อง');
  const items = parseItems(b.items);
  need(items.length && items.length <= MAX_ITEMS, `ต้องมีรายการเงิน 1–${MAX_ITEMS} คอลัมน์`);
  need(items.every((it) => it.name), 'มีคอลัมน์รายการที่ไม่มีชื่อ');
  need(new Set(items.map((it) => it.name)).size === items.length, 'มีชื่อรายการซ้ำกัน');
  need(items.some((it) => it.kind === 'in'), 'ต้องมีรายการรับอย่างน้อย 1 รายการ');
  const rows = Array.isArray(b.rows) ? b.rows : [];
  need(rows.length && rows.length <= MAX_ROWS, `ไฟล์ต้องมี 1–${MAX_ROWS} แถว`);
  need(rows.every((r) => r && typeof r === 'object' && !Array.isArray(r) && Array.isArray(r.values)), 'ข้อมูลแถวไม่ถูกต้อง');

  const idx = await staffIndex(db);
  const errors = [], unmatched = [], slips = [], seen = new Map();
  rows.forEach((r, i) => {
    const line = i + 2;
    const label = str(r.code, 40) || str(r.name, 80) || str(r.email, 80) || `แถว ${line}`;
    const s = idx.find(r);
    if (!s) { unmatched.push({ line, label }); return; }
    if (seen.has(s.id)) { errors.push(`แถว ${line}: ${s.display_name} ซ้ำกับแถว ${seen.get(s.id)}`); return; }
    seen.set(s.id, line);
    if (r.values.length > items.length) { errors.push(`แถว ${line}: จำนวนช่องเงินไม่ตรงกับหัวตาราง`); return; }
    const amounts = items.map((_, k) => toSatang(r.values[k]));
    const bad = amounts.findIndex((a) => !Number.isFinite(a) || a < 0 || a > MAX_CELL);
    if (bad >= 0) { errors.push(`แถว ${line} (${s.display_name}): "${items[bad].name}" = "${str(r.values[bad], 20)}" ไม่ใช่จำนวนเงิน`); return; }
    const t = totals(items, amounts);
    if (t.gross === 0 && t.deduct === 0) return;                  // แถวว่าง ข้าม
    if (t.net < 0) { errors.push(`แถว ${line} (${s.display_name}): ยอดหักมากกว่ารายรับ`); return; }
    if (r.net !== undefined && str(r.net, 20) !== '') {             // ไฟล์มีช่อง "สุทธิ" → ตรวจว่าตรงกับที่ระบบคำนวณ
      const fileNet = toSatang(r.net);
      if (Number.isFinite(fileNet) && fileNet !== t.net) errors.push(`แถว ${line} (${s.display_name}): ยอดสุทธิในไฟล์ ${(fileNet / 100).toFixed(2)} ไม่ตรงกับที่คำนวณได้ ${(t.net / 100).toFixed(2)}`);
    }
    slips.push({ user_id: s.id, name: s.display_name, amounts, ...t });
  });
  const ex = await one(db, 'SELECT id, status FROM salary_batches WHERE period = ? AND title = ?', period, title);
  if (ex && ex.status === 'published') errors.push(`ชุด "${title}" เดือนนี้เผยแพร่แล้ว ต้องยกเลิกการเผยแพร่ก่อนจึงนำเข้าทับได้`);
  if (!slips.length && !errors.length) errors.push('ไม่มีแถวที่มีจำนวนเงิน');
  const sum = slips.reduce((a, s) => ({ gross: a.gross + s.gross, deduct: a.deduct + s.deduct, net: a.net + s.net }), { gross: 0, deduct: 0, net: 0 });
  const blocked = errors.length || (unmatched.length && !b.skip_unmatched);
  if (b.dry_run || blocked) {
    return json({ ok: !blocked, dry_run: true, replace: !!ex, count: slips.length, sum, errors: errors.slice(0, 60), error_count: errors.length,
      unmatched: unmatched.slice(0, 60), unmatched_count: unmatched.length, preview: slips.slice(0, 5).map((s) => ({ name: s.name, gross: s.gross, deduct: s.deduct, net: s.net })) });
  }
  let id = ex?.id;
  if (id) {
    await run(db, 'DELETE FROM salary_slips WHERE batch_id = ?', id);
    await run(db, 'UPDATE salary_batches SET pay_date = ?, items = ?, note = ?, created_by = ?, created_at = datetime(\'now\') WHERE id = ?', payDate || null, JSON.stringify(items), str(b.note, 300) || null, user.id, id);
  } else {
    id = (await run(db, 'INSERT INTO salary_batches (period, title, pay_date, items, note, created_by) VALUES (?, ?, ?, ?, ?, ?)', period, title, payDate || null, JSON.stringify(items), str(b.note, 300) || null, user.id)).meta.last_row_id;
  }
  const st = db.prepare('INSERT INTO salary_slips (batch_id, user_id, amounts, gross, deduct, net) VALUES (?, ?, ?, ?, ?, ?)');
  for (let i = 0; i < slips.length; i += 50) await db.batch(slips.slice(i, i + 50).map((s) => st.bind(id, s.user_id, JSON.stringify(s.amounts), s.gross, s.deduct, s.net)));
  await audit(db, user.id, ex ? 'salary.reimport' : 'salary.import', 'salary_batches', id, null, { period, title, count: slips.length, skipped: unmatched.length });
  return json({ ok: true, id, count: slips.length, skipped: unmatched.length, sum });
}

export async function batch(env, user, id) {
  financeOnly(user);
  const db = env.DB;
  const b = await one(db, 'SELECT b.*, u.display_name AS creator, p.display_name AS publisher FROM salary_batches b LEFT JOIN users u ON u.id = b.created_by LEFT JOIN users p ON p.id = b.published_by WHERE b.id = ?', id);
  need(b, 'ไม่พบชุดสลิป', 404);
  const slips = await all(db, `SELECT s.id, s.user_id, s.gross, s.deduct, s.net, s.viewed_at, u.display_name AS name, p.staff_code, p.position
      FROM salary_slips s JOIN users u ON u.id = s.user_id LEFT JOIN staff_profiles p ON p.user_id = s.user_id
      WHERE s.batch_id = ? ORDER BY p.staff_code IS NULL, p.staff_code, u.display_name`, id);
  // บุคลากรที่ยังไม่มีสลิปในชุดนี้ (ช่วยตรวจว่าไฟล์ขาดใคร)
  const missing = await all(db, `SELECT u.id, u.display_name AS name, p.staff_code FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id
      WHERE u.kind = 'staff' AND u.status = 'active' AND NOT EXISTS (SELECT 1 FROM salary_slips s WHERE s.batch_id = ? AND s.user_id = u.id)
      ORDER BY p.staff_code, u.display_name LIMIT 300`, id);
  return json({ batch: { ...b, items: JSON.parse(b.items) }, slips, missing });
}

export async function publish(env, req, user, id) {
  financeOnly(user);
  const db = env.DB;
  const b = await one(db, 'SELECT * FROM salary_batches WHERE id = ?', id);
  need(b, 'ไม่พบชุดสลิป', 404);
  const body = await readJson(req);
  const on = body.publish !== false;
  if (on) {
    need(b.status === 'draft', 'ชุดนี้เผยแพร่แล้ว');
    const n = (await one(db, 'SELECT COUNT(*) AS n FROM salary_slips WHERE batch_id = ?', id)).n;
    need(n > 0, 'ชุดนี้ยังไม่มีสลิป');
    await run(db, "UPDATE salary_batches SET status = 'published', published_by = ?, published_at = datetime('now') WHERE id = ?", user.id, id);
    if (body.notify !== false) {
      const users = (await all(db, 'SELECT user_id FROM salary_slips WHERE batch_id = ?', id)).map((r) => r.user_id);
      await notify(db, users, { kind: 'salary', title: `สลิป${b.title} ${thaiMonth(b.period)} ออกแล้ว`, body: 'แตะเพื่อดูสลิปของท่าน', link: '#/salary' });
    }
  } else {
    need(b.status === 'published', 'ชุดนี้ยังไม่ได้เผยแพร่');
    await run(db, "UPDATE salary_batches SET status = 'draft', published_by = NULL, published_at = NULL WHERE id = ?", id);
  }
  await audit(db, user.id, on ? 'salary.publish' : 'salary.unpublish', 'salary_batches', id, null, { period: b.period, title: b.title });
  return json({ ok: true });
}

export async function removeBatch(env, user, id) {
  financeOnly(user);
  const db = env.DB;
  const b = await one(db, 'SELECT * FROM salary_batches WHERE id = ?', id);
  need(b, 'ไม่พบชุดสลิป', 404);
  need(b.status === 'draft', 'ลบได้เฉพาะชุดที่ยังไม่เผยแพร่ (ยกเลิกการเผยแพร่ก่อน)');
  const n = (await one(db, 'SELECT COUNT(*) AS n FROM salary_slips WHERE batch_id = ?', id)).n;
  await run(db, 'DELETE FROM salary_slips WHERE batch_id = ?', id);
  await run(db, 'DELETE FROM salary_batches WHERE id = ?', id);
  await audit(db, user.id, 'salary.delete', 'salary_batches', id, { period: b.period, title: b.title, count: n }, null);
  return json({ ok: true });
}

// ---------- สลิป 1 ใบ ----------
async function slipOut(db, s) {
  const b = await one(db, 'SELECT id, period, title, pay_date, items, note, status FROM salary_batches WHERE id = ?', s.batch_id);
  const u = await one(db, 'SELECT u.display_name AS name, p.staff_code, p.position, p.subject_group FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id WHERE u.id = ?', s.user_id);
  const items = JSON.parse(b.items);
  const amounts = JSON.parse(s.amounts);
  return {
    id: s.id, period: b.period, title: b.title, pay_date: b.pay_date, note: b.note, status: b.status,
    person: u, gross: s.gross, deduct: s.deduct, net: s.net,
    incomes: items.map((it, i) => ({ name: it.name, amount: amounts[i] || 0, kind: it.kind })).filter((x) => x.kind === 'in' && x.amount),
    deductions: items.map((it, i) => ({ name: it.name, amount: amounts[i] || 0, kind: it.kind })).filter((x) => x.kind === 'out' && x.amount),
  };
}

// งานการเงินเปิดดูสลิปของคนอื่น (บันทึกประวัติ)
export async function slipAdmin(env, user, id) {
  financeOnly(user);
  const db = env.DB;
  const s = await one(db, 'SELECT * FROM salary_slips WHERE id = ?', id);
  need(s, 'ไม่พบสลิป', 404);
  if (s.user_id !== user.id) await audit(db, user.id, 'salary.view', 'salary_slips', id, null, { owner: s.user_id });
  return json({ slip: await slipOut(db, s), school: await school(db) });
}

// ---------- ครู/บุคลากร ----------
export async function mine(env, user) {
  staffOnly(user);
  const rows = await all(env.DB, `SELECT s.id, b.period, b.title, b.pay_date, s.viewed_at FROM salary_slips s JOIN salary_batches b ON b.id = s.batch_id
      WHERE s.user_id = ? AND b.status = 'published' ORDER BY b.period DESC, b.id DESC LIMIT 240`, user.id);
  return json({ rows, is_finance: hasRole(user, 'finance') });
}

export async function mySlip(env, user, id) {
  staffOnly(user);
  const db = env.DB;
  const s = await one(db, `SELECT s.* FROM salary_slips s JOIN salary_batches b ON b.id = s.batch_id WHERE s.id = ? AND s.user_id = ? AND b.status = 'published'`, id, user.id);
  need(s, 'ไม่พบสลิป', 404);
  if (!s.viewed_at) await run(db, "UPDATE salary_slips SET viewed_at = datetime('now') WHERE id = ?", id);
  return json({ slip: await slipOut(db, s), school: await school(db) });
}

// สรุปรายปี (ปี ค.ศ.) แยกตามรายการ — ใช้ประกอบการยื่นภาษี
export async function myYear(env, url, user) {
  staffOnly(user);
  const db = env.DB;
  const year = Number(url.searchParams.get('y')) || new Date().getUTCFullYear();
  need(year >= 2000 && year <= 2100, 'ปีไม่ถูกต้อง');
  const rows = await all(db, `SELECT b.period, b.title, b.items, s.amounts, s.gross, s.deduct, s.net FROM salary_slips s JOIN salary_batches b ON b.id = s.batch_id
      WHERE s.user_id = ? AND b.status = 'published' AND b.period LIKE ? ORDER BY b.period, b.id`, user.id, `${year}-%`);
  const items = new Map();
  for (const r of rows) {
    const its = JSON.parse(r.items), am = JSON.parse(r.amounts);
    its.forEach((it, i) => {
      if (!am[i]) return;
      const k = `${it.kind}|${it.name}`;
      items.set(k, { name: it.name, kind: it.kind, amount: (items.get(k)?.amount || 0) + am[i] });
    });
  }
  const years = (await all(db, `SELECT DISTINCT substr(b.period, 1, 4) AS y FROM salary_slips s JOIN salary_batches b ON b.id = s.batch_id
      WHERE s.user_id = ? AND b.status = 'published' ORDER BY y DESC`, user.id)).map((r) => Number(r.y));
  const u = await one(db, 'SELECT u.display_name AS name, p.staff_code, p.position FROM users u LEFT JOIN staff_profiles p ON p.user_id = u.id WHERE u.id = ?', user.id);
  return json({
    year, years, person: u, school: await school(db),
    months: rows.map((r) => ({ period: r.period, title: r.title, gross: r.gross, deduct: r.deduct, net: r.net })),
    items: [...items.values()],
    total: rows.reduce((a, r) => ({ gross: a.gross + r.gross, deduct: a.deduct + r.deduct, net: a.net + r.net }), { gross: 0, deduct: 0, net: 0 }),
  });
}

async function school(db) {
  const s = (await getSetting(db, 'school', {})) || {};
  return { name: s.name || '', province: s.province || '', logo_url: s.logo_url || '' };
}
const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const thaiMonth = (p) => `${TH_MONTHS[Number(p.slice(5, 7)) - 1]} ${Number(p.slice(0, 4)) + 543}`;
