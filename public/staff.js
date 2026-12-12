// สอนแทน + ไปราชการ/ลา — ยึดหน้าจอของระบบเดิม (subBoardModal / assignModal / leaveModal / leaveAdminModal)
// ส่วนที่ทำให้ดีขึ้น: เป็นหน้าเต็มที่เปิดจากลิงก์ได้, คาบสอนแทนขึ้นในตารางสอนและ "งานวันนี้" ของครูผู้สอนแทนเอง,
// เช็คชื่อคาบที่สอนแทนแล้ว ระบบเปลี่ยนเป็น "สอนแล้ว" ให้เอง

const M = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DN = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const thD = (d) => { if (!d) return ''; const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number); return `${DN[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]} ${dd} ${M[m - 1]} ${String((y + 543) % 100).padStart(2, '0')}`; };
const range = (a, b) => (a === b ? thD(a) : `${thD(a)} – ${thD(b)}`);
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const LST = { pending: ['รอรับทราบ', 'amber'], ack: ['รับทราบแล้ว', 'sky'], endorsed: ['รอง ผอ. เห็นชอบ', 'indigo'], approved: ['อนุมัติ', 'green'], rejected: ['ไม่อนุมัติ', 'red'], cancelled: ['ยกเลิก', 'slate'] };
const lpill = (st) => `<span class="sf-pill ${LST[st]?.[1] || 'slate'}">${LST[st]?.[0] || st}</span>`;
const SST = { assigned: ['มอบหมาย', 'amber'], done: ['สอนแล้ว', 'green'] };
const spill = (st) => `<span class="sf-pill ${SST[st]?.[1] || 'slate'}">${SST[st]?.[0] || st}</span>`;
const short = (n) => String(n || '').replace(/^(นาย|นางสาว|นาง|ว่าที่ร้อยตรี|ว่าที่ ร\.ต\.|ดร\.)\s*/, '');

