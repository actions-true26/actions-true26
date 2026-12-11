// หน้าข้อมูลนักเรียนรายคน — ยึดหน้าต่างนักเรียนในหน้า "รายงานของฉัน" ของระบบเดิม Actions2026:
// ระดับการดูแล + ข้อสังเกต · ตัวเลข 6 ช่อง · แถบสีการเข้าแถวรายวัน · ขาดตามวันในสัปดาห์ · วิชาที่ขาดบ่อย · วันที่ขาด · บันทึกการติดตาม
// ส่วนที่ทำให้ดีขึ้น: ความดีและสาย/กักแถวอยู่ในหน้าเดียวกัน · บันทึกการติดตามเก็บในฐานข้อมูลกลาง (ครูที่ปรึกษาและผู้บริหารเห็นตรงกัน)

const M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const thDate = (d) => { const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${dd} ${M[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`; };
const wdOf = (d) => { const x = new Date(d + 'T00:00:00Z').getUTCDay(); return x === 0 ? 7 : x; };
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const SC = { 1: '#10B981', 6: '#059669', 2: '#F43F5E', 3: '#F59E0B', 7: '#EA580C', 4: '#8B5CF6', 5: '#06B6D4' };
const SL = { 1: 'มา', 6: 'ยอดเยี่ยม', 2: 'ขาด', 3: 'สาย', 7: 'กักแถว', 4: 'ลากิจ', 5: 'ป่วย' };
const ORDER = [1, 6, 3, 7, 4, 5, 2];
const rateHex = (p) => (p == null ? '#94A3B8' : p >= 95 ? '#059669' : p >= 85 ? '#D97706' : '#E11D48');
const PREFIX = /^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|นาย|นาง)\s*/;

export function install(x) {
  const { pages, GET, api, $, esc, toast, app, xbar, state } = x;
  const thr = () => { try { const t = JSON.parse(localStorage.getItem('st_thr') || 'null'); if (Array.isArray(t) && t.length === 3) return t; } catch {} return [3, 5, 10]; };
  const TIER = [['ปกติ', 'g', 'ไม่มีความเสี่ยง'], ['เฝ้าระวัง', 'a', 'ควรสังเกตและพูดคุย'], ['ติดตาม', 'r', 'ควรติดต่อผู้ปกครอง'], ['เร่งช่วยเหลือ', 'rr', 'ควรเยี่ยมบ้าน / ส่งต่อ']];

  pages.student = async (params, id) => {
    const sid = Number(id);
    app.innerHTML = '<p class="muted">กำลังโหลดข้อมูลนักเรียน…</p>';
    const [d, x2] = await Promise.all([GET(`/api/students/${sid}/summary`), GET(`/api/students/${sid}/detail`)]);
    const s = d.student;
    if (!d.term || !x2.term) { app.innerHTML = `<div class="card"><h2>${esc(s.name)}</h2><p class="muted">ยังไม่มีภาคเรียนปัจจุบัน</p></div>`; return; }
    const staff = x2.staff;

    // ---------- คำนวณ ----------
    const L = new Map(x2.line.map((r) => [r.d, r.code]));
    const days = x2.days;
    const c = {}; for (const r of x2.line) c[r.code] = (c[r.code] || 0) + 1;
    const n = x2.line.length;
    const absent = c[2] || 0, late = (c[3] || 0) + (c[7] || 0), leave = (c[4] || 0) + (c[5] || 0);
    const linePct = pct((c[1] || 0) + (c[6] || 0) + leave, n);
    const P = {}; for (const r of x2.period) P[r.code] = r.n;
    const pn = Object.values(P).reduce((a, b) => a + b, 0);
    const perPct = pct((P[1] || 0) + (P[6] || 0) + (P[3] || 0) + (P[4] || 0) + (P[5] || 0), pn);
    let maxRun = 0, run = 0;
    for (const dd of days) { if (L.get(dd) === 2) { run++; maxRun = Math.max(maxRun, run); } else run = 0; }
    const absDates = x2.line.filter((r) => r.code === 2).map((r) => r.d).sort();
    const dow = [0, 0, 0, 0, 0, 0, 0, 0]; absDates.forEach((dd) => dow[wdOf(dd)]++);
    const T = thr();
    const k = Math.max(absent, late);
    const tier = k >= T[2] ? 3 : k >= T[1] ? 2 : k >= T[0] ? 1 : 0;
    const patterns = [];
    const DN = ['', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์'];
    const topD = [1, 2, 3, 4, 5].sort((a, b) => dow[b] - dow[a])[0];
    if (absent >= 3 && dow[topD] >= Math.max(2, absent * 0.4)) patterns.push(`ขาดวัน${DN[topD]}บ่อย`);
    if (maxRun >= 2) patterns.push(`ขาดติดกัน ${maxRun} วัน`);
    if (late >= T[0]) patterns.push('มาสาย/กักแถวบ่อย');
    const last5 = days.slice(-5).filter((dd) => L.get(dd) === 2).length;
    if (last5 >= 2) patterns.push(`ขาด ${last5} ใน 5 วันล่าสุด`);
    if (pn && perPct < 80) patterns.push('เวลาเรียนรายวิชาต่ำกว่า 80%');

    const kp = (l, v, col, sub) => `<div class="sd-kp"><small>${l}</small><b style="color:${col}">${v}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
    const heat = days.map((dd) => { const v = L.get(dd); return `<i title="${esc(thDate(dd))}: ${v ? SL[v] : 'ไม่ได้เช็ค'}" style="background:${v ? SC[v] : '#E2E8F0'}"></i>`; }).join('');
    const dowMax = Math.max(1, ...dow.slice(1, 6));
    const av = s.photo_url ? `<img src="${esc(s.photo_url)}" alt="" referrerpolicy="no-referrer">` : esc(String(s.name).replace(PREFIX, '').slice(0, 1));
    const hrT = d.homeroom_teachers || [];

    app.innerHTML = `<div class="st sd" id="sdCap">
      <header class="st-hero sd-hero">
        <div class="st-hl"><span class="sd-av">${av}</span><div><small>STUDENT PROFILE</small><b>${esc(s.name)}${s.nickname ? ` <span>(${esc(s.nickname)})</span>` : ''}</b>
          <p>${s.classroom ? `ห้อง ${esc(s.classroom.label)} · เลขที่ ${esc(s.classroom.number ?? '-')} · ` : ''}รหัส ${esc(s.student_code)} · ภาคเรียนที่ ${x2.term.term_no}/${x2.term.year_be}</p>
          <p>ครูที่ปรึกษา: ${hrT.map((t) => esc(t.name) + (t.phone ? ` · <a href="tel:${esc(t.phone)}">${esc(t.phone)}</a>` : '')).join(', ') || '-'}</p></div></div>
        <div class="st-hr"><span class="st-pill ${TIER[tier][1]} sd-tier">${TIER[tier][0]}</span></div>
      </header>
      <div class="sd-tags">${patterns.map((p) => `<span class="sd-tag">🔎 ${esc(p)}</span>`).join('') || (staff ? `<span class="sd-tag ok">✓ ${TIER[tier][2]}</span>` : '')}${tier && staff ? `<span class="sd-tag hint">${TIER[tier][2]}</span>` : ''}</div>
      <div class="sd-kps">
        ${kp('มาเข้าแถว', linePct == null ? '-' : linePct + '%', rateHex(linePct), `${n} วันที่เช็ค`)}
        ${kp('คาบเรียน', perPct == null ? '-' : perPct + '%', rateHex(perPct), `${pn} คาบ`)}
        ${kp('ขาด (วัน)', absent, absent ? '#E11D48' : '#94A3B8', maxRun >= 2 ? 'ติดกันสูงสุด ' + maxRun : '')}
        ${kp('สาย / กัก', late, late ? '#D97706' : '#94A3B8', c[7] ? 'กักแถว ' + c[7] : '')}
        ${kp('ลา / ป่วย', leave, leave ? '#7C3AED' : '#94A3B8', '')}
        ${kp('ขาดคาบเรียน', P[2] || 0, P[2] ? '#E11D48' : '#94A3B8', P[3] ? 'สาย ' + P[3] + ' คาบ' : '')}
      </div>
      <div class="st-card"><div class="st-ch">การเข้าแถวรายวัน (${days.length} วันเรียน · ซ้าย = เก่าสุด)</div><div style="padding:12px 14px">
        <div class="sd-heat">${heat || '<span class="muted small">ยังไม่มีข้อมูล</span>'}</div>
        <div class="sd-leg">${ORDER.map((k2) => `<span><i style="background:${SC[k2]}"></i>${SL[k2]}</span>`).join('')}<span><i style="background:#E2E8F0"></i>ไม่ได้เช็ค</span></div></div></div>
      <div class="st-g2">
        <div class="st-card"><div class="st-ch">วันที่ขาดเข้าแถว แยกวันในสัปดาห์</div><div class="sd-dow">${[1, 2, 3, 4, 5].map((w) => `<div><span><i style="height:${Math.max(3, (dow[w] / dowMax) * 64)}px;background:${dow[w] ? '#F43F5E' : '#E2E8F0'}"></i></span><b>${dow[w]}</b><small>${DN[w]}</small></div>`).join('')}</div></div>
        <div class="st-card"><div class="st-ch">วิชาที่ขาดเรียนบ่อย</div><div style="padding:8px 14px 12px">${x2.subjects.length ? x2.subjects.map((a) => `<div class="sd-sub"><span>${esc(a.subject.trim() || 'ไม่ระบุวิชา')}</span><b>${a.n} คาบ</b></div>`).join('') : '<p class="muted small" style="margin:6px 0">ไม่มีการขาดเรียนรายวิชา 👍</p>'}</div></div>
      </div>
      ${absDates.length ? `<div class="st-card"><div class="st-ch rose">วันที่ขาดเข้าแถว (${absDates.length} วัน)</div><div class="sd-chips">${absDates.slice().reverse().map((dd) => `<span>${esc(thDate(dd))}</span>`).join('')}</div></div>` : ''}
      <div class="st-g2">
        <div class="st-card"><div class="st-ch">ธนาคารความดี</div><div style="padding:10px 14px">
          <div class="sd-gn"><span class="c1">ความดี <b>+${d.goodness.plus}</b></span><span class="c2">หัก <b>${d.goodness.minus}</b></span><span>สุทธิ <b>${d.goodness.net > 0 ? '+' : ''}${d.goodness.net}</b></span></div>
          ${d.goodness.logs.length ? `<ul class="sd-list">${d.goodness.logs.slice(0, 8).map((g) => `<li><span>${esc(thDate(g.on_date || g.created_at || ''))}</span><b>${esc(g.label)}</b>${g.status === 'pending' ? '<em class="pill warn">รออนุมัติ</em>' : ''}<i class="${g.points >= 0 ? 'p' : 'm'}">${g.points > 0 ? '+' : ''}${g.points}</i></li>`).join('')}</ul>` : '<p class="muted small">ยังไม่มีรายการ</p>'}
          ${staff ? `<a class="small" href="#/good">ให้คะแนนความดี →</a>` : ''}</div></div>
        <div class="st-card"><div class="st-ch">มาสาย / กักแถว (บันทึกที่ประตู)</div><div style="padding:10px 14px">
          <div class="sd-gn"><span class="c3">มาสาย <b>${d.gate.late}</b></span><span class="c7">กักแถว <b>${d.gate.detention}</b></span></div>
          ${d.gate.recent.length ? `<ul class="sd-list">${d.gate.recent.map((g) => `<li><span>${esc(thDate(g.on_date))}</span><b>${g.kind === 'late' ? 'มาสาย' : 'กักแถว'}</b><i class="m">${esc(g.at_time && g.at_time !== '-' ? g.at_time + ' น.' : '')}</i></li>`).join('')}</ul>` : '<p class="muted small">ไม่มีรายการ 👍</p>'}</div></div>
      </div>
      ${staff ? `<div class="st-card sd-notes noexport"><div class="st-ch" style="background:#3730a3">📝 บันทึกการติดตาม / ดูแลช่วยเหลือ <small>(<span id="sdNn">${x2.notes.length}</span> รายการ · เห็นเฉพาะครูและผู้บริหาร)</small></div><div style="padding:12px 14px">
        <div id="sdNotes">${notesHtml(x2.notes)}</div>
        <div class="sd-form"><input type="date" id="nDate" value="${esc(x2.today)}" max="${esc(x2.today)}"><select id="nMethod">${x2.methods.map((m) => `<option>${esc(m)}</option>`).join('')}</select>
          <textarea id="nDetail" rows="2" placeholder="รายละเอียด เช่น โทรคุยกับคุณแม่ สาเหตุที่ขาด…"></textarea><input id="nResult" placeholder="ผล / ข้อตกลง (ถ้ามี)">
          <button type="button" id="nSave">💾 บันทึกการติดตาม</button></div></div></div>` : ''}
    </div>${xbar('#sdCap', 'ข้อมูลนักเรียน ' + s.name)}`;

    function notesHtml(notes) {
      if (!notes.length) return '<p class="muted small" style="margin:0 0 10px">ยังไม่มีบันทึก</p>';
      return notes.map((nn) => `<div class="sd-note"><div><b>${esc(thDate(nn.date))} · ${esc(nn.method)}</b><small>${esc(nn.by_name || '')}</small>${nn.by === x2.me || x2.boss ? `<button type="button" data-del="${nn.id}" title="ลบ">✕</button>` : ''}</div>
        <p>${esc(nn.detail)}</p>${nn.result ? `<p class="res">🤝 ${esc(nn.result)}</p>` : ''}</div>`).join('');
    }
    if (staff) {
      const reload = async () => { const y = await GET(`/api/students/${sid}/detail`); x2.notes = y.notes; $('#sdNotes').innerHTML = notesHtml(y.notes); $('#sdNn').textContent = y.notes.length; };
      $('#nSave').onclick = async () => {
        const detail = $('#nDetail').value.trim();
        if (!detail) return toast('กรุณาเขียนรายละเอียดการติดตาม');
        const b = $('#nSave'); b.disabled = true; b.textContent = 'กำลังบันทึก…';
        try {
          await api('POST', `/api/students/${sid}/notes`, { date: $('#nDate').value, method: $('#nMethod').value, detail, result: $('#nResult').value });
          $('#nDetail').value = ''; $('#nResult').value = '';
          toast('บันทึกการติดตามแล้ว');
          await reload();
        } catch (e) { toast(e.message); } finally { b.disabled = false; b.textContent = '💾 บันทึกการติดตาม'; }
      };
      $('#sdNotes').onclick = async (e) => {
        const b = e.target.closest('[data-del]');
        if (!b || !confirm('ลบบันทึกนี้?')) return;
        try { await api('DELETE', `/api/notes/${b.dataset.del}`); toast('ลบแล้ว'); await reload(); } catch (er) { toast(er.message); }
      };
    }
  };
}
