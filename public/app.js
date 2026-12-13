// ActionsTrue26 หน้าเว็บ (PWA) — ไม่ต้อง build ใช้ JavaScript ล้วน
import { install } from './school.js?v=0.4.7';
import { install as installCheck } from './check.js?v=0.4.7';
import { installExport, installTemplates, templateBox, xbar } from './export.js?v=0.4.7';
import { install as installGood } from './good.js?v=0.4.7';
import { install as installGate } from './gate.js?v=0.4.7';
import { install as installStats } from './stats.js?v=0.4.7';
import { install as installMyclass } from './myclass.js?v=0.4.7';
import { install as installStudent } from './student.js?v=0.4.7';
import { install as installStaff } from './staff.js?v=0.4.7';
import { install as installScore } from './score.js?v=0.4.7';
import { install as installReq } from './req.js?v=0.4.7';
import { install as installClub } from './club.js?v=0.4.7';
import { parseCSV, readTable, TABLE_ACCEPT } from './xlsx.js?v=0.4.7';
import { install as installReg, downloadCSV, sgsRows } from './reg.js?v=0.4.7';
import { install as installHeart } from './heart.js?v=0.4.7';
import { install as installWaste } from './waste.js?v=0.4.7';
import { install as installWeb } from './web.js?v=0.4.7';
import { install as installChat } from './chat.js?v=0.4.7';
import { install as installSalary } from './salary.js?v=0.4.7';
const $ = (s, el = document) => el.querySelector(s);
const app = $('#app');
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const state = { me: null, settings: null, status: null };

// ---------- เรียก API ----------
// ทุกปุ่มที่กดแล้วส่งข้อมูล: แสดงสถานะกำลังทำงาน + กันกดซ้ำ จนกว่าเซิร์ฟเวอร์ตอบ
let lastBtn = null;
document.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('button, .btn'); if (b) lastBtn = { b, t: Date.now() }; }, true);
document.addEventListener('submit', (e) => { const b = e.target.querySelector && e.target.querySelector('button[type=submit]'); if (b) lastBtn = { b, t: Date.now() }; }, true);
async function api(method, path, body) {
  const lb = method !== 'GET' && lastBtn && Date.now() - lastBtn.t < 4000 && lastBtn.b.isConnected ? lastBtn.b : null;
  if (lb) { lb.classList.add('busy'); lb.setAttribute('aria-busy', 'true'); }
  try { return await apiRaw(method, path, body); } finally { if (lb) { lb.classList.remove('busy'); lb.removeAttribute('aria-busy'); } }
}
async function apiRaw(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: { 'content-type': 'application/json', 'x-at26': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
    credentials: 'same-origin',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(data.error || `เกิดข้อผิดพลาด (${res.status})`);
    e.status = res.status;
    e.data = data;
    throw e;
  }
  return data;
}
const GET = (p) => api('GET', p);

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.remove('show'), 2600);
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

// ผูกฟอร์มกับฟังก์ชันส่ง แสดงข้อผิดพลาดใต้ฟอร์ม
function onSubmit(form, fn) {
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const btn = form.querySelector('button[type=submit]');
    const out = form.querySelector('.out') || form.appendChild(Object.assign(document.createElement('p'), { className: 'out' }));
    out.className = 'out';
    out.textContent = '';
    btn && (btn.disabled = true);
    try {
      await fn(formData(form), out);
    } catch (e) {
      out.className = 'out err';
      out.textContent = e.message;
    } finally {
      btn && (btn.disabled = false);
    }
  });
}

