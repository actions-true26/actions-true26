// หัวใจครู — คะแนนการปฏิบัติหน้าที่ + เวรครู
//   #/heart              ของฉัน: หัวใจ · เช็คชื่อรายคาบ · เข้าแถว · เวร · ลงเวรวันนี้
//   #/heart?t=today      เวรวันนี้ (ทุกคนดูได้ · งานเวร/ผู้บริหารลงแทนได้)
//   #/heart?t=roster     จัดตารางเวร + ประเภทเวร + นำเข้า (งานเวร)
//   #/heart?t=all        สรุปหัวใจครูทุกคน (งานเวร / ผู้บริหาร)
import { downloadCSV } from './reg.js?v=0.4.4';

const DAY = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];
const ST = { done: ['มาปฏิบัติ', 'good'], absent: ['ไม่มา', 'bad'], leave: ['ลา/ราชการ', 'info'], swap: ['แลกเวร/มีผู้แทน', 'warn'] };
const wdOf = (d) => ((new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;
export const hearts = (h) => {
  if (h == null) return '<span class="hr-hearts muted small">ยังไม่มีข้อมูล</span>';
  let s = '';
  for (let i = 1; i <= 5; i++) s += `<i class="${h >= i ? 'f' : h >= i - 0.5 ? 'h' : ''}">♥</i>`;
  return `<span class="hr-hearts" title="${h} ดวง">${s}</span>`;
};
const pctTxt = (v) => (v == null ? '–' : `${v}%`);
const bar = (v) => `<span class="hr-bar"><i style="width:${v == null ? 0 : Math.min(100, v)}%" class="${v == null ? '' : v >= 90 ? 'g' : v >= 70 ? 'w' : 'b'}"></i></span>`;

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, xbar, templateBox, readTable, TABLE_ACCEPT, mapRows } = x;
  const roles = () => state.me?.user.roles || [];
  const mgr = () => roles().some((r) => ['admin', 'duty', 'director', 'deputy'].includes(r));
  const editor = () => roles().some((r) => ['admin', 'duty', 'director'].includes(r));

  pages.heart = async (params) => {
    const t = params.get('t') || 'me';
    const tabs = [['me', '💗 ของฉัน'], ['today', '🗓️ เวรวันนี้'], ...(mgr() ? [['all', '📊 สรุปทุกคน'], ['roster', '🧭 จัดตารางเวร']] : [])];
    app.innerHTML = `<div class="hr"><div class="sc-hd"><span class="sc-hi">💗</span><div><b>หัวใจครู</b><div class="sc-chips"><span>เช็คชื่อรายคาบ</span><span>เข้าแถว</span><span>เวรครู</span></div></div></div>
      <div class="sc-tabs">${tabs.map(([k, l]) => `<a href="#/heart?t=${k}" class="${k === t ? 'on' : ''}">${l}</a>`).join('')}</div><div id="hrBody"></div></div>`;
    const body = $('#hrBody');
    if (t === 'today') return todayTab(body, params);
    if (t === 'all' && mgr()) return allTab(body, params);
    if (t === 'roster' && mgr()) return rosterTab(body);
    return meTab(body, params);
  };

  const rangeBar = (d, tab) => `<form class="hr-rng noprint" id="hrRng"><label>ตั้งแต่ <input type="date" name="from" value="${d.from}" min="${d.term.starts_on}"></label>
    <label>ถึง <input type="date" name="to" value="${d.to}" max="${todayTH()}"></label><button type="submit" class="ghost sm">ดู</button>
    <span class="muted small">วันเปิดเรียน ${d.days} วัน</span></form>`;
  const bindRange = (tab) => { const f = $('#hrRng'); if (f) f.onsubmit = (e) => { e.preventDefault(); location.hash = `#/heart?t=${tab}&from=${f.from.value}&to=${f.to.value}`; }; };
  const q = (params) => `${params.get('from') ? `&from=${params.get('from')}` : ''}${params.get('to') ? `&to=${params.get('to')}` : ''}`;

  // ---------- ของฉัน ----------
  async function meTab(body, params) {
    const d = await GET(`/api/heart?x=1${q(params)}`);
    if (!d.term) { body.innerHTML = '<div class="card empty">ยังไม่มีภาคเรียนปัจจุบัน</div>'; return; }
    const m = d.me;
    const today = todayTH();
    const mine = d.my_duties.filter((r) => r.weekday === wdOf(today));
    const checked = new Map(d.my_checks.filter((c) => c.on_date === today).map((c) => [c.name, c]));
    const part = (k, label, a, b, extra) => `<div class="hr-part"><div class="hr-pl"><b>${label}</b><span class="small muted">น้ำหนัก ${d.weights[k]}%</span></div>
      ${bar(m?.pct[k])}<div class="hr-pv"><b>${pctTxt(m?.pct[k])}</b><small>${m?.pct[k] == null ? 'ไม่มีงานด้านนี้' : `${a}/${b}`}${extra || ''}</small></div></div>`;
    body.innerHTML = `${rangeBar(d, 'me')}
      <div class="card hr-me" id="hrMe"><div class="hr-big">${hearts(m?.hearts)}<div><b class="hr-score">${m?.score ?? '–'}</b><small>คะแนนหัวใจ (เต็ม 100)</small></div></div>
        ${m ? `${part('period', 'เช็คชื่อรายคาบ', m.done, m.sched - m.leave - m.subbed, m.leave || m.subbed ? ` · ลา ${m.leave} · มีผู้สอนแทน ${m.subbed}` : '')}
        ${part('hr', 'เช็คเข้าแถวห้องประจำชั้น', m.hrDone, m.hrNeed - m.hrLeave, m.rooms ? ` · ${esc(m.rooms)}` : '')}
        ${part('duty', 'อยู่เวร', m.duty.done, m.duty.need - m.duty.excused, m.duty.excused ? ` · ลา/แลก ${m.duty.excused}` : '')}
        <div class="hr-extra"><span>🤝 สอนแทนให้เพื่อนครู <b>${m.subFor}</b> คาบ</span><span>⭐ ให้ความดีนักเรียน <b>${m.good}</b> ครั้ง</span></div>` : '<p class="muted">ยังไม่มีข้อมูลการสอน ห้องประจำชั้น หรือเวรของท่านในช่วงนี้</p>'}
        <p class="tiny muted">${thaiDate(d.from)} – ${thaiDate(d.to)} · หัวใจ 5 ดวง = 100 คะแนน · คิดเฉพาะด้านที่ท่านมีงาน</p></div>${xbar('#hrMe', 'หัวใจครู ของฉัน')}
      <div class="section-t">เวรวันนี้</div>
      ${mine.length ? mine.map((r) => { const c = checked.get(r.name); return `<div class="card hr-duty"><div><b>${esc(r.name)}</b><small class="muted">${esc([r.place, r.starts && `${r.starts}–${r.ends || ''}`].filter(Boolean).join(' · '))}</small></div>
          ${c ? `<span class="pill ${ST[c.status][1]}">${ST[c.status][0]}${c.at_time ? ` ${c.at_time} น.` : ''}</span>` : `<button type="button" class="hr-in" data-d="${r.duty_id}">✋ ลงเวร</button>`}</div>`; }).join('')
        : '<div class="card empty small">วันนี้ท่านไม่มีเวร</div>'}
      <div class="section-t">ตารางเวรของฉัน</div>
      <div class="card">${d.my_duties.length ? `<table class="hr-tb"><tbody>${d.my_duties.map((r) => `<tr><td class="l"><b>${DAY[r.weekday]}</b></td><td class="l">${esc(r.name)}</td><td class="small muted">${esc(r.place || '')} ${esc(r.starts || '')}${r.ends ? '–' + esc(r.ends) : ''}</td></tr>`).join('')}</tbody></table>` : '<p class="muted small">ยังไม่มีเวรในภาคเรียนนี้</p>'}</div>
      ${d.my_checks.length ? `<div class="section-t">ประวัติการลงเวร</div><div class="card"><div class="scroll"><table class="hr-tb"><tbody>${d.my_checks.map((c) => `<tr><td class="l small">${thaiDate(c.on_date)}</td><td class="l">${esc(c.name)}</td><td><span class="pill ${ST[c.status][1]}">${ST[c.status][0]}</span></td><td class="small muted">${esc(c.at_time || '')}${c.note ? ' · ' + esc(c.note) : ''}</td></tr>`).join('')}</tbody></table></div></div>` : ''}`;
    bindRange('me');
    body.querySelectorAll('.hr-in').forEach((b) => (b.onclick = async () => {
      try { await api('POST', '/api/duty/check', { duty_id: Number(b.dataset.d), status: 'done' }); toast('ลงเวรแล้ว ขอบคุณครับ'); meTab(body, params); } catch (e) { toast(e.message); }
    }));
  }

  // ---------- เวรวันนี้ ----------
  async function todayTab(body, params) {
    const date = params.get('date') || todayTH();
    const d = await GET(`/api/duty/day?date=${date}`);
    const me = state.me.user.id;
    const groups = new Map();
    for (const r of d.rows) (groups.get(r.duty_id) || groups.set(r.duty_id, { ...r, list: [] }).get(r.duty_id)).list.push(r);
    const done = d.rows.filter((r) => r.status === 'done').length;
    body.innerHTML = `<div class="hr-rng noprint"><label>วันที่ <input type="date" id="hrDate" value="${date}" max="${d.today}"></label>
        <span class="muted small">${DAY[d.weekday]}${d.holiday ? ` · <b class="warn-t">${esc(d.holiday)}</b>` : ''} · ลงเวรแล้ว ${done}/${d.rows.length}</span></div>
      <div id="hrDay">${[...groups.values()].map((g) => `<div class="card hr-g"><div class="hr-gh"><b>${esc(g.name)}</b><small class="muted">${esc([g.place, g.starts && `${g.starts}–${g.ends || ''}`].filter(Boolean).join(' · '))}</small></div>
        ${g.list.map((r) => `<div class="hr-row"><div class="hr-who"><b>${esc(r.teacher)}</b><small class="muted">${esc(r.code || '')}${r.on_leave ? ` · <span class="info-t">${esc(r.on_leave)} (อนุมัติแล้ว)</span>` : ''}${r.checked_by && r.status ? ` · บันทึกโดย ${esc(r.checked_by)}` : ''}${r.note ? ` · ${esc(r.note)}` : ''}</small></div>
          ${d.can_manage ? `<div class="hr-sts">${Object.entries(ST).map(([k, [l, c]]) => `<button type="button" class="hr-st s-${c} ${r.status === k ? 'on' : ''}" data-u="${r.user_id}" data-d="${r.duty_id}" data-s="${k}">${l}${k === 'done' && r.status === 'done' && r.at_time ? ` ${r.at_time}` : ''}</button>`).join('')}</div>`
            : r.status ? `<span class="pill ${ST[r.status][1]}">${ST[r.status][0]}${r.at_time ? ` ${r.at_time}` : ''}</span>`
            : r.user_id === me && date === d.today ? `<button type="button" class="hr-in" data-d="${r.duty_id}">✋ ลงเวร</button>` : '<span class="pill">ยังไม่ลงเวร</span>'}</div>`).join('')}</div>`).join('')
      || `<div class="card empty">${d.holiday ? 'วันหยุด' : 'ไม่มีเวรในวันนี้'}${mgr() ? ' · <a href="#/heart?t=roster">จัดตารางเวร ›</a>' : ''}</div>`}</div>
      ${d.rows.length ? xbar('#hrDay', `เวรครู ${thaiDate(date)}`) : ''}`;
    $('#hrDate').onchange = (e) => { location.hash = `#/heart?t=today&date=${e.target.value}`; };
    body.querySelectorAll('.hr-in').forEach((b) => (b.onclick = async () => {
      try { await api('POST', '/api/duty/check', { duty_id: Number(b.dataset.d), status: 'done' }); toast('ลงเวรแล้ว'); todayTab(body, params); } catch (e) { toast(e.message); }
    }));
    body.querySelectorAll('.hr-st').forEach((b) => (b.onclick = async () => {
      const on = b.classList.contains('on');
      let note = null;
      if (!on && (b.dataset.s === 'swap' || b.dataset.s === 'absent')) { note = prompt(b.dataset.s === 'swap' ? 'แลกเวรกับใคร / ผู้ปฏิบัติแทน' : 'หมายเหตุ (ถ้ามี)', ''); if (note === null) return; }
      try { await api('POST', '/api/duty/check', { date, duty_id: Number(b.dataset.d), user_id: Number(b.dataset.u), status: on ? null : b.dataset.s, note }); todayTab(body, params); } catch (e) { toast(e.message); }
    }));
  }

  // ---------- สรุปทุกคน ----------
  async function allTab(body, params) {
    const d = await GET(`/api/heart?all=1${q(params)}`);
    if (!d.term) { body.innerHTML = '<div class="card empty">ยังไม่มีภาคเรียนปัจจุบัน</div>'; return; }
    const grps = [...new Set(d.rows.map((r) => r.grp || 'ไม่ระบุกลุ่มสาระ'))].sort();
    let grp = '', sort = 'score';
    const draw = () => {
      const rows = d.rows.filter((r) => !grp || (r.grp || 'ไม่ระบุกลุ่มสาระ') === grp)
        .sort((a, b) => (sort === 'name' ? String(a.code).localeCompare(String(b.code)) : (b.score ?? -1) - (a.score ?? -1)));
      const avg = rows.filter((r) => r.score != null);
      $('#hrAll').innerHTML = `<div class="hr-sum"><span>ครู <b>${rows.length}</b> คน</span><span>เฉลี่ย <b>${avg.length ? (avg.reduce((a, r) => a + r.score, 0) / avg.length).toFixed(1) : '–'}</b></span>
          <span>5 ดวง <b>${rows.filter((r) => r.hearts === 5).length}</b></span><span>ต่ำกว่า 3 ดวง <b class="bad-t">${rows.filter((r) => r.hearts != null && r.hearts < 3).length}</b></span></div>
        <div class="scroll"><table class="hr-tb hr-all"><thead><tr><th>#</th><th class="l">ครู</th><th>หัวใจ</th><th>คะแนน</th><th>รายคาบ</th><th>เข้าแถว</th><th>เวร</th><th>สอนแทน</th><th>ให้ความดี</th></tr></thead>
        <tbody>${rows.map((r, i) => `<tr><td class="muted">${i + 1}</td><td class="l"><b>${esc(r.name)}</b><br><small class="muted">${esc(r.code || '')} · ${esc(r.grp || '')}</small></td>
          <td>${hearts(r.hearts)}</td><td><b>${r.score ?? '–'}</b></td>
          <td>${pctTxt(r.pct.period)}<br><small class="muted">${r.sched ? `${r.done}/${r.sched - r.leave - r.subbed}` : ''}</small></td>
          <td>${pctTxt(r.pct.hr)}<br><small class="muted">${r.hrNeed ? `${r.hrDone}/${r.hrNeed - r.hrLeave}` : ''}</small></td>
          <td>${pctTxt(r.pct.duty)}<br><small class="muted">${r.duty.need ? `${r.duty.done}/${r.duty.need - r.duty.excused}` : ''}</small></td>
          <td>${r.subFor || ''}</td><td>${r.good || ''}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">ไม่มีข้อมูล</td></tr>'}</tbody></table></div>
        <p class="tiny muted">${thaiDate(d.from)} – ${thaiDate(d.to)} · น้ำหนัก รายคาบ ${d.weights.period}% · เข้าแถว ${d.weights.hr}% · เวร ${d.weights.duty}% (คิดเฉพาะด้านที่ครูมีงาน)</p>`;
      return rows;
    };
    body.innerHTML = `${rangeBar(d, 'all')}<div class="hr-flt noprint"><select id="hrGrp"><option value="">ทุกกลุ่มสาระ</option>${grps.map((g) => `<option>${esc(g)}</option>`).join('')}</select>
        <select id="hrSort"><option value="score">เรียงตามคะแนน</option><option value="name">เรียงตามรหัสครู</option></select><button type="button" class="ghost sm" id="hrCsv">⬇️ CSV</button></div>
      <div class="card" id="hrAll"></div>${xbar('#hrAll', 'สรุปหัวใจครู')}`;
    bindRange('all');
    draw();
    $('#hrGrp').onchange = (e) => { grp = e.target.value; draw(); };
    $('#hrSort').onchange = (e) => { sort = e.target.value; draw(); };
    $('#hrCsv').onclick = () => downloadCSV(`หัวใจครู ${d.from} ถึง ${d.to}`, [['รหัสครู', 'ชื่อ', 'กลุ่มสาระ', 'คะแนน', 'หัวใจ', 'เช็คชื่อรายคาบ %', 'เช็คแล้ว', 'ต้องเช็ค', 'เข้าแถว %', 'เวร %', 'อยู่เวร', 'ต้องอยู่เวร', 'สอนแทน (คาบ)', 'ให้ความดี (ครั้ง)'],
      ...draw().map((r) => [r.code, r.name, r.grp, r.score ?? '', r.hearts ?? '', r.pct.period ?? '', r.done, r.sched - r.leave - r.subbed, r.pct.hr ?? '', r.pct.duty ?? '', r.duty.done, r.duty.need - r.duty.excused, r.subFor, r.good])]);
  }

  // ---------- จัดตารางเวร ----------
  async function rosterTab(body) {
    const d = await GET('/api/duty/setup');
    const can = editor();
    const S = new Map(d.staff.map((s) => [s.id, s]));
    const cell = (tid, w) => d.roster.filter((r) => r.duty_id === tid && r.weekday === w).map((r) => S.get(r.user_id)).filter(Boolean);
    const types = d.types.filter((t) => t.enabled);
    const days = d.roster.some((r) => r.weekday > 5) ? [1, 2, 3, 4, 5, 6, 7] : [1, 2, 3, 4, 5];
    body.innerHTML = `<div class="card" id="hrRoster"><b>ตารางเวร ภาคเรียนที่ ${d.term.term_no}/${d.term.year_be}</b>${can ? '<p class="small muted noprint">แตะช่องเพื่อเลือกครู</p>' : ''}
        <div class="scroll"><table class="hr-tb hr-grid"><thead><tr><th class="l">เวร</th>${days.map((w) => `<th>${DAY[w]}</th>`).join('')}</tr></thead>
        <tbody>${types.map((t) => `<tr><td class="l"><b>${esc(t.name)}</b><br><small class="muted">${esc(t.place || '')} ${esc(t.starts || '')}${t.ends ? '–' + esc(t.ends) : ''}</small></td>
          ${days.map((w) => `<td class="hr-cell ${can ? 'ed' : ''}" data-t="${t.id}" data-w="${w}">${cell(t.id, w).map((s) => `<span>${esc(s.name)}</span>`).join('') || (can ? '<em>+</em>' : '')}</td>`).join('')}</tr>`).join('') || '<tr><td colspan="6" class="muted">ยังไม่มีประเภทเวร</td></tr>'}</tbody></table></div></div>
      ${xbar('#hrRoster', `ตารางเวรครู ${d.term.term_no}-${d.term.year_be}`)}
      ${can ? `<details class="card"><summary><b>ประเภทเวร</b></summary><div id="hrTypes"></div><div class="row"><button type="button" class="ghost sm" id="hrAddT">+ เพิ่มประเภทเวร</button><button type="button" id="hrSaveT">บันทึกประเภทเวร</button></div></details>
      <details class="card"><summary><b>นำเข้าตารางเวรจากไฟล์</b></summary>${templateBox('duty')}
        <label class="rg-all"><input type="checkbox" id="hrRep"> ล้างตารางเวรเดิมของภาคเรียนนี้ก่อนนำเข้า</label>
        <input type="file" id="hrF" accept="${TABLE_ACCEPT}"><div id="hrOut"></div></details>` : ''}`;
    if (!can) return;
    body.querySelectorAll('.hr-cell.ed').forEach((td) => (td.onclick = () => pick(Number(td.dataset.t), Number(td.dataset.w))));
    const pick = (tid, w) => {
      const sel = new Set(cell(tid, w).map((s) => s.id));
      const t = d.types.find((z) => z.id === tid);
      const bg = document.createElement('div');
      bg.className = 'sheet-bg';
      bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div><b>${esc(t.name)} · ${DAY[w]}</b><input type="search" id="hrQ" placeholder="ค้นหาชื่อ / รหัสครู / กลุ่มสาระ">
        <div class="hr-pick" id="hrPick"></div><div class="actions"><span class="sp"></span><button type="button" class="ghost" id="hrX">ยกเลิก</button><button type="button" id="hrOk">บันทึก (<span id="hrN">${sel.size}</span> คน)</button></div></div>`;
      document.body.appendChild(bg);
      const list = () => {
        const qq = bg.querySelector('#hrQ').value.trim().toLowerCase();
        bg.querySelector('#hrPick').innerHTML = d.staff.filter((s) => !qq || `${s.name} ${s.code} ${s.grp}`.toLowerCase().includes(qq))
          .sort((a, b) => sel.has(b.id) - sel.has(a.id)).slice(0, 200)
          .map((s) => `<label class="rg-ck"><input type="checkbox" value="${s.id}" ${sel.has(s.id) ? 'checked' : ''}> ${esc(s.name)} <small class="muted">${esc(s.code || '')} ${esc(s.grp || '')}</small></label>`).join('');
        bg.querySelectorAll('#hrPick input').forEach((c) => (c.onchange = () => { c.checked ? sel.add(Number(c.value)) : sel.delete(Number(c.value)); bg.querySelector('#hrN').textContent = sel.size; }));
      };
      list();
      bg.querySelector('#hrQ').oninput = list;
      bg.querySelector('#hrX').onclick = () => bg.remove();
      bg.onclick = (e) => { if (e.target === bg) bg.remove(); };
      bg.querySelector('#hrOk').onclick = async () => {
        try { await api('PUT', '/api/duty/roster', { duty_id: tid, weekday: w, user_ids: [...sel] }); bg.remove(); toast('บันทึกตารางเวรแล้ว'); rosterTab(body); } catch (e) { toast(e.message); }
      };
    };
    const tl = d.types.map((t) => ({ ...t }));
    const drawT = () => {
      $('#hrTypes').innerHTML = `<div class="scroll"><table class="hr-tb"><thead><tr><th class="l">ชื่อเวร</th><th class="l">สถานที่</th><th>เริ่ม</th><th>ถึง</th><th>ใช้งาน</th></tr></thead><tbody>
        ${tl.map((t, i) => `<tr><td><input data-i="${i}" data-k="name" value="${esc(t.name)}"></td><td><input data-i="${i}" data-k="place" value="${esc(t.place || '')}"></td>
          <td><input type="time" data-i="${i}" data-k="starts" value="${esc(t.starts || '')}"></td><td><input type="time" data-i="${i}" data-k="ends" value="${esc(t.ends || '')}"></td>
          <td><input type="checkbox" data-i="${i}" data-k="enabled" ${t.enabled ? 'checked' : ''}></td></tr>`).join('')}</tbody></table></div>`;
      $('#hrTypes').querySelectorAll('input').forEach((el) => (el.onchange = () => { tl[el.dataset.i][el.dataset.k] = el.type === 'checkbox' ? (el.checked ? 1 : 0) : el.value; }));
    };
    drawT();
    $('#hrAddT').onclick = () => { tl.push({ name: '', place: '', starts: '', ends: '', enabled: 1 }); drawT(); };
    $('#hrSaveT').onclick = async () => {
      try { await api('PUT', '/api/duty/types', { types: tl.filter((t) => t.id || String(t.name).trim()) }); toast('บันทึกประเภทเวรแล้ว'); rosterTab(body); } catch (e) { toast(e.message); }
    };
    $('#hrF').onchange = async (ev) => {
      const out = $('#hrOut');
      const f = ev.target.files[0];
      if (!f) return;
      let rows;
      try { rows = mapRows(await readTable(f), { teacher: ['ครู', 'รหัสครู', 'ชื่อครู', 'teacher'], duty: ['เวร', 'ประเภทเวร', 'ชื่อเวร', 'duty'], day: ['วัน', 'day'] }).filter((r) => r.teacher || r.duty); }
      catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      if (!rows.length) { out.innerHTML = '<p class="err">ไม่พบข้อมูล ตรวจหัวตาราง ครู · เวร · วัน</p>'; return; }
      const replace = $('#hrRep').checked;
      try {
        const chk = await api('POST', '/api/duty/import', { rows, dry_run: true });
        if (!chk.ok) { out.innerHTML = `<p class="err">พบปัญหา ${chk.error_count} แถว แก้ในไฟล์แล้วเลือกใหม่</p><ul class="small">${chk.errors.map((e) => `<li>${esc(e)}</li>`).join('')}</ul>`; return; }
        out.innerHTML = `<p>พร้อมนำเข้า <b>${chk.count}</b> รายการ${chk.new_types.length ? ` · เวรใหม่: ${chk.new_types.map(esc).join(', ')}` : ''}${replace ? ' · <b class="warn-t">ล้างตารางเดิมก่อน</b>' : ''}</p><button type="button" id="hrGo">นำเข้า</button>`;
        $('#hrGo').onclick = async () => {
          try { const r = await api('POST', '/api/duty/import', { rows, replace }); toast(`นำเข้าแล้ว ${r.count} รายการ`); rosterTab(body); } catch (e) { toast(e.message); }
        };
      } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; }
    };
  }
}
