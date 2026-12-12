// คำร้องลา / ขอออกนอกโรงเรียนของนักเรียน + หน้าการแจ้งเตือน (กระดิ่ง)
//   ผู้ปกครอง/นักเรียน: #/req?student=ID ยื่นคำร้อง + ดูสถานะ
//   ครูประจำชั้น: #/req?t=hr อนุมัติ/ไม่อนุมัติ + ยื่นแทน
//   ประตู/ฝ่ายปกครอง: #/req?t=gate รายชื่อขอออกวันนี้ กด ออกแล้ว / กลับแล้ว
//   ทุกคน: #/noti การแจ้งเตือน

const KIND_IC = { sick: '🤒', personal: '📄', exit: '🚪' };
const ST = {
  pending: ['รอครูประจำชั้น', 'warn'], approved: ['อนุมัติแล้ว', 'good'], rejected: ['ไม่อนุมัติ', 'bad'],
  cancelled: ['ยกเลิก', ''], out: ['ออกนอกโรงเรียนแล้ว', 'info'], back: ['กลับแล้ว / เสร็จสิ้น', 'good'],
};
const ACT = { approve: ['✔ อนุมัติ', ''], reject: ['ไม่อนุมัติ', 'ghost danger'], cancel: ['ยกเลิกคำร้อง', 'ghost'], out: ['🚪 ออกแล้ว', ''], back: ['↩️ กลับแล้ว', ''] };
const NOTI_IC = { req: '📝', leave: '✈️', sub: '🔁', score: '📚', sys: '🔔' };
const nowHM = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(11, 16);

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, todayTH, thaiDate, thaiTime, bellTick } = x;
  const staff = () => state.me?.user.kind === 'staff';
  const dshort = (d) => new Date(d + 'T00:00:00+07:00').toLocaleDateString('th-TH', { day: 'numeric', month: 'short' });
  const when = (r) => (r.from_date === r.to_date ? thaiDate(r.from_date) : `${dshort(r.from_date)} – ${thaiDate(r.to_date)}`)
    + (r.kind === 'exit' ? ` · ออก ${esc(r.exit_time || '')}${r.return_time ? ` กลับ ${esc(r.return_time)}` : ' (ไม่กลับ)'}` : r.slots.length ? ` · ${r.slots.map((s) => (s === 0 ? 'เข้าแถว' : `คาบ ${s}`)).join(', ')}` : ' · ทั้งวัน');

  const card = (r, showName) => `<div class="card rq-card k-${r.kind}" data-id="${r.id}">
      <div class="rq-h"><span class="rq-ic">${KIND_IC[r.kind]}</span><div class="rq-t"><b>${esc(r.kind_label)}${showName ? ` · ${esc(r.name)}` : ''}</b>
        <small>${showName ? `${esc(r.classroom || '')}${r.number ? ` เลขที่ ${esc(r.number)}` : ''} · ` : ''}${when(r)}</small></div>
        <span class="pill ${ST[r.status][1]}">${ST[r.status][0]}</span></div>
      <p class="rq-reason">${esc(r.reason)}${r.pickup ? `<br><small>ผู้มารับ: ${esc(r.pickup)}</small>` : ''}</p>
      <div class="rq-trail small muted">ยื่นโดย ${esc(r.by_name)} ${esc(thaiTime(r.created_at))}
        ${r.rev_name ? ` · ${r.status === 'rejected' ? 'ไม่อนุมัติ' : 'อนุมัติ'}โดย ${esc(r.rev_name)}${r.review_note ? ` (${esc(r.review_note)})` : ''}` : ''}
        ${r.out_at ? ` · ออก ${esc(thaiTime(r.out_at))} (${esc(r.out_name || '')})` : ''}${r.back_at && r.return_time ? ` · กลับ ${esc(thaiTime(r.back_at))}` : ''}</div>
      ${r.acts.length ? `<div class="rq-acts">${r.acts.map((a) => `<button type="button" class="${ACT[a][1]}" data-act="${a}">${ACT[a][0]}</button>`).join('')}</div>` : ''}
    </div>`;

  const bindActs = (root, reload) => root.querySelectorAll('[data-act]').forEach((b) => (b.onclick = async () => {
    const id = Number(b.closest('[data-id]').dataset.id);
    const a = b.dataset.act;
    let note = null;
    if (a === 'reject') { note = prompt('เหตุผลที่ไม่อนุมัติ (ผู้ปกครองจะเห็นข้อความนี้)'); if (!note) return; }
    else if (a === 'cancel' && !confirm('ยกเลิกคำร้องนี้?')) return;
    else if (a === 'approve') note = null;
    try { await api('POST', `/api/requests/${id}/act`, { action: a, note }); toast({ approve: 'อนุมัติแล้ว แจ้งผู้ปกครองแล้ว', reject: 'บันทึกแล้ว แจ้งผู้ปกครองแล้ว', cancel: 'ยกเลิกแล้ว', out: 'บันทึกออกแล้ว แจ้งผู้ปกครองแล้ว', back: 'บันทึกกลับแล้ว' }[a]); reload(); } catch (e) { toast(e.message); }
  }));

  // ฟอร์มยื่นคำร้อง (ใช้ทั้งผู้ปกครอง/นักเรียน และครูยื่นแทน)
  const formHtml = (students, sel) => `<form id="rqF" class="card rq-form">
      <b class="rq-ft">📝 ยื่นคำร้องใหม่</b>
      ${students.length > 1 ? `<label>นักเรียน</label><select name="student_id">${students.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${s.number ? `${esc(s.classroom || '')} เลขที่ ${esc(s.number)} · ` : ''}${esc(s.name)}</option>`).join('')}</select>`
        : `<input type="hidden" name="student_id" value="${students[0]?.id || ''}"><p class="muted small" style="margin:4px 0 0">นักเรียน: <b>${esc(students[0]?.name || '')}</b></p>`}
      <div class="rq-kinds">${[['sick', '🤒 ลาป่วย'], ['personal', '📄 ลากิจ'], ['exit', '🚪 ขอออกนอกโรงเรียน']].map(([k, t], i) => `<label class="rq-k"><input type="radio" name="kind" value="${k}" ${i === 0 ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div>
      <div class="rq-row"><div><label>วันที่</label><input type="date" name="from_date" value="${todayTH()}" required></div>
        <div class="rq-leave"><label>ถึงวันที่</label><input type="date" name="to_date" value="${todayTH()}"></div>
        <div class="rq-exit" hidden><label>เวลาออก</label><input type="time" name="exit_time" value="${nowHM()}"></div>
        <div class="rq-exit" hidden><label>เวลากลับ (ถ้าไม่กลับให้เว้นว่าง)</label><input type="time" name="return_time"></div></div>
      <div class="rq-exit" hidden><label>ผู้มารับ (ชื่อ / ความเกี่ยวข้อง)</label><input name="pickup" maxlength="80" placeholder="เช่น นางสมใจ (แม่)"></div>
      <label>เหตุผล</label><textarea name="reason" maxlength="200" rows="2" required placeholder="เช่น มีไข้ ไปพบแพทย์"></textarea>
      <p class="muted small rq-hint">ครูประจำชั้นจะได้รับแจ้งทันที เมื่ออนุมัติแล้วระบบแจ้งกลับและบันทึก "ลา" ในหน้าเช็คชื่อให้</p>
      <button type="submit">ส่งคำร้อง</button><p class="out"></p></form>`;
  const bindForm = (onDone) => {
    const f = $('#rqF');
    const sync = () => {
      const k = f.kind.value;
      f.querySelectorAll('.rq-exit').forEach((e) => (e.hidden = k !== 'exit'));
      f.querySelectorAll('.rq-leave').forEach((e) => (e.hidden = k === 'exit'));
      f.querySelector('.rq-hint').textContent = k === 'exit'
        ? 'ครูประจำชั้นอนุมัติแล้ว จุดประตูจะบันทึกเวลาออก/กลับ และระบบแจ้งผู้ปกครองทุกขั้น'
        : 'ครูประจำชั้นจะได้รับแจ้งทันที เมื่ออนุมัติแล้วระบบแจ้งกลับและบันทึก "ลา" ในหน้าเช็คชื่อให้';
    };
    f.querySelectorAll('[name=kind]').forEach((r) => (r.onchange = sync));
    f.from_date.onchange = () => { if (f.to_date.value < f.from_date.value) f.to_date.value = f.from_date.value; };
    sync();
    f.onsubmit = async (e) => {
      e.preventDefault();
      const out = f.querySelector('.out');
      out.className = 'out'; out.textContent = '';
      const b = Object.fromEntries(new FormData(f));
      b.student_id = Number(b.student_id);
      const btn = f.querySelector('button[type=submit]');
      btn.disabled = true;
      try {
        const r = await api('POST', '/api/requests', b);
        toast(r.status === 'approved' ? 'บันทึกแล้ว (อนุมัติในตัว) แจ้งผู้ปกครองแล้ว' : 'ส่งคำร้องแล้ว แจ้งครูประจำชั้นแล้ว');
        onDone();
      } catch (er) { out.className = 'out err'; out.textContent = er.message; } finally { btn.disabled = false; }
    };
  };

  pages.req = async (params) => {
    const t = params.get('t') || (staff() ? 'hr' : 'mine');
    if (t === 'gate') return gateView(params);
    if (t === 'hr') return hrView(params);
    return familyView(params);
  };

  async function familyView(params) {
    const d = await GET('/api/requests?scope=mine');
    const sel = Number(params.get('student')) || d.students[0]?.id;
    const draw = () => {
      app.innerHTML = `<div class="rq"><h1>ใบลา / ขอออกนอกโรงเรียน</h1>
        ${d.students.length ? formHtml(d.students, sel) : '<div class="card empty">ยังไม่ได้ผูกบัญชีกับนักเรียน ติดต่อครูประจำชั้น</div>'}
        <div class="section-t">คำร้องที่ยื่นแล้ว</div>
        ${d.items.map((r) => card(r, d.students.length > 1)).join('') || '<div class="card empty">ยังไม่มีคำร้อง</div>'}</div>`;
      if (d.students.length) bindForm(async () => { Object.assign(d, await GET('/api/requests?scope=mine')); draw(); });
      bindActs(app, async () => { Object.assign(d, await GET('/api/requests?scope=mine')); draw(); });
    };
    draw();
  }

  async function hrView(params) {
    const all = params.get('all') === '1';
    const load = () => GET(`/api/requests?scope=hr${all ? '&all=1' : ''}`);
    let d = await load();
    let f = 'pending';
    const draw = () => {
      const pend = d.items.filter((r) => r.status === 'pending');
      const rows = f === 'pending' ? pend : d.items;
      app.innerHTML = `<div class="rq"><h1>คำร้องนักเรียน${all ? ' (ทั้งโรงเรียน)' : d.rooms?.length ? ` · ${esc(d.rooms.map((r) => r.label).join(', '))}` : ''}</h1>
        ${d.note ? `<div class="card empty">${esc(d.note)}${d.can_office ? '<br><a class="btn ghost" href="#/req?t=hr&all=1" style="margin-top:10px">ดูคำร้องทั้งโรงเรียน</a>' : ''}</div>` : `
        <div class="rq-tabs"><button type="button" data-f="pending" class="${f === 'pending' ? 'on' : ''}">รออนุมัติ (${pend.length})</button><button type="button" data-f="all" class="${f === 'all' ? 'on' : ''}">ทั้งหมด 14 วันล่าสุด (${d.items.length})</button>
          ${d.can_office ? `<a class="btn ghost sm" href="#/req?t=hr${all ? '' : '&all=1'}">${all ? 'เฉพาะห้องของฉัน' : 'ทั้งโรงเรียน'}</a>` : ''}
          ${d.students?.length ? '<button type="button" class="ghost" id="rqNew">+ บันทึกลาแทนนักเรียน</button>' : ''}</div>
        <div id="rqNewBox"></div>
        ${rows.map((r) => card(r, true)).join('') || `<div class="card empty">${f === 'pending' ? 'ไม่มีคำร้องรออนุมัติ 🎉' : 'ไม่มีคำร้อง'}</div>`}`}</div>`;
      app.querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { f = b.dataset.f; draw(); }));
      $('#rqNew') && ($('#rqNew').onclick = () => {
        $('#rqNewBox').innerHTML = formHtml(d.students, d.students[0]?.id);
        $('#rqF button[type=submit]').textContent = 'บันทึก (อนุมัติในตัว)';
        bindForm(async () => { d = await load(); f = 'all'; draw(); });
        $('#rqNew').hidden = true;
      });
      bindActs(app, async () => { d = await load(); draw(); bellTick(true); });
    };
    draw();
  }

  async function gateView(params) {
    const date = params.get('date') || todayTH();
    const d = await GET(`/api/requests?scope=gate&date=${date}`);
    const wait = d.items.filter((r) => r.status === 'approved');
    const out = d.items.filter((r) => r.status === 'out');
    const pend = d.items.filter((r) => r.status === 'pending');
    const done = d.items.filter((r) => r.status === 'back');
    const sec = (t, arr, empty) => `<div class="section-t">${t} (${arr.length})</div>${arr.map((r) => card(r, true)).join('') || `<div class="card empty small">${empty}</div>`}`;
    app.innerHTML = `<div class="rq"><h1>ขอออกนอกโรงเรียน</h1>
      <div class="card rq-day"><label>วันที่</label><input type="date" id="rqD" value="${esc(date)}"><span class="muted small">อนุมัติแล้วรอออก ${wait.length} · ออกอยู่ ${out.length} · รอครูประจำชั้น ${pend.length}</span></div>
      ${sec('อนุมัติแล้ว รอออก', wait, 'ไม่มีนักเรียนรอออก')}
      ${sec('ออกนอกโรงเรียนอยู่ (รอกลับ)', out, 'ไม่มี')}
      ${pend.length ? sec('ยังรอครูประจำชั้นอนุมัติ (ยังให้ออกไม่ได้)', pend, '') : ''}
      ${done.length ? sec('เสร็จสิ้น', done, '') : ''}</div>`;
    $('#rqD').onchange = (e) => (location.hash = `#/req?t=gate&date=${e.target.value}`);
    bindActs(app, () => gateView(params));
  }

  // ---------- การแจ้งเตือน ----------
  pages.noti = async () => {
    const d = await GET('/api/noti');
    app.innerHTML = `<div class="rq"><div class="nt-h"><h1>การแจ้งเตือน</h1>${d.unread ? '<button type="button" class="ghost sm" id="ntAll">อ่านทั้งหมด</button>' : ''}</div>
      <div class="card nt-list">${d.items.map((n) => `<a class="nt ${n.read_at ? '' : 'new'}" data-id="${n.id}" href="${esc(n.link && n.link.startsWith('#/') ? n.link : '#/noti')}">
          <span class="nt-ic">${NOTI_IC[n.kind] || '🔔'}</span><span class="nt-t"><b>${esc(n.title)}</b>${n.body ? `<small>${esc(n.body)}</small>` : ''}<em>${esc(thaiTime(n.created_at))}</em></span></a>`).join('')
        || '<p class="empty">ยังไม่มีการแจ้งเตือน</p>'}</div>
      <p class="muted small">เก็บการแจ้งเตือนย้อนหลัง 90 วัน</p></div>`;
    app.querySelectorAll('.nt.new').forEach((a) => a.addEventListener('click', () => { api('POST', '/api/noti/read', { ids: [Number(a.dataset.id)] }).then(() => bellTick(true)).catch(() => {}); }));
    $('#ntAll') && ($('#ntAll').onclick = async () => { await api('POST', '/api/noti/read', { all: true }); bellTick(true); pages.noti(); });
  };
}