const todayTH = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
// เวลาในฐานข้อมูลเป็น UTC แสดงเป็นเวลาไทย
const thaiTime = (s) => (s ? new Date(s.replace(' ', 'T') + 'Z').toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const thaiDate = (d) => new Date(d + 'T00:00:00+07:00').toLocaleDateString('th-TH', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// ---------- อ่านไฟล์ CSV (Excel → Save As → CSV UTF-8) ----------

// แปลงหัวตารางภาษาไทย/อังกฤษ และรูปแบบชั้นจาก DMC ให้เป็นรูปแบบเดียว
const STUDENT_COLS = {
  student_code: ['เลขประจำตัว', 'เลขประจำตัวนักเรียน', 'รหัสนักเรียน', 'รหัสประจำตัว', 'student_code', 'id'],
  prefix: ['คำนำหน้า', 'คำนำหน้าชื่อ', 'prefix'],
  first_name: ['ชื่อ', 'ชื่อนักเรียน', 'first_name', 'name'],
  last_name: ['นามสกุล', 'นามสกุลนักเรียน', 'last_name', 'surname'],
  gender: ['เพศ', 'gender', 'sex'],
  class: ['ชั้น/ห้อง', 'ห้องเรียน', 'class'],
  grade: ['ชั้น', 'ระดับชั้น', 'ชั้นเรียน', 'grade'],
  room: ['ห้อง', 'room'],
  number: ['เลขที่', 'number', 'no'],
};
const STAFF_COLS = {
  display_name: ['ชื่อ-สกุล', 'ชื่อ', 'display_name', 'name'],
  email: ['อีเมล', 'email'],
  homeroom: ['ครูประจำชั้น', 'ห้องประจำชั้น', 'homeroom'],
  staff_code: ['รหัสครู', 'รหัส', 'staff_code'],
  position: ['ตำแหน่ง', 'position'],
  subject_group: ['กลุ่มสาระ', 'ฝ่าย', 'subject_group'],
  phone: ['โทร', 'เบอร์โทร', 'phone'],
  roles: ['บทบาท', 'roles'],
};
// ชื่อบทบาทภาษาไทยในไฟล์ → รหัสบทบาท
const ROLE_WORDS = [[/ผู้บริหาร|ผอ|รอง/, 'director'], [/ทะเบียน/, 'registrar'], [/ตารางสอน/, 'timetable'], [/กิจการ|ปกครอง|วินัย/, 'discipline'], [/ประตู|สาย|กักแถว/, 'gate'], [/อนุมัติ/, 'goodness_approver'], [/วัดผล|วิชาการ/, 'academic'], [/กิจกรรม|ชุมนุม/, 'activity'], [/เวร/, 'duty'], [/ขยะ/, 'waste'], [/เว็บ|ประชาสัมพันธ์/, 'web'], [/การเงิน|เงินเดือน|สลิป/, 'finance']];
const parseRoles = (t) => ['teacher', ...ROLE_WORDS.filter(([re]) => re.test(String(t || ''))).map(([, k]) => k)];

// หาแถวหัวตารางเอง (ไฟล์จาก DMC/SGS มักมีชื่อรายงานอยู่บรรทัดบน) แล้วจับคู่คอลัมน์ตามชื่อ
const normH = (h) => String(h || '').replace(/[\s\u200b]+/g, '').toLowerCase();
function mapRows(rows, cols) {
  if (!rows.length) return [];
  let hi = 0, best = -1;
  rows.slice(0, 15).forEach((r, i) => {
    const hs = r.map(normH);
    const n = Object.values(cols).filter((names) => names.some((x) => hs.includes(normH(x)))).length;
    if (n > best) { best = n; hi = i; }
  });
  const head = rows[hi].map(normH);
  const idx = {};
  for (const [key, names] of Object.entries(cols)) {
    const i = names.map((n) => head.indexOf(normH(n))).find((i) => i >= 0);
    if (i !== undefined) idx[key] = i;
  }
  return rows.slice(hi + 1).map((r) => Object.fromEntries(Object.entries(idx).map(([k, i]) => [k, String(r[i] ?? '').trim()])));
}

function normGrade(g) {
  g = String(g || '').replace(/\s/g, '');
  let m;
  if ((m = g.match(/^มัธยมศึกษาปีที่(\d)$/))) return `ม.${m[1]}`;
  if ((m = g.match(/^ประถมศึกษาปีที่(\d)$/))) return `ป.${m[1]}`;
  if ((m = g.match(/^อนุบาล(?:ปีที่)?(\d)$/))) return `อ.${m[1]}`;
  if ((m = g.match(/^([มปอ])\.?(\d)$/))) return `${m[1]}.${m[2]}`;
  return g;
}

function studentRows(table) {
  return mapRows(table, STUDENT_COLS).filter((r) => r.student_code || r.first_name).map((r) => ({
    ...r,
    class: r.class ? normGrade(r.class.split('/')[0]) + (r.class.includes('/') ? '/' + r.class.split('/')[1].trim() : '') : `${normGrade(r.grade)}/${r.room}`,
  }));
}

// ---------- คิวเช็กชื่อออฟไลน์ ----------
const QKEY = 'at26_queue';
const loadQ = () => { try { return JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch { return []; } };
const saveQ = (q) => { try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {} updateNet(); };
const opId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function updateNet() {
  const n = loadQ().length;
  const el = $('#net');
  el.hidden = navigator.onLine && !n;
  el.textContent = !navigator.onLine ? `ออฟไลน์ · รอส่ง ${n}` : `รอส่ง ${n}`;
  const sy = $('#sync');
  if (sy) {
    sy.className = !navigator.onLine ? 'off' : n ? 'wait' : '';
    sy.textContent = !navigator.onLine ? '● ออฟไลน์ (บันทึกในเครื่องได้)' : n ? `⏳ รอส่ง ${n} รายการ` : '✓ พร้อมใช้งาน';
  }
}

let flushing = false;
async function flushQueue() {
  if (flushing || !navigator.onLine) return;
  const q = loadQ();
  if (!q.length) return updateNet();
  flushing = true;
  try {
    const batch = q.slice(0, 300);
    const { results } = await api('POST', '/api/attendance/ops', { ops: batch });
    const done = new Set(results.filter((r) => r.status !== 'error').map((r) => r.op_id));
    const failed = results.filter((r) => r.status === 'error');
    // รายการที่ผิด (เช่น ไม่มีสิทธิ์) เอาออกจากคิวและแจ้ง ไม่ส่งวนซ้ำ
    for (const f of failed) done.add(f.op_id);
    saveQ(loadQ().filter((o) => !done.has(o.op_id)));
    if (failed.length) toast(`บันทึกไม่ได้ ${failed.length} รายการ: ${failed[0].error}`);
    if (loadQ().length) setTimeout(flushQueue, 500);
  } catch (e) {
    if (e.status === 401) toast('หมดเวลาเข้าระบบ กรุณาเข้าระบบใหม่ ข้อมูลที่รอส่งยังอยู่');
  } finally {
    flushing = false;
    updateNet();
  }
}
addEventListener('online', flushQueue);
addEventListener('offline', updateNet);
setInterval(flushQueue, 30000);

// ---------- หน้า ----------
const pages = {};

pages.claim = async () => {
  app.innerHTML = `
    <h1>ตั้งค่าระบบครั้งแรก</h1>
    <div class="card">
      <p class="muted">กรอกรหัสติดตั้งที่ได้จาก actions.info แล้วสร้างบัญชีผู้ดูแลหลักของโรงเรียน</p>
      ${state.status.secrets_ok ? '' : `<div class="err"><p>รหัสลับใน Cloudflare (Worker → Settings → Variables and secrets) ยังไม่พร้อม:</p><ul>${Object.entries(state.status.secrets || { SETUP_CODE: 'missing', APP_SECRET: 'missing' }).filter(([, v]) => v !== 'ok').map(([k, v]) => `<li><code>${k}</code> ${v === 'missing' ? 'ยังไม่ได้ตั้ง' : `สั้นเกินไป (ต้องยาวอย่างน้อย ${k === 'APP_SECRET' ? 32 : 8} ตัว)`}</li>`).join('')}</ul><p class="small">แก้แล้วกด Deploy ใน Cloudflare แล้วรีเฟรชหน้านี้</p></div>`}
      <form id="f">
        <label>รหัสติดตั้ง</label><input name="setup_code" required autocomplete="off">
        <label>ชื่อ-สกุลผู้ดูแล</label><input name="display_name" required>
        <label>อีเมล</label><input name="email" type="email" required autocomplete="username">
        <label>รหัสผ่าน (อย่างน้อย 10 ตัว)</label><input name="password" type="password" minlength="10" required autocomplete="new-password">
        <div class="actions"><button type="submit">สร้างบัญชีผู้ดูแล</button></div>
      </form>
    </div>`;
  onSubmit($('#f'), async (d) => {
    await api('POST', '/api/setup/claim', d);
    location.hash = '#/setup';
    await boot();
  });
};

const LOGIN_ERR = {
  google_off: 'โรงเรียนยังไม่ได้เปิดการเข้าระบบด้วย Google',
  google_domain: 'ต้องใช้บัญชี Google ของโรงเรียน',
  no_account: 'ไม่พบบัญชีนี้ในระบบ ติดต่อผู้ดูแลให้เพิ่มอีเมลของท่าน',
  disabled: 'บัญชีนี้ถูกปิดการใช้งาน',
  state: 'การเข้าระบบหมดเวลา ลองใหม่อีกครั้ง',
};

pages.login = async (params) => {
  const err = params.get('err');
  const g = state.settings?.login?.google;
  app.innerHTML = `
    <div class="clock" style="margin-top:24px"><img src="/icon.svg" width="72" height="72" alt=""><h1 style="margin:10px 0 0">${esc(state.settings?.school?.name || 'Actions')}</h1><p class="muted">เข้าระบบ ครู · นักเรียน · ผู้ปกครอง</p></div>
    <div class="card" style="max-width:440px;margin:0 auto">
      ${err ? `<p class="err">${esc(LOGIN_ERR[err] || 'เข้าระบบไม่สำเร็จ')}</p>` : ''}
      ${g ? `<p><a class="btn" style="width:100%" href="/api/auth/google/start">เข้าระบบด้วย Google${state.settings.login.google_hd ? ` (@${esc(state.settings.login.google_hd)})` : ''}</a></p><p class="muted small" style="text-align:center">หรือ</p>` : ''}
      <form id="f">
        <label>รหัสประจำตัว / อีเมล / เบอร์โทรผู้ปกครอง</label><input name="login" required autocomplete="username" autocapitalize="off">
        <p class="tiny muted" style="margin:4px 0 0">ครู: รหัสครูหรืออีเมล · นักเรียน: เลขประจำตัว · ผู้ปกครอง: เบอร์มือถือที่ลงทะเบียนไว้</p>
        <label>รหัสผ่าน</label><input name="password" type="password" required autocomplete="current-password">
        <div class="actions"><button type="submit" style="width:100%" class="${g ? 'ghost' : ''}">เข้าระบบ</button></div>
      </form>
    </div>
    <p style="text-align:center;margin-top:14px"><a href="/site/">🌐 เว็บไซต์โรงเรียน · ข่าวและประกาศ</a></p>`;
  onSubmit($('#f'), async (d) => {
    await api('POST', '/api/auth/login', d);
    location.hash = '#/home';
    await boot();
  });
};

pages.invite = async (params, token) => {
  const info = await GET(`/api/auth/invite-info?token=${encodeURIComponent(token)}`);
  const guardian = info.kind === 'guardian';
  app.innerHTML = `
    <h1>${guardian ? 'ลงทะเบียนผู้ปกครอง' : 'ตั้งรหัสผ่าน'}</h1>
    <div class="card" style="max-width:480px"><form id="f">
      <p class="muted">${guardian ? `${esc(info.display_name)} · ตั้งเบอร์มือถือและรหัสผ่านไว้ใช้เข้าระบบดูข้อมูลบุตรหลาน (มีบุตรหลานหลายคน ใช้เบอร์และรหัสผ่านเดิมได้)` : 'ยินดีต้อนรับ ตั้งรหัสผ่านเพื่อเข้าระบบครั้งต่อไป (หรือใช้ Google ถ้าโรงเรียนเปิดไว้)'}</p>
      ${guardian ? '<label>เบอร์มือถือ</label><input name="phone" inputmode="tel" required autocomplete="tel" placeholder="08xxxxxxxx">' : ''}
      <label>รหัสผ่าน (อย่างน้อย 10 ตัว)</label><input name="password" type="password" minlength="10" required autocomplete="new-password">
      <div class="actions"><button type="submit">บันทึกและเข้าระบบ</button></div>
    </form></div>`;
  onSubmit($('#f'), async (d) => {
    await api('POST', '/api/auth/accept-invite', { token, password: d.password, phone: d.phone });
    location.hash = '#/home';
    await boot();
  });
};

// ---------- ตั้งค่าครั้งแรก (ตัวช่วยทีละขั้น) ----------
const STEPS = [['school', 'โรงเรียน'], ['calendar', 'ภาคเรียนและเวลา'], ['classes', 'ห้องเรียน'], ['import', 'นำเข้ารายชื่อ'], ['done', 'เสร็จ']];

pages.setup = async () => {
  const st = await GET('/api/setup/status');
  const cur = st.step === 'claim' ? 'school' : st.step;
  const i = STEPS.findIndex((x) => x[0] === cur);
  app.innerHTML = `<h1>ตั้งค่าโรงเรียน</h1>
    <div class="steps">${STEPS.map((x, j) => `<span class="${j === i ? 'on' : j < i ? 'done' : ''}">${j + 1}. ${x[1]}</span>`).join('')}</div>
    <div id="step"></div>`;
  const next = async (step) => {
    await api('POST', '/api/setup/step', { step });
    pages.setup();
  };
  const el = $('#step');
  if (cur === 'school') return stepSchool(el, () => next('calendar'));
  if (cur === 'calendar') return stepCalendar(el, () => next('classes'));
  if (cur === 'classes') return stepClasses(el, () => next('import'));
  if (cur === 'import') return stepImport(el, () => next('done'));
  el.innerHTML = `<div class="card"><p class="ok">ตั้งค่าเสร็จแล้ว</p><p>ครูเข้าระบบได้ด้วยลิงก์เชิญ หรือ Google ถ้าเปิดไว้ แก้ค่าทั้งหมดภายหลังได้ที่เมนูผู้ดูแล</p>
    <div class="actions"><a class="btn" href="#/home">ไปหน้าหลัก</a><button class="ghost" id="back">ย้อนไปขั้นนำเข้า</button></div></div>`;
  $('#back').onclick = () => next('import');
};

async function stepSchool(el, done) {
  const s = await GET('/api/settings');
  const sc = s.school || {};
  el.innerHTML = `<div class="card"><form id="f">
    <label>ชื่อโรงเรียน</label><input name="name" required value="${esc(sc.name)}">
    <div class="row"><div><label>รหัสโรงเรียน 10 หลัก</label><input name="code" inputmode="numeric" value="${esc(sc.code)}"></div>
    <div><label>จังหวัด</label><input name="province" value="${esc(sc.province)}"></div></div>
    <label>ระดับที่เปิดสอน</label>
    ${[['kindergarten', 'อนุบาล'], ['primary', 'ประถมศึกษา'], ['lower_secondary', 'มัธยมศึกษาตอนต้น'], ['upper_secondary', 'มัธยมศึกษาตอนปลาย']]
      .map(([k, t]) => `<label style="font-weight:400"><input type="checkbox" name="stage_${k}" style="width:auto"> ${t}</label>`).join('')}
    <div class="actions"><button type="submit">บันทึกและไปต่อ</button></div></form></div>`;
  const grades = await GET('/api/admin/grades');
  for (const g of grades) { const cb = el.querySelector(`[name=stage_${g.stage}]`); if (cb) cb.checked = true; }
  onSubmit($('#f'), async (d) => {
    const stages = Object.keys(d).filter((k) => k.startsWith('stage_')).map((k) => k.slice(6));
    if (!stages.length) throw new Error('เลือกระดับที่เปิดสอนอย่างน้อย 1 ระดับ');
    await api('PUT', '/api/admin/settings', { school: { name: d.name, code: d.code, province: d.province } });
    await api('PUT', '/api/admin/grades', { stages });
    await done();
  });
}

async function stepCalendar(el, done) {
  const terms = await GET('/api/admin/terms');
  const t = terms.find((x) => x.is_current) || {};
  const grades = await GET('/api/admin/grades');
  const primaryOnly = grades.every((g) => ['kindergarten', 'primary'].includes(g.stage));
  el.innerHTML = `<div class="card"><form id="f">
    <div class="row"><div><label>ปีการศึกษา (พ.ศ.)</label><input name="year_be" type="number" required value="${esc(t.year_be || 2570)}"></div>
    <div><label>ภาคเรียน</label><select name="term_no">${[1, 2].map((n) => `<option ${t.term_no === n ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
    <div class="row"><div><label>วันเปิดภาค</label><input name="starts_on" type="date" required value="${esc(t.starts_on)}"></div>
    <div><label>วันปิดภาค</label><input name="ends_on" type="date" required value="${esc(t.ends_on)}"></div></div>
    <div class="row"><div><label>เวลาเข้าแถว</label><input name="lineup_time" type="time" value="${esc(t.slots?.[0]?.starts || '07:50')}"></div>
    <div><label>จำนวนคาบต่อวัน</label><input name="periods" type="number" min="1" max="12" value="${t.slots ? t.slots.length - 1 : 8}"></div></div>
    <label>เกณฑ์ความดี/สาย/กักแถว (แม่แบบ)</label>
    <select name="rules_template"><option value="secondary" ${primaryOnly ? '' : 'selected'}>มัธยม</option><option value="primary" ${primaryOnly ? 'selected' : ''}>ประถม</option></select>
    <label>วันหยุดในภาคนี้ (บรรทัดละวัน: 2027-07-28 วันเฉลิมฯ)</label>
    <textarea name="holidays" rows="4">${esc((t.holidays || []).map((h) => `${h.on_date} ${h.label}`).join('\n'))}</textarea>
    <p class="muted small">เวลาคาบจะสร้างให้อัตโนมัติ (คาบละ 50 นาที พักเที่ยงหลังคาบ 4) ปรับละเอียดได้ในรุ่นถัดไป</p>
    <div class="actions"><button type="submit">บันทึกและไปต่อ</button></div></form></div>`;
  onSubmit($('#f'), async (d) => {
    const holidays = d.holidays.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      const m = l.match(/^(\d{4}-\d{2}-\d{2})\s+(.+)$/);
      if (!m) throw new Error(`วันหยุดอ่านไม่ได้: ${l}`);
      return { on_date: m[1], label: m[2] };
    });
    await api('PUT', '/api/admin/settings', { schedule: { lineup_time: d.lineup_time } });
    await api('PUT', '/api/admin/terms', { year_be: Number(d.year_be), term_no: Number(d.term_no), starts_on: d.starts_on, ends_on: d.ends_on, is_current: true, periods: Number(d.periods), lineup_time: d.lineup_time, rules_template: d.rules_template, holidays });
    await done();
  });
}

async function stepClasses(el, done) {
  const [grades, { term, classrooms }] = await Promise.all([GET('/api/admin/grades'), GET('/api/classrooms')]);
  if (!term) return (el.innerHTML = '<p class="err">ยังไม่มีภาคเรียนปัจจุบัน ย้อนไปขั้นก่อน</p>');
  const count = (code) => classrooms.filter((c) => c.grade_code === code).length;
  el.innerHTML = `<div class="card"><form id="f">
    <p class="muted">จำนวนห้องของแต่ละระดับชั้น ภาคเรียน ${term.term_no}/${term.year_be}</p>
    <div class="grid">${grades.map((g) => `<div><label>${esc(g.label)}</label><input name="${esc(g.code)}" type="number" min="0" max="30" value="${count(g.code) || 1}"></div>`).join('')}</div>
    <p class="muted small">ลดจำนวนห้องที่สร้างแล้วไม่ได้ในรุ่นนี้ (เพิ่มได้)</p>
    <div class="actions"><button type="submit">สร้างห้องและไปต่อ</button></div></form></div>`;
  onSubmit($('#f'), async (d) => {
    await api('PUT', '/api/admin/classrooms', { term_id: term.id, rooms: Object.entries(d).map(([grade_code, n]) => ({ grade_code, count: Number(n) })) });
    await done();
  });
}

async function stepImport(el, done) {
  el.innerHTML = `<div id="imp"></div><div class="actions"><button id="next">ไปต่อ</button></div>`;
  await importPanels($('#imp'));
  $('#next').onclick = done;
}

// แผงนำเข้านักเรียนและครู (ใช้ทั้งในตัวช่วยตั้งค่าและหน้าผู้ดูแล)
async function importPanels(el) {
  const { term } = await GET('/api/classrooms');
  el.innerHTML = `
    <div class="card"><h2 style="margin-top:0">นักเรียน</h2>
      <p class="muted small">ไฟล์ Excel (.xlsx) หรือ CSV หัวตาราง: <b>เลขประจำตัว, คำนำหน้า, ชื่อ, นามสกุล, เพศ, ชั้น, ห้อง, เลขที่</b> หรือใช้คอลัมน์ <b>ชั้น/ห้อง</b> แบบ ม.4/2 ไฟล์ที่ส่งออกจาก DMC ใช้ได้ทันที (ระบบไม่เก็บเลขประจำตัวประชาชน)</p>
      ${templateBox('students')}
      <input type="file" id="sf" accept="${TABLE_ACCEPT}">
      <div id="so"></div></div>
    <div class="card"><h2 style="margin-top:0">ครูและบุคลากร</h2>
      <p class="muted small">หัวตาราง: <b>ชื่อ-สกุล, อีเมล, รหัสครู, ครูประจำชั้น, ตำแหน่ง, กลุ่มสาระ, โทร, บทบาท</b> (เฉพาะ 2 คอลัมน์แรกที่จำเป็น · ครูประจำชั้นเช่น ม.4/2 · บทบาทเช่น "ผู้บริหาร", "ตารางสอน", "ทะเบียน", "กิจการนักเรียน", "เช็คสาย") ระบบจะสร้างลิงก์เชิญให้ส่งต่อครูแต่ละคน ครูเข้าระบบด้วยอีเมลหรือรหัสครูก็ได้</p>
      ${templateBox('staff')}
      <input type="file" id="tf" accept="${TABLE_ACCEPT}">
      <div id="to"></div></div>`;
  $('#sf').onchange = async (ev) => {
    const out = $('#so');
    const file = ev.target.files[0];
    if (!file || !term) return;
    let rows;
    try { rows = studentRows(await readTable(file)); } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    out.innerHTML = '<p class="muted">กำลังตรวจ…</p>';
    try {
      const check = await api('POST', '/api/admin/import/students', { term_id: term.id, rows, dry_run: true });
      if (!check.ok) {
        out.innerHTML = `<p class="err">พบปัญหา ${check.errors.length} แถว แก้ในไฟล์แล้วเลือกใหม่</p><pre class="box">${check.errors.map((e) => `แถว ${e.line}: ${esc(e.error)}`).join('\n')}</pre>`;
        return;
      }
      out.innerHTML = `<p>ข้อมูลถูกต้อง ${check.valid} คน</p><button id="sgo">นำเข้า ${check.valid} คน</button>`;
      $('#sgo').onclick = async () => {
        const r = await api('POST', '/api/admin/import/students', { term_id: term.id, rows });
        out.innerHTML = `<p class="ok">นำเข้าแล้ว ${r.imported} คน</p>`;
      };
    } catch (e) {
      out.innerHTML = `<p class="err">${esc(e.message)}</p>`;
    }
  };
  $('#tf').onchange = async (ev) => {
    const out = $('#to');
    const file = ev.target.files[0];
    if (!file) return;
    const rows = mapRows(await readTable(file), STAFF_COLS).map((r) => ({ ...r, roles: parseRoles(r.roles), homeroom: r.homeroom ? normGrade(r.homeroom.split('/')[0]) + '/' + (r.homeroom.split('/')[1] || '').trim() : '' }));
    try {
      const r = await api('POST', '/api/admin/import/staff', { rows });
      const links = r.results.filter((x) => x.invite_url);
      out.innerHTML = `<p class="ok">เพิ่มแล้ว ${r.results.filter((x) => x.id).length} คน</p>
        ${r.results.filter((x) => x.error || x.warning).map((x) => `<p class="err small">${esc(x.email)}: ${esc(x.error || x.warning)}</p>`).join('')}
        ${links.length ? `<p class="small">ลิงก์เชิญ (หมดอายุใน 14 วัน) คัดลอกส่งให้ครูทาง LINE/อีเมล:</p><pre class="box">${links.map((x) => `${esc(x.email)}\t${esc(x.invite_url)}`).join('\n')}</pre>` : ''}`;
    } catch (e) {
      out.innerHTML = `<p class="err">${esc(e.message)}</p>`;
    }
  };
}

// ---------- ผู้ดูแล ----------
const ADMIN_TABS = [['school', 'โรงเรียน', (el) => adminSchool(el)], ['users', 'ผู้ใช้', (el) => adminUsers(el)], ['import', 'นำเข้า', (el) => importPanels(el)], ['codes', 'สถานะเช็กชื่อ', (el) => adminCodes(el)], ['health', 'สุขภาพระบบ', (el) => adminHealth(el)]];

// เมนูจัดการ — ยึดหน้าตาเมนู "จัดการ" ของระบบเดิม (ปุ่มใหญ่ไอคอนสี + คำอธิบาย) แล้วแตะเข้าไปทีละเรื่อง
const ADMIN_MENU = [
  ['periods', '⏰', 'amber', 'ตั้งค่าเวลาคาบ', 'เวลาเข้าแถวและเวลาแต่ละคาบ ใช้กับเช็คชื่อ ตารางสอน และเช็คสาย'],
  ['holidays', '🏖️', 'amber', 'ตั้งค่าวันหยุด', 'วันหยุดราชการ + วันหยุดของโรงเรียน (ไม่นับเป็นวันเรียน)'],
  ['users', '🛡️', 'slate', 'ตั้งค่าบทบาท / ผู้ใช้', 'กำหนดหัวหน้ากลุ่มสาระ / รอง ผอ. / ผอ. / ผู้ช่วยจัดสอนแทน / ปิดบัญชี'],
  ['timetable', '📅', 'teal', 'ตารางสอน', 'นำเข้าตารางสอนทั้งโรงเรียนจากไฟล์ Excel/CSV'],
  ['import', '📥', 'sky', 'นำเข้านักเรียน / บุคลากร', 'ไฟล์ตัวอย่างพร้อมกรอก · ห้องเรียน · ครูที่ปรึกษา'],
  ['good', '💗', 'pink', 'รายการความดี', 'ตั้งค่ารายการให้คะแนน / หักคะแนน และรายการที่ต้องอนุมัติ'],
  ['codes', '🔤', 'violet', 'สถานะเช็คชื่อ', 'ตัวอักษร สี และสถานะที่เปิดใช้'],
  ['school', '🏫', 'indigo', 'ข้อมูลโรงเรียน', 'ชื่อโรงเรียน · เข้าระบบด้วย Google · อัปเดตระบบ'],
  ['health', '🩺', 'emerald', 'สุขภาพระบบ', 'เวอร์ชัน ฐานข้อมูล และสิ่งที่ควรตรวจ'],
];
pages.admin = async (params) => {
  const tab = params.get('t');
  const all = [...ADMIN_TABS, ['periods', 'เวลาคาบ', (el) => adminPeriods(el)], ['holidays', 'วันหยุด', (el) => adminHolidays(el)]];
  const found = tab && all.find((t) => t[0] === tab);
  if (!found) {
    app.innerHTML = `<div class="adm">
      <div class="adm-hd"><span>🛠️</span><div><b>จัดการ (ผู้ดูแลระบบ)</b><small>${esc(state.settings?.school?.name || '')}</small></div></div>
      <div class="adm-menu">${ADMIN_MENU.map(([k, i, c, t, d]) => `<a href="#/admin?t=${k}" class="adm-it ${c}"><span class="ic">${i}</span><span><b>${t}</b><small>${d}</small></span></a>`).join('')}
        ${ADMIN_TABS.filter((t) => !ADMIN_MENU.some((m) => m[0] === t[0])).map(([k, t]) => `<a href="#/admin?t=${k}" class="adm-it slate"><span class="ic">⚙️</span><span><b>${esc(t)}</b><small>ตั้งค่าเพิ่มเติม</small></span></a>`).join('')}</div>
      <div class="adm-more">
        <a href="#/subs?t=assign" class="adm-it violet"><span class="ic">🗓️</span><span><b>จัดครูสอนแทน</b><small>เลือกครูที่ไม่อยู่ → ผังครูว่าง → มอบหมายรายคาบ</small></span></a>
        <a href="#/leave?t=review" class="adm-it sky"><span class="ic">✈️</span><span><b>รายการแจ้งไปราชการ/ลา</b><small>รับทราบ · เห็นชอบ · อนุมัติ ตามลำดับขั้น</small></span></a>
        <a href="#/subs?t=stats" class="adm-it indigo"><span class="ic">📈</span><span><b>สถิติ/ประวัติสอนแทน</b><small>จำนวนคาบที่ครูแต่ละคนสอนแทน และประวัติย้อนหลัง</small></span></a>
        <a href="#/setup" class="adm-it slate"><span class="ic">🧭</span><span><b>ตัวช่วยตั้งค่าครั้งแรก</b><small>ทำตามขั้นตอนเมื่อเริ่มใช้ระบบ</small></span></a>
        <a href="#/report?t=teach" class="adm-it indigo"><span class="ic">📊</span><span><b>สถิติครู</b><small>การเช็คชื่อคาบสอน และการเช็คเข้าแถว</small></span></a></div></div>`;
    return;
  }
  const m = ADMIN_MENU.find((x) => x[0] === tab);
  app.innerHTML = `<div class="adm-sec"><a href="#/admin" class="adm-back">‹ เมนูจัดการ</a><h1>${m ? m[1] + ' ' + m[3] : esc(found[1])}</h1></div><div id="tab"></div>`;
  return found[2]($('#tab'));
};

async function curTerm() {
  const terms = await GET('/api/admin/terms');
  return terms.find((t) => t.is_current) || terms[0] || null;
}
const saveTerm = (t, patch) => api('PUT', '/api/admin/terms', { year_be: t.year_be, term_no: t.term_no, starts_on: t.starts_on, ends_on: t.ends_on, slots: t.slots, holidays: t.holidays, ...patch });

async function adminPeriods(el) {
  const t = await curTerm();
  if (!t) { el.innerHTML = '<div class="card">ยังไม่มีภาคเรียน — ตั้งค่าที่ <a href="#/setup">ตัวช่วยตั้งค่า</a></div>'; return; }
  let rows = t.slots.map((s) => ({ ...s }));
  const draw = () => {
    el.innerHTML = `<div class="card"><p class="muted small" style="margin-top:0">ภาคเรียนที่ ${t.term_no}/${t.year_be} · คาบ 0 = เข้าแถว/กิจกรรมหน้าเสาธง (ใช้ช่วงเวลานี้ตัดสิน "กักแถว" ที่ประตู) · คาบ 1 เริ่มเมื่อไร = เริ่มนับ "มาสาย"</p>
      <div class="scroll"><table class="adm-pt"><thead><tr><th>คาบ</th><th>ชื่อ</th><th>เริ่ม</th><th>สิ้นสุด</th><th></th></tr></thead><tbody>
      ${rows.map((r, i) => `<tr data-i="${i}"><td><b>${r.slot}</b></td><td><input data-k="label" value="${esc(r.label)}"></td><td><input type="time" data-k="starts" value="${esc(r.starts)}"></td><td><input type="time" data-k="ends" value="${esc(r.ends)}"></td><td>${i === rows.length - 1 && r.slot > 0 ? '<button type="button" class="ghost" data-del>ลบ</button>' : ''}</td></tr>`).join('')}
      </tbody></table></div>
      <div class="actions"><button type="button" class="ghost" id="add" ${rows.length > 12 ? 'disabled' : ''}>+ เพิ่มคาบ</button><button type="button" id="save">บันทึกเวลาคาบ</button></div><p class="out" id="out"></p></div>`;
    el.querySelectorAll('input').forEach((inp) => (inp.oninput = () => { rows[Number(inp.closest('tr').dataset.i)][inp.dataset.k] = inp.value; }));
    el.querySelector('[data-del]') && (el.querySelector('[data-del]').onclick = () => { rows.pop(); draw(); });
    $('#add').onclick = () => { const last = rows[rows.length - 1]; const n = last.slot + 1; const [h, mm] = last.ends.split(':').map(Number); const st = h * 60 + mm; const f = (x) => `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; rows.push({ slot: n, label: `คาบ ${n}`, starts: f(st), ends: f(st + 50) }); draw(); };
    $('#save').onclick = async () => {
      for (const r of rows) if (!/^\d\d:\d\d$/.test(r.starts) || !/^\d\d:\d\d$/.test(r.ends) || r.starts >= r.ends) return toast(`เวลาของ${r.label || 'คาบ ' + r.slot}ไม่ถูกต้อง`);
      for (let i = 1; i < rows.length; i++) if (rows[i].starts < rows[i - 1].ends) return toast(`${rows[i].label} เริ่มก่อน${rows[i - 1].label}จบ`);
      await saveTerm(t, { slots: rows });
      t.slots = rows;
      $('#out').className = 'out ok'; $('#out').textContent = 'บันทึกแล้ว — มีผลกับหน้าเช็คชื่อ ตารางสอน และเช็คสายทันที';
    };
  };
  draw();
}

// วันหยุดราชการที่วันที่ตายตัว (วันหยุดตามจันทรคติ เช่น มาฆบูชา วิสาขบูชา อาสาฬหบูชา เข้าพรรษา ให้เพิ่มเองตามประกาศแต่ละปี)
const FIXED_HOLIDAYS = [['01-01', 'วันขึ้นปีใหม่'], ['04-06', 'วันจักรี'], ['04-13', 'วันสงกรานต์'], ['04-14', 'วันสงกรานต์'], ['04-15', 'วันสงกรานต์'], ['05-01', 'วันแรงงานแห่งชาติ'], ['05-04', 'วันฉัตรมงคล'], ['06-03', 'วันเฉลิมพระชนมพรรษาสมเด็จพระราชินี'], ['07-28', 'วันเฉลิมพระชนมพรรษา ร.10'], ['08-12', 'วันแม่แห่งชาติ'], ['10-13', 'วันนวมินทรมหาราช'], ['10-23', 'วันปิยมหาราช'], ['12-05', 'วันพ่อแห่งชาติ'], ['12-10', 'วันรัฐธรรมนูญ'], ['12-31', 'วันสิ้นปี']];
async function adminHolidays(el) {
  const t = await curTerm();
  if (!t) { el.innerHTML = '<div class="card">ยังไม่มีภาคเรียน — ตั้งค่าที่ <a href="#/setup">ตัวช่วยตั้งค่า</a></div>'; return; }
  let list = t.holidays.map((h) => ({ ...h }));
  const inTerm = () => {
    const out = [];
    for (let y = Number(t.starts_on.slice(0, 4)); y <= Number(t.ends_on.slice(0, 4)); y++) for (const [md, l] of FIXED_HOLIDAYS) { const d = `${y}-${md}`; const wd = new Date(d + 'T00:00:00Z').getUTCDay(); if (d >= t.starts_on && d <= t.ends_on && wd > 0 && wd < 6) out.push({ on_date: d, label: l }); }
    return out;
  };
  const draw = () => {
    list.sort((a, b) => a.on_date.localeCompare(b.on_date));
    const miss = inTerm().filter((h) => !list.some((x) => x.on_date === h.on_date));
    el.innerHTML = `<div class="card"><p class="muted small" style="margin-top:0">ภาคเรียนที่ ${t.term_no}/${t.year_be} (${thaiDate(t.starts_on)} – ${thaiDate(t.ends_on)}) · วันหยุดจะไม่นับเป็นวันเรียน ในรายงาน สถิติครู และการ์ดผู้ปกครอง</p>
      ${miss.length ? `<div class="adm-hint">มีวันหยุดราชการในภาคเรียนนี้ที่ยังไม่ได้ใส่ ${miss.length} วัน (${miss.map((h) => thaiDate(h.on_date)).join(', ')}) <button type="button" id="addFixed">เพิ่มทั้งหมด</button></div>` : ''}
      <div class="adm-hl">${list.map((h, i) => `<div><b>${esc(thaiDate(h.on_date))}</b><span>${esc(h.label)}</span><button type="button" class="ghost" data-del="${i}">ลบ</button></div>`).join('') || '<p class="muted">ยังไม่มีวันหยุด</p>'}</div>
      <div class="row" style="margin-top:10px"><div><label>วันที่</label><input type="date" id="hd" min="${t.starts_on}" max="${t.ends_on}"></div><div style="flex:2"><label>ชื่อวันหยุด</label><input id="hl" placeholder="เช่น วันมาฆบูชา / กีฬาสีโรงเรียน"></div></div>
      <div class="actions"><button type="button" class="ghost" id="add">+ เพิ่มวันหยุด</button><button type="button" id="save">บันทึกวันหยุด</button></div><p class="out" id="out"></p>
      <p class="tiny muted">วันหยุดตามจันทรคติ (มาฆบูชา วิสาขบูชา อาสาฬหบูชา เข้าพรรษา) และวันหยุดชดเชย เปลี่ยนทุกปี ให้เพิ่มเองตามประกาศ</p></div>`;
    el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => { list.splice(Number(b.dataset.del), 1); draw(); }));
    $('#addFixed') && ($('#addFixed').onclick = () => { list.push(...miss); draw(); toast('เพิ่มแล้ว กดบันทึกเพื่อยืนยัน'); });
    $('#add').onclick = () => {
      const d = $('#hd').value, l = $('#hl').value.trim();
      if (!d || !l) return toast('ใส่วันที่และชื่อวันหยุด');
      if (list.some((x) => x.on_date === d)) return toast('มีวันนี้อยู่แล้ว');
      list.push({ on_date: d, label: l }); draw();
    };
    $('#save').onclick = async () => { await saveTerm(t, { holidays: list }); t.holidays = list; $('#out').className = 'out ok'; $('#out').textContent = `บันทึกแล้ว ${list.length} วัน`; };
  };
  draw();
}

