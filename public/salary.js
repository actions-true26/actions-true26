// สลิปเงินเดือน (v0.4.7)
//   #/salary              สลิปของฉัน          · #/salary?id=ID   ดูสลิป
//   #/salary?t=year       สรุปรายปี
//   #/salary?t=fin        งานการเงิน: ชุดสลิป · #/salary?t=import  นำเข้า · #/salary?b=ID  ชุดสลิป · #/salary?s=ID  สลิปของบุคลากร

const TH_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
export const thaiMonth = (p) => `${TH_M[Number(p.slice(5, 7)) - 1]} ${Number(p.slice(0, 4)) + 543}`;
export const baht = (s) => (s / 100).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// จำนวนเงินเป็นตัวอักษร (สตางค์ → "หนึ่งหมื่นสองพันบาทห้าสิบสตางค์")
const DIG = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const POS = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน'];
function readInt(n) {
  if (n === 0) return '';
  if (n >= 1e6) return readInt(Math.floor(n / 1e6)) + 'ล้าน' + (n % 1e6 === 1 ? 'เอ็ด' : readInt(n % 1e6));
  const d = String(n).split('').map(Number);
  let out = '';
  d.forEach((x, i) => {
    const p = d.length - 1 - i;
    if (!x) return;
    if (p === 0 && x === 1 && d.length > 1) out += 'เอ็ด';
    else if (p === 1 && x === 2) out += 'ยี่สิบ';
    else if (p === 1 && x === 1) out += 'สิบ';
    else out += DIG[x] + POS[p];
  });
  return out;
}
export function bahtText(satang) {
  const b = Math.floor(satang / 100), s = satang % 100;
  if (!b && !s) return 'ศูนย์บาทถ้วน';
  return (b ? readInt(b) + 'บาท' : '') + (s ? readInt(s) + 'สตางค์' : 'ถ้วน');
}

// เดาว่าคอลัมน์เป็นรายการหัก
const OUT_RE = /หัก|ภาษี|กบข|กสจ|สหกรณ์|ฌกส|ฌาปนกิจ|ประกันสังคม|ประกันชีวิต|เบี้ยประกัน|เงินกู้|ผ่อน|ชพค|ชพส|กยศ|ค่าน้ำ|ค่าไฟ|ธอส|ออมสิน|กรุงไทย|ธนาคาร|สมาคม|กองทุน|ค้างชำระ/;
// คอลัมน์ที่ไม่ใช่จำนวนเงิน / ข้อมูลอ่อนไหวที่ไม่เก็บ
const SKIP_RE = /^(ลำดับ|ลำดับที่|ที่|เลขที่|no\.?)$|บัญชี|ประชาชน|บัตร|โทร|อีเมล|e-?mail|ตำแหน่ง|กลุ่มสาระ|หมายเหตุ|^วิทยฐานะ$|^ระดับ$/i;
const TOTAL_RE = /^(รวม|ยอดรวม)/;
const NET_RE = /สุทธิ|คงเหลือ|รับจริง/;
const H = (s) => String(s ?? '').replace(/[\s​]+/g, '').toLowerCase();
const ID_COLS = { code: ['รหัสครู', 'รหัส', 'รหัสบุคลากร', 'รหัสพนักงาน'], email: ['อีเมล', 'email', 'e-mail'], name: ['ชื่อ-สกุล', 'ชื่อ-นามสกุล', 'ชื่อสกุล', 'ชื่อ - สกุล', 'ชื่อ', 'ชื่อนามสกุล'], last: ['นามสกุล', 'สกุล'] };
const num = (v) => /^-?[\d,]+(\.\d{1,2})?$/.test(String(v ?? '').replace(/[\s฿]/g, ''));

