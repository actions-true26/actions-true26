// ชุมนุม (กิจกรรมพัฒนาผู้เรียน)
//   #/club                 นักเรียน/ผู้ปกครอง: เลือกชุมนุม ดูเวลาเข้าร่วม/ผล · ครู: ชุมนุมของฉัน + ชุมนุมทั้งหมด
//   #/club?id=ID&t=...     ในชุมนุม: สมาชิก · เช็คชื่อ · ผลประเมิน (ครูที่ปรึกษา/งานกิจกรรม)
//   #/club?t=manage        งานกิจกรรม: เปิด/ปิดรับสมัคร · นำเข้าชุมนุม (มีไฟล์ตัวอย่าง) · ใครยังไม่มีชุมนุม

const LOOK = { 1: ['ม', 'blue'], 2: ['ข', 'rose'], 3: ['ส', 'amber'], 4: ['ล', 'purple'], 5: ['ป', 'cyan'] };
const ST = { open: ['เปิดรับ', 'good'], full: ['เต็ม', 'warn'], closed: ['ปิด', ''] };

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, thaiTime, xbar, templateBox, readTable, TABLE_ACCEPT, mapRows, normGrade } = x;
  const staff = () => state.me?.user.kind === 'staff';
  const gl = (d, codes) => (codes.length ? codes.map((c) => d.grades.find((g) => g.code === c)?.label || c).join(' ') : 'ทุกชั้น');
  const untilTxt = (u) => (u ? `ถึง ${thaiDate(u.slice(0, 10))} ${u.slice(11, 16)} น.` : '');

  pages.club = async (params) => {
    if (params.get('id')) return clubView(params);
    if (params.get('t') === 'manage') return manageView();
    return listView();
  };

  // ---------- หน้ารายการ ----------
  async function listView() {
    const d = await GET('/api/clubs');
    if (!d.term) { app.innerHTML = '<div class="card empty">ยังไม่มีภาคเรียนปัจจุบัน</div>'; return; }
    const regTxt = d.reg.open ? `<span class="pill good">เปิดรับสมัคร ${untilTxt(d.reg.until)}</span>` : '<span class="pill">ปิดรับสมัคร</span>';
    const clubCard = (c, extra = '') => `<div class="card cl-card ${c.status}"><div class="cl-h"><span class="cl-ic">🚩</span><div class="cl-t"><b>${esc(c.name)}</b>
        <small>${esc(c.teachers || '-')}${c.place ? ` · ${esc(c.place)}` : ''} · ${esc(gl(d, c.grades))}</small></div>
        <span class="cl-seat ${c.seats ? '' : 'full'}"><b>${c.n}</b>/${c.capacity}</span></div>
        ${c.detail ? `<p class="cl-d">${esc(c.detail)}</p>` : ''}${extra}</div>`;
    if (!staff()) {
      const kids = d.students || [];
      const draw = () => {
        app.innerHTML = `<div class="cl"><div class="cl-top"><h1>ชุมนุม</h1>${regTxt}</div>
          ${!kids.length ? '<div class="card empty">ยังไม่ได้ผูกบัญชีกับนักเรียน</div>' : ''}
          ${kids.map((k) => {
            const my = d.clubs.find((c) => c.id === k.club_id);
            const ok = d.clubs.filter((c) => c.status === 'open' && (!c.grades.length || c.grades.includes(k.grade)));
            return `<div class="card cl-me"><b>${esc(k.name)}</b> <span class="muted small">${esc(k.classroom || '')}</span>
              ${my ? `<div class="cl-mine">🚩 <b>${esc(my.name)}</b><small>ครูที่ปรึกษา ${esc(my.teachers || '-')}${my.place ? ` · ${esc(my.place)}` : ''}</small>
                <div class="cl-stat"><span>เข้าร่วม <b>${k.att?.ok ?? 0}/${k.att?.of ?? 0}</b> ครั้ง${k.att?.pct != null ? ` (${k.att.pct}%)` : ''}</span>
                  <span>ผล <b class="${k.result === 'ผ' ? 'g4' : k.result === 'มผ' ? 'g0' : ''}">${k.result || 'รอประเมิน'}</b></span></div>
                ${k.att?.pct != null && k.att.pct < d.pass_pct ? `<p class="warn-t small">⚠️ เวลาเข้าร่วมต่ำกว่า ${d.pass_pct}% อาจไม่ผ่านกิจกรรม</p>` : ''}</div>`
                : `<p class="${d.reg.open ? 'warn-t' : 'muted'}">${d.reg.open ? 'ยังไม่ได้เลือกชุมนุม เลือกได้จากรายการด้านล่าง' : 'ยังไม่ได้อยู่ชุมนุมใด รอประกาศเปิดรับสมัคร หรือติดต่องานกิจกรรม'}</p>`}
              ${d.reg.open ? `<details class="cl-pick" ${my ? '' : 'open'}><summary>${my ? 'ย้ายชุมนุม' : 'เลือกชุมนุม'} (${ok.length} ชุมนุมที่รับชั้นนี้)</summary>
                ${ok.map((c) => clubCard(c, c.id === my?.id ? '<p class="good-t small">✓ ชุมนุมปัจจุบัน</p>' : `<button type="button" class="cl-join" data-s="${k.id}" data-c="${c.id}" ${c.seats ? '' : 'disabled'}>${c.seats ? `เลือกชุมนุมนี้ (ว่าง ${c.seats})` : 'เต็มแล้ว'}</button>`)).join('') || '<p class="muted">ไม่มีชุมนุมที่รับระดับชั้นนี้</p>'}</details>` : ''}</div>`;
          }).join('')}</div>`;
        app.querySelectorAll('.cl-join').forEach((b) => (b.onclick = async () => {
          const c = d.clubs.find((z) => z.id === Number(b.dataset.c));
          if (!confirm(`เลือก ${c.name}?`)) return;
          try { await api('POST', '/api/clubs/join', { student_id: Number(b.dataset.s), club_id: c.id }); toast(`เข้าร่วม ${c.name} แล้ว`); Object.assign(d, await GET('/api/clubs')); kids.splice(0, kids.length, ...(d.students || [])); draw(); }
          catch (e) { toast(e.message); Object.assign(d, await GET('/api/clubs')); draw(); }
        }));
      };
      draw();
      return;
    }
    const mine = d.clubs.filter((c) => d.mine.includes(c.id));
    app.innerHTML = `<div class="cl"><div class="cl-top"><h1>ชุมนุม</h1>${regTxt}</div>
      <div class="cl-bar"><button type="button" id="clNew">+ สร้างชุมนุม${d.can_edit_all ? '' : 'ของฉัน'}</button>
        ${d.can_manage ? '<a class="btn ghost" href="#/club?t=manage">📋 งานกิจกรรม: รับสมัคร / นำเข้า / รายงาน</a>' : ''}</div>
      <div class="section-t">ชุมนุมของฉัน (${mine.length})</div>
      ${mine.map((c) => `<a class="cl-link" href="#/club?id=${c.id}">${clubCard(c, `<div class="cl-sub small muted">เช็คชื่อแล้ว ${c.sessions} ครั้ง · แตะเพื่อเช็คชื่อ/ประเมินผล ›</div>`)}</a>`).join('') || '<div class="card empty small">ยังไม่ได้เป็นครูที่ปรึกษาชุมนุมใด</div>'}
      <div class="section-t">ชุมนุมทั้งหมด ${esc(`ภาคเรียนที่ ${d.term.term_no}/${d.term.year_be}`)} (${d.clubs.length})</div>
      <div class="card"><div class="scroll"><table class="cl-tb"><thead><tr><th class="l">ชุมนุม</th><th class="l">ครูที่ปรึกษา</th><th>ชั้น</th><th>สมาชิก</th><th>สถานะ</th>${d.can_manage ? '<th></th>' : ''}</tr></thead>
        <tbody>${d.clubs.map((c) => `<tr><td class="l"><b>${esc(c.name)}</b>${c.place ? `<br><small class="muted">${esc(c.place)}</small>` : ''}</td><td class="l small">${esc(c.teachers || '-')}</td><td class="small">${esc(gl(d, c.grades))}</td>
          <td><b>${c.n}</b>/${c.capacity}</td><td><span class="pill ${ST[c.status][1]}">${ST[c.status][0]}</span></td>${d.can_manage ? `<td><a href="#/club?id=${c.id}">เปิด ›</a></td>` : ''}</tr>`).join('') || '<tr><td colspan="6" class="muted">ยังไม่มีชุมนุม</td></tr>'}</tbody></table></div></div></div>`;
    $('#clNew').onclick = () => clubForm(d, null, () => listView());
  }

  // ฟอร์มสร้าง/แก้ไขชุมนุม
  function clubForm(d, c, done) {
    const bg = document.createElement('div');
    bg.className = 'sheet-bg';
    const g = new Set(c?.grades || []);
    bg.innerHTML = `<form class="sheet cl-form" role="dialog" aria-modal="true"><div class="grab"></div><b>${c ? 'แก้ไขชุมนุม' : 'สร้างชุมนุม'}</b>
      <label>ชื่อชุมนุม</label><input name="name" maxlength="80" required value="${esc(c?.name || '')}" placeholder="เช่น ชุมนุมดนตรีสากล">
      <div class="cl-row"><div><label>จำนวนรับ (คน)</label><input name="capacity" type="number" min="1" max="500" value="${c?.capacity || 30}" required></div>
        <div><label>สถานะ</label><select name="status">${Object.entries(ST).map(([k, [t]]) => `<option value="${k}" ${(c?.status || 'open') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></div></div>
      <label>รับระดับชั้น (ไม่เลือก = ทุกชั้น)</label><div class="cl-gr">${d.grades.map((x) => `<label><input type="checkbox" name="g" value="${x.code}" ${g.has(x.code) ? 'checked' : ''}> ${esc(x.label)}</label>`).join('')}</div>
      <label>สถานที่</label><input name="place" maxlength="80" value="${esc(c?.place || '')}">
      <label>รายละเอียด</label><textarea name="detail" rows="2" maxlength="400">${esc(c?.detail || '')}</textarea>
      ${d.can_edit_all ? `<label>ครูที่ปรึกษา (รหัสครู คั่นด้วยจุลภาค)</label><input name="teachers" value="${esc(c ? '' : '')}" placeholder="${c ? 'เว้นว่าง = คงเดิม' : 'เช่น T001, T002'}">` : '<p class="muted small">ท่านจะเป็นครูที่ปรึกษาของชุมนุมนี้</p>'}
      <p class="out"></p>
      <div class="actions">${c && !c.n && !c.sessions ? '<button type="button" class="ghost danger" id="cfDel">ลบชุมนุม</button>' : ''}<span class="sp"></span><button type="button" class="ghost" id="cfX">ยกเลิก</button><button type="submit">บันทึก</button></div></form>`;
    document.body.appendChild(bg);
    const f = bg.querySelector('form');
    const close = () => bg.remove();
    bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
    bg.querySelector('#cfX').onclick = close;
    bg.querySelector('#cfDel') && (bg.querySelector('#cfDel').onclick = async () => {
      if (!confirm(`ลบ ${c.name}?`)) return;
      try { await api('DELETE', `/api/clubs/${c.id}`); toast('ลบแล้ว'); close(); location.hash = '#/club'; } catch (e) { toast(e.message); }
    });
    f.onsubmit = async (e) => {
      e.preventDefault();
      const out = f.querySelector('.out');
      const t = f.teachers ? f.teachers.value.split(/[,;]+/).map((s) => s.trim()).filter(Boolean) : [];
      const body = { id: c?.id, name: f.name.value, capacity: Number(f.capacity.value), status: f.status.value, place: f.place.value, detail: f.detail.value, grades: [...f.querySelectorAll('[name=g]:checked')].map((i) => i.value), teachers: t.length ? t : c ? c.tids : [] };
      try { await api('POST', '/api/clubs', body); toast('บันทึกแล้ว'); close(); done(); } catch (er) { out.className = 'out err'; out.textContent = er.message; }
    };
  }

  // ---------- ในชุมนุม ----------
  async function clubView(params) {
    const id = Number(params.get('id'));
    const tab = params.get('t') || 'check';
    const date = params.get('date') || todayTH();
    const d = await GET(`/api/clubs/${id}?date=${date}`);
    const c = d.club;
    const canEdit = c.mine || state.me.user.roles.some((r) => ['admin', 'activity'].includes(r));
    const tabs = [['check', '✅ เช็คชื่อ'], ['mem', '👥 สมาชิก'], ['res', '🏅 ผลประเมิน']];
    const head = () => `<div class="cl"><div class="sc-hd"><a href="#/club" class="sc-back">←</a><span class="sc-hi">🚩</span><div><b>${esc(c.name)}</b>
        <div class="sc-chips"><span>👥 ${d.members.length}/${c.capacity} คน</span><span>เช็คแล้ว ${d.sessions.length} ครั้ง</span>${c.place ? `<span>📍 ${esc(c.place)}</span>` : ''}<span>${esc(c.teachers || '')}</span></div></div>
        ${canEdit ? '<button type="button" class="ghost sm" id="clEdit">แก้ไข</button>' : ''}</div>
      <div class="sc-tabs">${tabs.map(([k, t]) => `<a href="#/club?id=${id}&t=${k}" class="${k === tab ? 'on' : ''}">${t}</a>`).join('')}</div><div id="clBody"></div></div>`;
    app.innerHTML = head();
    const bindEdit = () => $('#clEdit') && ($('#clEdit').onclick = async () => { const L = await GET('/api/clubs'); clubForm(L, c, () => clubView(params)); });
    bindEdit();
    const body = $('#clBody');
    if (!d.members.length && tab !== 'mem') { body.innerHTML = '<div class="card empty">ชุมนุมนี้ยังไม่มีสมาชิก</div>'; return; }

    if (tab === 'mem') {
      body.innerHTML = `<div id="clMem" class="card"><div class="sc-ch"><b>รายชื่อสมาชิก ${esc(c.name)}</b><span class="muted small">${esc(d.term ? `ภาคเรียนที่ ${d.term.term_no}/${d.term.year_be}` : '')} · ครูที่ปรึกษา ${esc(c.teachers || '')}</span></div>
        <div class="scroll"><table class="sc-att"><thead><tr><th>ที่</th><th>เลขประจำตัว</th><th class="l">ชื่อ-นามสกุล</th><th>ชั้น</th><th>เข้าร่วม</th><th>ผล</th><th class="cl-sign">ลงชื่อ</th></tr></thead>
        <tbody>${d.members.map((m, i) => `<tr><td>${i + 1}</td><td>${esc(m.code)}</td><td class="l">${esc(m.name)}</td><td>${esc(m.classroom || '')}${m.number ? `/${esc(m.number)}` : ''}</td><td>${m.of ? `${m.ok}/${m.of}` : '-'}</td><td>${esc(m.result || '')}</td><td class="cl-sign"></td></tr>`).join('') || '<tr><td colspan="7" class="muted">ยังไม่มีสมาชิก</td></tr>'}</tbody></table></div></div>${xbar('#clMem', `รายชื่อ ${c.name}`)}`;
      return;
    }

    if (tab === 'check') {
      const saved = d.today?.marks || {};
      const work = new Map(d.members.map((m) => [m.id, saved[m.id] ?? null]));
      const draw = () => {
        const cnt = {};
        work.forEach((v) => v && (cnt[v] = (cnt[v] || 0) + 1));
        const done = [...work.values()].filter(Boolean).length;
        body.innerHTML = `<div class="card cl-ck"><div class="cl-row"><div><label>วันที่</label><input type="date" id="ckD" value="${esc(date)}" max="${todayTH()}"></div>
            <div class="grow"><label>หัวข้อกิจกรรมครั้งนี้</label><input id="ckT" maxlength="120" value="${esc(d.today?.topic || '')}" placeholder="เช่น ฝึกคอร์ดพื้นฐาน"></div></div>
          ${d.today ? `<p class="ck-note">เช็คชื่อวันนี้แล้ว ${esc(thaiTime(d.sessions.find((s) => s.id === d.today.id)?.taken_at || ''))} · แก้แล้วกดบันทึกซ้ำได้</p>` : ''}
          <div class="cl-cnt"><b>เช็คแล้ว ${done}/${d.members.length}</b>${Object.entries(LOOK).map(([k, [t, col]]) => `<span class="cl-k c-${col}">${t} ${cnt[k] || 0}</span>`).join('')}
            ${canEdit ? '<button type="button" class="ghost sm" id="ckAll">มาทั้งหมด</button>' : ''}</div>
          <div class="cl-rows">${d.members.map((m) => `<div class="cl-r" data-id="${m.id}"><span class="nm">${esc(m.name)}<small>${esc(m.classroom || '')}${m.number ? ` เลขที่ ${esc(m.number)}` : ''}</small></span>
            <span class="bs">${d.codes.map((k) => `<button type="button" data-c="${k.code}" class="${work.get(m.id) === k.code ? `on c-${LOOK[k.code][1]}` : ''}" title="${esc(k.label)}" ${canEdit ? '' : 'disabled'}>${LOOK[k.code][0]}</button>`).join('')}</span></div>`).join('')}</div>
          ${canEdit ? '<div class="actions"><button type="button" id="ckSave">บันทึกการเช็คชื่อ</button></div>' : ''}</div>
          ${d.sessions.length ? `<div class="card"><b>เช็คชื่อแล้ว ${d.sessions.length} ครั้ง</b><div class="cl-ses">${d.sessions.slice().reverse().map((s) => `<span><a href="#/club?id=${id}&t=check&date=${s.on_date}">${esc(thaiDate(s.on_date))}</a>${s.topic ? ` · ${esc(s.topic)}` : ''}${canEdit ? ` <button type="button" class="link danger" data-del="${s.id}" title="ลบการเช็คชื่อครั้งนี้">ลบ</button>` : ''}</span>`).join('')}</div></div>` : ''}`;
        $('#ckD').onchange = (e) => (location.hash = `#/club?id=${id}&t=check&date=${e.target.value}`);
        body.querySelectorAll('.cl-r [data-c]').forEach((b) => (b.onclick = () => { const sid = Number(b.closest('[data-id]').dataset.id); const k = Number(b.dataset.c); work.set(sid, work.get(sid) === k ? null : k); const t = $('#ckT').value; draw(); $('#ckT').value = t; }));
        $('#ckAll') && ($('#ckAll').onclick = () => { const t = $('#ckT').value; d.members.forEach((m) => !work.get(m.id) && work.set(m.id, 1)); draw(); $('#ckT').value = t; });
        $('#ckSave') && ($('#ckSave').onclick = async () => {
          const marks = [...work].filter(([, v]) => v).map(([s, v]) => ({ s, c: v }));
          if (!marks.length) return toast('ยังไม่ได้เช็คใคร');
          if (marks.length < d.members.length && !confirm(`ยังไม่ได้เช็ค ${d.members.length - marks.length} คน บันทึกเท่าที่เช็คหรือไม่?`)) return;
          try { await api('POST', `/api/clubs/${id}/check`, { date, topic: $('#ckT').value, marks }); toast('บันทึกแล้ว'); clubView(new URLSearchParams({ id, t: 'check', date })); } catch (e) { toast(e.message); }
        });
        body.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
          if (!confirm('ลบการเช็คชื่อครั้งนี้ทั้งหมด?')) return;
          try { await api('DELETE', `/api/clubs/${id}/sessions/${b.dataset.del}`); toast('ลบแล้ว'); clubView(params); } catch (e) { toast(e.message); }
        }));
      };
      draw();
      return;
    }

    // ผลประเมิน
    const sel = new Map(d.members.map((m) => [m.id, m.result || '']));
    const draw = () => {
      body.innerHTML = `<div id="clRes" class="card"><div class="sc-ch"><b>ผลการประเมินกิจกรรม ${esc(c.name)}</b><span class="muted small">เกณฑ์: เข้าร่วม ${d.pass_pct}% ขึ้นไป = ผ่าน (ผ) · เช็คชื่อแล้ว ${d.sessions.length} ครั้ง</span></div>
        ${canEdit ? '<div class="cl-bar noprint"><button type="button" class="ghost sm" id="rsAuto">ใช้ผลตามเวลาเข้าร่วม</button></div>' : ''}
        <div class="scroll"><table class="sc-att"><thead><tr><th>ที่</th><th class="l">ชื่อ-นามสกุล</th><th>ชั้น</th><th>เข้าร่วม</th><th>ร้อยละ</th><th>ระบบเสนอ</th><th>ผล</th></tr></thead>
        <tbody>${d.members.map((m, i) => `<tr class="${m.pct != null && m.pct < d.pass_pct ? 'bad' : ''}"><td>${i + 1}</td><td class="l">${esc(m.name)}</td><td>${esc(m.classroom || '')}</td><td>${m.ok}/${m.of}</td><td><b>${m.pct ?? '-'}</b></td><td>${esc(m.suggest || '-')}</td>
          <td>${canEdit ? `<select data-r="${m.id}"><option value="">-</option><option ${sel.get(m.id) === 'ผ' ? 'selected' : ''}>ผ</option><option ${sel.get(m.id) === 'มผ' ? 'selected' : ''}>มผ</option></select>` : `<b>${esc(m.result || '-')}</b>`}</td></tr>`).join('')}</tbody></table></div>
        <p class="small">ผ่าน ${[...sel.values()].filter((v) => v === 'ผ').length} · ไม่ผ่าน ${[...sel.values()].filter((v) => v === 'มผ').length} · ยังไม่ประเมิน ${[...sel.values()].filter((v) => !v).length} คน</p>
        ${canEdit ? '<div class="actions noprint"><button type="button" id="rsSave">บันทึกผลประเมิน</button></div>' : ''}</div>${xbar('#clRes', `ผลประเมิน ${c.name}`)}`;
      body.querySelectorAll('[data-r]').forEach((s) => (s.onchange = () => { sel.set(Number(s.dataset.r), s.value); draw(); }));
      $('#rsAuto') && ($('#rsAuto').onclick = () => { if (!d.sessions.length) return toast('ยังไม่มีการเช็คชื่อ'); d.members.forEach((m) => sel.set(m.id, m.suggest || '')); draw(); toast('ตั้งตามเวลาเข้าร่วมแล้ว กดบันทึกเพื่อยืนยัน'); });
      $('#rsSave') && ($('#rsSave').onclick = async () => {
        try { await api('POST', `/api/clubs/${id}/results`, { items: [...sel].map(([s, r]) => ({ s, r })) }); toast('บันทึกผลแล้ว'); } catch (e) { toast(e.message); }
      });
    };
    draw();
  }

  // ---------- งานกิจกรรม ----------
  async function manageView() {
    const [d, r] = await Promise.all([GET('/api/clubs'), GET('/api/clubs/report')]);
    if (!d.term) { app.innerHTML = '<div class="card empty">ยังไม่มีภาคเรียนปัจจุบัน</div>'; return; }
    const tot = r.rooms.reduce((a, x) => ({ n: a.n + x.n, j: a.j + x.joined, p: a.p + (x.pass || 0), f: a.f + (x.fail || 0) }), { n: 0, j: 0, p: 0, f: 0 });
    const opts = d.clubs.filter((c) => c.status !== 'closed').map((c) => `<option value="${c.id}">${esc(c.name)} (${c.n}/${c.capacity})</option>`).join('');
    app.innerHTML = `<div class="cl"><div class="sc-hd"><a href="#/club" class="sc-back">←</a><span class="sc-hi">📋</span><div><b>งานกิจกรรม · ชุมนุม</b>
        <div class="sc-chips"><span>ภาคเรียนที่ ${d.term.term_no}/${d.term.year_be}</span><span>${d.clubs.length} ชุมนุม</span><span>มีชุมนุมแล้ว ${tot.j}/${tot.n} คน</span></div></div></div>
      ${d.can_edit_all ? `<form class="card cl-reg" id="regF"><b>การรับสมัคร</b><p class="muted small">ตอนนี้: ${d.reg.open ? `เปิดรับสมัคร ${untilTxt(d.reg.until)}` : d.reg.set ? 'หมดเวลารับสมัครแล้ว' : 'ปิด'}</p>
          <div class="cl-row"><label class="cl-sw"><input type="checkbox" name="open" ${d.reg.set ? 'checked' : ''}> เปิดให้นักเรียน/ผู้ปกครองเลือกชุมนุม</label>
          <div><label>ปิดรับอัตโนมัติ (เว้นว่างได้)</label><input type="datetime-local" name="until" value="${esc((d.reg.until || '').replace(' ', 'T'))}"></div></div>
          <button type="submit">บันทึก</button><p class="out"></p></form>
        <div class="card"><b>นำเข้าชุมนุมจากไฟล์</b>${templateBox('clubs')}<input type="file" id="clFile" accept="${TABLE_ACCEPT}"><p class="out" id="clOut"></p></div>` : ''}
      <div id="clRep"><div class="card"><div class="sc-ch"><b>สรุปรายห้อง</b><span class="muted small">ผ่าน ${tot.p} · ไม่ผ่าน ${tot.f}</span></div><div class="scroll"><table class="sc-att"><thead><tr><th class="l">ห้อง</th><th>นักเรียน</th><th>มีชุมนุม</th><th>ยังไม่มี</th><th>ผ</th><th>มผ</th></tr></thead>
        <tbody>${r.rooms.map((x) => `<tr class="${x.n - x.joined ? 'bad' : ''}"><td class="l">${esc(x.label)}</td><td>${x.n}</td><td>${x.joined}</td><td><b>${x.n - x.joined || '-'}</b></td><td>${x.pass || '-'}</td><td>${x.fail || '-'}</td></tr>`).join('')}</tbody></table></div></div>
      <div class="card"><div class="sc-ch"><b>นักเรียนที่ยังไม่มีชุมนุม (${r.none.length})</b>${d.can_edit_all ? '<span class="muted small noprint">เลือกชุมนุมให้ได้ทันที</span>' : ''}</div>
        <div class="scroll"><table class="sc-att"><thead><tr><th class="l">ห้อง</th><th>เลขที่</th><th class="l">ชื่อ-นามสกุล</th>${d.can_edit_all ? '<th class="noprint">จัดเข้าชุมนุม</th>' : ''}</tr></thead>
        <tbody>${r.none.slice(0, 500).map((s) => `<tr><td class="l">${esc(s.classroom)}</td><td>${esc(s.number ?? '')}</td><td class="l">${esc(s.name)}</td>${d.can_edit_all ? `<td class="noprint"><select data-as="${s.id}"><option value="">เลือก…</option>${opts}</select></td>` : ''}</tr>`).join('') || '<tr><td colspan="4" class="muted">ทุกคนมีชุมนุมแล้ว 🎉</td></tr>'}</tbody></table></div>
        ${r.none.length > 500 ? `<p class="muted small">แสดง 500 จาก ${r.none.length} คน</p>` : ''}</div></div>${xbar('#clRep', 'สรุปชุมนุม')}</div>`;
    $('#regF') && ($('#regF').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      try { await api('POST', '/api/clubs/reg', { open: f.open.checked, until: f.until.value || null }); toast('บันทึกแล้ว'); manageView(); } catch (er) { f.querySelector('.out').className = 'out err'; f.querySelector('.out').textContent = er.message; }
    });
    $('#clFile') && ($('#clFile').onchange = async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      const out = $('#clOut');
      let table;
      try { table = await readTable(file); } catch (er) { out.className = 'out err'; out.textContent = er.message; return; }
      const rows = mapRows(table, { name: ['ชื่อชุมนุม', 'ชุมนุม', 'name'], teachers: ['ครูที่ปรึกษา', 'ครู', 'teachers'], capacity: ['จำนวนรับ', 'capacity'], grades: ['ระดับชั้น', 'ชั้น', 'grades'], place: ['สถานที่', 'place'], detail: ['รายละเอียด', 'detail'] })
        .filter((x) => x.name).map((x) => ({ ...x, grades: (x.grades || '').split(/[,\s]+/).filter(Boolean).map((g) => normGrade(g)).join(',') }));
      if (!rows.length) { out.className = 'out err'; out.textContent = 'ไม่พบข้อมูล ตรวจหัวตารางให้ตรงกับไฟล์ตัวอย่าง'; return; }
      if (!confirm(`นำเข้า ${rows.length} ชุมนุม?`)) return;
      try { const x2 = await api('POST', '/api/clubs/import', { rows }); toast(`สร้างใหม่ ${x2.created} · อัปเดต ${x2.updated}`); manageView(); } catch (er) { out.className = 'out err'; out.textContent = er.message; }
    });
    app.querySelectorAll('[data-as]').forEach((s) => (s.onchange = async () => {
      if (!s.value) return;
      const go = async (force) => api('POST', '/api/clubs/join', { student_id: Number(s.dataset.as), club_id: Number(s.value), force });
      try { await go(false); toast('จัดเข้าชุมนุมแล้ว'); s.closest('tr').remove(); }
      catch (e) {
        if (e.status === 409 && e.data?.needForce && confirm(`${e.message} จัดเกินจำนวนรับหรือไม่?`)) { try { await go(true); toast('จัดเข้าชุมนุมแล้ว'); s.closest('tr').remove(); } catch (e2) { toast(e2.message); } }
        else { toast(e.message); s.value = ''; }
      }
    }));
  }
}