async function adminSchool(el) {
  const s = await GET('/api/settings');
  const g = s.auth_google || {};
  el.innerHTML = `<div class="card"><form id="f">
    <h2 style="margin-top:0">ข้อมูลโรงเรียน</h2>
    <label>ชื่อโรงเรียน</label><input name="name" required value="${esc(s.school?.name)}">
    <div class="row"><div><label>รหัสโรงเรียน</label><input name="code" value="${esc(s.school?.code)}"></div><div><label>จังหวัด</label><input name="province" value="${esc(s.school?.province)}"></div></div>
    <h2>เข้าระบบด้วย Google</h2>
    <p class="muted small">Redirect URI ที่ต้องใส่ใน Google Cloud: <code>${esc(location.origin)}/api/auth/google/callback</code></p>
    <label>Client ID</label><input name="client_id" value="${esc(g.client_id)}">
    <label>Client Secret ${g.has_secret ? '<span class="pill good">บันทึกไว้แล้ว</span>' : ''}</label><input name="client_secret" type="password" placeholder="${g.has_secret ? 'เว้นว่าง = ใช้ค่าเดิม' : ''}" autocomplete="off">
    <label>จำกัดโดเมนอีเมล (เช่น school.ac.th)</label><input name="hd" value="${esc(g.hd)}">
    <h2>อัปเดตระบบ</h2>
    <label>GitHub repo ของโรงเรียน (owner/repo)</label><input name="github_repo" value="${esc(s.github_repo || '')}" placeholder="school-name/actions-true26">
    <div class="actions"><button type="submit">บันทึก</button></div></form></div>`;
  onSubmit($('#f'), async (d, out) => {
    await api('PUT', '/api/admin/settings', {
      school: { name: d.name, code: d.code, province: d.province },
      auth_google: { client_id: d.client_id, client_secret: d.client_secret || undefined, hd: d.hd },
      github_repo: d.github_repo.trim(),
    });
    out.className = 'out ok';
    out.textContent = 'บันทึกแล้ว';
    await loadSettings();
  });
}

