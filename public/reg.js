// งานทะเบียน
//   #/reg            นำเข้าจาก DMC (Excel/CSV) พร้อมเทียบข้อมูลเดิมก่อนนำเข้า
//   #/reg?t=list     ทะเบียนนักเรียน ค้นหา · เปลี่ยนสถานะ (ย้ายออก/จบ/ออกกลางคัน/กลับมาเรียน) · ส่งออกรายชื่อ
//   #/reg?t=sgs      ส่งออกผลการเรียนแยกกลุ่มคะแนนแบบ SGS (ทั้งโรงเรียน/รายห้อง/รายวิชา)

const ST_CLS = { active: 'good', moved: 'warn', graduated: 'info', left: 'bad' };
const csvCell = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
export function downloadCSV(name, rows) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }));
  a.download = name.replace(/[\\/:*?"<>|]/g, '-') + '.csv';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}
// แถวผลการเรียนแบบ SGS (ใช้ทั้งหน้าทะเบียนและปุ่มในหน้า ปพ.5)
export function sgsRows(courses) {
  const head = ['รหัสวิชา', 'ชื่อวิชา', 'ห้อง', 'เลขที่', 'เลขประจำตัว', 'ชื่อ-นามสกุล', 'ก่อนกลางภาค', 'กลางภาค', 'หลังกลางภาค', 'ปลายภาค', 'รวม', 'ผลการเรียน', 'เวลาเรียน (%)'];
  const out = [head];
  for (const c of courses) for (const r of c.rows) out.push([c.code, c.name, c.room, r.no ?? '', r.code, r.name, r.before ?? '', r.mid ?? '', r.after ?? '', r.final ?? '', r.total ?? '', r.grade, r.att ?? '']);
  return out;
}

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, xbar, templateBox, readTable, TABLE_ACCEPT, studentRows } = x;
  const roles = () => state.me?.user.roles || [];
  const canEdit = () => roles().some((r) => ['admin', 'registrar'].includes(r));

  pages.reg = async (params) => {
    const t = params.get('t') || (canEdit() ? 'imp' : 'list');
    const tabs = [...(canEdit() ? [['imp', '📥 นำเข้าจาก DMC']] : []), ['list', '🗂️ ทะเบียนนักเรียน'], ['sgs', '📤 ส่งออก SGS']];
    app.innerHTML = `<div class="rg"><div class="sc-hd"><span class="sc-hi">🗂️</span><div><b>งานทะเบียน</b><div class="sc-chips"><span>นำเข้า DMC</span><span>สถานะนักเรียน</span><span>ผลการเรียนสำหรับ SGS</span></div></div></div>
      <div class="sc-tabs">${tabs.map(([k, l]) => `<a href="#/reg?t=${k}" class="${k === t ? 'on' : ''}">${l}</a>`).join('')}</div><div id="rgBody"></div></div>`;
    const body = $('#rgBody');
    if (t === 'imp' && canEdit()) return impTab(body);
    if (t === 'sgs') return sgsTab(body, params);
    return listTab(body, params);
  };

  // ---------- นำเข้าจาก DMC ----------
  async function impTab(body) {
    const { term } = await GET('/api/classrooms');
    body.innerHTML = `<div class="card"><b>นำเข้า/ปรับปรุงรายชื่อนักเรียนจาก DMC</b>
      <ol class="small rg-steps"><li>ใน DMC ส่งออกรายชื่อนักเรียนเป็น Excel (ถ้าได้ .xls ให้เปิดแล้ว "บันทึกเป็น" .xlsx)</li>
        <li>เลือกไฟล์ด้านล่าง ระบบหาแถวหัวตารางเอง และ<b>ไม่เก็บเลขประจำตัวประชาชน</b></li>
        <li>ตรวจผลเทียบกับข้อมูลเดิม (เพิ่มใหม่ / ย้ายห้อง / ไม่อยู่ในไฟล์) แล้วกดนำเข้า</li></ol>
      <p class="muted small">${term ? `นำเข้าเข้าภาคเรียนที่ ${term.term_no}/${term.year_be}` : 'ยังไม่มีภาคเรียนปัจจุบัน'} · ต้องมีคอลัมน์ เลขประจำตัวนักเรียน, ชื่อ, นามสกุล และ ชั้น+ห้อง (หรือ ชั้น/ห้อง)</p>
      ${templateBox('students')}<input type="file" id="rgF" accept="${TABLE_ACCEPT}"><div id="rgOut"></div></div>`;
    $('#rgF').onchange = async (ev) => {
      const out = $('#rgOut');
      const f = ev.target.files[0];
      if (!f || !term) return;
      let rows;
      try { rows = studentRows(await readTable(f)); } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      if (!rows.length) { out.innerHTML = '<p class="err">ไม่พบข้อมูลนักเรียน ตรวจว่ามีหัวตาราง เลขประจำตัวนักเรียน ชื่อ นามสกุล ชั้น ห้อง</p>'; return; }
      out.innerHTML = `<p class="muted">กำลังตรวจ ${rows.length} แถว…</p>`;
      let chk;
      try { chk = await api('POST', '/api/admin/import/students', { term_id: term.id, rows, dry_run: true }); } catch (e) { out.innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      if (!chk.ok) { out.innerHTML = `<p class="err">พบปัญหา ${chk.errors.length} แถว แก้ในไฟล์แล้วเลือกใหม่ (ห้องที่ยังไม่มีให้สร้างที่ จัดการ → ห้องเรียน ก่อน)</p><pre class="box">${chk.errors.map((e) => `แถว ${e.line}: ${esc(e.error)}`).join('\n')}</pre>`; return; }
      const d = chk.diff;
      out.innerHTML = `<div class="rg-diff"><span class="pill good">ถูกต้อง ${chk.valid} คน</span><span class="pill info">เพิ่มใหม่ ${d.added}</span><span class="pill warn">ย้ายห้อง ${d.moved_n}</span>${d.back ? `<span class="pill info">กลับมาเรียน ${d.back}</span>` : ''}<span class="pill ${d.missing_n ? 'bad' : ''}">ไม่อยู่ในไฟล์ ${d.missing_n}</span></div>
        <p class="muted small">เทียบเฉพาะ ${d.rooms} ห้องที่มีในไฟล์ · ไฟล์ที่ไม่มีคอลัมน์เลขที่ จะคงเลขที่เดิมไว้</p>
        ${d.moved_n ? `<details><summary>ย้ายห้อง ${d.moved_n} คน</summary><table class="sc-att"><tbody>${d.moved.map((m) => `<tr><td>${esc(m.code)}</td><td class="l">${esc(m.name)}</td><td>${esc(m.from)} → <b>${esc(m.to)}</b></td></tr>`).join('')}</tbody></table></details>` : ''}
        ${d.missing_n ? `<details open><summary>ไม่อยู่ในไฟล์ ${d.missing_n} คน (ติ๊กคนที่ย้ายออกแล้ว ระบบจะเปลี่ยนสถานะเป็น "ย้ายออก")</summary>
          <label class="rg-all"><input type="checkbox" id="rgAll"> เลือกทั้งหมด</label>
          <table class="sc-att"><tbody>${d.missing.map((m) => `<tr><td><input type="checkbox" class="rgM" value="${m.id}"></td><td>${esc(m.code)}</td><td class="l">${esc(m.name)}</td><td>${esc(m.room)}</td></tr>`).join('')}</tbody></table>
          <p class="muted small">ไม่ติ๊ก = คงไว้ตามเดิม (เช่น ไฟล์นี้มีเฉพาะบางชั้น)</p></details>` : ''}
        <button type="button" id="rgGo">นำเข้า ${chk.valid} คน</button>`;
      $('#rgAll') && ($('#rgAll').onchange = (e) => out.querySelectorAll('.rgM').forEach((c) => (c.checked = e.target.checked)));
      $('#rgGo').onclick = async () => {
        const missing_ids = [...out.querySelectorAll('.rgM:checked')].map((c) => Number(c.value));
        if (missing_ids.length && !confirm(`เปลี่ยนสถานะ ${missing_ids.length} คนเป็น "ย้ายออก"?`)) return;
        try {
          const r = await api('POST', '/api/admin/import/students', { term_id: term.id, rows, missing_ids });
          out.innerHTML = `<p class="ok">นำเข้าแล้ว ${r.imported} คน · เพิ่มใหม่ ${r.added} · ย้ายห้อง ${r.moved}${r.marked_moved ? ` · เปลี่ยนเป็นย้ายออก ${r.marked_moved}` : ''}</p><a class="btn ghost" href="#/reg?t=list">ดูทะเบียนนักเรียน</a>`;
        } catch (e) { toast(e.message); }
      };
    };
  }

  // ---------- ทะเบียนนักเรียน ----------
  async function listTab(body, params) {
    const q = params.get('q') || '';
    const st = params.get('status') ?? 'active';
    const cid = params.get('cid') || '';
    const d = await GET(`/api/reg/students?q=${encodeURIComponent(q)}&status=${st}&classroom_id=${cid}`);
    const go = (k, v) => { const p = new URLSearchParams({ t: 'list', q, status: st, cid }); p.set(k, v); location.hash = '#/reg?' + p; };
    const fullName = (s) => `${s.prefix || ''}${s.first_name} ${s.last_name}`;
    body.innerHTML = `<div class="card rg-flt"><input id="rgQ" type="search" placeholder="ค้นหาเลขประจำตัว / ชื่อ / นามสกุล" value="${esc(q)}">
        <select id="rgR"><option value="">ทุกห้อง</option>${d.rooms.map((r) => `<option value="${r.id}" ${String(r.id) === cid ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
        <select id="rgS"><option value="">ทุกสถานะ</option>${Object.entries(d.status).map(([k, l]) => `<option value="${k}" ${k === st ? 'selected' : ''}>${l} (${d.counts[k] || 0})</option>`).join('')}</select>
        <button type="button" class="ghost" id="rgCsv">⬇️ ส่งออกรายชื่อ (CSV)</button></div>
      <div class="card" id="rgList"><div class="sc-ch"><b>ทะเบียนนักเรียน ${d.term ? `ภาคเรียนที่ ${d.term.term_no}/${d.term.year_be}` : ''}</b><span class="muted small">${d.students.length} คน</span></div>
        <div class="scroll"><table class="sc-att"><thead><tr><th>เลขประจำตัว</th><th class="l">ชื่อ-นามสกุล</th><th>เพศ</th><th>ห้อง</th><th>เลขที่</th><th>ผู้ปกครอง</th><th>สถานะ</th></tr></thead>
        <tbody>${d.students.slice(0, 1500).map((s) => `<tr><td>${esc(s.code)}</td><td class="l"><a href="#/student/${s.id}">${esc(fullName(s))}</a></td><td>${s.gender === 'M' ? 'ช' : s.gender === 'F' ? 'ญ' : ''}</td><td>${esc(s.room || '-')}</td><td>${s.number ?? ''}</td><td>${s.guardians || '-'}</td>
          <td>${canEdit() ? `<select class="rg-st ${ST_CLS[s.status]}" data-id="${s.id}" data-cur="${s.status}">${Object.entries(d.status).map(([k, l]) => `<option value="${k}" ${k === s.status ? 'selected' : ''}>${l}</option>`).join('')}</select>` : `<span class="pill ${ST_CLS[s.status]}">${d.status[s.status]}</span>`}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">ไม่พบนักเรียน</td></tr>'}</tbody></table></div>
        ${d.students.length > 1500 ? '<p class="muted small">แสดง 1,500 คนแรก ใช้ตัวกรองเพื่อดูเพิ่ม (ส่งออก CSV ได้ครบ)</p>' : ''}</div>${xbar('#rgList', 'ทะเบียนนักเรียน')}`;
    let tmr;
    $('#rgQ').oninput = (e) => { clearTimeout(tmr); tmr = setTimeout(() => go('q', e.target.value.trim()), 500); };
    $('#rgR').onchange = (e) => go('cid', e.target.value);
    $('#rgS').onchange = (e) => go('status', e.target.value);
    $('#rgCsv').onclick = () => downloadCSV(`ทะเบียนนักเรียน ${d.term ? `${d.term.term_no}-${d.term.year_be}` : ''}`, [['เลขประจำตัวนักเรียน', 'คำนำหน้าชื่อ', 'ชื่อ', 'นามสกุล', 'เพศ', 'ชั้น', 'ห้อง', 'เลขที่', 'สถานะ'],
      ...d.students.map((s) => [s.code, s.prefix || '', s.first_name, s.last_name, s.gender === 'M' ? 'ชาย' : s.gender === 'F' ? 'หญิง' : '', (s.room || '').split('/')[0], (s.room || '').split('/')[1] || '', s.number ?? '', d.status[s.status]])]);
    body.querySelectorAll('.rg-st').forEach((sel) => (sel.onchange = async () => {
      const lbl = d.status[sel.value];
      if (!confirm(`เปลี่ยนสถานะเป็น "${lbl}"?${sel.value !== 'active' ? '\nบัญชีนักเรียนจะเข้าระบบไม่ได้ และไม่แสดงในรายชื่อเช็คชื่อ/คะแนน' : ''}`)) { sel.value = sel.dataset.cur; return; }
      try { await api('POST', `/api/reg/students/${sel.dataset.id}/status`, { status: sel.value }); sel.dataset.cur = sel.value; sel.className = `rg-st ${ST_CLS[sel.value]}`; toast(`เปลี่ยนเป็น ${lbl} แล้ว`); } catch (e) { toast(e.message); sel.value = sel.dataset.cur; }
    }));
  }

  // ---------- ส่งออก SGS ----------
  async function sgsTab(body, params) {
    const cid = params.get('cid') || '';
    const appr = params.get('approved') === '1';
    const [rooms, d] = await Promise.all([GET('/api/classrooms'), GET(`/api/scores/sgs?${cid ? `cid=${cid}&` : ''}${appr ? 'approved=1' : ''}`)]);
    const go = (k, v) => { const p = new URLSearchParams({ t: 'sgs', cid, approved: appr ? '1' : '' }); p.set(k, v); location.hash = '#/reg?' + p; };
    const n = d.courses.length;
    const ok = d.courses.filter((c) => c.approved).length;
    const fname = (extra) => `ผลการเรียน SGS ${d.term.term_no}-${d.term.year_be}${extra ? ' ' + extra : ''}`;
    body.innerHTML = `<div class="card rg-flt"><select id="sgR"><option value="">ทุกห้อง</option>${rooms.classrooms.map((r) => `<option value="${r.id}" ${String(r.id) === cid ? 'selected' : ''}>${esc(r.label)}</option>`).join('')}</select>
        <label class="rg-ck"><input type="checkbox" id="sgA" ${appr ? 'checked' : ''}> เฉพาะรายวิชาที่งานวัดผลอนุมัติแล้ว</label>
        <button type="button" id="sgAll" ${n ? '' : 'disabled'}>⬇️ ดาวน์โหลดทั้งหมด ${n} รายวิชา (CSV)</button></div>
      <div class="card"><p class="small" style="margin-top:0">คะแนนจัดเป็น 4 กลุ่มแบบ SGS: <b>ก่อนกลางภาค · กลางภาค · หลังกลางภาค · ปลายภาค</b> (ช่องชื่อ "กลางภาค"/"ปลายภาค" ตรงกลุ่ม ช่องอื่นรวมตามรอบ) พร้อมคะแนนรวม ผลการเรียน และเวลาเรียน คัดลอกทั้งคอลัมน์ไปวางใน SGS ได้
        <br><span class="muted">ถ้าแบบฟอร์มนำเข้า SGS ของโรงเรียนเรียงคอลัมน์ต่างจากนี้ ส่งไฟล์ตัวอย่างจาก SGS มา จะจัดให้ตรงทุกช่อง</span></p>
        <div class="rg-diff"><span class="pill">${n} รายวิชา-ห้อง</span><span class="pill good">อนุมัติแล้ว ${ok}</span><span class="pill warn">ยังไม่อนุมัติ ${n - ok}</span><span class="pill ${d.courses.some((c) => !c.configured) ? 'bad' : ''}">ยังไม่เริ่มกรอกคะแนน ${d.courses.filter((c) => !c.configured).length}</span></div>
        <div class="scroll"><table class="sc-att"><thead><tr><th class="l">ห้อง</th><th class="l">รายวิชา</th><th class="l">ครูผู้สอน</th><th>นักเรียน</th><th title="ก่อนกลางภาค/กลางภาค/หลังกลางภาค/ปลายภาค">เต็ม 4 กลุ่ม</th><th>สถานะ</th><th></th></tr></thead>
        <tbody>${d.courses.map((c, i) => `<tr><td class="l">${esc(c.room)}</td><td class="l">${esc(c.code)} ${esc(c.name)}</td><td class="l small">${esc(c.teachers || '-')}</td><td>${c.rows.length}</td>
          <td>${c.configured ? `${c.max.before}/${c.max.mid}/${c.max.after}/${c.max.final}` : '<span class="muted">ยังไม่เริ่ม</span>'}</td><td>${c.approved ? '<span class="pill good">อนุมัติแล้ว</span>' : '<span class="pill warn">ยังไม่อนุมัติ</span>'}</td>
          <td><button type="button" class="ghost sm" data-i="${i}">⬇️ CSV</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">ไม่มีรายวิชา</td></tr>'}</tbody></table></div></div>`;
    $('#sgR').onchange = (e) => go('cid', e.target.value);
    $('#sgA').onchange = (e) => go('approved', e.target.checked ? '1' : '');
    $('#sgAll').onclick = () => { if (d.courses.some((c) => !c.approved) && !confirm('มีรายวิชาที่ยังไม่อนุมัติ ส่งออกรวมด้วยหรือไม่?')) return; downloadCSV(fname(cid ? d.courses[0]?.room : 'ทั้งโรงเรียน'), sgsRows(d.courses)); };
    body.querySelectorAll('[data-i]').forEach((b) => (b.onclick = () => { const c = d.courses[Number(b.dataset.i)]; downloadCSV(fname(`${c.code} ${c.room}`), sgsRows([c])); }));
  }
}