// อ่านตารางสลิป: หาแถวหัวตาราง → คอลัมน์ระบุตัวคน · คอลัมน์เงิน (เดารับ/หัก) · คอลัมน์สุทธิ
export function parseSalaryTable(table) {
  let hi = -1;
  for (let i = 0; i < Math.min(table.length, 20); i++) {
    const hs = table[i].map(H);
    if (Object.values(ID_COLS).flat().some((n) => hs.includes(H(n)))) { hi = i; break; }
  }
  if (hi < 0) throw new Error('ไม่พบหัวตาราง ต้องมีคอลัมน์ "รหัสครู" หรือ "ชื่อ-สกุล"');
  const head = table[hi].map((h) => String(h ?? '').trim());
  const hs = head.map(H);
  const body = table.slice(hi + 1).filter((r) => r.some((c) => String(c ?? '').trim()));
  const id = {};
  for (const [k, names] of Object.entries(ID_COLS)) {
    const i = names.map((n) => hs.indexOf(H(n))).find((x) => x >= 0);
    if (i !== undefined) id[k] = i;
  }
  let net = -1;
  const cols = [];
  const skipped = [];
  head.forEach((h, i) => {
    if (!h || Object.values(id).includes(i)) return;
    if (NET_RE.test(h) && !OUT_RE.test(h)) { if (net < 0) net = i; return; }
    if (SKIP_RE.test(h) || TOTAL_RE.test(h)) { skipped.push(h); return; }
    const vals = body.map((r) => String(r[i] ?? '').trim()).filter((v) => v && v !== '-');
    if (vals.length && vals.filter(num).length / vals.length < 0.8) { skipped.push(h); return; }
    cols.push({ i, name: h.slice(0, 60), kind: OUT_RE.test(h) ? 'out' : 'in', use: true });
  });
  const rows = body.map((r) => ({
    code: id.code !== undefined ? String(r[id.code] ?? '').trim() : '',
    email: id.email !== undefined ? String(r[id.email] ?? '').trim() : '',
    name: [id.name, id.last].filter((x) => x !== undefined).map((x) => String(r[x] ?? '').trim()).join(' ').trim(),
    net: net >= 0 ? String(r[net] ?? '').trim() : '',
    cells: r,
  })).filter((r) => r.code || r.name || r.email);
  return { cols, rows, skipped, has_net: net >= 0, id_cols: Object.keys(id) };
}

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, thaiDate, xbar, templateBox, readTable, TABLE_ACCEPT } = x;
  const isFin = () => { const r = state.me?.user?.roles || []; return r.includes('finance') || r.includes('admin'); };
  const head = (t) => `<div class="sc-hd"><span class="sc-hi">💰</span><div><b>สลิปเงินเดือน</b><div class="sc-chips"><span>เห็นเฉพาะสลิปของตัวท่านเอง</span></div></div></div>
    <div class="sc-tabs"><a href="#/salary" class="${t === 'my' ? 'on' : ''}">📄 สลิปของฉัน</a><a href="#/salary?t=year" class="${t === 'year' ? 'on' : ''}">📊 สรุปรายปี</a>
      ${isFin() ? `<a href="#/salary?t=fin" class="${t === 'fin' ? 'on' : ''}">💼 งานการเงิน</a>` : ''}</div>`;

  pages.salary = async (params) => {
    if (state.me?.user?.kind !== 'staff') { app.innerHTML = '<div class="card empty">สำหรับครูและบุคลากร</div>'; return; }
    const id = Number(params.get('id')), b = Number(params.get('b')), s = Number(params.get('s'));
    const t = params.get('t');
    if (id) return view(`/api/salary/my/${id}`, '#/salary');
    if (t === 'year') return year(Number(params.get('y')) || 0);
    if (isFin()) {
      if (s) return view(`/api/salary/slips/${s}`, params.get('back') ? `#/salary?b=${Number(params.get('back'))}` : '#/salary?t=fin', true);
      if (b) return batchView(b);
      if (t === 'import') return importView();
      if (t === 'fin') return finList();
    }
    return my();
  };

  // ---------- สลิปของฉัน ----------
  async function my() {
    const d = await GET('/api/salary/my');
    const byYear = new Map();
    for (const r of d.rows) { const y = r.period.slice(0, 4); (byYear.get(y) || byYear.set(y, []).get(y)).push(r); }
    app.innerHTML = `<div class="sl">${head('my')}
      ${[...byYear].map(([y, rows]) => `<div class="card"><div class="sl-yh">ปี ${Number(y) + 543}</div>
        ${rows.map((r) => `<a class="sl-row" href="#/salary?id=${r.id}"><span class="sl-ic">📄</span><span class="sl-rb"><b>${esc(r.title)} ${esc(thaiMonth(r.period))}</b>
          <small class="muted">${r.pay_date ? `จ่ายวันที่ ${esc(thaiDate(r.pay_date))}` : ''}</small></span>${r.viewed_at ? '' : '<span class="pill brand">ใหม่</span>'}<span class="sl-go">›</span></a>`).join('')}</div>`).join('')
        || '<div class="card empty">ยังไม่มีสลิปเงินเดือน<br><small class="muted">เมื่องานการเงินเผยแพร่สลิป ระบบจะแจ้งเตือนที่กระดิ่ง</small></div>'}</div>`;
  }

  // ---------- ใบสลิป ----------
  const doc = (sl, school) => {
    const rows = Math.max(sl.incomes.length, sl.deductions.length, 1);
    const cell = (it) => (it ? `<td>${esc(it.name)}</td><td class="r">${baht(it.amount)}</td>` : '<td></td><td></td>');
    return `<div class="sl-doc" id="slDoc">
      <div class="sl-dh">${school.logo_url ? `<img src="${esc(school.logo_url)}" alt="" crossorigin="anonymous">` : ''}<div><b>${esc(school.name || 'โรงเรียน')}</b>
        <div>หนังสือรับรองการจ่ายเงิน · ${esc(sl.title)} ประจำเดือน ${esc(thaiMonth(sl.period))}</div></div></div>
      <div class="sl-who"><div><small>ชื่อ-สกุล</small><b>${esc(sl.person.name)}</b></div><div><small>รหัส</small><b>${esc(sl.person.staff_code || '-')}</b></div>
        <div><small>ตำแหน่ง</small><b>${esc(sl.person.position || '-')}</b></div><div><small>วันที่จ่าย</small><b>${sl.pay_date ? esc(thaiDate(sl.pay_date)) : '-'}</b></div></div>
      <table class="sl-t"><thead><tr><th colspan="2">รายรับ</th><th colspan="2">รายการหัก</th></tr></thead>
        <tbody>${Array.from({ length: rows }, (_, i) => `<tr>${cell(sl.incomes[i])}${cell(sl.deductions[i])}</tr>`).join('')}</tbody>
        <tfoot><tr><th>รวมรับ</th><th class="r">${baht(sl.gross)}</th><th>รวมหัก</th><th class="r">${baht(sl.deduct)}</th></tr></tfoot></table>
      <div class="sl-net"><span>รับสุทธิ</span><b>${baht(sl.net)} บาท</b><small>(${esc(bahtText(sl.net))})</small></div>
      ${sl.note ? `<p class="small">หมายเหตุ: ${esc(sl.note)}</p>` : ''}
      <p class="tiny muted">เอกสารนี้ออกจากระบบ ActionsTrue26 · ข้อมูลจากงานการเงินของโรงเรียน หากยอดไม่ถูกต้องโปรดติดต่องานการเงิน</p></div>`;
  };
  async function view(path, back, admin) {
    let d;
    try { d = await GET(path); } catch (e) {
      if (e.status !== 404) throw e;
      app.innerHTML = `<div class="sl"><div class="card empty">📄 ${esc(e.message)}<br><a class="btn" href="${back}">กลับ</a></div></div>`;
      return;
    }
    const sl = d.slip;
    app.innerHTML = `<div class="sl">${admin ? `<div class="card sl-warn">🔒 กำลังดูสลิปของ <b>${esc(sl.person.name)}</b> ในฐานะงานการเงิน · ระบบบันทึกประวัติการเปิดดูไว้${sl.status === 'draft' ? ' · <b>ชุดนี้ยังไม่เผยแพร่</b>' : ''}</div>` : ''}
      <div class="wb-bar"><a class="btn ghost" href="${back}">‹ กลับ</a><button type="button" class="ghost" id="slHide">🙈 ซ่อนยอดเงิน</button></div>
      ${xbar('#slDoc', `สลิป${sl.title} ${thaiMonth(sl.period)} ${sl.person.staff_code || ''}`)}
      ${doc(sl, d.school)}</div>`;
    $('#slHide').onclick = (e) => { const on = $('#slDoc').classList.toggle('blur'); e.target.textContent = on ? '👁 แสดงยอดเงิน' : '🙈 ซ่อนยอดเงิน'; };
  }

  // ---------- สรุปรายปี ----------
  async function year(y) {
    const d = await GET('/api/salary/my/year' + (y ? `?y=${y}` : ''));
    const ins = d.items.filter((i) => i.kind === 'in'), outs = d.items.filter((i) => i.kind === 'out');
    const years = d.years.includes(d.year) ? d.years : [d.year, ...d.years];
    app.innerHTML = `<div class="sl">${head('year')}
      <div class="wb-bar"><label>ปี <select id="slY">${years.map((v) => `<option value="${v}" ${v === d.year ? 'selected' : ''}>${v + 543}</option>`).join('')}</select></label></div>
      ${d.months.length ? `${xbar('#slYear', `สรุปเงินเดือนปี ${d.year + 543}`)}
      <div class="sl-doc" id="slYear"><div class="sl-dh"><div><b>${esc(d.school.name || 'โรงเรียน')}</b><div>สรุปการรับเงินประจำปี ${d.year + 543} · ${esc(d.person.name)}${d.person.staff_code ? ` (${esc(d.person.staff_code)})` : ''}</div></div></div>
        <table class="sl-t"><thead><tr><th>เดือน</th><th class="r">รวมรับ</th><th class="r">รวมหัก</th><th class="r">สุทธิ</th></tr></thead>
          <tbody>${d.months.map((m) => `<tr><td>${esc(m.title)} ${esc(thaiMonth(m.period))}</td><td class="r">${baht(m.gross)}</td><td class="r">${baht(m.deduct)}</td><td class="r">${baht(m.net)}</td></tr>`).join('')}</tbody>
          <tfoot><tr><th>รวมทั้งปี</th><th class="r">${baht(d.total.gross)}</th><th class="r">${baht(d.total.deduct)}</th><th class="r">${baht(d.total.net)}</th></tr></tfoot></table>
        <div class="sl-2"><table class="sl-t"><thead><tr><th colspan="2">รายรับแยกตามรายการ</th></tr></thead><tbody>${ins.map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${baht(i.amount)}</td></tr>`).join('')}</tbody></table>
          <table class="sl-t"><thead><tr><th colspan="2">รายการหักแยกตามรายการ</th></tr></thead><tbody>${outs.map((i) => `<tr><td>${esc(i.name)}</td><td class="r">${baht(i.amount)}</td></tr>`).join('') || '<tr><td colspan="2" class="muted">-</td></tr>'}</tbody></table></div>
        <p class="tiny muted">ใช้ประกอบการตรวจสอบรายได้และการยื่นภาษี · ยอดอย่างเป็นทางการให้ยึดหนังสือรับรองการหักภาษี ณ ที่จ่าย (50 ทวิ) จากงานการเงิน</p></div>`
        : `<div class="card empty">ยังไม่มีสลิปที่เผยแพร่ในปี ${d.year + 543}</div>`}</div>`;
    $('#slY').onchange = (e) => { location.hash = `#/salary?t=year&y=${e.target.value}`; };
  }

  // ---------- งานการเงิน: รายการชุดสลิป ----------
  async function finList() {
    const d = await GET('/api/salary/batches');
    app.innerHTML = `<div class="sl">${head('fin')}
      <div class="wb-bar"><a class="btn" href="#/salary?t=import">📥 นำเข้าสลิปเดือนใหม่</a></div>
      <div class="card"><div class="scroll"><table class="sl-list"><thead><tr><th>เดือน</th><th>ชุด</th><th class="r">จำนวน</th><th class="r">ยอดสุทธิรวม</th><th>สถานะ</th><th>เปิดดูแล้ว</th></tr></thead>
        <tbody>${d.rows.map((r) => `<tr data-b="${r.id}"><td><b>${esc(thaiMonth(r.period))}</b></td><td>${esc(r.title)}</td><td class="r">${r.n}</td><td class="r">${baht(r.net)}</td>
          <td>${r.status === 'published' ? '<span class="pill good">เผยแพร่แล้ว</span>' : '<span class="pill warn">ฉบับร่าง</span>'}</td><td>${r.status === 'published' ? `${r.viewed}/${r.n}` : '-'}</td></tr>`).join('')
          || '<tr><td colspan="6" class="muted">ยังไม่มีชุดสลิป กด "นำเข้าสลิปเดือนใหม่"</td></tr>'}</tbody></table></div></div>
      <p class="small muted">ขั้นตอน: นำเข้าไฟล์ (เป็นฉบับร่าง ครูยังไม่เห็น) → ตรวจยอดและรายชื่อ → กด "เผยแพร่" ระบบแจ้งเตือนครูทุกคนในชุด · ระบบไม่เก็บเลขบัญชีธนาคารและเลขบัตรประชาชน</p></div>`;
    app.querySelectorAll('[data-b]').forEach((tr) => (tr.onclick = () => { location.hash = `#/salary?b=${tr.dataset.b}`; }));
  }

  // ---------- นำเข้า ----------
  async function importView() {
    const now = new Date(Date.now() + 7 * 3600e3).toISOString();
    app.innerHTML = `<div class="sl">${head('fin')}
      <div class="card"><b>📥 นำเข้าสลิปเงินเดือน</b>
        <div class="sl-g2"><label>เดือนที่จ่าย<input type="month" id="slP" value="${now.slice(0, 7)}"></label>
          <label>ชื่อชุด<input id="slT" value="เงินเดือน" maxlength="60" list="slTL"><datalist id="slTL"><option>เงินเดือน</option><option>ตกเบิก</option><option>ค่าตอบแทน</option><option>เงินเพิ่มพิเศษ</option></datalist></label>
          <label>วันที่จ่าย (ไม่บังคับ)<input type="date" id="slD"></label><label>หมายเหตุบนสลิป (ไม่บังคับ)<input id="slN" maxlength="300"></label></div>
        ${templateBox('salary')}<input type="file" id="slF" accept="${TABLE_ACCEPT}"><div id="slOut"></div></div></div>`;
    let parsed = null;
    const draw = () => {
      const p = parsed;
      $('#slOut').innerHTML = `<div class="sl-imp"><p>พบ <b>${p.rows.length}</b> แถว · จับคู่บุคลากรด้วย ${p.id_cols.map((k) => ({ code: 'รหัสครู', email: 'อีเมล', name: 'ชื่อ', last: 'นามสกุล' })[k]).join(' / ')}${p.has_net ? ' · มีคอลัมน์ยอดสุทธิ (ระบบจะตรวจให้ว่าตรงกัน)' : ''}</p>
        <b>คอลัมน์จำนวนเงิน</b> <small class="muted">ตรวจว่าเป็นรายรับหรือรายการหัก (ระบบเดาจากชื่อ แก้ได้)</small>
        <div class="sl-cols">${p.cols.map((c, k) => `<label class="sl-col${c.use ? '' : ' off'}"><input type="checkbox" data-u="${k}" ${c.use ? 'checked' : ''}><span>${esc(c.name)}</span>
          <select data-k="${k}"><option value="in" ${c.kind === 'in' ? 'selected' : ''}>รายรับ</option><option value="out" ${c.kind === 'out' ? 'selected' : ''}>รายการหัก</option></select></label>`).join('')}</div>
        ${p.skipped.length ? `<p class="tiny muted">ไม่นำเข้า: ${p.skipped.map(esc).join(', ')} (ไม่ใช่จำนวนเงิน หรือเป็นข้อมูลอ่อนไหว/ยอดรวม)</p>` : ''}
        <button type="button" id="slChk">ตรวจสอบ</button><div id="slRes"></div></div>`;
      app.querySelectorAll('[data-u]').forEach((el) => (el.onchange = () => { p.cols[el.dataset.u].use = el.checked; draw(); }));
      app.querySelectorAll('[data-k]').forEach((el) => (el.onchange = () => { p.cols[el.dataset.k].kind = el.value; }));
      $('#slChk').onclick = () => go(true, false);
    };
    const payload = (dry, skip) => {
      const cols = parsed.cols.filter((c) => c.use);
      return {
        period: $('#slP').value, title: $('#slT').value, pay_date: $('#slD').value, note: $('#slN').value, dry_run: dry, skip_unmatched: skip,
        items: cols.map((c) => ({ name: c.name, kind: c.kind })),
        rows: parsed.rows.map((r) => ({ code: r.code, email: r.email, name: r.name, net: r.net, values: cols.map((c) => String(r.cells[c.i] ?? '')) })),
      };
    };
    const go = async (dry, skip) => {
      const out = $('#slRes');
      try {
        const r = await api('POST', '/api/salary/import', payload(dry, skip));
        if (!dry) { toast(`นำเข้าแล้ว ${r.count} คน (ฉบับร่าง)`); location.hash = `#/salary?b=${r.id}`; return; }
        out.innerHTML = `${r.errors.length ? `<p class="err">พบปัญหา ${r.error_count} แถว แก้ในไฟล์แล้วเลือกไฟล์ใหม่</p><ul class="small">${r.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>` : ''}
          ${r.unmatched_count ? `<p class="warn-t">ไม่พบบุคลากรในระบบ ${r.unmatched_count} แถว: ${r.unmatched.map((u) => `แถว ${u.line} ${esc(u.label)}`).join(', ')}</p>` : ''}
          <p>พร้อมนำเข้า <b>${r.count}</b> คน · รวมรับ ${baht(r.sum.gross)} · รวมหัก ${baht(r.sum.deduct)} · <b>สุทธิ ${baht(r.sum.net)}</b> บาท${r.replace ? ' · <b>จะแทนที่ฉบับร่างเดิมของเดือนนี้</b>' : ''}</p>
          ${r.preview.length ? `<table class="sl-list small"><thead><tr><th>ตัวอย่าง</th><th class="r">รับ</th><th class="r">หัก</th><th class="r">สุทธิ</th></tr></thead><tbody>${r.preview.map((p) => `<tr><td>${esc(p.name)}</td><td class="r">${baht(p.gross)}</td><td class="r">${baht(p.deduct)}</td><td class="r">${baht(p.net)}</td></tr>`).join('')}</tbody></table>` : ''}
          ${r.errors.length ? '' : r.unmatched_count ? `<button type="button" id="slGo">นำเข้าเฉพาะที่ตรงกัน ${r.count} คน</button>` : '<button type="button" id="slGo">นำเข้าเป็นฉบับร่าง</button>'}`;
        const g = $('#slGo');
        if (g) g.onclick = () => go(false, !!r.unmatched_count);
      } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    };
    $('#slF').onchange = async (ev) => {
      const f = ev.target.files[0];
      if (!f) return;
      try { parsed = parseSalaryTable(await readTable(f)); } catch (e) { $('#slOut').innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      if (!parsed.rows.length) { $('#slOut').innerHTML = '<p class="err">ไม่พบแถวข้อมูล</p>'; return; }
      if (!parsed.cols.length) { $('#slOut').innerHTML = '<p class="err">ไม่พบคอลัมน์จำนวนเงิน</p>'; return; }
      draw();
    };
  }

  // ---------- ชุดสลิป ----------
  async function batchView(id) {
    const d = await GET(`/api/salary/batches/${id}`);
    const b = d.batch;
    const sum = d.slips.reduce((a, s) => ({ g: a.g + s.gross, d: a.d + s.deduct, n: a.n + s.net }), { g: 0, d: 0, n: 0 });
    const pub = b.status === 'published';
    app.innerHTML = `<div class="sl">${head('fin')}
      <div class="card"><div class="sl-bh"><div><b>${esc(b.title)} ${esc(thaiMonth(b.period))}</b> ${pub ? '<span class="pill good">เผยแพร่แล้ว</span>' : '<span class="pill warn">ฉบับร่าง · ครูยังไม่เห็น</span>'}
          <div class="small muted">นำเข้าโดย ${esc(b.creator || '-')}${pub ? ` · เผยแพร่โดย ${esc(b.publisher || '-')}` : ''}${b.pay_date ? ` · จ่ายวันที่ ${esc(thaiDate(b.pay_date))}` : ''}</div>
          <div class="small">รายการ: ${b.items.map((i) => `<span class="pill ${i.kind === 'out' ? 'bad' : ''}">${i.kind === 'out' ? '−' : '+'} ${esc(i.name)}</span>`).join(' ')}</div></div>
        <div class="row">${pub ? '<button type="button" class="ghost" id="slUnpub">ยกเลิกการเผยแพร่</button>' : `<button type="button" id="slPub">📢 เผยแพร่ให้ครู ${d.slips.length} คน</button><a class="btn ghost" href="#/salary?t=import">📥 นำเข้าทับ</a><button type="button" class="danger ghost" id="slDel">🗑 ลบชุดนี้</button>`}</div></div></div>
      ${xbar('#slBatch', `สรุป${b.title} ${thaiMonth(b.period)}`)}
      <div class="card" id="slBatch"><b>${esc(b.title)} ${esc(thaiMonth(b.period))} · ${d.slips.length} คน</b><div class="scroll"><table class="sl-list"><thead><tr><th>รหัส</th><th>ชื่อ-สกุล</th><th class="r">รวมรับ</th><th class="r">รวมหัก</th><th class="r">สุทธิ</th><th class="noprint">เปิดดู</th></tr></thead>
        <tbody>${d.slips.map((s) => `<tr data-s="${s.id}"><td>${esc(s.staff_code || '')}</td><td>${esc(s.name)}</td><td class="r">${baht(s.gross)}</td><td class="r">${baht(s.deduct)}</td><td class="r"><b>${baht(s.net)}</b></td><td class="noprint">${s.viewed_at ? '✓' : ''}</td></tr>`).join('')}</tbody>
        <tfoot><tr><th></th><th>รวม</th><th class="r">${baht(sum.g)}</th><th class="r">${baht(sum.d)}</th><th class="r">${baht(sum.n)}</th><th class="noprint"></th></tr></tfoot></table></div></div>
      ${d.missing.length ? `<details class="card"><summary>บุคลากรที่ไม่มีสลิปในชุดนี้ ${d.missing.length} คน</summary><p class="small">${d.missing.map((m) => esc(`${m.staff_code ? m.staff_code + ' ' : ''}${m.name}`)).join(' · ')}</p></details>` : ''}</div>`;
    app.querySelectorAll('[data-s]').forEach((tr) => (tr.onclick = () => { location.hash = `#/salary?s=${tr.dataset.s}&back=${id}`; }));
    const act = async (fn, ok) => { try { await fn(); toast(ok); } catch (e) { toast(e.message); } };
    if ($('#slPub')) $('#slPub').onclick = () => confirm(`เผยแพร่สลิป ${b.title} ${thaiMonth(b.period)} ให้ครู ${d.slips.length} คน และส่งแจ้งเตือน?`)
      && act(() => api('POST', `/api/salary/batches/${id}/publish`, { publish: true }), 'เผยแพร่แล้ว').then(() => batchView(id));
    if ($('#slUnpub')) $('#slUnpub').onclick = () => confirm('ยกเลิกการเผยแพร่? ครูจะไม่เห็นสลิปชุดนี้จนกว่าจะเผยแพร่ใหม่')
      && act(() => api('POST', `/api/salary/batches/${id}/publish`, { publish: false }), 'ยกเลิกการเผยแพร่แล้ว').then(() => batchView(id));
    if ($('#slDel')) $('#slDel').onclick = async () => {
      if (!confirm(`ลบชุด ${b.title} ${thaiMonth(b.period)} (${d.slips.length} คน)? กู้คืนไม่ได้ ต้องนำเข้าไฟล์ใหม่`)) return;
      try { await api('DELETE', `/api/salary/batches/${id}`); toast('ลบแล้ว'); location.hash = '#/salary?t=fin'; } catch (e) { toast(e.message); }
    };
  }
}
