// ธนาคารขยะ (ไม่มีเงิน: ฝากขยะแลกคะแนนความดี · ขยะที่รวบรวมได้บริจาคให้ผู้เก็บขยะ)
//   #/waste                 รับฝาก (ผู้ดูแลธนาคารขยะ)
//   #/waste?t=don           ส่งมอบ/บริจาคให้ผู้เก็บขยะ + ขยะคงเหลือรอส่งมอบ
//   #/waste?t=rep           รายงานรายประเภท / รายห้อง / ฝากมากที่สุด (ผู้ดูแล / ผู้บริหาร)
//   #/waste?t=types         ประเภทขยะ และคะแนนความดีต่อหน่วย
//   #/waste?t=imp           นำเข้ารายการฝากจากไฟล์ (มีไฟล์ตัวอย่าง)
//   #/waste?student=ID      สมุดสะสมของนักเรียน (นักเรียน/ผู้ปกครอง/ครู)
import { downloadCSV } from './reg.js?v=0.4.4';

const num = (n) => Number(n || 0).toLocaleString('th-TH', { maximumFractionDigits: 3 });
const opId = () => 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, thaiTime, xbar, templateBox, readTable, TABLE_ACCEPT, mapRows } = x;
  const roles = () => state.me?.user.roles || [];
  const keeper = () => roles().some((r) => ['admin', 'waste'].includes(r));
  const viewer = () => keeper() || roles().some((r) => ['director', 'deputy'].includes(r));

  pages.waste = async (params) => {
    if (params.get('student')) return account(Number(params.get('student')));
    if (state.me.user.kind !== 'staff') return (location.hash = '#/home');
    const t = params.get('t') || (keeper() ? 'dep' : 'rep');
    const tabs = [...(keeper() ? [['dep', '♻️ รับฝาก']] : []), ...(viewer() ? [['don', '🤝 ส่งมอบ / บริจาค'], ['rep', '📊 รายงาน']] : []), ...(keeper() ? [['types', '🏷️ ประเภทขยะ'], ['imp', '📥 นำเข้า']] : [])];
    if (!tabs.length) { app.innerHTML = '<div class="card empty">สำหรับผู้ดูแลธนาคารขยะ และผู้บริหาร</div>'; return; }
    app.innerHTML = `<div class="ws"><div class="sc-hd"><span class="sc-hi">♻️</span><div><b>ธนาคารขยะ</b><div class="sc-chips"><span>ฝากขยะแลกคะแนนความดี</span><span>บริจาคให้ผู้เก็บขยะ</span></div></div></div>
      <div class="sc-tabs">${tabs.map(([k, l]) => `<a href="#/waste?t=${k}" class="${k === t ? 'on' : ''}">${l}</a>`).join('')}</div><div id="wsBody"></div></div>`;
    const body = $('#wsBody');
    if (t === 'don' && viewer()) return donTab(body);
    if (t === 'rep' && viewer()) return report(body, params);
    if (t === 'types' && keeper()) return typesTab(body);
    if (t === 'imp' && keeper()) return impTab(body);
    if (keeper()) return depTab(body);
    return report(body, params);
  };

  const typeInputs = (T, sub) => `<div class="ws-types">${T.map((t) => `<label class="ws-t"><span class="ws-ic">${esc(t.icon)}</span><span class="ws-tn"><b>${esc(t.name)}</b><small>${sub(t)}</small></span>
      <input type="number" inputmode="decimal" min="0" max="100000" step="0.01" data-id="${t.id}" placeholder="0"><span class="ws-u">${esc(t.unit)}</span></label>`).join('') || '<p class="muted">ยังไม่มีประเภทขยะ ตั้งค่าที่แท็บ "ประเภทขยะ"</p>'}</div>`;

  // ---------- รับฝาก ----------
  async function depTab(body) {
    const { types, max_points } = await GET('/api/waste/types');
    const T = types.filter((t) => t.enabled);
    let stu = null;
    body.innerHTML = `<div class="card ws-dep"><label>ค้นหานักเรียน (เลขประจำตัว / ชื่อ / ชื่อเล่น)</label>
        <form class="ws-q" id="wsQf"><input type="search" id="wsQ" inputmode="search" autocomplete="off" placeholder="เช่น 20534" autofocus><button type="submit">ค้นหา</button></form>
        <div id="wsFound"></div><div id="wsStu"></div>
        <div id="wsForm" hidden>${typeInputs(T, (t) => `${num(t.points)} คะแนน/${esc(t.unit)}`)}
          <input id="wsNote" maxlength="200" placeholder="หมายเหตุ (ถ้ามี)">
          <div class="ws-total"><span>คะแนนความดีที่จะได้ <b id="wsPts">0</b></span></div>
          <div class="actions"><span class="sp"></span><button type="button" id="wsSave">บันทึกการฝาก</button></div></div></div>
      <div class="section-t">รายการวันนี้</div><div class="card" id="wsToday"></div>`;
    const inputs = () => [...body.querySelectorAll('.ws-types input')];
    const calc = () => {
      let p = 0;
      for (const i of inputs()) p += (Number(i.value) || 0) * T.find((z) => z.id === Number(i.dataset.id)).points;
      $('#wsPts').textContent = Math.min(max_points, Math.round(p)) + (Math.round(p) > max_points ? ` (สูงสุด ${max_points} ต่อครั้ง)` : '');
    };
    inputs().forEach((i) => (i.oninput = calc));
    const choose = (s) => {
      stu = s;
      $('#wsFound').innerHTML = '';
      $('#wsStu').innerHTML = `<div class="ws-who"><div><b>${esc(s.name)}</b><small class="muted">${esc(s.code)} · ${esc(s.room || '')}${s.no ? ` เลขที่ ${s.no}` : ''}</small></div>
        <a class="ws-bal" href="#/waste?student=${s.id}"><small>คะแนนจากธนาคารขยะ ภาคเรียนนี้</small><b>+${s.points}</b><small>สมุดสะสม ›</small></a></div>`;
      $('#wsForm').hidden = false;
      inputs()[0]?.focus();
    };
    $('#wsQf').onsubmit = async (e) => {
      e.preventDefault();
      const q = $('#wsQ').value.trim();
      if (q.length < 2) return;
      try {
        const { rows } = await GET(`/api/waste/lookup?q=${encodeURIComponent(q)}`);
        if (rows.length === 1 || (rows[0] && rows[0].code === q)) return choose(rows[0]);
        $('#wsFound').innerHTML = rows.length ? `<div class="ws-list">${rows.map((r, i) => `<button type="button" class="soft" data-i="${i}">${esc(r.name)} <small>${esc(r.code)} · ${esc(r.room)}</small></button>`).join('')}</div>` : '<p class="muted">ไม่พบนักเรียน</p>';
        $('#wsFound').querySelectorAll('button').forEach((b) => (b.onclick = () => choose(rows[b.dataset.i])));
      } catch (er) { toast(er.message); }
    };
    $('#wsSave').onclick = async () => {
      if (!stu) return;
      const items = inputs().filter((i) => Number(i.value) > 0).map((i) => ({ type_id: Number(i.dataset.id), qty: Number(i.value) }));
      if (!items.length) return toast('ใส่ปริมาณขยะอย่างน้อย 1 ประเภท');
      try {
        const r = await api('POST', '/api/waste/deposit', { student_id: stu.id, items, note: $('#wsNote').value, op_id: opId() });
        toast(`บันทึกแล้ว ${stu.name} +${r.points} คะแนนความดี`);
        inputs().forEach((i) => (i.value = ''));
        $('#wsNote').value = '';
        $('#wsForm').hidden = true; $('#wsStu').innerHTML = ''; stu = null;
        $('#wsQ').value = ''; $('#wsQ').focus();
        calc(); drawToday();
      } catch (er) { toast(er.message); }
    };
    const drawToday = async () => {
      const { rows } = await GET(`/api/waste/recent?date=${todayTH()}`);
      const ok = rows.filter((r) => r.status === 'ok');
      const kg = ok.filter((r) => r.unit === 'กก.').reduce((a, r) => a + r.qty, 0);
      $('#wsToday').innerHTML = rows.length ? `<div class="hr-sum"><span>นักเรียน <b>${new Set(ok.map((r) => r.sid)).size}</b> คน</span><span>รวม <b>${num(kg)}</b> กก.</span><span>คะแนนความดี <b>+${ok.reduce((a, r) => a + r.points, 0)}</b></span></div>
        <div class="scroll"><table class="hr-tb"><tbody>${rows.map((r, i) => `<tr class="${r.status === 'void' ? 'ws-void' : ''}"><td class="small muted">${esc(thaiTime(r.created_at))}</td><td class="l"><a href="#/waste?student=${r.sid}">${esc(r.name)}</a><br><small class="muted">${esc(r.code)}</small></td>
          <td class="l">${esc(r.type_name)} ${num(r.qty)} ${esc(r.unit)}</td><td>${r.points ? `+${r.points}` : ''}</td>
          <td>${r.status === 'void' ? '<span class="pill">ยกเลิก</span>' : rows.findIndex((z) => z.batch === r.batch) === i ? `<button type="button" class="ghost sm ws-v" data-id="${r.id}">ยกเลิก</button>` : ''}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted small">ยังไม่มีรายการวันนี้</p>';
      $('#wsToday').querySelectorAll('.ws-v').forEach((b) => (b.onclick = async () => {
        if (!confirm('ยกเลิกการฝากครั้งนี้ทั้งครั้ง? คะแนนความดีที่ได้จะถูกยกเลิกด้วย')) return;
        try { await api('POST', `/api/waste/${b.dataset.id}/void`, {}); toast('ยกเลิกแล้ว'); drawToday(); } catch (er) { toast(er.message); }
      }));
    };
    drawToday();
  }

  // ---------- ส่งมอบ / บริจาค ----------
  async function donTab(body) {
    const [{ types }, d] = await Promise.all([GET('/api/waste/types'), GET('/api/waste/donations')]);
    const left = new Map(d.stock.map((s) => [s.name, s]));
    const groups = [];
    for (const r of d.rows) { const g = groups.find((z) => z.batch === r.batch); if (g) g.items.push(r); else groups.push({ ...r, items: [r] }); }
    const T = types.filter((t) => t.enabled || left.get(t.name)?.left);
    body.innerHTML = `<div class="card" id="wsStock"><b>ขยะคงเหลือรอส่งมอบ</b><div class="scroll"><table class="hr-tb"><thead><tr><th class="l">ประเภท</th><th class="r">รับฝากทั้งหมด</th><th class="r">ส่งมอบแล้ว</th><th class="r">คงเหลือ</th></tr></thead>
        <tbody>${d.stock.map((s) => `<tr><td class="l">${esc(s.name)}</td><td class="r">${num(s.received)} ${esc(s.unit)}</td><td class="r">${num(s.donated)} ${esc(s.unit)}</td><td class="r"><b>${num(s.left)}</b> ${esc(s.unit)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">ยังไม่มีการรับฝาก</td></tr>'}</tbody></table></div></div>
      ${d.can_keep ? `<details class="card" ${d.stock.some((s) => s.left > 0) ? 'open' : ''}><summary><b>บันทึกการส่งมอบ / บริจาคให้ผู้เก็บขยะ</b></summary>
        <form id="wsDon"><div class="row"><div><label>ผู้รับ</label><input name="recipient" maxlength="80" required placeholder="เช่น ลุงสมชาย (ซาเล้ง)"></div><div><label>วันที่</label><input type="date" name="date" value="${todayTH()}" max="${todayTH()}"></div></div>
          ${typeInputs(T, (t) => `คงเหลือ ${num(left.get(t.name)?.left || 0)} ${esc(t.unit)}`)}
          <input name="note" maxlength="200" placeholder="หมายเหตุ (ถ้ามี)"><div class="actions"><button type="button" class="ghost" id="wsAllLeft">ใส่ยอดคงเหลือทั้งหมด</button><span class="sp"></span><button type="submit">บันทึกการส่งมอบ</button></div></form></details>` : ''}
      <div class="section-t">ประวัติการส่งมอบ</div>
      <div class="card" id="wsDonList">${groups.map((g) => `<div class="ws-don ${g.status === 'void' ? 'ws-void' : ''}"><div class="ws-dh"><b>${esc(g.recipient)}</b><small class="muted">${esc(thaiDate(g.on_date))}${g.by ? ` · บันทึกโดย ${esc(g.by)}` : ''}</small>
          ${g.status === 'void' ? '<span class="pill">ยกเลิก</span>' : d.can_keep ? `<button type="button" class="ghost sm ws-dv noexport" data-id="${g.id}">ยกเลิก</button>` : ''}</div>
          <div class="ws-chips">${g.items.map((r) => `<span>${esc(r.type_name)} <b>${num(r.qty)}</b> ${esc(r.unit)}</span>`).join('')}</div>${g.note ? `<small class="muted">${esc(g.note)}</small>` : ''}</div>`).join('') || '<p class="muted small">ยังไม่มีการส่งมอบ</p>'}</div>
      ${xbar('#wsDonList', 'ประวัติการส่งมอบขยะ')}`;
    const f = $('#wsDon');
    if (f) {
      $('#wsAllLeft').onclick = () => f.querySelectorAll('.ws-types input').forEach((i) => { const t = T.find((z) => z.id === Number(i.dataset.id)); const l = left.get(t.name)?.left || 0; i.value = l > 0 ? l : ''; });
      f.onsubmit = async (e) => {
        e.preventDefault();
        const items = [...f.querySelectorAll('.ws-types input')].filter((i) => Number(i.value) > 0).map((i) => ({ type_id: Number(i.dataset.id), qty: Number(i.value) }));
        if (!items.length) return toast('ใส่ปริมาณที่ส่งมอบอย่างน้อย 1 ประเภท');
        try { await api('POST', '/api/waste/donations', { recipient: f.recipient.value, date: f.date.value, note: f.note.value, items }); toast('บันทึกการส่งมอบแล้ว'); donTab(body); } catch (er) { toast(er.message); }
      };
    }
    body.querySelectorAll('.ws-dv').forEach((b) => (b.onclick = async () => {
      if (!confirm('ยกเลิกการส่งมอบครั้งนี้?')) return;
      try { await api('POST', `/api/waste/donations/${b.dataset.id}/void`, {}); toast('ยกเลิกแล้ว'); donTab(body); } catch (er) { toast(er.message); }
    }));
  }

  // ---------- สมุดสะสม ----------
  async function account(sid) {
    const d = await GET(`/api/waste/account?student=${sid}`);
    const s = d.student;
    app.innerHTML = `<div class="ws"><div class="card ws-book" id="wsBook"><div class="ws-bh"><span class="sc-hi">♻️</span><div><b>สมุดสะสมธนาคารขยะ</b><small class="muted">${esc(s.name)} · ${esc(s.code)}${s.room ? ` · ${esc(s.room)}` : ''}</small></div></div>
        <div class="ws-kpi"><div><small>คะแนนความดี ภาคเรียนนี้</small><b>+${d.points_term}</b><small>คะแนน</small></div><div><small>คะแนนสะสมทั้งหมด</small><b>+${d.points_all}</b><small>คะแนน</small></div>
          <div><small>นำขยะมาฝาก</small><b>${d.times}</b><small>ครั้ง</small></div></div>
        ${d.by_type.length ? `<div class="ws-chips">${d.by_type.map((t) => `<span>${esc(t.name)} <b>${num(t.qty)}</b> ${esc(t.unit)}</span>`).join('')}</div>` : ''}
        <div class="scroll"><table class="hr-tb ws-tx"><thead><tr><th class="l">วันที่</th><th class="l">ขยะที่ฝาก</th><th class="r">ปริมาณ</th><th>คะแนน</th></tr></thead><tbody>
          ${d.rows.map((t) => `<tr class="${t.status === 'void' ? 'ws-void' : ''}"><td class="l small">${esc(thaiDate(t.on_date))}</td><td class="l">${esc(t.type_name)}${t.note ? `<br><small class="muted">${esc(t.note)}</small>` : ''}${t.status === 'void' ? ' <span class="pill">ยกเลิก</span>' : ''}</td>
            <td class="r">${num(t.qty)} ${esc(t.unit)}</td><td>${t.points ? `+${t.points}` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">ยังไม่มีรายการ</td></tr>'}</tbody></table></div>
        <p class="tiny muted">ขยะที่นักเรียนนำมาฝาก โรงเรียนรวบรวมบริจาคให้ผู้เก็บขยะ · คะแนนเข้าธนาคารความดีอัตโนมัติ</p></div>
      ${xbar('#wsBook', `สมุดสะสมธนาคารขยะ ${s.code}`)}
      ${d.can_keep ? '<a class="btn ghost" href="#/waste">‹ กลับหน้ารับฝาก</a>' : ''}</div>`;
  }

  // ---------- รายงาน ----------
  async function report(body, params) {
    const qs = `${params.get('from') ? `&from=${params.get('from')}` : ''}${params.get('to') ? `&to=${params.get('to')}` : ''}`;
    const d = await GET(`/api/waste/report?x=1${qs}`);
    const tt = d.total;
    body.innerHTML = `<form class="hr-rng noprint" id="wsRng"><label>ตั้งแต่ <input type="date" name="from" value="${d.from}"></label><label>ถึง <input type="date" name="to" value="${d.to}"></label><button type="submit" class="ghost sm">ดู</button>
        <button type="button" class="ghost sm" id="wsCsv">⬇️ CSV รายห้อง</button></form>
      <div id="wsRep"><div class="ws-kpi"><div><small>ขยะที่รับฝาก</small><b>${num(tt.kg)}</b><small>กก. · ${tt.times} ครั้ง · ${tt.days} วัน</small></div>
          <div><small>นักเรียนที่ร่วม</small><b>${tt.students}</b><small>คน</small></div><div><small>คะแนนความดีที่ได้</small><b>+${tt.points}</b><small>คะแนน</small></div>
          <div><small>บริจาคให้ผู้เก็บขยะ</small><b>${num(d.donated.kg)}</b><small>กก. · ${d.donated.times} ครั้ง</small></div></div>
        <div class="card"><b>แยกตามประเภทขยะ</b><div class="scroll"><table class="hr-tb"><thead><tr><th class="l">ประเภท</th><th class="r">ปริมาณ</th><th>นักเรียน</th></tr></thead>
          <tbody>${d.by_type.map((t) => `<tr><td class="l">${esc(t.name)}</td><td class="r">${num(t.qty)} ${esc(t.unit)}</td><td>${t.students}</td></tr>`).join('') || '<tr><td colspan="3" class="muted">ยังไม่มีการฝาก</td></tr>'}</tbody></table></div></div>
        <div class="card"><b>แยกตามห้องเรียน</b><div class="scroll"><table class="hr-tb"><thead><tr><th class="l">ห้อง</th><th class="r">น้ำหนัก (กก.)</th><th>ครั้ง</th><th>นักเรียน</th><th>คะแนน</th></tr></thead>
          <tbody>${d.by_room.map((r) => `<tr><td class="l">${esc(r.room)}</td><td class="r">${num(r.kg)}</td><td>${r.times}</td><td>${r.students}</td><td>+${r.points}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">-</td></tr>'}</tbody></table></div></div>
        <div class="card"><b>นักเรียนที่นำขยะมาฝากมากที่สุด 20 อันดับ</b><div class="scroll"><table class="hr-tb"><thead><tr><th>#</th><th class="l">ชื่อ</th><th class="l">ห้อง</th><th class="r">กก.</th><th>ครั้ง</th><th>คะแนน</th></tr></thead>
          <tbody>${d.top.map((r, i) => `<tr><td>${i + 1}</td><td class="l"><a href="#/waste?student=${r.id}">${esc(r.name)}</a></td><td class="l">${esc(r.room || '')}</td><td class="r">${num(r.kg)}</td><td>${r.times}</td><td>+${r.points}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">-</td></tr>'}</tbody></table></div></div>
        <p class="tiny muted">${thaiDate(d.from)} – ${thaiDate(d.to)}</p></div>${xbar('#wsRep', `รายงานธนาคารขยะ ${d.from} ถึง ${d.to}`)}`;
    const f = $('#wsRng');
    f.onsubmit = (e) => { e.preventDefault(); location.hash = `#/waste?t=rep&from=${f.from.value}&to=${f.to.value}`; };
    $('#wsCsv').onclick = () => downloadCSV(`ธนาคารขยะ รายห้อง ${d.from} ถึง ${d.to}`, [['ห้อง', 'น้ำหนัก (กก.)', 'ครั้ง', 'นักเรียน', 'คะแนนความดี'], ...d.by_room.map((r) => [r.room, r.kg, r.times, r.students, r.points])]);
  }

  // ---------- ประเภทขยะ ----------
  async function typesTab(body) {
    const { types, max_points } = await GET('/api/waste/types');
    const tl = types.map((t) => ({ ...t }));
    const draw = () => {
      body.innerHTML = `<div class="card"><b>ประเภทขยะ และคะแนนความดีต่อหน่วย</b><p class="small muted">คะแนนความดีต่อการฝาก 1 ครั้งสูงสุด ${max_points} คะแนน · ปิดใช้งานแทนการลบ เพื่อเก็บประวัติเดิม</p>
        <div class="scroll"><table class="hr-tb ws-ed"><thead><tr><th></th><th class="l">ชื่อ</th><th>หน่วย</th><th>คะแนน/หน่วย</th><th>ใช้งาน</th></tr></thead><tbody>
        ${tl.map((t, i) => `<tr><td><input data-i="${i}" data-k="icon" value="${esc(t.icon)}" maxlength="4" class="ws-icn"></td><td><input data-i="${i}" data-k="name" value="${esc(t.name)}"></td>
          <td><input data-i="${i}" data-k="unit" value="${esc(t.unit)}" maxlength="12"></td>
          <td><input type="number" step="0.1" min="0" data-i="${i}" data-k="points" value="${t.points}"></td><td><input type="checkbox" data-i="${i}" data-k="enabled" ${t.enabled ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>
        <div class="actions"><button type="button" class="ghost" id="wsAdd">+ เพิ่มประเภท</button><span class="sp"></span><button type="button" id="wsSaveT">บันทึก</button></div></div>`;
      body.querySelectorAll('.ws-ed input').forEach((el) => (el.onchange = () => { tl[el.dataset.i][el.dataset.k] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value; }));
      $('#wsAdd').onclick = () => { tl.push({ icon: '♻️', name: '', unit: 'กก.', points: 1, enabled: 1 }); draw(); };
      $('#wsSaveT').onclick = async () => {
        try { await api('PUT', '/api/waste/types', { types: tl.filter((t) => t.id || String(t.name).trim()) }); toast('บันทึกแล้ว'); typesTab(body); } catch (e) { toast(e.message); }
      };
    };
    draw();
  }

  // ---------- นำเข้า ----------
  async function impTab(body) {
    body.innerHTML = `<div class="card"><b>นำเข้ารายการฝากจากไฟล์</b><p class="small muted">เหมาะกับการรับฝากเป็นห้อง แล้วกรอกน้ำหนักใน Excel ภายหลัง · ชื่อประเภทต้องตรงกับแท็บ "ประเภทขยะ"</p>
      ${templateBox('waste')}<input type="file" id="wsF" accept="${TABLE_ACCEPT}"><div id="wsOut"></div></div>`;
    $('#wsF').onchange = async (ev) => {
      const out = $('#wsOut');
      const f = ev.target.files[0];
      if (!f) return;
      let rows;
      try { rows = mapRows(await readTable(f), { code: ['เลขประจำตัว', 'เลขประจำตัวนักเรียน', 'รหัสนักเรียน', 'code'], type: ['ประเภทขยะ', 'ประเภท', 'ขยะ', 'type'], qty: ['ปริมาณ', 'น้ำหนัก', 'จำนวน', 'qty'], date: ['วันที่', 'date'] }).filter((r) => r.code || r.qty); }
      catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      if (!rows.length) { out.innerHTML = '<p class="err">ไม่พบข้อมูล ตรวจหัวตาราง เลขประจำตัว · ประเภทขยะ · ปริมาณ</p>'; return; }
      try {
        const chk = await api('POST', '/api/waste/import', { rows, dry_run: true });
        if (!chk.ok) { out.innerHTML = `<p class="err">พบปัญหา ${chk.error_count} แถว แก้ในไฟล์แล้วเลือกใหม่</p><ul class="small">${chk.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`; return; }
        out.innerHTML = `<p>พร้อมนำเข้า <b>${chk.lines}</b> แถว (${chk.deposits} ครั้งฝาก)</p><button type="button" id="wsGo">นำเข้า</button>`;
        $('#wsGo').onclick = async () => {
          try { const r = await api('POST', '/api/waste/import', { rows }); out.innerHTML = `<p class="good-t">นำเข้าแล้ว ${r.deposits} ครั้งฝาก · +${r.points} คะแนนความดี</p>`; ev.target.value = ''; } catch (e) { toast(e.message); }
        };
      } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    };
  }
}
