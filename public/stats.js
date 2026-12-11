// สรุปเช็คชื่อ — ยึดหน้าตาแดชบอร์ดของระบบเดิม Actions2026 (Dashboard.html):
// แถบหัวสีกรมท่า + เลือกวันที่ · แท็บแบบเม็ดยา · ตารางชั้น × ห้อง (เสาธง) · สรุปขาดเข้าแถวสะสม · ตารางห้อง × คาบ (รายวิชา) · ค้นหารายบุคคล
// ส่วนที่ทำให้ดีขึ้น: โหลดครั้งเดียวแล้วสลับแท็บได้ทันที · บันทึกเป็นรูป/PDF/Excel (CSV) ได้ทุกแท็บ

const PRESENT = [1, 6];
const sum = (o, codes) => codes.reduce((a, k) => a + (o?.[k] || 0), 0);
const allOf = (o) => Object.values(o || {}).reduce((a, b) => a + b, 0);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const DAY = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์', 'อาทิตย์'];
const M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `${dd} ${M[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`; };

export function install(x) {
  const { pages, GET, $, esc, state, app, xbar, todayTH } = x;
  const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };

  pages.report = async (params) => {
    const date = params.get('d') || todayTH();
    let tab = params.get('t') || store.get('st_tab') || 'asm';
    app.innerHTML = '<p class="muted">กำลังประมวลผลข้อมูล…</p>';
    const D = await GET(`/api/stats/overview?date=${date}`);
    if (!D.term) { app.innerHTML = '<div class="card empty">ยังไม่มีภาคเรียนปัจจุบัน</div>'; return; }
    let S = null; // รายนักเรียน (โหลดเมื่อเปิดแท็บที่ต้องใช้)
    const school = state.settings?.school?.name || '';
    const termTxt = `ภาคเรียนที่ ${D.term.term_no}/${D.term.year_be}`;
    const TABS = [['asm', '🚩', 'เสาธง'], ['abs', '🙅', 'ขาดเข้าแถว'], ['per', '📅', 'รายวิชา'], ['stu', '🔎', 'รายบุคคล']];
    app.innerHTML = `<div class="st">
      <header class="st-hero">
        <div class="st-hl"><span class="st-logo">📊</span><div><small>ATTENDANCE ANALYTICS</small><b>Actions<i>True26</i> <span>· แดชบอร์ดการมาเรียน</span></b><p>${esc(school)}</p></div></div>
        <div class="st-hr"><label class="st-date" title="วันที่ที่ใช้แสดงผล">📅 <input type="date" id="stD" value="${esc(date)}" max="${esc(todayTH())}"></label>
          <button type="button" class="st-hb" id="stCsv" title="ดาวน์โหลดตารางในแท็บนี้เป็นไฟล์ Excel (CSV)">📗 <span>Excel</span></button></div>
      </header>
      <nav class="st-tabs" id="stTabs">${TABS.map(([k, i, t]) => `<button type="button" data-t="${k}" class="${k === tab ? 'on' : ''}"><span>${i}</span>${t}</button>`).join('')}</nav>
      <div id="stBody"></div>
    </div>`;
    $('#stD').onchange = (e) => { location.hash = `#/report?d=${e.target.value || todayTH()}&t=${tab}`; };
    $('#stTabs').onclick = (e) => {
      const b = e.target.closest('[data-t]');
      if (!b) return;
      tab = b.dataset.t; store.set('st_tab', tab);
      $('#stTabs').querySelectorAll('button').forEach((y) => y.classList.toggle('on', y === b));
      history.replaceState(null, '', `#/report?d=${date}&t=${tab}`);
      show();
    };
    $('#stCsv').onclick = () => {
      const tables = [...document.querySelectorAll('#stBody table')];
      if (!tables.length) return;
      const rows = [];
      for (const t of tables) {
        const cap = t.closest('.st-card')?.querySelector('.st-ch')?.textContent.trim();
        if (cap) rows.push([cap]);
        for (const tr of t.rows) rows.push([...tr.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim()));
        rows.push([]);
      }
      const csv = '\ufeff' + rows.map((r) => r.map((v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\r\n');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      a.download = `สรุปเช็คชื่อ-${TABS.find((t) => t[0] === tab)[2]}-${date}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    };

    // ---------- ตารางชั้น × ห้อง ----------
    const grades = D.grades.filter((g) => D.rooms.some((r) => r.grade === g.code));
    const maxRoom = Math.max(1, ...D.rooms.map((r) => r.room_no));
    const roomAt = new Map(D.rooms.map((r) => [r.grade + '|' + r.room_no, r]));
    const matrix = (title, cell, total, opt = {}) => `<div class="st-card"><div class="st-ch ${opt.hc || ''}">${esc(title)}</div><div class="st-scroll"><table class="st-mx">
      <thead><tr><th>ชั้น</th>${Array.from({ length: maxRoom }, (_, i) => `<th class="n">${i + 1}</th>`).join('')}<th>${esc(opt.totalLabel || 'รวม')}</th></tr></thead>
      <tbody>${grades.map((g) => { const rs = D.rooms.filter((r) => r.grade === g.code); return `<tr><th class="lv">${esc(g.label)}</th>${Array.from({ length: maxRoom }, (_, i) => { const r = roomAt.get(g.code + '|' + (i + 1)); return r ? `<td>${cell(r)}</td>` : '<td class="emp"></td>'; }).join('')}<td class="tot">${total(rs)}</td></tr>`; }).join('')}</tbody>
      ${opt.foot ? `<tfoot><tr><th>รวม</th><td colspan="${maxRoom}"></td><td class="tot">${opt.foot}</td></tr></tfoot>` : ''}</table></div>${opt.note ? `<p class="st-note">${opt.note}</p>` : ''}</div>`;

    const termPct = (r) => { const c = D.cum[r.id]?.c; return pct(sum(c, PRESENT), allOf(c)); };
    const pctCls = (p) => (p == null ? 'mut' : p >= 98 ? 'g' : p >= 90 ? 'a' : 'r');

    function asm() {
      const chk = D.rooms.filter((r) => D.day[r.id]).length;
      const tot = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0 };
      for (const r of D.rooms) for (const k in tot) tot[k] += D.day[r.id]?.c[k] || 0;
      const students = D.rooms.reduce((a, r) => a + r.total, 0);
      const marked = allOf(tot);
      const seg = [['มา', sum(tot, PRESENT), '#10b981'], ['ขาด', tot[2], '#ef4444'], ['สาย', tot[3], '#f59e0b'], ['กักแถว', tot[7], '#ea580c'], ['ลา/ป่วย', tot[4] + tot[5], '#8b5cf6'], ['ยังไม่เช็ค', Math.max(0, students - marked), '#cbd5e1']];
      let off = 0;
      const C = 2 * Math.PI * 54;
      const donut = `<svg viewBox="0 0 140 140" class="st-donut" role="img" aria-label="สัดส่วนการมาเข้าแถว">${seg.filter((s) => s[1]).map(([, v, col]) => { const len = (v / Math.max(1, students)) * C; const s = `<circle cx="70" cy="70" r="54" fill="none" stroke="${col}" stroke-width="22" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 70 70)"/>`; off += len; return s; }).join('')}
        <text x="70" y="66" text-anchor="middle" font-size="22" font-weight="800" fill="#0f2447">${pct(sum(tot, PRESENT), students) ?? 0}%</text><text x="70" y="86" text-anchor="middle" font-size="11" fill="#64748b">มาเข้าแถว</text></svg>`;
      const gAvg = grades.map((g) => { const rs = D.rooms.filter((r) => r.grade === g.code); const a = rs.reduce((t, r) => t + sum(D.cum[r.id]?.c, PRESENT), 0); const b = rs.reduce((t, r) => t + allOf(D.cum[r.id]?.c), 0); return [g.label, pct(a, b)]; });
      const rank = D.rooms.map((r) => [r, termPct(r)]).filter((x) => x[1] != null).sort((a, b) => b[1] - a[1]);
      const top = rank.filter((x) => x[1] > 98);
      const shown = top.length ? top : rank.slice(0, 10);
      return `<div id="stCap">
        <div class="st-banner"><b>ระบบเช็คการมาเข้าร่วมกิจกรรมหน้าเสาธง</b><span>${esc(school)} · ${termTxt} · วัน${DAY[D.weekday]}ที่ ${thDate(date)}${D.holiday ? ` · <em>วันหยุด: ${esc(D.holiday)}</em>` : ''} · เช็คมาแล้ว ${D.days} วัน</span></div>
        <div class="st-g2">
          ${matrix(`ตารางครูเช็คกิจกรรมหน้าเสาธง วันที่ ${thDate(date)} (เช็คแล้ว ${chk}/${D.rooms.length} ห้อง)`,
            (r) => (D.day[r.id] ? `<span class="ok" title="${esc(D.day[r.id].by || '')}">✓</span>` : '<span class="no">✗</span>'),
            (rs) => `${rs.filter((r) => D.day[r.id]).length}/${rs.length}`, { totalLabel: 'เช็คแล้ว', note: '✓ = เช็คแล้ว (ชี้ที่ ✓ เพื่อดูชื่อครูที่เช็ค) · ✗ = ยังไม่เช็ค · ช่องเทา = ไม่มีห้องนี้' })}
          ${matrix(`สรุปนักเรียนไม่เข้าร่วมกิจกรรม วันที่ ${thDate(date)} (ขาด)`,
            (r) => { const n = D.day[r.id]?.c[2] || 0; return D.day[r.id] ? (n ? `<b class="r">${n}</b>` : '<span class="z">0</span>') : '<span class="mut">-</span>'; },
            (rs) => rs.reduce((a, r) => a + (D.day[r.id]?.c[2] || 0), 0), { foot: String(tot[2]), note: '- = ห้องที่ยังไม่เช็ค' })}
        </div>
        <div class="st-g2">
          ${matrix('สถิติร้อยละการเข้าร่วมกิจกรรมหน้าเสาธง สะสมทั้งภาคเรียน',
            (r) => { const p = termPct(r); return `<span class="${pctCls(p)}">${p == null ? '-' : p}</span>`; },
            (rs) => { const a = rs.reduce((t, r) => t + sum(D.cum[r.id]?.c, PRESENT), 0); const b = rs.reduce((t, r) => t + allOf(D.cum[r.id]?.c), 0); const p = pct(a, b); return `<span class="${pctCls(p)}">${p ?? '-'}</span>`; },
            { totalLabel: 'เฉลี่ย', note: 'ร้อยละ = มา + ยอดเยี่ยม ÷ จำนวนครั้งที่เช็คทั้งหมด · เขียว ≥ 98 · เหลือง ≥ 90 · แดง < 90' })}
          ${matrix('สรุปนักเรียนไม่เข้าร่วมกิจกรรมสะสม (ขาด, ครั้ง)',
            (r) => { const n = D.cum[r.id]?.c[2] || 0; return n ? `<b class="r">${n}</b>` : '<span class="z">0</span>'; },
            (rs) => rs.reduce((a, r) => a + (D.cum[r.id]?.c[2] || 0), 0))}
        </div>
        <div class="st-g3">
          <div class="st-card"><div class="st-ch rose">${top.length ? 'จัดเรียงลำดับห้องเรียนที่เข้าแถวมากกว่า 98%' : 'ห้องเรียนที่เข้าแถวสูงสุด 10 อันดับ'}</div><div class="st-scroll"><table class="st-lb"><thead><tr><th>ที่</th><th>ห้อง</th><th>ร้อยละ</th></tr></thead>
            <tbody>${shown.map(([r, p], i) => `<tr><td>${i + 1}</td><td>${esc(r.label)}</td><td><b>${p}</b></td></tr>`).join('') || '<tr><td colspan="3" class="mut">ยังไม่มีข้อมูล</td></tr>'}</tbody></table></div></div>
          <div class="st-card"><div class="st-ch">สัดส่วนการมาเข้าแถวภาพรวมโรงเรียน (วันนี้)</div><div class="st-pie">${donut}<ul>${seg.map(([l, v, col]) => `<li><i style="background:${col}"></i>${l}<b>${v}</b></li>`).join('')}</ul></div></div>
          <div class="st-card"><div class="st-ch">เปรียบเทียบค่าเฉลี่ยร้อยละรายระดับชั้น (สะสม)</div><div class="st-bars">${gAvg.map(([l, p]) => `<div class="st-bar"><span>${esc(l)}</span><span class="tr"><i class="${pctCls(p)}" style="width:${p || 0}%"></i></span><b>${p ?? '-'}</b></div>`).join('')}</div></div>
        </div></div>${xbar('#stCap', `สรุปเสาธง ${date}`)}`;
    }

    async function loadS() { if (!S) S = await GET(`/api/stats/students?to=${date}`); return S; }
    function risk(n) { return n >= 10 ? ['สูงมาก', 'rr'] : n >= 5 ? ['สูง', 'r'] : n >= 3 ? ['เฝ้าระวัง', 'a'] : ['ปกติ', 'g']; }
    async function abs() {
      const box = $('#stBody');
      box.innerHTML = '<p class="muted">กำลังโหลดรายชื่อ…</p>';
      await loadS();
      const F = JSON.parse(store.get('st_absF') || '{}');
      const f = { room: F.room || 'ALL', a: F.a ?? '0', k: F.k ?? '0', risk: !!F.risk };
      box.innerHTML = `<div class="st-card st-filter noexport">
          <b>🚩 สรุปการขาดเข้าแถวสะสมทุกห้องเรียน</b>
          <select id="fR"><option value="ALL">ทุกห้องเรียน</option>${D.rooms.map((r) => `<option value="${r.id}">${esc(r.label)}</option>`).join('')}</select>
          <select id="fA">${[0, 1, 3, 5, 10].map((n) => `<option value="${n}">ขาดตั้งแต่ ${n} วันขึ้นไป</option>`).join('')}</select>
          <select id="fK" class="org"><option value="0">กักแถว: ทั้งหมด</option>${[1, 3, 5].map((n) => `<option value="${n}">กักแถวตั้งแต่ ${n} วันขึ้นไป</option>`).join('')}</select>
          <label class="st-risk"><input type="checkbox" id="fX"> ⚠️ เฉพาะกลุ่มเสี่ยงสูง (ขาด ≥ 5 วัน)</label>
          <span class="st-cnt" id="fN"></span>
        </div><div id="stCap"></div><div id="stX"></div>`;
      $('#fR').value = f.room; $('#fA').value = f.a; $('#fK').value = f.k; $('#fX').checked = f.risk;
      const draw = () => {
        f.room = $('#fR').value; f.a = $('#fA').value; f.k = $('#fK').value; f.risk = $('#fX').checked;
        store.set('st_absF', JSON.stringify(f));
        const minA = f.risk ? Math.max(5, Number(f.a)) : Number(f.a);
        const rows = S.rows.filter((s) => (f.room === 'ALL' || String(s.cid) === f.room) && (s.c[2] || 0) >= minA && (s.c[7] || 0) >= Number(f.k))
          .sort((a, b) => (f.room === 'ALL' && (Number(f.a) > 0 || f.risk) ? (b.c[2] || 0) - (a.c[2] || 0) : 0));
        $('#fN').textContent = `พบ ${rows.length} รายการ`;
        const roomLabel = f.room === 'ALL' ? 'ทุกห้องเรียน' : D.rooms.find((r) => String(r.id) === f.room)?.label;
        $('#stCap').innerHTML = `<div class="st-card"><div class="st-ch rose">สรุปการขาดเข้าแถวสะสม · ${esc(roomLabel)} · ถึงวันที่ ${thDate(date)} (เช็คแล้ว ${D.days} วัน)</div><div class="st-scroll"><table class="st-tb">
          <thead><tr><th>ห้อง</th><th>เลขที่</th><th>รหัส</th><th class="l">ชื่อ-นามสกุล</th><th class="c1">มาเข้าแถว</th><th class="c2">ขาด</th><th class="c3">สาย</th><th class="c7">กักแถว</th><th class="c4">ลา/ป่วย</th><th class="cx">% เข้าร่วม</th><th>ความเสี่ยง</th><th class="noexport">ประวัติ</th></tr></thead>
          <tbody>${rows.slice(0, 600).map((s) => { const all = allOf(s.c); const p = pct(sum(s.c, PRESENT), all); const [rt, rc] = risk(s.c[2] || 0); return `<tr>
            <td>${esc(s.room)}</td><td>${esc(s.no ?? '')}</td><td>${esc(s.code)}</td><td class="l">${esc(s.name)}</td>
            <td>${sum(s.c, PRESENT)}</td><td class="${s.c[2] ? 'r' : 'z'}">${s.c[2] || 0}</td><td>${s.c[3] || 0}</td><td>${s.c[7] || 0}</td><td>${(s.c[4] || 0) + (s.c[5] || 0)}</td>
            <td><b class="${pctCls(p)}">${p ?? '-'}</b></td><td><span class="st-pill ${rc}">${rt}</span></td><td class="noexport"><a href="#/student/${s.id}?t=att">ดู</a></td></tr>`; }).join('') || '<tr><td colspan="12" class="mut">ไม่พบนักเรียนตามเงื่อนไข</td></tr>'}</tbody></table></div>
          ${rows.length > 600 ? `<p class="st-note">แสดง 600 จาก ${rows.length} คน — เลือกห้องหรือเงื่อนไขเพื่อดูส่วนที่เหลือ</p>` : ''}</div>`;
        $('#stX').innerHTML = xbar('#stCap', `ขาดเข้าแถว ${roomLabel} ${date}`);
      };
      ['fR', 'fA', 'fK', 'fX'].forEach((id) => ($('#' + id).onchange = draw));
      draw();
    }

    function per() {
      const slots = D.slots.filter((s) => s.slot > 0);
      const sess = new Map(D.periods.map((p) => [p.cid + '|' + p.slot, p]));
      const tt = new Map(D.timetable.map((t) => [t.cid + '|' + t.slot, t]));
      let need = 0, done = 0;
      const rows = D.rooms.map((r) => `<tr><th class="lv">${esc(r.label)}</th>${slots.map((s) => {
        const p = sess.get(r.id + '|' + s.slot);
        const t = tt.get(r.id + '|' + s.slot);
        if (t) need++;
        if (p) { if (t) done++; return `<td class="${p.absent ? 'hasA' : 'okc'}" title="${esc((t ? (t.code || '') + ' ' + (t.teacher || '') + ' · ' : '') + 'เช็คโดย ' + (p.by || ''))}">✓${p.absent ? `<small>ข${p.absent}</small>` : ''}${p.late ? `<small class="a">ส${p.late}</small>` : ''}</td>`; }
        if (t) return `<td class="miss" title="${esc((t.code || '') + ' ' + (t.name || '') + ' · ' + (t.teacher || ''))}">✗<small>${esc(t.code || '')}</small></td>`;
        return '<td class="emp"></td>';
      }).join('')}</tr>`).join('');
      return `<div id="stCap"><div class="st-card st-cm">
        <div class="st-ch blue">ระบบเช็คการมาเข้าชั้นเรียน ${esc(school)} · ${termTxt}</div>
        <div class="st-ch blue sub">ตารางเช็คเข้าเรียน วัน${DAY[D.weekday]}ที่ ${thDate(date)} · เช็คแล้ว ${done}/${need} คาบตามตารางสอน (${need ? Math.round((done / need) * 100) : 0}%)</div>
        <div class="st-scroll"><table class="st-cmx"><thead><tr><th>ห้อง</th>${slots.map((s) => `<th>คาบ ${s.slot}<small>${esc(s.starts)}</small></th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
        <p class="st-note">✓ = เช็คแล้ว (ข = ขาด · ส = สาย/กัก) · ✗ = มีในตารางสอนแต่ยังไม่เช็ค (รหัสวิชา) · ช่องเทา = ไม่มีเรียน</p></div></div>${xbar('#stCap', `เช็คเข้าเรียน ${date}`)}`;
    }

    async function stu() {
      const box = $('#stBody');
      box.innerHTML = '<p class="muted">กำลังโหลดรายชื่อ…</p>';
      await loadS();
      box.innerHTML = `<div class="st-card st-filter"><b>🔎 ค้นหารายบุคคล</b><input id="sq" placeholder="ชื่อ / นามสกุล / รหัส / ห้อง (อย่างน้อย 2 ตัวอักษร)" autocomplete="off"></div><div id="sr"></div>`;
      const q = $('#sq');
      const draw = () => {
        const v = q.value.trim().toLowerCase();
        if (v.length < 2) { $('#sr').innerHTML = '<p class="st-note">พิมพ์ชื่อหรือรหัสนักเรียนเพื่อดูสรุปการมาเข้าแถวทั้งภาคเรียน แตะการ์ดเพื่อดูประวัติทั้งหมด</p>'; return; }
        const hit = S.rows.filter((s) => `${s.name} ${s.code} ${s.room}`.toLowerCase().includes(v)).slice(0, 30);
        $('#sr').innerHTML = hit.length ? `<div class="st-cards">${hit.map((s) => { const all = allOf(s.c); const p = pct(sum(s.c, PRESENT), all); const [rt, rc] = risk(s.c[2] || 0); return `<a class="st-sc" href="#/student/${s.id}?t=att">
          <span class="st-av">${s.photo ? `<img src="${esc(s.photo)}" alt="" referrerpolicy="no-referrer">` : esc(String(s.name).replace(/^(เด็กชาย|เด็กหญิง|นางสาว|นาย|นาง)/, '').slice(0, 1))}</span>
          <span class="t"><b>${esc(s.name)}</b><small>${esc(s.room)} · เลขที่ ${esc(s.no ?? '-')} · ${esc(s.code)}</small>
          <span class="chips"><i class="c1">มา ${sum(s.c, PRESENT)}</i><i class="c2">ขาด ${s.c[2] || 0}</i><i class="c3">สาย ${s.c[3] || 0}</i><i class="c7">กัก ${s.c[7] || 0}</i><i class="c4">ลา ${(s.c[4] || 0) + (s.c[5] || 0)}</i></span></span>
          <span class="p"><b class="${pctCls(p)}">${p ?? '-'}%</b><span class="st-pill ${rc}">${rt}</span></span></a>`; }).join('')}</div>` : '<p class="st-note">ไม่พบนักเรียน</p>';
      };
      q.oninput = draw;
      draw();
      q.focus();
    }

    function show() {
      const box = $('#stBody');
      if (tab === 'abs') return abs();
      if (tab === 'stu') return stu();
      box.innerHTML = tab === 'per' ? per() : asm();
    }
    show();
  };
}
