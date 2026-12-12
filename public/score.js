// คะแนนเก็บ / ปพ.5 (SGS Score) — แทน EClassRoom (ClassRoomActions2026)
// ยึดของเดิม: หน้ารายวิชาเป็นการ์ด → เข้าในรายวิชามีแท็บ กรอกคะแนน · ตั้งค่าช่องคะแนน · 🗓️ เวลาเรียน · ปพ.5
// ที่ทำให้ดีขึ้น: บันทึกอัตโนมัติ · Enter/ลูกศรเลื่อนช่อง · วางคะแนนจาก Excel ทั้งคอลัมน์ · โหมดทีละช่องบนมือถือ
//   · ไฟล์ตัวอย่างพร้อมรายชื่อจริงสำหรับนำเข้า · ส่งผล/อนุมัติโดยงานวัดผล · นักเรียน/ผู้ปกครองดูผลของตนเอง

import { readTable, TABLE_ACCEPT } from './xlsx.js?v=0.4.3';
import { downloadCSV, sgsRows } from './reg.js?v=0.4.3';

const GROUP_IC = { ท: ['📖', 'rose'], ค: ['➗', 'indigo'], ว: ['🔬', 'teal'], ส: ['🌏', 'amber'], พ: ['⚽', 'green'], ศ: ['🎨', 'pink'], ง: ['🛠️', 'orange'], อ: ['🔤', 'sky'], จ: ['🀄', 'red'], ญ: ['🗾', 'violet'], ก: ['🎯', 'slate'] };
const icOf = (code) => GROUP_IC[String(code || '').trim()[0]] || ['📚', 'slate'];
const GR = [[80, '4'], [75, '3.5'], [70, '3'], [65, '2.5'], [60, '2'], [55, '1.5'], [50, '1'], [0, '0']];
const gradeOf = (p) => GR.find(([m]) => p >= m)[1];
const GRADE_LIST = ['4', '3.5', '3', '2.5', '2', '1.5', '1', '0', 'ร', 'มส', 'มผ', 'ผ'];
const gcls = (g) => (g === '4' || g === '3.5' ? 'g4' : g === '3' || g === '2.5' ? 'g3' : g === '2' || g === '1.5' ? 'g2' : g === '1' ? 'g1' : g === '0' || g === 'มส' || g === 'ร' || g === 'มผ' ? 'g0' : '');
const r2 = (x) => Math.round(x * 100) / 100;
const fmt = (v) => (v == null || v === '' ? '' : String(r2(Number(v))));
const csvCell = (v) => (/[",\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));

export function install(x) {
  const { pages, GET, api, $, esc, toast, app, state, xbar } = x;
  const isOffice = () => (state.me?.user.roles || []).some((r) => ['academic', 'registrar', 'director', 'admin'].includes(r));
  const isAcademic = () => (state.me?.user.roles || []).some((r) => ['academic', 'admin'].includes(r));
  const termTxt = (t) => (t ? `ภาคเรียนที่ ${t.term_no}/${t.year_be}` : '');

  pages.score = async (params) => {
    if (params.get('student')) return familyView(Number(params.get('student')));
    if (params.get('t') === 'office') return officeView();
    if (params.get('sub') && params.get('cid')) return courseView(params);
    return listView(params);
  };

  // ---------- รายวิชาของฉัน ----------
  async function listView(params) {
    const tq = params.get('teacher') || 'me';
    const d = await GET(`/api/scores/courses?teacher=${encodeURIComponent(tq)}`);
    if (!d.term) { app.innerHTML = '<div class="card empty">ยังไม่มีภาคเรียนปัจจุบัน</div>'; return; }
    const rooms = new Set(d.courses.map((c) => c.cid)).size;
    const studs = d.courses.reduce((a, c) => a + c.n, 0);
    const hr = new Date().getHours();
    const hi = hr < 12 ? 'สวัสดีตอนเช้า' : hr < 16 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น';
    app.innerHTML = `<div class="sc">
      <div class="sc-hd"><span class="sc-hi">📚</span><div><b>${hi} · ${esc(d.teacher.name || '')}</b>
        <div class="sc-chips"><span>${termTxt(d.term)}</span><span>📚 ${d.courses.length} วิชา</span><span>🏫 ${rooms} ห้อง</span><span>👥 ${studs} คน</span></div></div></div>
      ${isOffice() ? `<div class="card sc-off"><label>ดูรายวิชาของครู</label><select id="scT"><option value="me">รายวิชาของฉัน</option>${d.teachers.map((t) => `<option value="${t.id}" ${String(t.id) === tq ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select>
        <a href="#/score?t=office" class="sc-btn">📋 ภาพรวมการส่งผลทั้งโรงเรียน</a></div>` : ''}
      <div class="sc-cards">${d.courses.map((c) => {
        const [ic, col] = icOf(c.code);
        const p = c.need ? Math.min(100, Math.round((c.filled / c.need) * 100)) : 0;
        const st = c.approved_at ? '<span class="sc-st ok">อนุมัติแล้ว</span>' : c.submitted_at ? '<span class="sc-st sub">ส่งผลแล้ว</span>' : '';
        return `<a class="sc-card ${col}" href="#/score?sub=${c.sub}&cid=${c.cid}"><span class="ic">${ic}</span><div class="t"><b>${esc(c.code)} ${esc(c.name)}</b>
          <small>🏫 ${esc(c.room)} · 👥 ${c.n} คน · ${c.per_week} คาบ/สัปดาห์</small>
          <div class="sc-prog"><i style="width:${p}%"></i></div><small>กรอกแล้ว ${p}% ${st}</small></div></a>`;
      }).join('') || '<div class="card empty">ไม่มีรายวิชาในตารางสอนภาคเรียนนี้</div>'}</div></div>`;
    $('#scT') && ($('#scT').onchange = (e) => (location.hash = `#/score?teacher=${e.target.value}`));
  }

  // ---------- ในรายวิชา ----------
  async function courseView(params) {
    const sub = Number(params.get('sub'));
    const cid = Number(params.get('cid'));
    const tab = params.get('t') || 'enter';
    let D = await GET(`/api/scores/course?sub=${sub}&cid=${cid}`);
    const C = D.course;
    const [ic, col] = icOf(C.code);
    const locked = () => !!D.status?.approved_at && !isAcademic();
    const canEdit = () => C.can_edit && !locked();
    const tabs = [['enter', '📝 กรอกคะแนน'], ['setup', '⚙️ ตั้งค่าช่องคะแนน'], ['att', '🗓️ เวลาเรียน'], ['pp5', '📄 ปพ.5']];
    app.innerHTML = `<div class="sc">
      <div class="sc-hd ${col}"><a href="#/score" class="sc-back">←</a><span class="sc-hi">${ic}</span><div><b>${esc(C.name)}</b>
        <div class="sc-chips"><span>${esc(C.code)}</span><span>🏫 ${esc(C.room)}</span><span>👥 ${D.students.length} คน</span><span>${termTxt(D.term)}</span></div></div></div>
      <div class="sc-tabs">${tabs.map(([k, t]) => `<a href="#/score?sub=${sub}&cid=${cid}&t=${k}" class="${k === tab ? 'on' : ''}">${t}</a>`).join('')}</div>
      <div id="scStatus"></div><div id="scBody"></div></div>`;
    const status = () => {
      const s = D.status || {};
      const parts = [];
      if (s.approved_at) parts.push(`<span class="sc-st ok">✔ งานวัดผลอนุมัติแล้ว (${esc(s.appr_name || '')})</span>`);
      else if (s.submitted_at) parts.push(`<span class="sc-st sub">📨 ส่งผลแล้ว รองานวัดผลตรวจ</span>`);
      else parts.push(`<span class="muted small">ยังไม่ส่งผล · กรอกครบแล้วกดส่งให้งานวัดผลตรวจ</span>`);
      const btn = [];
      if (C.mine && !s.submitted_at) btn.push('<button type="button" class="sc-btn" data-st="submit">📨 ส่งผลการเรียน</button>');
      if (C.mine && s.submitted_at && !s.approved_at) btn.push('<button type="button" class="ghost sc-sm" data-st="unsubmit">ยกเลิกการส่ง</button>');
      if (isAcademic() && s.submitted_at && !s.approved_at) btn.push('<button type="button" class="sc-btn" data-st="approve">✔ อนุมัติผล</button>');
      if (isAcademic() && (s.submitted_at || s.approved_at)) btn.push('<button type="button" class="ghost sc-sm" data-st="reopen">คืนให้ครูแก้</button>');
      $('#scStatus').innerHTML = parts.length || btn.length ? `<div class="sc-bar">${parts.join('')}<span class="sp"></span>${btn.join('')}</div>` : '';
      $('#scStatus').querySelectorAll('[data-st]').forEach((b) => (b.onclick = async () => {
        const a = b.dataset.st;
        if (a === 'submit') {
          const miss = D.students.filter((s2) => s2.missing && !s2.override && s2.grade !== 'มส').length;
          if (!confirm(miss ? `ยังมีนักเรียนที่คะแนนไม่ครบ ${miss} คน (จะได้ ร) ส่งผลเลยหรือไม่?` : 'ส่งผลการเรียนรายวิชานี้ให้งานวัดผล?')) return;
        } else if (!confirm({ unsubmit: 'ยกเลิกการส่งผล?', approve: 'อนุมัติผลการเรียนรายวิชานี้? (ครูจะแก้คะแนนไม่ได้)', reopen: 'คืนรายวิชานี้ให้ครูแก้ไข?' }[a])) return;
        try { await api('POST', '/api/scores/status', { sub, cid, action: a }); toast('บันทึกแล้ว'); D = await GET(`/api/scores/course?sub=${sub}&cid=${cid}`); status(); render(); } catch (e) { toast(e.message); }
      }));
    };
    const reload = async () => { D = await GET(`/api/scores/course?sub=${sub}&cid=${cid}`); status(); render(); };
    const render = () => ({ enter: enterTab, setup: setupTab, att: attTab, pp5: pp5Tab }[tab] || enterTab)();

    // คำนวณซ้ำฝั่งหน้าจอ (เหมือนฝั่งเซิร์ฟเวอร์) ให้เห็นผลทันทีขณะพิมพ์
    const struct = () => {
      const on = D.components.filter((k) => k.enabled);
      const top = on.filter((k) => !k.parent_id);
      const kids = (id) => on.filter((k) => k.parent_id === id);
      const cols = [];
      for (const k of top) { const ch = kids(k.id); ch.forEach((c) => cols.push({ ...c, child: true })); cols.push({ ...k, calc: ch.length > 0 }); }
      return { top, kids, cols, max: top.reduce((a, k) => a + k.max_score, 0) };
    };
    const recalc = (s, S) => {
      let total = 0, missing = 0;
      for (const k of S.top) {
        const ch = S.kids(k.id);
        let v;
        if (ch.length) { const vals = ch.map((c) => s.val[c.id]); v = vals.some((x) => x == null || x === '') ? null : Math.min(k.max_score, r2((vals.reduce((a, x) => a + Number(x), 0) * k.mul) / (k.div || 1))); s.val[k.id] = v; } else v = s.val[k.id];
        if (v == null || v === '') missing++; else total += Number(v);
      }
      s.total = missing === S.top.length ? null : r2(total); s.missing = missing;
      const ms = D.sessions > 0 && s.att.pct < D.att_min;
      s.grade = s.override || (ms ? 'มส' : missing === S.top.length ? '-' : missing ? 'ร' : gradeOf(Math.round(S.max ? (total / S.max) * 100 : 0)));
    };

    // ===== แท็บ กรอกคะแนน =====
    function enterTab() {
      const S = struct();
      const body = $('#scBody');
      const editable = S.cols.filter((k) => !k.calc);
      const mobile = innerWidth < 760;
      let mode = sessionStorage.getItem('sc_mode') || (mobile ? 'one' : 'grid');
      let one = Number(sessionStorage.getItem('sc_one')) || editable[0]?.id;
      if (!editable.some((k) => k.id === one)) one = editable[0]?.id;
      const dirty = new Map();
      let timer = null;
      const saveNow = async () => {
        clearTimeout(timer);
        if (!dirty.size) return;
        const items = [...dirty.values()];
        dirty.clear();
        const el = $('#scSave');
        if (el) { el.className = 'sc-save ing'; el.textContent = 'กำลังบันทึก…'; }
        try {
          await api('PUT', '/api/scores', { sub, cid, items });
          if ($('#scSave')) { $('#scSave').className = 'sc-save ok'; $('#scSave').textContent = `บันทึกแล้ว ✓ ${new Date().toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })}`; }
        } catch (e) {
          items.forEach((it) => dirty.set(`${it.k}|${it.s}`, it));
          if ($('#scSave')) { $('#scSave').className = 'sc-save err'; $('#scSave').textContent = 'บันทึกไม่สำเร็จ แตะเพื่อลองใหม่'; }
          toast(e.message);
        }
      };
      const queue = (k, s, v) => { dirty.set(`${k}|${s}`, { k, s, v }); if ($('#scSave')) { $('#scSave').className = 'sc-save wait'; $('#scSave').textContent = 'รอบันทึก…'; } clearTimeout(timer); timer = setTimeout(saveNow, 1200); };
      window.onbeforeunload = () => (dirty.size ? 'ยังบันทึกคะแนนไม่เสร็จ' : undefined);
      const rowCells = (s) => S.cols.map((k) => k.calc
        ? `<td class="calc" data-calc="${k.id}">${fmt(s.val[k.id])}</td>`
        : `<td><input class="sc-in" inputmode="decimal" data-k="${k.id}" data-s="${s.id}" data-max="${k.max_score}" value="${fmt(s.val[k.id])}" ${canEdit() ? '' : 'readonly'}></td>`).join('');
      const gradeCell = (s) => `<td class="gr"><b class="${gcls(s.grade)}">${esc(s.grade)}</b>${canEdit() ? `<select data-ov="${s.id}" title="เกรดพิเศษ"><option value="">อัตโนมัติ</option>${['ร', 'มส', 'มผ', 'ผ'].map((m) => `<option ${s.override === m ? 'selected' : ''}>${m}</option>`).join('')}</select>` : ''}</td>`;
      const sumWarn = S.max !== 100 ? `<div class="sc-warn">คะแนนเต็มรวมของช่องที่เปิดใช้ = ${S.max} (ควรเป็น 100) ระบบคิดเกรดจากร้อยละ · แก้ได้ที่แท็บ ⚙️ ตั้งค่าช่องคะแนน</div>` : '';
      const head = `<div class="sc-tool">
          <div class="sc-mode"><button type="button" data-m="grid" class="${mode === 'grid' ? 'on' : ''}">ตารางทุกช่อง</button><button type="button" data-m="one" class="${mode === 'one' ? 'on' : ''}">กรอกทีละช่อง</button></div>
          <span id="scSave" class="sc-save">${canEdit() ? 'พิมพ์แล้วบันทึกเอง' : locked() ? '🔒 อนุมัติผลแล้ว' : 'ดูอย่างเดียว'}</span>
          ${canEdit() ? '<button type="button" class="ghost sc-sm" id="scCsv">📥 นำเข้าจาก Excel</button>' : ''}</div>${sumWarn}`;
      if (mode === 'one') {
        const k = editable.find((c) => c.id === one);
        body.innerHTML = `${head}<div class="card"><label>ช่องคะแนน</label><select id="scOne">${editable.map((c) => `<option value="${c.id}" ${c.id === one ? 'selected' : ''}>${esc(c.name)} (เต็ม ${c.max_score})${c.child ? ' · ช่องย่อย' : ''}</option>`).join('')}</select>
          <div class="sc-one">${D.students.map((s) => `<div class="sc-orow"><span class="no">${esc(s.no ?? '')}</span><span class="nm">${esc(s.name)}</span>
            <input class="sc-in" inputmode="decimal" data-k="${k.id}" data-s="${s.id}" data-max="${k.max_score}" value="${fmt(s.val[k.id])}" ${canEdit() ? '' : 'readonly'}><b class="${gcls(s.grade)}" data-g="${s.id}">${esc(s.grade)}</b></div>`).join('')}</div>
          <p class="muted small">กด Enter เพื่อไปคนถัดไป · วางคะแนนที่คัดลอกจาก Excel ทั้งคอลัมน์ลงช่องแรกได้</p></div>`;
        $('#scOne').onchange = (e) => { sessionStorage.setItem('sc_one', e.target.value); saveNow(); enterTab(); };
      } else {
        const r1 = S.cols.filter((k) => k.round === 1).length;
        const r2c = S.cols.length - r1;
        body.innerHTML = `${head}<div class="card sc-gridc"><div class="scroll sc-scroll"><table class="sc-grid"><thead>
          <tr><th rowspan="2" class="no">เลขที่</th><th rowspan="2" class="nm">ชื่อ-นามสกุล</th>${r1 ? `<th colspan="${r1}" class="r1">ก่อนกลางภาค / กลางภาค</th>` : ''}${r2c ? `<th colspan="${r2c}" class="r2">หลังกลางภาค / ปลายภาค</th>` : ''}<th rowspan="2">รวม<small>${S.max}</small></th><th rowspan="2">เกรด</th><th rowspan="2">เวลาเรียน</th></tr>
          <tr>${S.cols.map((k) => `<th class="${k.round === 1 ? 'r1' : 'r2'} ${k.child ? 'ch' : ''} ${k.calc ? 'cc' : ''}">${esc(k.name)}<small>${k.max_score}${k.calc ? ' (รวมช่องย่อย)' : ''}</small></th>`).join('')}</tr></thead>
          <tbody>${D.students.map((s) => `<tr data-row="${s.id}"><td class="no">${esc(s.no ?? '')}</td><td class="nm">${esc(s.name)}<small>${esc(s.code)}</small></td>${rowCells(s)}<td class="tot" data-t="${s.id}">${fmt(s.total)}</td>${gradeCell(s)}<td class="at ${s.att.pct != null && s.att.pct < D.att_min ? 'bad' : ''}">${s.att.pct ?? '-'}${s.att.pct != null ? '%' : ''}</td></tr>`).join('')}</tbody></table></div>
          <p class="muted small">Enter/↓ ไปคนถัดไป · ↑ ย้อนขึ้น · วางคะแนนจาก Excel ทั้งคอลัมน์ได้ · เวลาเรียนต่ำกว่า ${D.att_min}% ได้ มส อัตโนมัติ</p></div>`;
      }
      body.querySelectorAll('[data-m]').forEach((b) => (b.onclick = () => { sessionStorage.setItem('sc_mode', b.dataset.m); saveNow(); enterTab(); }));
      const inputs = () => [...body.querySelectorAll('.sc-in')];
      const sameCol = (inp) => inputs().filter((i) => i.dataset.k === inp.dataset.k);
      const apply = (inp) => {
        const raw = inp.value.trim();
        const v = raw === '' ? '' : Number(raw);
        const bad = raw !== '' && (!Number.isFinite(v) || v < 0 || v > Number(inp.dataset.max));
        inp.classList.toggle('bad', bad);
        if (bad) return;
        const s = D.students.find((x) => x.id === Number(inp.dataset.s));
        const k = Number(inp.dataset.k);
        if (fmt(s.val[k]) === fmt(v)) return;
        s.val[k] = v === '' ? null : v;
        recalc(s, S);
        const row = body.querySelector(`[data-row="${s.id}"]`);
        if (row) {
          row.querySelector(`[data-t="${s.id}"]`).textContent = fmt(s.total);
          row.querySelectorAll('[data-calc]').forEach((td) => (td.textContent = fmt(s.val[td.dataset.calc])));
          const g = row.querySelector('.gr b'); g.textContent = s.grade; g.className = gcls(s.grade);
        }
        const g2 = body.querySelector(`[data-g="${s.id}"]`); if (g2) { g2.textContent = s.grade; g2.className = gcls(s.grade); }
        queue(k, s.id, v === '' ? null : v);
      };
      body.querySelectorAll('.sc-in').forEach((inp) => {
        inp.onchange = () => apply(inp);
        inp.onfocus = () => inp.select();
        inp.onkeydown = (e) => {
          if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(e.key)) return;
          e.preventDefault();
          apply(inp);
          const col = sameCol(inp);
          const i = col.indexOf(inp) + (e.key === 'ArrowUp' ? -1 : 1);
          if (col[i]) col[i].focus(); else if (e.key !== 'ArrowUp') saveNow();
        };
        inp.onpaste = (e) => {
          const t = (e.clipboardData || window.clipboardData).getData('text');
          if (!/[\n\t]/.test(t.trim())) return;
          e.preventDefault();
          const vals = t.replace(/\r/g, '').split('\n').filter((l, i, a) => l !== '' || i < a.length - 1).map((l) => l.split('\t')[0].trim());
          const col = sameCol(inp);
          let i = col.indexOf(inp), n = 0;
          for (const v of vals) { if (!col[i]) break; col[i].value = v; apply(col[i]); i++; n++; }
          toast(`วางคะแนน ${n} คน`);
        };
      });
      body.querySelectorAll('[data-ov]').forEach((sel) => (sel.onchange = async () => {
        const s = D.students.find((x) => x.id === Number(sel.dataset.ov));
        try { await api('PUT', '/api/scores/override', { sub, cid, student_id: s.id, mark: sel.value }); s.override = sel.value || null; recalc(s, S); const g = sel.parentElement.querySelector('b'); g.textContent = s.grade; g.className = gcls(s.grade); toast('บันทึกเกรดพิเศษแล้ว'); } catch (e) { toast(e.message); }
      }));
      $('#scSave') && ($('#scSave').onclick = () => saveNow());
      $('#scCsv') && ($('#scCsv').onclick = () => csvDialog(S, editable, saveNow));
    }

    // นำเข้าคะแนนจากไฟล์ (มีไฟล์ตัวอย่างพร้อมรายชื่อจริงของห้องนี้)
    function csvDialog(S, editable, saveNow) {
      const bg = document.createElement('div');
      bg.className = 'sheet-bg';
      bg.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><div class="grab"></div><b>📥 นำเข้าคะแนนจาก Excel</b>
        <ol class="small"><li>ดาวน์โหลดไฟล์ตัวอย่าง (มีรายชื่อนักเรียนห้องนี้และหัวคอลัมน์ทุกช่องคะแนนแล้ว)</li><li>กรอกคะแนนใน Excel / Google Sheets ช่องไหนไม่กรอกจะไม่ถูกแก้</li><li>บันทึกเป็น CSV UTF-8 แล้วเลือกไฟล์ด้านล่าง ระบบจับคู่ด้วยเลขประจำตัว</li></ol>
        <button type="button" class="ghost" id="cDl" style="width:100%">⬇️ ดาวน์โหลดไฟล์ตัวอย่าง ${esc(C.code)} ${esc(C.room)} (.csv)</button>
        <input type="file" id="cF" accept="${TABLE_ACCEPT}" style="margin-top:10px"><p class="out" id="cOut"></p>
        <div class="actions"><button type="button" class="ghost" id="cX">ปิด</button><button type="button" id="cGo" disabled>นำเข้า</button></div></div>`;
      document.body.appendChild(bg);
      const close = () => bg.remove();
      bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
      bg.querySelector('#cX').onclick = close;
      bg.querySelector('#cDl').onclick = () => {
        const head = ['เลขที่', 'เลขประจำตัว', 'ชื่อ-นามสกุล', ...editable.map((k) => `${k.name} (${k.max_score})`)];
        const rows = D.students.map((s) => [s.no ?? '', s.code, s.name, ...editable.map((k) => fmt(s.val[k.id]))]);
        const text = [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob(['\uFEFF' + text], { type: 'text/csv;charset=utf-8' }));
        a.download = `คะแนน ${C.code} ${C.room.replace('/', '-')}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      };
      let items = [];
      bg.querySelector('#cF').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        let rows;
        try { rows = (await readTable(f)).map((r) => r.map((c) => String(c).trim())).filter((r) => r.some(Boolean)); } catch (er) { bg.querySelector('#cOut').className = 'out err'; bg.querySelector('#cOut').textContent = er.message; return; }
        // หาแถวหัวตาราง (ไฟล์อาจมีชื่อรายงานอยู่บรรทัดบน)
        const hi = Math.max(0, rows.slice(0, 15).findIndex((r) => r.some((h) => /เลขประจำตัว|รหัสนักเรียน/.test(h))));
        const head = rows[hi] || [];
        rows.splice(0, hi + 1);
        const colOf = editable.map((k) => head.findIndex((h) => h.replace(/\s*\(.*\)\s*$/, '') === k.name));
        const codeCol = head.findIndex((h) => /เลขประจำตัว|รหัส/.test(h));
        const errs = [];
        items = [];
        for (const r of rows) {
          const s = D.students.find((x) => x.code === r[codeCol]);
          if (!s) { errs.push(`ไม่พบเลขประจำตัว ${r[codeCol] || '(ว่าง)'}`); continue; }
          editable.forEach((k, i) => {
            if (colOf[i] < 0) return;
            const raw = (r[colOf[i]] || '').trim();
            if (raw === '') return;
            const v = Number(raw);
            if (!Number.isFinite(v) || v < 0 || v > k.max_score) errs.push(`${s.name}: ${k.name} = ${raw} (เต็ม ${k.max_score})`);
            else items.push({ k: k.id, s: s.id, v });
          });
        }
        const found = colOf.filter((c) => c >= 0).length;
        bg.querySelector('#cOut').className = errs.length ? 'out err' : 'out ok';
        bg.querySelector('#cOut').innerHTML = `พบช่องคะแนน ${found}/${editable.length} ช่อง · คะแนน ${items.length} รายการ${errs.length ? `<br>ข้อผิดพลาด ${errs.length} รายการ (จะไม่นำเข้า): ${esc(errs.slice(0, 5).join(' · '))}` : ''}`;
        bg.querySelector('#cGo').disabled = !items.length;
      };
      bg.querySelector('#cGo').onclick = async () => {
        await saveNow();
        try { await api('PUT', '/api/scores', { sub, cid, items }); toast(`นำเข้าคะแนน ${items.length} รายการแล้ว`); close(); reload(); } catch (e) { toast(e.message); }
      };
    }

    // ===== แท็บ ตั้งค่าช่องคะแนน =====
    function setupTab() {
      let rows = D.components.map((k) => ({ ...k }));
      let seq = 0;
      const body = $('#scBody');
      const draw = () => {
        const top = rows.filter((k) => !k.parent_id);
        const sum = top.filter((k) => k.enabled).reduce((a, k) => a + Number(k.max_score || 0), 0);
        const hasKids = (id) => rows.some((k) => String(k.parent_id) === String(id));
        body.innerHTML = `<div class="card">
          <p class="muted small" style="margin-top:0">ช่องหลักรวมกันควรได้ 100 · ช่องย่อย (เช่น งาน 1 งาน 2) ผลรวม × ตัวคูณ ÷ ตัวหาร = คะแนนช่องหลัก · ปิดช่องที่ไม่ใช้ได้โดยไม่ต้องลบ</p>
          <div class="sc-sum ${sum === 100 ? 'ok' : 'bad'}">คะแนนเต็มรวม (ช่องหลักที่เปิดใช้) = <b>${sum}</b>${sum === 100 ? ' ✓' : ' (ควรเป็น 100)'}</div>
          <div class="sc-cfg">${rows.map((k, i) => `<div class="sc-crow ${k.parent_id ? 'kid' : ''} ${k.enabled ? '' : 'off'}" data-i="${i}">
            <div class="mv"><button type="button" class="ghost" data-up ${i ? '' : 'disabled'}>▲</button><button type="button" class="ghost" data-dn ${i < rows.length - 1 ? '' : 'disabled'}>▼</button></div>
            <div class="f nm"><label>ชื่อช่อง</label><input data-f="name" value="${esc(k.name)}" maxlength="40"></div>
            <div class="f sm"><label>เต็ม</label><input data-f="max_score" inputmode="decimal" value="${fmt(k.max_score)}"></div>
            <div class="f sm"><label>รอบ</label><select data-f="round"><option value="1" ${k.round === 1 ? 'selected' : ''}>ก่อน/กลางภาค</option><option value="2" ${k.round === 2 ? 'selected' : ''}>หลัง/ปลายภาค</option></select></div>
            <div class="f"><label>เป็นช่องย่อยของ</label><select data-f="parent_id"><option value="">— ช่องหลัก —</option>${top.filter((p) => p !== k && !p.parent_id).map((p) => `<option value="${p.id}" ${String(k.parent_id) === String(p.id) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
            ${!k.parent_id && hasKids(k.id) ? `<div class="f sm"><label>× คูณ</label><input data-f="mul" inputmode="decimal" value="${fmt(k.mul)}"></div><div class="f sm"><label>÷ หาร</label><input data-f="div" inputmode="decimal" value="${fmt(k.div)}"></div>` : ''}
            <label class="en"><input type="checkbox" data-f="enabled" ${k.enabled ? 'checked' : ''}> เปิดใช้</label>
            <button type="button" class="link danger" data-del>ลบ</button></div>`).join('')}</div>
          ${canEdit() ? `<div class="actions"><button type="button" class="ghost" id="cAdd">+ เพิ่มช่องคะแนน</button><button type="button" class="ghost" id="cDef">คืนค่าเริ่มต้น</button><button type="button" id="cSave">บันทึกช่องคะแนน</button></div>` : '<p class="muted">ดูอย่างเดียว</p>'}</div>
          ${canEdit() && D.other_rooms.length ? `<div class="card"><b>ใช้ช่องคะแนนชุดนี้กับห้องอื่น</b><p class="muted small">เฉพาะห้องที่ยังไม่มีคะแนน (ห้องที่กรอกแล้วจะข้าม) · บันทึกช่องคะแนนก่อนคัดลอก</p>
            <div class="sc-rooms">${D.other_rooms.map((r) => `<label><input type="checkbox" value="${r.cid}"> ${esc(r.room)}</label>`).join('')}</div><button type="button" class="ghost" id="cCopy">คัดลอกไปห้องที่เลือก</button></div>` : ''}`;
        body.querySelectorAll('.sc-crow').forEach((el) => {
          const i = Number(el.dataset.i);
          el.querySelectorAll('[data-f]').forEach((inp) => (inp.onchange = () => {
            const f = inp.dataset.f;
            const v = f === 'enabled' ? (inp.checked ? 1 : 0) : f === 'round' ? Number(inp.value) : f === 'parent_id' ? (inp.value === '' ? null : /^\d+$/.test(inp.value) ? Number(inp.value) : inp.value) : inp.value;
            rows[i][f] = v;
            if (f === 'parent_id' || f === 'enabled' || f === 'max_score') draw();
          }));
          el.querySelector('[data-up]').onclick = () => { [rows[i - 1], rows[i]] = [rows[i], rows[i - 1]]; draw(); };
          el.querySelector('[data-dn]').onclick = () => { [rows[i + 1], rows[i]] = [rows[i], rows[i + 1]]; draw(); };
          el.querySelector('[data-del]').onclick = () => { const id = rows[i].id; rows.splice(i, 1); rows.forEach((k) => { if (String(k.parent_id) === String(id)) k.parent_id = null; }); draw(); };
        });
        if (!canEdit()) body.querySelectorAll('input, select, .sc-crow button').forEach((e) => (e.disabled = true));
        $('#cAdd') && ($('#cAdd').onclick = () => { rows.push({ id: `new${++seq}`, name: 'ช่องใหม่', max_score: 10, round: 2, enabled: 1, parent_id: null, mul: 1, div: 1 }); draw(); });
        $('#cDef') && ($('#cDef').onclick = () => { if (!confirm('คืนค่าช่องคะแนนเริ่มต้น (ก่อนกลางภาค 35 · กลางภาค 20 · หลังกลางภาค 25 · ปฏิบัติ 10 ปิดไว้ · ปลายภาค 20)? กดบันทึกเพื่อยืนยัน')) return; rows = [['ก่อนกลางภาค', 35, 1, 1], ['กลางภาค', 20, 1, 1], ['หลังกลางภาค', 25, 2, 1], ['ปฏิบัติ', 10, 2, 0], ['ปลายภาค', 20, 2, 1]].map(([name, max, round, en]) => ({ id: `new${++seq}`, name, max_score: max, round, enabled: en, parent_id: null, mul: 1, div: 1 })); draw(); });
        const save = async (force) => {
          try {
            await api('PUT', '/api/scores/components', { sub, cid, components: rows.map((k) => ({ ...k, max_score: Number(k.max_score), mul: Number(k.mul || 1), div: Number(k.div || 1) })), force });
            toast('บันทึกช่องคะแนนแล้ว');
            await reload();
          } catch (e) {
            if (e.status === 409 && e.data?.needForce) { if (confirm(`${e.message}\n\nยืนยันบันทึก?`)) save(true); return; }
            toast(e.message);
          }
        };
        $('#cSave') && ($('#cSave').onclick = () => save(false));
        $('#cCopy') && ($('#cCopy').onclick = async () => {
          const to = [...body.querySelectorAll('.sc-rooms input:checked')].map((i) => Number(i.value));
          if (!to.length) return toast('เลือกห้องก่อน');
          try { const r = await api('POST', '/api/scores/components/copy', { sub, cid, to }); toast(`คัดลอกแล้ว ${r.done.length} ห้อง${r.skipped.length ? ` · ข้าม ${r.skipped.length} ห้องที่มีคะแนนแล้ว` : ''}`); } catch (e) { toast(e.message); }
        });
      };
      draw();
    }

    // ===== แท็บ เวลาเรียน =====
    function attTab() {
      const ms = D.students.filter((s) => D.sessions && s.att.pct < D.att_min).length;
      $('#scBody').innerHTML = `<div id="attCap"><div class="card"><div class="sc-ch"><b>🗓️ เวลาเรียน ${esc(C.code)} ${esc(C.room)}</b><span class="muted small">เช็คชื่อแล้ว ${D.sessions} คาบ · เกณฑ์ ${D.att_min}% · ไม่ถึงเกณฑ์ (มส) ${ms} คน</span></div>
        ${D.sessions ? `<div class="scroll"><table class="sc-att"><thead><tr><th>เลขที่</th><th class="l">ชื่อ-นามสกุล</th><th>มาเรียน</th><th>ขาด</th><th>ลา/ป่วย</th><th>ร้อยละ</th><th>ผล</th></tr></thead>
        <tbody>${D.students.map((s) => `<tr class="${s.att.pct < D.att_min ? 'bad' : ''}"><td>${esc(s.no ?? '')}</td><td class="l">${esc(s.name)}</td><td>${s.att.ok}/${s.att.of}</td><td>${s.att.absent || '-'}</td><td>${s.att.leave || '-'}</td><td><b>${s.att.pct}</b></td><td>${s.att.pct < D.att_min ? '<span class="sc-st bad">มส</span>' : '<span class="sc-st ok">ผ่าน</span>'}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">ยังไม่มีการเช็คชื่อรายวิชานี้ในภาคเรียน (ข้อมูลมาจากหน้าเช็คชื่อทันที)</p>'}
        <p class="muted small">มาเรียน = มา · สาย · ยอดเยี่ยม (ขาด ลา ป่วย ไม่นับ) · ข้อมูลจากการเช็คชื่อรายคาบของห้องนี้ตามตารางสอน</p></div></div>${xbar('#attCap', `เวลาเรียน ${C.code} ${C.room}`)}`;
    }

    // ===== แท็บ ปพ.5 =====
    function pp5Tab() {
      const S = struct();
      const dist = Object.fromEntries(GRADE_LIST.map((g) => [g, 0]));
      D.students.forEach((s) => { dist[s.grade] = (dist[s.grade] || 0) + 1; });
      const n = D.students.length || 1;
      const passed = D.students.filter((s) => ['4', '3.5', '3', '2.5', '2', '1.5', '1', 'ผ'].includes(s.grade)).length;
      const good = D.students.filter((s) => ['4', '3.5', '3'].includes(s.grade)).length;
      $('#scBody').innerHTML = `<div class="card noprint sc-ppbar"><span class="muted small">เอกสารพร้อมพิมพ์ A4 · ช่องที่ยังไม่ครบแสดงเป็นว่าง และเกรด ร</span><button type="button" class="ghost sm" id="sgsDl">⬇️ ส่งออกสำหรับ SGS (CSV)</button></div>
        <div id="pp5Cap" class="pp5"><div class="pp5-h"><b>แบบบันทึกผลการพัฒนาคุณภาพผู้เรียน (ปพ.5)</b><span>${esc(D.school)}</span>
          <div class="pp5-meta"><span>รายวิชา <b>${esc(C.code)} ${esc(C.name)}</b></span><span>ชั้น <b>${esc(C.room)}</b></span><span>${termTxt(D.term)}</span><span>${C.per_week} คาบ/สัปดาห์</span><span>ครูผู้สอน <b>${esc(C.teachers)}</b></span></div></div>
          <table class="pp5-t"><thead><tr><th rowspan="2">เลขที่</th><th rowspan="2">เลขประจำตัว</th><th rowspan="2" class="l">ชื่อ-นามสกุล</th>${S.top.map((k) => `<th>${esc(k.name)}</th>`).join('')}<th>รวม</th><th rowspan="2">เกรด</th><th rowspan="2">เวลาเรียน<br>(%)</th></tr>
            <tr>${S.top.map((k) => `<th class="mx">${fmt(k.max_score)}</th>`).join('')}<th class="mx">${S.max}</th></tr></thead>
            <tbody>${D.students.map((s) => `<tr><td>${esc(s.no ?? '')}</td><td>${esc(s.code)}</td><td class="l">${esc(s.name)}</td>${S.top.map((k) => `<td>${fmt(s.val[k.id])}</td>`).join('')}<td><b>${fmt(s.total)}</b></td><td><b class="${gcls(s.grade)}">${esc(s.grade)}</b></td><td>${s.att.pct ?? '-'}</td></tr>`).join('')}</tbody></table>
          <div class="pp5-sum"><table><thead><tr><th>ผลการเรียน</th>${GRADE_LIST.map((g) => `<th>${g}</th>`).join('')}<th>รวม</th></tr></thead>
            <tbody><tr><td>จำนวน (คน)</td>${GRADE_LIST.map((g) => `<td>${dist[g] || 0}</td>`).join('')}<td>${D.students.length}</td></tr>
            <tr><td>ร้อยละ</td>${GRADE_LIST.map((g) => `<td>${Math.round(((dist[g] || 0) / n) * 1000) / 10}</td>`).join('')}<td>100</td></tr></tbody></table>
            <p>ผ่านเกณฑ์ ${passed} คน (${Math.round((passed / n) * 1000) / 10}%) · ระดับ 3 ขึ้นไป ${good} คน (${Math.round((good / n) * 1000) / 10}%)</p></div>
          <div class="pp5-sign">${['ครูผู้สอน', 'หัวหน้ากลุ่มสาระการเรียนรู้', 'หัวหน้างานวัดผล', 'รองผู้อำนวยการฝ่ายวิชาการ', 'ผู้อำนวยการโรงเรียน'].map((t, i) => `<div><span>ลงชื่อ ..............................................</span><span>(${i === 0 ? esc(C.teachers.split(',')[0] || '') : '..............................................'})</span><span>${t}</span></div>`).join('')}</div>
          <div class="pp5-ft">พิมพ์จากระบบ Actions เมื่อ ${new Date().toLocaleString('th-TH')}${D.status?.approved_at ? ' · งานวัดผลอนุมัติแล้ว' : ' · ฉบับร่าง (ยังไม่อนุมัติ)'}</div></div>
        ${xbar('#pp5Cap', `ปพ.5 ${C.code} ${C.room}`)}`;
      $('#sgsDl').onclick = async () => {
        try { const r = await GET(`/api/scores/sgs?sub=${sub}&cid=${cid}`); downloadCSV(`ผลการเรียน SGS ${C.code} ${C.room}`, sgsRows(r.courses)); } catch (e) { toast(e.message); }
      };
    }

    status();
    render();
  }

  // ---------- งานวัดผล: ภาพรวมการส่งผล ----------
  async function officeView() {
    const d = await GET('/api/scores/office');
    let f = sessionStorage.getItem('sc_of') || 'all';
    const draw = () => {
      const rows = d.rows.filter((r) => f === 'all' || (f === 'wait' ? r.submitted_at && !r.approved_at : f === 'ok' ? r.approved_at : !r.submitted_at));
      const c = { all: d.rows.length, none: d.rows.filter((r) => !r.submitted_at).length, wait: d.rows.filter((r) => r.submitted_at && !r.approved_at).length, ok: d.rows.filter((r) => r.approved_at).length };
      app.innerHTML = `<div class="sc"><div class="sc-hd"><a href="#/score" class="sc-back">←</a><span class="sc-hi">📋</span><div><b>ภาพรวมการส่งผลการเรียน</b><div class="sc-chips"><span>${termTxt(d.term)}</span><span>${c.all} รายวิชา-ห้อง</span></div></div></div>
        <div class="sc-tabs">${[['all', 'ทั้งหมด'], ['none', 'ยังไม่ส่ง'], ['wait', 'รออนุมัติ'], ['ok', 'อนุมัติแล้ว']].map(([k, t]) => `<a href="javascript:void 0" data-f="${k}" class="${f === k ? 'on' : ''}">${t} (${c[k]})</a>`).join('')}</div>
        <div id="ofCap" class="card"><div class="scroll"><table class="sc-att"><thead><tr><th class="l">ห้อง</th><th class="l">รายวิชา</th><th class="l">ครูผู้สอน</th><th>กรอกแล้ว</th><th>สถานะ</th><th></th></tr></thead>
          <tbody>${rows.map((r) => `<tr><td class="l">${esc(r.room)}</td><td class="l">${esc(r.code)} ${esc(r.name)}</td><td class="l small">${esc(r.teachers || '-')}</td><td>${r.filled}</td>
            <td>${r.approved_at ? '<span class="sc-st ok">อนุมัติแล้ว</span>' : r.submitted_at ? '<span class="sc-st sub">รออนุมัติ</span>' : '<span class="sc-st">ยังไม่ส่ง</span>'}</td><td><a href="#/score?sub=${r.sub}&cid=${r.cid}">เปิด ›</a></td></tr>`).join('') || '<tr><td colspan="6" class="muted">ไม่มีรายการ</td></tr>'}</tbody></table></div></div>${xbar('#ofCap', 'ภาพรวมการส่งผลการเรียน')}</div>`;
      app.querySelectorAll('[data-f]').forEach((a) => (a.onclick = () => { f = a.dataset.f; sessionStorage.setItem('sc_of', f); draw(); }));
    };
    draw();
  }

  // ---------- นักเรียน / ผู้ปกครอง ----------
  async function familyView(sid) {
    const d = await GET(`/api/scores/student?student=${sid}`);
    app.innerHTML = `<div class="sc"><div class="sc-hd"><a href="#/home" class="sc-back">←</a><span class="sc-hi">🎓</span><div><b>ผลการเรียน</b><div class="sc-chips"><span>${termTxt(d.term)}</span><span>${d.subjects.length} รายวิชา</span></div></div></div>
      ${d.subjects.map((s) => {
        const [ic, col] = icOf(s.code);
        const r = s.result;
        return `<div class="card sc-fam ${col}"><div class="sc-ch"><b>${ic} ${esc(s.code)} ${esc(s.name)}</b>${r ? (s.final ? `<span class="sc-grade ${gcls(r.grade)}">เกรด ${esc(r.grade)}</span>` : '<span class="sc-st">รอประกาศผล</span>') : ''}</div>
          ${r ? `<div class="sc-fcomp">${s.components.filter((k) => !k.parent_id).map((k) => `<span><small>${esc(k.name)}</small><b>${fmt(r.val[k.id]) || '-'}</b><small>/${fmt(k.max_score)}</small></span>`).join('')}<span class="tot"><small>รวม</small><b>${fmt(r.total)}</b><small>/${r.max}</small></span></div>
            <div class="muted small">เวลาเรียน ${r.att.pct ?? '-'}${r.att.pct != null ? '%' : ''} (${r.att.ok}/${r.att.of} คาบ)${r.att.pct != null && r.att.pct < 80 ? ' · <b class="bad">ต่ำกว่าเกณฑ์ 80%</b>' : ''}</div>` : '<p class="muted small">ครูยังไม่ได้ตั้งค่าช่องคะแนน</p>'}</div>`;
      }).join('') || '<div class="card empty">ยังไม่มีรายวิชาในภาคเรียนนี้</div>'}
      <p class="muted small">คะแนนแสดงตามที่ครูกรอกล่าสุด · เกรดแสดงเมื่องานวัดผลอนุมัติผลแล้ว</p></div>`;
  }
}