export function install(x) {
  const { pages, GET, api, $, esc, toast, app, state, todayTH } = x;

  // ---------- รูป / PDF รายการสอนแทน สำหรับส่งในกลุ่มไลน์ (แบบปุ่ม "รูป/PDF แชร์" ของระบบเดิม) ----------
  const LONG_M = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const LONG_D = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const longDate = (d) => { const [y, m, dd] = d.split('-').map(Number); return `วัน${LONG_D[new Date(Date.UTC(y, m - 1, dd)).getUTCDay()]}ที่ ${dd} ${LONG_M[m - 1]} พ.ศ. ${y + 543}`; };
  function subDoc(date, subs, away, group) {
    const W = 1240, pad = 56, font = getComputedStyle(document.body).fontFamily || 'sans-serif';
    const cols = [['คาบ', 90], ['ห้อง', 120], ['วิชา', 230], ['ครูที่ไม่อยู่', 250], ['ครูผู้สอนแทน', 250], ['หมายเหตุ', W - pad * 2 - 940]];
    const rowH = 52;
    const awayH = away.length ? 76 + away.length * 34 : 0;
    const H = 250 + awayH + (subs.length + 1) * rowH + 110;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const fit = (t, w) => { t = String(t ?? ''); if (g.measureText(t).width <= w) return t; while (t && g.measureText(t + '…').width > w) t = t.slice(0, -1); return t + '…'; };
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#6d28d9'; g.fillRect(0, 0, W, 14);
    g.textAlign = 'center'; g.fillStyle = '#1e1b4b';
    g.font = `700 46px ${font}`; g.fillText('รายการครูสอนแทน', W / 2, 92);
    g.font = `600 30px ${font}`; g.fillStyle = '#334155'; g.fillText(state.settings?.school?.name || '', W / 2, 140);
    g.font = `500 28px ${font}`; g.fillStyle = '#6d28d9'; g.fillText(longDate(date) + (group ? ` · ${group}` : ''), W / 2, 184);
    let y = 230;
    g.textAlign = 'left';
    if (away.length) {
      g.fillStyle = '#fffbeb'; g.strokeStyle = '#fcd34d'; g.lineWidth = 2;
      g.beginPath(); g.roundRect(pad, y, W - pad * 2, awayH - 16, 14); g.fill(); g.stroke();
      g.fillStyle = '#92400e'; g.font = `700 26px ${font}`; g.fillText(`ครูที่ไม่อยู่วันนี้ ${away.length} คน`, pad + 20, y + 38);
      g.font = `400 24px ${font}`; g.fillStyle = '#334155';
      away.forEach((l, i) => g.fillText(fit(`• ${l.name}  ${l.kind} · ${l.topic}${l.slots.length ? ` (คาบ ${l.slots.join(',')})` : ''}`, W - pad * 2 - 40), pad + 20, y + 80 + i * 34));
      y += awayH;
    }
    const x0 = [pad];
    cols.forEach(([, w]) => x0.push(x0[x0.length - 1] + w));
    g.fillStyle = '#ede9fe'; g.fillRect(pad, y, W - pad * 2, rowH);
    g.fillStyle = '#4c1d95'; g.font = `700 24px ${font}`;
    cols.forEach(([t], i) => g.fillText(t, x0[i] + 12, y + 34));
    y += rowH;
    g.font = `400 24px ${font}`;
    subs.forEach((r, i) => {
      if (i % 2) { g.fillStyle = '#faf5ff'; g.fillRect(pad, y, W - pad * 2, rowH); }
      g.fillStyle = '#0f172a';
      const cells = [r.slot, r.room, `${r.subject_code || ''} ${r.subject_name || ''}`.trim(), short(r.owner_name), short(r.sub_name), r.note || ''];
      cells.forEach((t, k) => { g.font = `${k === 4 ? 700 : 400} 24px ${font}`; g.fillText(fit(t, cols[k][1] - 20), x0[k] + 12, y + 34); });
      g.strokeStyle = '#e9d5ff'; g.lineWidth = 1; g.beginPath(); g.moveTo(pad, y + rowH); g.lineTo(W - pad, y + rowH); g.stroke();
      y += rowH;
    });
    if (!subs.length) { g.fillStyle = '#64748b'; g.fillText('ไม่มีรายการสอนแทน', pad + 12, y + 34); }
    g.fillStyle = '#94a3b8'; g.font = `400 20px ${font}`; g.textAlign = 'right';
    g.fillText(`รวม ${subs.length} คาบ · พิมพ์จากระบบ Actions เมื่อ ${new Date().toLocaleString('th-TH')}`, W - pad, H - 40);
    const url = c.toDataURL('image/png');
    const name = `สอนแทน-${date}.png`;
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet sf-doc" role="dialog" aria-modal="true"><div class="grab"></div><b>รูปรายการสอนแทน</b>
      <img src="${url}" alt="รายการสอนแทน">
      <div class="sf-doc-b"><a class="btn" href="${url}" download="${esc(name)}">⬇️ บันทึกรูป</a>${navigator.canShare ? '<button type="button" id="sdShare">📤 แชร์</button>' : ''}<button type="button" class="ghost" id="sdPrint">🖨️ พิมพ์ / PDF</button><button type="button" class="ghost" id="sdX">ปิด</button></div></div>`;
    bg.addEventListener('click', (e) => { if (e.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    bg.querySelector('#sdX').onclick = () => bg.remove();
    bg.querySelector('#sdPrint').onclick = () => {
      const f = document.createElement('iframe');
      f.style.cssText = 'position:fixed;width:0;height:0;border:0;right:0;bottom:0';
      document.body.appendChild(f);
      f.contentDocument.write(`<html><head><title>${esc(name.replace('.png', ''))}</title><style>@page{size:A4;margin:10mm}body{margin:0}img{width:100%}</style></head><body><img src="${url}"></body></html>`);
      f.contentDocument.close();
      f.contentWindow.onload = () => { f.contentWindow.print(); setTimeout(() => f.remove(), 2000); };
      setTimeout(() => { try { f.contentWindow.print(); } catch {} }, 600);
    };
    const sh = bg.querySelector('#sdShare');
    if (sh) sh.onclick = async () => {
      try {
        const blob = await (await fetch(url)).blob();
        const file = new File([blob], name, { type: 'image/png' });
        if (!navigator.canShare({ files: [file] })) return toast('อุปกรณ์นี้แชร์รูปไม่ได้ ใช้ปุ่มบันทึกรูปแทน');
        await navigator.share({ files: [file], title: 'รายการครูสอนแทน' });
      } catch (e) { if (e.name !== 'AbortError') toast('แชร์ไม่สำเร็จ'); }
    };
  }

  // ======================= สอนแทน =======================
  pages.subs = async (params) => {
    const t = params.get('t') || 'all';
    if (t === 'assign') return assignPage(params);
    if (t === 'stats') return statsPage(params);
    const date = params.get('d') || todayTH();
    const [b, mine] = await Promise.all([GET(`/api/subs/board?date=${date}`), GET('/api/subs/mine')]);
    const unseen = mine.as_sub.filter((r) => !r.seen_at && r.on_date >= mine.today && r.status === 'assigned');
    const tab = t === 'mine' ? 'mine' : 'all';
    const groups = [...new Set([...b.subs.map((r) => r.grp), ...b.away.map((r) => r.grp)].filter(Boolean))].sort((a, c) => a.localeCompare(c, 'th'));
    app.innerHTML = `<div class="sf">
      <div class="sf-bar violet"><b>🔁 สอนแทน</b><span>
        ${b.can_assign ? `<a href="#/subs?t=assign&d=${date}" class="sf-hbtn amber">＋ จัดครูสอนแทน</a>` : ''}
        ${b.can_assign || b.can_review ? '<a href="#/subs?t=stats" class="sf-hbtn">สถิติ</a>' : ''}</span></div>
      <div class="sf-tabs"><a href="#/subs?d=${date}" class="${tab === 'all' ? 'on' : ''}">ทั้งโรงเรียน</a><a href="#/subs?t=mine" class="${tab === 'mine' ? 'on' : ''}">ของฉัน ${unseen.length ? `<span class="sf-dot">${unseen.length}</span>` : ''}</a></div>
      <div id="sfBody"></div></div>`;
    const body = $('#sfBody');
    if (tab === 'mine') {
      const card = (r, me) => `<div class="sf-card ${me && !r.seen_at && r.status === 'assigned' ? 'new' : ''}">
        <div class="sf-ch"><b>${esc(thD(r.on_date))} · คาบ ${r.slot}</b>${spill(r.status)}</div>
        <div>${esc(r.room)} ${esc(r.subject_code || '')} ${esc(r.subject_name || '')}</div>
        <div class="muted small">${me ? `สอนแทน ${esc(r.owner_name)}` : `ผู้สอนแทน ${esc(r.sub_name)}`}${r.note ? ` · ${esc(r.note)}` : ''}${r.by_name ? ` · จัดโดย ${esc(r.by_name)}` : ''}</div>
        ${me && r.on_date === mine.today ? `<a class="sf-go" href="#/check?c=${r.classroom_id}&s=${r.slot}&d=${r.on_date}">เช็คชื่อคาบนี้ ›</a>` : ''}</div>`;
      body.innerHTML = `<div class="section-t">คาบที่ฉันได้รับมอบหมายไปสอนแทน</div>
        ${mine.as_sub.map((r) => card(r, true)).join('') || '<div class="card muted">ไม่มีรายการ</div>'}
        <div class="section-t">คาบของฉันที่มีครูสอนแทน</div>
        ${mine.as_owner.map((r) => card(r, false)).join('') || '<div class="card muted">ไม่มีรายการ</div>'}
        <p class="muted small">แสดงย้อนหลัง 7 วันถึงล่วงหน้า · เปิดหน้านี้แล้วถือว่ารับทราบ หัวหน้ากลุ่มสาระจะเห็นว่าท่านรับทราบแล้ว</p>`;
      if (unseen.length) api('POST', '/api/subs/seen', { ids: unseen.map((r) => r.id) }).catch(() => {});
      return;
    }
    const draw = () => {
      const g = $('#sfG')?.value || '';
      const subs = b.subs.filter((r) => !g || r.grp === g);
      const away = b.away.filter((r) => !g || r.grp === g);
      const bySlot = new Map();
      subs.forEach((r) => { if (!bySlot.has(r.slot)) bySlot.set(r.slot, []); bySlot.get(r.slot).push(r); });
      $('#sfList').innerHTML = `${away.length ? `<div class="sf-away"><b>ครูที่ไม่อยู่วันนี้ ${away.length} คน</b>${away.map((l) => `<div>✈️ ${esc(l.name)} <span class="muted">· ${esc(l.kind)} · ${esc(l.topic)}${l.slots.length ? ` · คาบ ${l.slots.join(',')}` : ''}</span> ${lpill(l.status)}</div>`).join('')}</div>` : ''}
        ${[...bySlot].map(([sl, rows]) => `<div class="sf-slot"><div class="sf-sh">คาบ ${sl}</div>${rows.map((r) => `<div class="sf-row">
          <div><b>${esc(r.room)}</b> <span class="muted small">${esc(r.subject_code || '')} ${esc(r.subject_name || '')}</span></div>
          <div class="small">${esc(short(r.owner_name))} <span class="sf-arr">➜</span> <b>${esc(short(r.sub_name))}</b> ${spill(r.status)} ${r.seen_at || r.status === 'done' ? '<span class="sf-seen">✓ รับทราบ</span>' : ''}</div>
          ${r.note ? `<div class="muted small">${esc(r.note)}</div>` : ''}</div>`).join('')}</div>`).join('') || '<div class="card empty">ไม่มีรายการสอนแทนในวันนี้</div>'}`;
    };
    body.innerHTML = `<div class="sf-date"><a href="#/subs?d=${addDays(date, -1)}" class="sf-nb">‹</a><input type="date" id="sfD" value="${date}"><a href="#/subs?d=${addDays(date, 1)}" class="sf-nb">›</a><a href="#/subs" class="sf-today">วันนี้</a></div>
      <div class="sf-date"><select id="sfG"><option value="">ทุกกลุ่มสาระ</option>${groups.map((g) => `<option>${esc(g)}</option>`).join('')}</select><button type="button" class="sf-share" id="sfDoc">🖼️ รูป/PDF แชร์</button></div>
      <div class="muted small" style="margin:2px 4px 8px">${esc(thD(date))}</div><div id="sfList"></div>`;
    $('#sfD').onchange = (e) => e.target.value && (location.hash = `#/subs?d=${e.target.value}`);
    $('#sfG').onchange = draw;
    $('#sfDoc').onclick = () => { const g = $('#sfG').value; subDoc(date, b.subs.filter((r) => !g || r.grp === g), b.away.filter((r) => !g || r.grp === g), g); };
    draw();
  };

  // ---------- จัดครูสอนแทน ----------
  async function assignPage(params) {
    let date = params.get('d') || todayTH();
    let S = await GET(`/api/subs/setup?date=${date}`);
    let absent = Number(params.get('u')) || 0;
    let grp = '';
    let subGrp = null; // null = ตามกลุ่มสาระของครูที่ไม่อยู่
    let pick = {}; // `${slot}|${cid}` -> sub id
    let off = {}; // คาบที่ไม่เลือก
    let q = '';
    const tById = () => new Map(S.teachers.map((t) => [t.id, t]));
    const allowed = (t) => !S.scope || S.scope.includes(t.grp);
    const awayOf = (id, slot) => S.leaves.find((l) => l.user_id === id && l.from_date <= S.date && l.to_date >= S.date && (!l.slots.length || !slot || l.slots.includes(slot)));
    const teachAt = (id, slot) => S.timetable.find((e) => e.t === id && e.slot === slot);
    const subAt = (id, slot) => S.subs.find((r) => r.sub_id === id && r.slot === slot);
    const stateOf = (id, slot) => (awayOf(id, slot) ? 'away' : subAt(id, slot) ? 'subbing' : teachAt(id, slot) ? 'teach' : 'free');
    const needs = () => S.timetable.filter((e) => e.t === absent).sort((a, b) => a.slot - b.slot);
    const done = (e) => S.subs.find((r) => r.owner_id === absent && r.slot === e.slot && r.classroom_id === e.cid);
    const groups = () => [...new Set(S.teachers.map((t) => t.grp).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'th'));
    // ระเบียบ: ลากิจ / ไปราชการ ต้องให้ครูต่างกลุ่มสาระสอนแทน
    const ruleLeave = () => S.leaves.find((l) => l.user_id === absent && l.from_date <= S.date && l.to_date >= S.date && (S.other_group_kinds || []).includes(l.kind));
    const sameGrpBlocked = (t) => { const a = tById().get(absent); return !!(ruleLeave() && a?.grp && t.grp === a.grp); };

    const reload = async () => { S = await GET(`/api/subs/setup?date=${date}`); pick = {}; off = {}; draw(); };
    const suggest = () => {
      const taken = new Set();
      for (const e of needs()) {
        if (done(e)) continue;
        const k = `${e.slot}|${e.cid}`;
        const ownG = tById().get(absent)?.grp;
        const other = !!ruleLeave();
        const free = S.teachers.filter((t) => t.id !== absent && stateOf(t.id, e.slot) === 'free' && !taken.has(`${t.id}|${e.slot}`) && !sameGrpBlocked(t))
          .sort((a, b) => (other ? 0 : (b.grp === ownG) - (a.grp === ownG)) || (S.counts[a.id] || 0) - (S.counts[b.id] || 0) || a.name.localeCompare(b.name, 'th'));
        if (free[0]) { pick[k] = free[0].id; taken.add(`${free[0].id}|${e.slot}`); }
      }
      draw();
      toast('เลือกครูที่ว่างคาบนั้นและสอนแทนน้อยที่สุดในเดือนนี้ให้แล้ว ตรวจก่อนกดมอบหมาย');
    };

    const draw = () => {
      const T = tById();
      const abs = T.get(absent);
      const absList = S.teachers.filter((t) => allowed(t) && (!grp || t.grp === grp) && (!q || (t.name + (t.code || '')).toLowerCase().includes(q.toLowerCase())))
        .sort((a, b) => (!!awayOf(b.id) - !!awayOf(a.id)) || a.name.localeCompare(b.name, 'th'));
      const lv = abs && S.leaves.filter((l) => l.user_id === absent);
      const sg = subGrp ?? (ruleLeave() ? '' : abs?.grp || '');
      const gridT = S.teachers.filter((t) => t.id !== absent && (!sg || t.grp === sg));
      const needSlots = new Set(needs().filter((e) => !done(e)).map((e) => e.slot));
      const opt = (e) => {
        const k = `${e.slot}|${e.cid}`;
        const list = S.teachers.filter((t) => t.id !== absent && (!sg || t.grp === sg || pick[k] === t.id))
          .map((t) => ({ t, st: stateOf(t.id, e.slot), same: sameGrpBlocked(t) }))
          .sort((a, b) => a.same - b.same || (a.st === 'free' ? 0 : 1) - (b.st === 'free' ? 0 : 1) || (S.counts[a.t.id] || 0) - (S.counts[b.t.id] || 0) || a.t.name.localeCompare(b.t.name, 'th'));
        const lab = { free: 'ว่าง', teach: 'ติดสอน', subbing: 'สอนแทนอยู่แล้ว', away: 'ลา/ราชการ' };
        return `<select data-k="${k}"><option value="">— เลือกครูผู้สอนแทน —</option>${list.map(({ t, st, same }) => `<option value="${t.id}" ${pick[k] === t.id ? 'selected' : ''} ${st === 'away' ? 'disabled' : ''}>${same ? '⚠️' : st === 'free' ? '🟢' : st === 'away' ? '🔴' : '🔵'} ${esc(short(t.name))} · ${lab[st]}${same ? ' · กลุ่มสาระเดียวกัน' : ''}${S.counts[t.id] ? ` · เดือนนี้ ${S.counts[t.id]}` : ''}</option>`).join('')}</select>`;
      };
      app.innerHTML = `<div class="sf">
        <div class="sf-bar violet"><a href="#/subs?d=${date}" class="sf-hbtn">‹ กลับ</a><b>จัดครูสอนแทน</b><button type="button" class="sf-hbtn" id="rl">⟳</button></div>
        <div class="card sf-form">
          <div class="row"><div><label>วันที่ไม่อยู่</label><input type="date" id="aD" value="${date}"></div>
            <div><label>กลุ่มสาระ (ครูที่ไม่อยู่)</label><select id="aG"><option value="">${S.scope ? 'กลุ่มสาระของท่าน' : 'ทั้งหมด'}</option>${groups().filter((g) => !S.scope || S.scope.includes(g)).map((g) => `<option ${g === grp ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div></div>
          <label>ครูที่ไม่อยู่ <input id="aQ" class="sf-q" placeholder="ค้นหาชื่อครู" value="${esc(q)}"></label>
          <select id="aU"><option value="">— เลือกครู —</option>${absList.map((t) => `<option value="${t.id}" ${t.id === absent ? 'selected' : ''}>${awayOf(t.id) ? '✈️ ' : ''}${esc(t.name)}${t.grp ? ` (${esc(t.grp)})` : ''}</option>`).join('')}</select>
          ${lv && lv.length ? `<div class="sf-leave">${lv.map((l) => `<div>✈️ <b>${esc(l.kind)}</b> ${esc(l.topic)} · ${esc(range(l.from_date, l.to_date))}${l.slots.length ? ` · คาบ ${l.slots.join(',')}` : ''} ${lpill(l.status)}</div>`).join('')}</div>` : ''}
          ${abs && ruleLeave() ? `<div class="sf-rule">ระเบียบโรงเรียน: ${esc(ruleLeave().kind)} ต้องให้ครู<b>ต่างกลุ่มสาระ</b>สอนแทน (ผังครูแสดงทุกกลุ่มสาระ และ "แนะนำครูให้" จะไม่เลือกครูกลุ่มสาระ${esc(abs.grp || '')})</div>` : ''}
          ${S.holiday ? `<div class="sf-hol">วันนี้เป็นวันหยุด: ${esc(S.holiday)}</div>` : ''}
          ${S.weekday > 5 ? '<div class="sf-hol">วันเสาร์-อาทิตย์ไม่มีคาบเรียน</div>' : ''}
        </div>
        ${abs ? `
        <div class="card">
          <div class="sf-ch"><b>ผังครูวันนี้ <span class="muted small">${esc(thD(date))}</span></b>
            <select id="aSG"><option value="">ทุกกลุ่มสาระ</option>${groups().map((g) => `<option ${g === sg ? 'selected' : ''}>${esc(g)}</option>`).join('')}</select></div>
          <div class="sf-leg"><span class="teach">มีคาบสอน</span><span class="free">ว่าง (แตะเลือก)</span><span class="away">ลา/ราชการ</span><span class="subbing">สอนแทนแล้ว</span><span class="need">คาบที่ต้องหาคนสอน</span></div>
          <div class="scroll"><table class="sf-grid"><thead><tr><th>ครู</th>${S.slots.map((s) => `<th class="${needSlots.has(s.slot) ? 'need' : ''}">${s.slot}<small>${esc(s.starts)}</small></th>`).join('')}</tr></thead>
          <tbody>${gridT.map((t) => `<tr><th>${esc(short(t.name))}${S.counts[t.id] ? `<small>แทน ${S.counts[t.id]}</small>` : ''}</th>${S.slots.map((s) => {
            const st = stateOf(t.id, s.slot);
            const e = teachAt(t.id, s.slot);
            const chosen = Object.entries(pick).some(([k, v]) => v === t.id && Number(k.split('|')[0]) === s.slot);
            return `<td class="${st} ${chosen ? 'chosen' : ''}" ${st === 'free' && needSlots.has(s.slot) && !sameGrpBlocked(t) ? `data-t="${t.id}" data-s="${s.slot}"` : ''}>${st === 'teach' ? esc(e.room) : st === 'subbing' ? 'แทน' : st === 'away' ? 'ไม่อยู่' : chosen ? '✓' : ''}</td>`;
          }).join('')}</tr>`).join('') || `<tr><td colspan="${S.slots.length + 1}" class="muted">ไม่มีครูในกลุ่มสาระนี้</td></tr>`}</tbody></table></div>
        </div>
        <div class="card">
          <div class="sf-ch"><b>คาบสอนของ ${esc(short(abs.name))} <span class="muted small">${esc(thD(date))}</span></b><button type="button" class="ghost sf-sm" id="aAuto">✨ แนะนำครูให้</button></div>
          ${needs().map((e) => {
            const k = `${e.slot}|${e.cid}`;
            const d = done(e);
            const sl = S.slots.find((s) => s.slot === e.slot);
            return `<div class="sf-need ${d ? 'is-done' : ''}">
              <label class="sf-nl">${d ? '✓' : `<input type="checkbox" data-off="${k}" ${off[k] ? '' : 'checked'}>`} <b>คาบ ${e.slot}</b> <span class="muted small">${esc(sl ? sl.starts + '-' + sl.ends : '')}</span> · ${esc(e.room)} <span class="muted small">${esc(e.code || '')} ${esc(e.name || '')}</span></label>
              ${d ? `<div class="small">มอบหมายแล้ว: <b>${esc(d.sub_name)}</b> ${spill(d.status)}</div>` : opt(e)}</div>`;
          }).join('') || '<p class="muted">ไม่มีคาบสอนในวันนี้ (ตามตารางสอน)</p>'}
          <textarea id="aN" rows="2" maxlength="200" placeholder="หมายเหตุ (ไม่บังคับ) เช่น ลาป่วย / งานที่มอบหมาย"></textarea>
          <button type="button" id="aSave" class="sf-big">มอบหมายครูสอนแทน</button>
        </div>` : '<div class="card muted">เลือกวันที่และครูที่ไม่อยู่ ระบบจะแสดงคาบสอนของครูคนนั้นในวันดังกล่าว</div>'}
        <div class="card"><div class="sf-ch"><b>รายการสอนแทนของวันนี้</b><button type="button" class="sf-share" id="aDoc">🖼️ รูป/PDF แชร์</button></div><p class="muted small" style="margin:0 0 4px">ครูผู้สอนแทนเห็นแจ้งเตือนเมื่อเข้าระบบ</p>
          ${S.subs.map((r) => `<div class="sf-row"><div><b>คาบ ${r.slot} · ${esc(r.room)}</b> ${spill(r.status)} ${r.seen_at ? '<span class="sf-seen">✓ รับทราบ</span>' : ''}</div>
            <div class="small">${esc(short(r.owner_name))} <span class="sf-arr">➜</span> <b>${esc(short(r.sub_name))}</b>${r.note ? ` · ${esc(r.note)}` : ''}</div>
            ${!S.scope || S.scope.includes(r.grp) ? `<button type="button" class="link" data-cancel="${r.id}">ยกเลิก</button>` : ''}</div>`).join('') || '<p class="muted">ยังไม่มี</p>'}</div>
      </div>`;
      $('#rl').onclick = reload;
      $('#aD').onchange = (e) => { if (!e.target.value) return; date = e.target.value; history.replaceState(null, '', `#/subs?t=assign&d=${date}${absent ? `&u=${absent}` : ''}`); reload(); };
      $('#aG').onchange = (e) => { grp = e.target.value; draw(); };
      $('#aQ').oninput = (e) => { q = e.target.value; const p = e.target.selectionStart; draw(); const n = $('#aQ'); n.focus(); n.setSelectionRange(p, p); };
      $('#aU').onchange = (e) => { absent = Number(e.target.value) || 0; pick = {}; off = {}; subGrp = null; history.replaceState(null, '', `#/subs?t=assign&d=${date}${absent ? `&u=${absent}` : ''}`); draw(); };
      if (!abs) return bindCancel();
      $('#aSG').onchange = (e) => { subGrp = e.target.value; draw(); };
      $('#aAuto').onclick = suggest;
      app.querySelectorAll('select[data-k]').forEach((s) => (s.onchange = () => { pick[s.dataset.k] = Number(s.value) || undefined; draw(); }));
      app.querySelectorAll('input[data-off]').forEach((c) => (c.onchange = () => { off[c.dataset.off] = !c.checked; }));
      app.querySelectorAll('td[data-t]').forEach((td) => (td.onclick = () => {
        const tid = Number(td.dataset.t);
        const slot = Number(td.dataset.s);
        const e = needs().find((n) => n.slot === slot && !done(n));
        if (!e) return;
        const k = `${e.slot}|${e.cid}`;
        pick[k] = pick[k] === tid ? undefined : tid;
        draw();
      }));
      $('#aSave').onclick = () => save(false);
      bindCancel();
    };
    const bindDoc = () => { const b = $('#aDoc'); if (b) b.onclick = () => subDoc(date, S.subs, S.leaves.filter((l) => l.from_date <= date && l.to_date >= date), S.scope ? S.scope[0] : ''); };
    const bindCancel = () => bindDoc() || app.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => {
      if (!confirm('ยกเลิกการมอบหมายรายการนี้?')) return;
      try { await api('DELETE', `/api/subs/${b.dataset.cancel}`); toast('ยกเลิกแล้ว'); reload(); } catch (e) { toast(e.message); }
    }));
    const save = async (force) => {
      const items = needs().filter((e) => !done(e) && !off[`${e.slot}|${e.cid}`]).map((e) => ({ slot: e.slot, classroom_id: e.cid, sub_id: pick[`${e.slot}|${e.cid}`] }));
      if (!items.length) return toast('เลือกคาบที่ต้องการหาคนสอนแทน');
      const miss = items.filter((i) => !i.sub_id);
      if (miss.length) return toast(`ยังไม่ได้เลือกครูผู้สอนแทน คาบ ${miss.map((i) => i.slot).join(', ')} (ไม่ต้องการคาบไหน ให้เอาเครื่องหมายถูกออก)`);
      try {
        const r = await api('POST', '/api/subs', { date, owner_id: absent, note: $('#aN').value, items, force });
        toast(`มอบหมายครูสอนแทนแล้ว ${r.count} คาบ`);
        reload();
      } catch (e) {
        if (e.status === 409 && e.data?.needForce) { if (confirm(`${e.message}\n\nต้องการมอบหมายต่อหรือไม่?`)) save(true); return; }
        alert(e.message);
      }
    };
    draw();
  }

  // ---------- สถิติ / ประวัติสอนแทน ----------
  async function statsPage(params) {
    const q = new URLSearchParams();
    if (params.get('from')) q.set('from', params.get('from'));
    if (params.get('to')) q.set('to', params.get('to'));
    const s = await GET(`/api/subs/stats?${q}`);
    const max = Math.max(1, ...s.people.map((p) => p.sub));
    app.innerHTML = `<div class="sf">
      <div class="sf-bar indigo"><a href="#/subs" class="sf-hbtn">‹ กลับ</a><b>สถิติ / ประวัติสอนแทน</b><span></span></div>
      <div class="card"><div class="row"><div><label>ตั้งแต่</label><input type="date" id="sF" value="${s.from}"></div><div><label>ถึง</label><input type="date" id="sT" value="${s.to}"></div></div>
        <div class="sf-kpi"><div><b>${s.total}</b><small>คาบที่จัดสอนแทน</small></div><div><b>${s.done}</b><small>เช็คชื่อแล้ว (สอนแล้ว)</small></div><div><b>${s.people.filter((p) => p.sub).length}</b><small>ครูที่สอนแทน</small></div></div></div>
      <div class="card"><h2 style="margin-top:0">รายครู</h2><div class="scroll"><table><thead><tr><th>ครู</th><th>สอนแทน (คาบ)</th><th>สอนแล้ว</th><th>มีคนสอนแทนให้</th></tr></thead>
        <tbody>${s.people.map((p) => `<tr><td>${esc(p.name)}</td><td><div class="sf-bar2"><i style="width:${(p.sub / max) * 100}%"></i><b>${p.sub}</b></div></td><td>${p.done}</td><td>${p.owner}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">ไม่มีข้อมูล</td></tr>'}</tbody></table></div></div>
      <div class="card"><h2 style="margin-top:0">ประวัติ</h2>${s.items.map((r) => `<div class="sf-row"><div><b>${esc(thD(r.on_date))} · คาบ ${r.slot} · ${esc(r.room)}</b> ${spill(r.status)}</div><div class="small">${esc(short(r.owner_name))} <span class="sf-arr">➜</span> ${esc(short(r.sub_name))}${r.note ? ` · ${esc(r.note)}` : ''}</div></div>`).join('') || '<p class="muted">ไม่มีข้อมูล</p>'}</div></div>`;
    const go = () => (location.hash = `#/subs?t=stats&from=${$('#sF').value}&to=${$('#sT').value}`);
    $('#sF').onchange = go;
    $('#sT').onchange = go;
  }

  // ======================= ไปราชการ / ลา =======================
  pages.leave = async (params) => {
    if (params.get('t') === 'review') return reviewPage(params);
    const d = await GET('/api/leaves/mine');
    let edit = null;
    let pickSlots = new Set();
    const draw = () => {
      const f = edit || { kind: d.kinds[0], topic: '', from_date: d.today, to_date: d.today, slots: [] };
      app.innerHTML = `<div class="sf">
        <div class="sf-bar sky"><b>✈️ แจ้งไปราชการ / ลา</b><span></span></div>
        <div class="card sf-form">
          ${edit ? '<div class="sf-hol">กำลังแก้ไขรายการเดิม</div>' : ''}
          <label>ประเภท</label><select id="lK">${d.kinds.map((k) => `<option ${k === f.kind ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select>
          <label>เรื่อง / สถานที่</label><input id="lT" maxlength="120" placeholder="เช่น ประชุมที่ สพม. / อบรมหลักสูตร..." value="${esc(f.topic)}">
          <div class="row"><div><label>ตั้งแต่วันที่</label><input type="date" id="lF" value="${f.from_date}"></div><div><label>ถึงวันที่</label><input type="date" id="lE" value="${f.to_date}"></div></div>
          <div id="lP"></div>
          <button type="button" id="lS" class="sf-big sky">${edit ? 'บันทึกการแก้ไข' : '📨 ส่งแจ้ง'}</button>
          ${edit ? '<button type="button" class="ghost" id="lX" style="width:100%;margin-top:6px">ยกเลิกการแก้ไข</button>' : ''}
          <p class="muted small">ระบบส่งให้หัวหน้ากลุ่มสาระเพื่อรับทราบและจัดครูสอนแทน แล้วผ่านรอง ผอ. และ ผอ. ตามลำดับ ไม่ต้องแจ้งซ้ำ</p>
        </div>
        <div class="section-t">รายการของฉัน</div>
        ${d.items.map((l) => `<div class="sf-card"><div class="sf-ch"><b>${esc(l.kind)}</b>${lpill(l.status)}</div>
          <div>${esc(l.topic)}</div><div class="muted small">${esc(range(l.from_date, l.to_date))}${l.slots.length ? ` · เฉพาะคาบ ${l.slots.join(', ')}` : ' · ทั้งวัน'}</div>
          <div class="sf-chain">${[l.ack_name && `รับทราบ: ${l.ack_name}`, l.dep_name && `เห็นชอบ: ${l.dep_name}${l.dep_note ? ` (${l.dep_note})` : ''}`, l.appr_name && `${l.status === 'rejected' ? 'ไม่อนุมัติ' : 'อนุมัติ'}: ${l.appr_name}${l.review_note ? ` (${l.review_note})` : ''}`].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
          <div class="sf-acts">${l.status === 'pending' ? `<button type="button" class="link" data-edit="${l.id}">แก้ไข</button>` : ''}${['pending', 'ack', 'endorsed', 'approved'].includes(l.status) ? `<button type="button" class="link danger" data-cancel="${l.id}">ยกเลิก</button>` : ''}</div></div>`).join('') || '<div class="card muted">ยังไม่มีรายการ</div>'}</div>`;
      const slotsBox = () => {
        const one = $('#lF').value && $('#lF').value === $('#lE').value;
        $('#lP').innerHTML = one && d.slots.length ? `<div class="sf-ch" style="margin-top:8px"><span class="small"><b>เฉพาะบางคาบ</b> (ไม่เลือก = ทั้งวัน)</span></div>
          <div class="sf-chips">${d.slots.map((s) => `<button type="button" data-s="${s.slot}" class="${pickSlots.has(s.slot) ? 'on' : ''}">คาบ ${s.slot}<small>${esc(s.starts)}</small></button>`).join('')}</div>` : '';
        $('#lP').querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { const n = Number(b.dataset.s); pickSlots.has(n) ? pickSlots.delete(n) : pickSlots.add(n); slotsBox(); }));
      };
      $('#lF').onchange = () => { if ($('#lE').value < $('#lF').value) $('#lE').value = $('#lF').value; slotsBox(); };
      $('#lE').onchange = slotsBox;
      slotsBox();
      $('#lS').onclick = async () => {
        const body = { kind: $('#lK').value, topic: $('#lT').value, from_date: $('#lF').value, to_date: $('#lE').value, slots: [...pickSlots] };
        try {
          if (edit) await api('PUT', `/api/leaves/${edit.id}`, body); else await api('POST', '/api/leaves', body);
          toast(edit ? 'บันทึกการแก้ไขแล้ว' : 'ส่งแจ้งแล้ว');
          pages.leave(new URLSearchParams());
        } catch (e) { toast(e.message); }
      };
      $('#lX') && ($('#lX').onclick = () => { edit = null; pickSlots = new Set(); draw(); });
      app.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => { edit = d.items.find((l) => l.id === Number(b.dataset.edit)); pickSlots = new Set(edit.slots); draw(); scrollTo(0, 0); }));
      app.querySelectorAll('[data-cancel]').forEach((b) => (b.onclick = async () => {
        if (!confirm('ยกเลิกรายการนี้? (รายการสอนแทนที่จัดไว้แล้ว ให้แจ้งหัวหน้ากลุ่มสาระยกเลิก)')) return;
        try { await api('POST', `/api/leaves/${b.dataset.cancel}/cancel`); toast('ยกเลิกแล้ว'); pages.leave(new URLSearchParams()); } catch (e) { toast(e.message); }
      }));
    };
    draw();
  };

  async function reviewPage(params) {
    const from = params.get('from') || '';
    const to = params.get('to') || '';
    const d = await GET(`/api/leaves/review?from=${from}&to=${to}`);
    let g = params.get('g') || '';
    let f = params.get('f') || 'todo';
    const ACT = { ack: ['รับทราบ', 'sky'], endorse: ['ลงความเห็น / เห็นชอบ', 'indigo'], approve: ['อนุมัติ', 'green'], reject: ['ไม่อนุมัติ', 'red'] };
    const draw = () => {
      const items = d.items.filter((l) => (!g || l.grp === g) && (f === 'all' || (f === 'todo' ? l.acts.some((a) => a !== 'reject') : ['pending', 'ack', 'endorsed', 'approved'].includes(l.status))));
      const todo = d.items.filter((l) => l.acts.some((a) => a !== 'reject')).length;
      app.innerHTML = `<div class="sf">
        <div class="sf-bar sky"><b>✈️ รายการแจ้งไปราชการ/ลา</b><span class="small">${todo ? `รอท่าน ${todo} รายการ` : ''}</span></div>
        <div class="card"><div class="row"><div><label>ตั้งแต่</label><input type="date" id="rF" value="${d.from}"></div><div><label>ถึง</label><input type="date" id="rT" value="${d.to}"></div></div>
          <div class="row"><div><select id="rG"><option value="">ทุกกลุ่มสาระ</option>${d.groups.map((x) => `<option ${x === g ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
          <div><select id="rS"><option value="todo" ${f === 'todo' ? 'selected' : ''}>รอดำเนินการ</option><option value="active" ${f === 'active' ? 'selected' : ''}>ที่ยังใช้อยู่ทั้งหมด</option><option value="all" ${f === 'all' ? 'selected' : ''}>ทั้งหมด</option></select></div></div>
          <p class="muted small" style="margin:6px 0 0">ลำดับ: ครูแจ้ง → หัวหน้ากลุ่มสาระรับทราบ${d.chain.deputy ? ' → รอง ผอ. เห็นชอบ' : ''} → ${d.chain.director ? 'ผอ. อนุมัติ' : 'ผู้ดูแลระบบอนุมัติ (ยังไม่ได้ตั้ง ผอ.)'}</p></div>
        ${items.map((l) => `<div class="sf-card"><div class="sf-ch"><b>${esc(l.name)}</b>${lpill(l.status)}</div>
          <div class="muted small">${esc(l.grp || '-')}</div>
          <div><b>${esc(l.kind)}</b> · ${esc(l.topic)}</div>
          <div class="small">${esc(range(l.from_date, l.to_date))}${l.slots.length ? ` · เฉพาะคาบ ${l.slots.join(', ')}` : ' · ทั้งวัน'}</div>
          <div class="sf-chain">${[l.ack_name && `รับทราบ: ${l.ack_name}`, l.dep_name && `เห็นชอบ: ${l.dep_name}${l.dep_note ? ` (${l.dep_note})` : ''}`, l.appr_name && `${l.status === 'rejected' ? 'ไม่อนุมัติ' : 'อนุมัติ'}: ${l.appr_name}${l.review_note ? ` (${l.review_note})` : ''}`].filter(Boolean).map((t) => `<span>${esc(t)}</span>`).join('')}</div>
          <div class="sf-acts">${l.acts.map((a) => `<button type="button" class="sf-act ${ACT[a][1]}" data-id="${l.id}" data-a="${a}">${ACT[a][0]}</button>`).join('')}
            ${['pending', 'ack', 'endorsed', 'approved'].includes(l.status) ? `<a class="sf-act violet" href="#/subs?t=assign&d=${l.from_date > todayTH() ? l.from_date : todayTH() <= l.to_date ? todayTH() : l.from_date}&u=${l.user_id}">จัดครูสอนแทน</a>` : ''}</div></div>`).join('') || '<div class="card empty">ไม่มีรายการ</div>'}</div>`;
      const go = () => (location.hash = `#/leave?t=review&from=${$('#rF').value}&to=${$('#rT').value}&g=${encodeURIComponent(g)}&f=${f}`);
      $('#rF').onchange = go;
      $('#rT').onchange = go;
      $('#rG').onchange = (e) => { g = e.target.value; draw(); };
      $('#rS').onchange = (e) => { f = e.target.value; draw(); };
      app.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => {
        const a = b.dataset.a;
        let note = '';
        if (a === 'endorse' || a === 'reject' || a === 'approve') {
          note = prompt(a === 'endorse' ? 'ความเห็นรอง ผอ. (ไม่บังคับ)' : a === 'reject' ? 'เหตุผลที่ไม่อนุมัติ' : 'หมายเหตุ (ไม่บังคับ)', '');
          if (note === null) return;
        } else if (!confirm('รับทราบรายการนี้?')) return;
        try {
          await api('POST', `/api/leaves/${b.dataset.id}/review`, { action: a, note });
          toast('บันทึกแล้ว');
          Object.assign(d, await GET(`/api/leaves/review?from=${d.from}&to=${d.to}`));
          draw();
        } catch (e) { toast(e.message); }
      }));
    };
    draw();
  }
}