async function adminUsers(el) {
  const [users, roles] = await Promise.all([GET('/api/admin/users'), GET('/api/admin/roles')]);
  const RL = Object.fromEntries(roles.map((r) => [r.key, r.label]));
  const groups = [...new Set(users.map((u) => u.subject_group).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
  let g = '';
  let q = '';
  let open = 0;
  const draw = () => {
    const list = users.filter((u) => (!g || u.subject_group === g) && (!q || (u.display_name + (u.email || '') + (u.staff_code || '')).toLowerCase().includes(q.toLowerCase())));
    el.innerHTML = `<div class="card">
      <div class="row"><div><label>กลุ่มสาระ</label><select id="uG"><option value="">ทุกกลุ่มสาระ</option>${groups.map((x) => `<option ${x === g ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
        <div><label>ค้นหา <span class="muted small">${list.length} คน</span></label><input id="uQ" placeholder="ชื่อ อีเมล หรือรหัสครู" value="${esc(q)}"></div></div>
      <p class="muted small" style="margin:6px 0 0">หัวหน้ากลุ่มสาระ / ผู้ช่วยจัดสอนแทน ใช้ "กลุ่มสาระ" ของตัวเองเป็นขอบเขต · รอง ผอ. เห็นชอบ และ ผอ. (ผู้บริหาร) อนุมัติการไปราชการ/ลา</p></div>
      <div class="adm-users">${list.map((u) => `<div class="adm-u" data-id="${u.id}">
        <div class="adm-uh"><div><b>${esc(u.display_name)}</b><small>${esc([u.staff_code, u.subject_group || 'ยังไม่ระบุกลุ่มสาระ', u.email].filter(Boolean).join(' · '))}</small></div>
          <span class="pill ${u.status === 'active' ? 'good' : u.status === 'disabled' ? 'bad' : ''}">${{ active: 'ใช้งาน', invited: 'รอตอบรับ', disabled: 'ปิด' }[u.status]}</span></div>
        <div class="adm-roles">${u.roles.map((k) => `<span class="adm-r ${k}">${esc(RL[k] || k)}</span>`).join('')}</div>
        ${open === u.id ? `<div class="adm-edit">
          <label>กลุ่มสาระ / ฝ่าย</label><input data-k="grp" list="grpList" value="${esc(u.subject_group || '')}" placeholder="เช่น คณิตศาสตร์">
          <label>บทบาท</label><div class="adm-rchk">${roles.map((r) => `<label><input type="checkbox" value="${r.key}" ${u.roles.includes(r.key) ? 'checked' : ''} ${r.key === 'admin' && u.id === state.me.user.id ? 'disabled' : ''}> ${esc(r.label)}</label>`).join('')}</div>
          <div class="actions"><button type="button" class="ghost" data-act="close">ปิด</button><button type="button" data-act="save">บันทึกบทบาท</button></div></div>` : ''}
        <div class="adm-ua"><button class="link" data-act="edit">${open === u.id ? '' : 'ตั้งค่าบทบาท'}</button>${u.status !== 'active' ? '<button class="link" data-act="invite">ลิงก์เชิญ</button>' : ''}${u.id !== state.me.user.id ? `<button class="link" data-act="${u.status === 'disabled' ? 'enable' : 'disable'}">${u.status === 'disabled' ? 'เปิดบัญชี' : 'ปิดบัญชี'}</button>` : ''}</div>
      </div>`).join('')}</div><datalist id="grpList">${groups.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <div id="uo"></div><p class="muted small">เพิ่มครูหลายคนพร้อมกันได้ที่ "นำเข้านักเรียน / บุคลากร"</p>`;
    $('#uG').onchange = (e) => { g = e.target.value; draw(); };
    $('#uQ').oninput = (e) => { q = e.target.value; const p = e.target.selectionStart; draw(); const n = $('#uQ'); n.focus(); n.setSelectionRange(p, p); };
  };
  el.onclick = async (ev) => {
    const b = ev.target.closest('button[data-act]');
    if (!b) return;
    const card = b.closest('.adm-u');
    const id = Number(card.dataset.id);
    const u = users.find((x) => x.id === id);
    try {
      if (b.dataset.act === 'edit') { open = id; draw(); return; }
      if (b.dataset.act === 'close') { open = 0; draw(); return; }
      if (b.dataset.act === 'save') {
        const rs = [...card.querySelectorAll('.adm-rchk input:checked')].map((i) => i.value);
        if (u.id === state.me.user.id && !rs.includes('admin')) rs.push('admin');
        const grp = card.querySelector('[data-k=grp]').value.trim();
        await api('PUT', `/api/admin/users/${id}/roles`, { roles: rs, subject_group: grp });
        u.roles = rs; u.subject_group = grp; open = 0;
        toast('บันทึกบทบาทแล้ว');
        draw();
        return;
      }
      if (b.dataset.act === 'invite') {
        const r = await api('POST', `/api/admin/users/${id}/invite`);
        $('#uo').innerHTML = `<div class="card"><p class="small">ลิงก์เชิญของ ${esc(u.display_name)} (14 วัน):</p><pre class="box">${esc(r.invite_url)}</pre></div>`;
        return;
      }
      await api('PUT', `/api/admin/users/${id}/status`, { status: b.dataset.act === 'enable' ? 'active' : 'disabled' });
      u.status = b.dataset.act === 'enable' ? 'active' : 'disabled';
      draw();
    } catch (e) { toast(e.message); }
  };
  draw();
}

async function adminCodes(el) {
  const codes = await GET('/api/admin/attendance-codes');
  el.innerHTML = `<div class="card"><form id="f">
    <p class="muted">เลือกสถานะที่ใช้ในโรงเรียน (ประถมมักไม่ใช้ "กักแถว")</p>
    ${codes.map((k) => `<div class="row" style="align-items:center"><label style="font-weight:400;flex:0 0 auto"><input type="checkbox" name="en_${k.code}" ${k.enabled ? 'checked' : ''} style="width:auto"> ${k.code}</label>
      <input name="lb_${k.code}" value="${esc(k.label)}"></div>`).join('')}
    <div class="actions"><button type="submit">บันทึก</button></div></form></div>`;
  onSubmit($('#f'), async (d, out) => {
    await api('PUT', '/api/admin/attendance-codes', { codes: codes.map((k) => ({ code: k.code, enabled: !!d[`en_${k.code}`], label: d[`lb_${k.code}`] })) });
    out.className = 'out ok';
    out.textContent = 'บันทึกแล้ว';
  });
}

async function adminHealth(el) {
  const h = await GET('/api/admin/health');
  el.innerHTML = `
    ${h.update_available ? `<div class="card" style="border-color:var(--brand)"><b>มีรุ่นใหม่ ${esc(h.latest.version)}</b> (ตอนนี้ ${esc(h.version)})
      <p class="small">${esc(h.latest.notes || '')}</p>
      ${h.update_url ? `<a class="btn" href="${esc(h.update_url)}" target="_blank" rel="noopener">อัปเดต</a> <span class="muted small">เปิดหน้า GitHub แล้วกด Run workflow → Run workflow</span>` : '<p class="muted small">ใส่ชื่อ GitHub repo ในแท็บ "โรงเรียน" ก่อน จึงจะมีปุ่มอัปเดต</p>'}</div>` : ''}
    <div class="card"><table>
      <tr><th>รุ่นระบบ</th><td>${esc(h.version)} ${h.update_available ? '' : '<span class="pill good">ล่าสุด</span>'}</td></tr>
      <tr><th>โครงฐานข้อมูล</th><td>${esc(h.schema || '-')}</td></tr>
      <tr><th>ภาคเรียนปัจจุบัน</th><td>${h.term ? `${h.term.term_no}/${h.term.year_be}` : '<span class="err">ยังไม่ตั้ง</span>'}</td></tr>
      <tr><th>นักเรียน / บุคลากร</th><td>${h.counts.students} / ${h.counts.staff}</td></tr>
      <tr><th>บันทึกเช็กชื่อ</th><td>${h.counts.marks}</td></tr>
      <tr><th>ข้อผิดพลาด 7 วัน</th><td>${h.counts.errors_7d ? `<span class="err">${h.counts.errors_7d}</span>` : '0'}</td></tr>
      <tr><th>ค่าลับ</th><td>${h.secrets_ok ? '<span class="pill good">ครบ</span>' : '<span class="pill bad">ไม่ครบ</span>'}</td></tr>
    </table></div>
    ${h.errors.length ? `<div class="card"><h2 style="margin-top:0">ข้อผิดพลาดล่าสุด</h2><pre class="box">${h.errors.map((e) => `${esc(thaiTime(e.at))} ${esc(e.route)} ${esc(e.message)}`).join('\n')}</pre></div>` : ''}
    <div class="card"><h2 style="margin-top:0">ส่งรายงานปัญหาถึงทีมพัฒนา</h2>
      <p class="muted small">ส่งเฉพาะรุ่นระบบและข้อความผิดพลาดที่ตัดชื่อ อีเมล ตัวเลขยาวออกแล้ว ไม่มีข้อมูลนักเรียน</p>
      <form id="f"><textarea name="note" rows="3" placeholder="เล่าปัญหาสั้น ๆ (อย่าใส่ชื่อนักเรียน)"></textarea>
      <div class="actions"><button type="submit">ส่งรายงาน</button></div></form></div>`;
  $('#f') && onSubmit($('#f'), async (d, out) => {
    await api('POST', '/api/admin/report', d);
    out.className = 'out ok';
    out.textContent = 'ส่งแล้ว ขอบคุณครับ';
  });
}

// ---------- เริ่มต้นและเปลี่ยนหน้า ----------
async function loadSettings() {
  state.settings = await GET('/api/settings').catch(() => null);
  const name = state.settings?.school?.name;
  $('#school-name').textContent = name || 'Actions';
  document.title = name ? `${name} · Actions` : 'Actions';
}

async function boot() {
  state.status = await GET('/api/setup/status');
  await loadSettings();
  state.me = await GET('/api/me').catch(() => null);
  const nav = $('#nav');
  nav.hidden = !state.me;
  if (state.me) {
    const u = state.me.user;
    const staff = u.kind === 'staff';
    nav.querySelectorAll('[data-role=admin]').forEach((a) => (a.hidden = !staff || !u.roles.includes('admin')));
    nav.querySelectorAll('[data-staff]').forEach((a) => (a.hidden = !staff));
    $('#hdrMe').textContent = String(u.display_name || '?').replace(/^(นาย|นางสาว|นาง|เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.)\s*/, '').slice(0, 1) || '?';
    $('#hdrMeHead').innerHTML = `<b>${esc(u.display_name || '')}</b><small>${esc(staff ? (u.roles.includes('admin') ? 'ผู้ดูแลระบบ' : u.roles.includes('director') ? 'ผู้บริหาร' : 'ครู / บุคลากร') : u.kind === 'student' ? 'นักเรียน' : 'ผู้ปกครอง')}</small>`;
  }
  const menu = $('#hdrMenu');
  $('#hdrMe').onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
  document.addEventListener('click', (e) => { if (!e.target.closest('.hb-me-wrap')) menu.hidden = true; });
  menu.addEventListener('click', (e) => { if (e.target.closest('a,button')) menu.hidden = true; });
  $('#hdrLogout').onclick = () => logout();
  const refresh = async () => {
    const b = $('#hdrRefresh');
    b.classList.add('spin');
    try { await flushQueue(); await route(); toast('อัปเดตข้อมูลแล้ว'); } finally { b.classList.remove('spin'); }
  };
  $('#hdrRefresh').onclick = refresh;
  $('#sync').onclick = (e) => { e.preventDefault(); refresh(); };
  updateNet();
  flushQueue();
  return route();
}

const FAMILY_PAGES = new Set(['', 'home', 'student', 'timetable', 'account', 'score', 'req', 'noti', 'club', 'waste', 'chat']);

async function route() {
  const [path, qs] = (location.hash.slice(2) || '').split('?');
  const params = new URLSearchParams(qs || '');
  const [page, arg] = path.split('/');
  try {
    if (!state.status.claimed) return pages.claim();
    if (page === 'invite' && arg) return pages.invite(params, arg);
    if (!state.me) return pages.login(params);
    const isAdmin = state.me.user.roles.includes('admin');
    if (isAdmin && !state.status.done && page !== 'setup' && page !== 'admin') return (location.hash = '#/setup');
    if ((page === 'setup' || page === 'admin') && !isAdmin) return (location.hash = '#/home');
    if (state.me.user.kind !== 'staff' && !FAMILY_PAGES.has(page)) return (location.hash = '#/home');
    $('#hdrBack').hidden = !page || page === 'home';
    bellTick();
    const fn = pages[page] || pages.home;
    await fn(params, arg);
    scrollTo(0, 0);
  } catch (e) {
    if (e.status === 401) { state.me = null; return pages.login(params); }
    if (e.status === 403) { app.innerHTML = `<div class="card no-perm"><div class="np-ic">🔒</div><b>หน้านี้ยังไม่เปิดให้บัญชีของท่าน</b><p class="muted">${esc(e.message)}</p><p class="muted small">ถ้าต้องใช้งาน แจ้งผู้ดูแลระบบให้กำหนดบทบาทที่เมนู จัดการ → ตั้งค่าบทบาท</p><a class="btn" href="#/home">กลับหน้าแรก</a></div>`; return; }
    app.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><button onclick="location.reload()">ลองใหม่</button></div>`;
  }
}

// กระดิ่งแจ้งเตือน: ดึงจำนวนที่ยังไม่อ่านทุกครั้งที่เปลี่ยนหน้า (ห่างกันอย่างน้อย 20 วินาที) และทุก 2 นาทีขณะเปิดแอป
let bellAt = 0;
async function bellTick(force) {
  if (!state.me || (!force && Date.now() - bellAt < 20000)) return;
  bellAt = Date.now();
  try {
    const { unread, chat } = await GET('/api/noti/count');
    const el = $('#bellN');
    if (el) { el.hidden = !unread; el.textContent = unread > 99 ? '99+' : unread; }
    const ce = $('#chatN');
    if (ce) { ce.hidden = !chat; ce.textContent = chat > 99 ? '99+' : chat; }
    state.unread = unread;
    state.chatUnread = chat;
  } catch {}
}
setInterval(() => { if (document.visibilityState === 'visible') bellTick(); }, 60000);
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && bellTick());
addEventListener('hashchange', async () => {
  if (location.hash.startsWith('#/setup') || location.hash.startsWith('#/home')) state.status = await GET('/api/setup/status');
  route();
});
async function logout() {
  if (loadQ().length && !confirm('ยังมีการเช็กชื่อที่ยังไม่ได้ส่ง ออกจากระบบตอนนี้ข้อมูลจะยังอยู่ในเครื่องนี้ ต้องการออกหรือไม่')) return;
  await api('POST', '/api/auth/logout').catch(() => {});
  location.hash = '#/login';
  boot();
}

install({ pages, api, GET, $, esc, toast, onSubmit, state, todayTH, thaiDate, thaiTime, app, parseCSV, readTable, TABLE_ACCEPT, mapRows, normGrade, adminTabs: ADMIN_TABS, logout, xbar, templateBox });
installCheck({ pages, GET, $, esc, toast, state, todayTH, thaiTime, app, loadQ, saveQ, opId, flushQueue, xbar });
installGood({ pages, api, GET, $, esc, toast, state, todayTH, app, xbar });
installGate({ pages, api, GET, $, esc, toast, state, app, xbar });
installStats({ pages, GET, $, esc, state, app, xbar, todayTH });
installMyclass({ pages, GET, api, $, esc, toast, state, app, xbar, todayTH });
installStudent({ pages, GET, api, $, esc, toast, state, app, xbar });
installStaff({ pages, GET, api, $, esc, toast, state, app, todayTH });
installScore({ pages, GET, api, $, esc, toast, state, app, xbar });
installReq({ pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, thaiTime, bellTick });
installReg({ pages, GET, api, $, esc, toast, state, app, xbar, templateBox, readTable, TABLE_ACCEPT, studentRows });
installClub({ pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, thaiTime, xbar, templateBox, readTable, TABLE_ACCEPT, mapRows, normGrade });
installHeart({ pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, xbar, templateBox, readTable, TABLE_ACCEPT, mapRows });
installWaste({ pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, thaiTime, xbar, templateBox, readTable, TABLE_ACCEPT, mapRows });
installWeb({ pages, GET, api, $, esc, toast, state, app, thaiDate });
installChat({ pages, GET, api, $, esc, toast, state, app, thaiDate, bellTick });
installSalary({ pages, GET, api, $, esc, toast, state, app, thaiDate, xbar, templateBox, readTable, TABLE_ACCEPT });
installExport(toast);
installTemplates();

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
boot().catch((e) => (app.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p><button onclick="location.reload()">ลองใหม่</button></div>`));
