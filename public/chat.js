// แชท (v0.4.6)
//   #/chat               รายการห้องแชท
//   #/chat?t=new         เริ่มแชทใหม่ / สร้างกลุ่ม (ครู)
//   #/chat?t=class       กลุ่มห้องเรียน (ครูประจำชั้น)
//   #/chat?t=reports     ข้อความที่ถูกรายงาน (ผู้บริหาร/ผู้ดูแล)
//   #/chat?r=ID          ห้องแชท · #/chat?r=ID&t=info ข้อมูลห้อง/สมาชิก
import { shrink } from './web.js?v=0.4.7';

const POLL_ROOM = 4000;
const POLL_LIST = 15000;
const KIND_ICON = { dm: '', group: '👥', class: '🏫' };
const initials = (n) => String(n || '?').replace(/^(นาย|นางสาว|นาง|ด\.ช\.|ด\.ญ\.|เด็กชาย|เด็กหญิง|ครู|ผอ\.)\s*/, '').trim().slice(0, 1) || '?';
const hue = (n) => [...String(n || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 360, 7);
const ts = (s) => new Date(String(s).replace(' ', 'T') + 'Z');
const hm = (s) => ts(s).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
const dayKey = (s) => ts(s).toLocaleDateString('sv-SE', { timeZone: 'Asia/Bangkok' });
const cidNew = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, thaiDate, bellTick } = x;
  // ป้ายตัวเลขแชทบนหัวแอป
  const setBadge = (n) => { state.chatUnread = n; const el = $('#chatN'); if (el) { el.hidden = !n; el.textContent = n > 99 ? '99+' : n; } };
  const me = () => state.me?.user || {};
  const staff = () => me().kind === 'staff';
  let timer = null;
  const stop = () => { clearTimeout(timer); timer = null; };
  addEventListener('hashchange', () => { if (!location.hash.startsWith('#/chat')) stop(); });

  const av = (name, kind) => `<span class="ch-av${kind === 'group' || kind === 'class' ? ' grp' : ''}" style="--h:${hue(name)}">${KIND_ICON[kind] || esc(initials(name))}</span>`;
  const shortWhen = (s) => {
    if (!s) return '';
    const k = dayKey(s);
    const today = dayKey(new Date().toISOString().replace('T', ' ').slice(0, 19));
    return k === today ? hm(s) : ts(s).toLocaleDateString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short' });
  };
  const linkify = (t) => esc(t).replace(/(https:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>').replace(/\n/g, '<br>');
  const head = (t, d) => `<div class="sc-hd"><span class="sc-hi">💬</span><div><b>แชท</b><div class="sc-chips"><span>${staff() ? 'ครู · ผู้ปกครอง · นักเรียน · กลุ่ม' : 'คุยกับครูประจำชั้น'}</span></div></div></div>
    <div class="sc-tabs"><a href="#/chat" class="${t === 'list' ? 'on' : ''}">💬 แชท${d?.unread ? ` <span class="ch-n">${d.unread}</span>` : ''}</a><a href="#/chat?t=new" class="${t === 'new' ? 'on' : ''}">✏️ เริ่มแชทใหม่</a>
      ${staff() ? `<a href="#/chat?t=class" class="${t === 'class' ? 'on' : ''}">🏫 กลุ่มห้องเรียน</a>` : ''}
      ${d?.is_mod || t === 'reports' ? `<a href="#/chat?t=reports" class="${t === 'reports' ? 'on' : ''}">🚩 รายงาน</a>` : ''}</div>`;

  pages.chat = async (params) => {
    stop();
    const r = Number(params.get('r'));
    const t = params.get('t') || 'list';
    if (r) {
      try { return await (t === 'info' ? info(r) : room(r)); } catch (e) {
        if (e.status !== 404) throw e;
        app.innerHTML = `<div class="ch"><div class="card empty">💬 ${esc(e.message)}<br><a class="btn" href="#/chat">กลับไปหน้าแชท</a></div></div>`;
        return;
      }
    }
    if (t === 'new') return newChat();
    if (t === 'class') return classTab();
    if (t === 'reports') return reportsTab();
    return list();
  };

  // ---------- รายการห้อง ----------
  async function list() {
    let d = await GET('/api/chat/rooms');
    setBadge(d.unread);
    let q = '';
    app.innerHTML = `<div class="ch">${head('list', d)}<input id="chQ" type="search" placeholder="ค้นหาชื่อห้อง / ชื่อคน" autocomplete="off"><div id="chList" class="card ch-list"></div></div>`;
    const draw = () => {
      const rows = d.rooms.filter((r) => !q || (r.title || '').includes(q) || (r.sub || '').includes(q));
      $('#chList').innerHTML = rows.map((r) => `<a class="ch-row${r.unread && !r.muted ? ' new' : ''}" href="#/chat?r=${r.id}">${av(r.title, r.kind)}
          <span class="ch-rb"><span class="ch-rt"><b>${esc(r.title)}</b>${r.muted ? '<span title="ปิดเสียง">🔕</span>' : ''}${r.post_policy === 'staff' ? '<span class="pill">ประกาศ</span>' : ''}<small>${esc(shortWhen(r.at))}</small></span>
          <small class="muted">${r.last ? `${r.kind !== 'dm' && r.last.who ? `${esc(r.last.who)}: ` : r.last.who === 'คุณ' ? 'คุณ: ' : ''}${esc(r.last.text)}` : esc(r.sub || 'ยังไม่มีข้อความ')}</small></span>
          ${r.unread ? `<span class="ch-n${r.muted ? ' mute' : ''}">${r.unread > 99 ? '99+' : r.unread}</span>` : ''}</a>`).join('')
        || `<div class="empty">${q ? 'ไม่พบ' : `ยังไม่มีแชท<br><a class="btn" href="#/chat?t=new">✏️ เริ่มแชทใหม่</a>`}</div>`;
    };
    $('#chQ').oninput = (e) => { q = e.target.value.trim(); draw(); };
    draw();
    const tick = async () => {
      if (!location.hash.startsWith('#/chat') || location.hash.includes('?')) return;
      if (document.visibilityState === 'visible') { try { d = await GET('/api/chat/rooms'); setBadge(d.unread); draw(); } catch {} }
      timer = setTimeout(tick, POLL_LIST);
    };
    timer = setTimeout(tick, POLL_LIST);
  }

  // ---------- เริ่มแชทใหม่ / สร้างกลุ่ม ----------
  async function newChat() {
    const rooms = await GET('/api/chat/rooms');
    app.innerHTML = `<div class="ch">${head('new', rooms)}
      ${staff() ? `<div class="sc-tabs ch-mode"><button type="button" data-m="dm" class="on">👤 คุยส่วนตัว</button><button type="button" data-m="group">👥 สร้างกลุ่ม</button></div>` : ''}
      <div id="chGrp" hidden class="card"><label>ชื่อกลุ่ม<input id="chTitle" maxlength="60" placeholder="เช่น กลุ่มสาระคณิตศาสตร์"></label>
        <label class="ch-chk"><input type="checkbox" id="chPol"> เฉพาะครูส่งข้อความได้ (ใช้เป็นห้องประกาศ)</label>
        <div class="ch-pick" id="chPicked"></div><button type="button" id="chMake">สร้างกลุ่ม</button></div>
      <input id="chQ" type="search" placeholder="${staff() ? 'ค้นหาชื่อ / รหัสครู / กลุ่มสาระ' : 'ค้นหาชื่อครู'}" autocomplete="off"><div id="chC"></div></div>`;
    let mode = 'dm';
    const picked = new Map();
    let data = null;
    let seq = 0;
    const load = async (q) => {
      const my = ++seq;
      const d = await GET('/api/chat/contacts?q=' + encodeURIComponent(q || ''));
      if (my !== seq) return;
      data = d; draw();
    };
    const draw = () => {
      $('#chC').innerHTML = (data.hint ? `<div class="card empty">${esc(data.hint)}</div>` : '') + data.groups.map((g) => g.rows.length || g.key !== 'all' ? `<div class="card ch-cg"><div class="ch-cgh">${esc(g.label)} <span class="muted">(${g.rows.length})</span></div>
          ${g.rows.map((r) => `<button type="button" class="ch-ct${picked.has(r.id) ? ' on' : ''}" data-id="${r.id}" data-name="${esc(r.name)}">${av(r.name)}<span class="ch-rb"><b>${esc(r.name)}</b><small class="muted">${esc(r.sub || (r.kind === 'staff' ? 'ครู / บุคลากร' : ''))}</small></span>${mode === 'group' ? `<span class="ch-tick">${picked.has(r.id) ? '✓' : ''}</span>` : '<span class="ch-go">💬</span>'}</button>`).join('') || '<div class="muted small">ไม่พบรายชื่อ</div>'}</div>` : '').join('')
        + (data.office ? '<p class="muted small">พิมพ์ชื่อหรือเลขประจำตัวนักเรียนอย่างน้อย 2 ตัวอักษร เพื่อค้นนักเรียน/ผู้ปกครองทั้งโรงเรียน</p>' : '');
      $('#chPicked').innerHTML = [...picked].map(([id, n]) => `<span class="pill brand" data-id="${id}">${esc(n)} ✕</span>`).join('') || '<span class="muted small">แตะรายชื่อด้านล่างเพื่อเลือกสมาชิก</span>';
    };
    $('#chC').onclick = async (e) => {
      const b = e.target.closest('.ch-ct');
      if (!b) return;
      const id = Number(b.dataset.id);
      if (mode === 'group') { picked.has(id) ? picked.delete(id) : picked.set(id, b.dataset.name); draw(); return; }
      try { const r = await api('POST', '/api/chat/dm', { user_id: id }); location.hash = `#/chat?r=${r.id}`; } catch (err) { toast(err.message); }
    };
    $('#chPicked').onclick = (e) => { const p = e.target.closest('[data-id]'); if (p) { picked.delete(Number(p.dataset.id)); draw(); } };
    app.querySelectorAll('.ch-mode button').forEach((b) => (b.onclick = () => {
      mode = b.dataset.m;
      app.querySelectorAll('.ch-mode button').forEach((z) => z.classList.toggle('on', z === b));
      $('#chGrp').hidden = mode !== 'group';
      draw();
    }));
    const mk = $('#chMake');
    if (mk) mk.onclick = async () => {
      try {
        const r = await api('POST', '/api/chat/groups', { title: $('#chTitle').value, member_ids: [...picked.keys()], post_policy: $('#chPol').checked ? 'staff' : 'all' });
        toast('สร้างกลุ่มแล้ว'); location.hash = `#/chat?r=${r.id}`;
      } catch (err) { toast(err.message); }
    };
    let h;
    $('#chQ').oninput = (e) => { clearTimeout(h); h = setTimeout(() => load(e.target.value.trim()).catch((err) => toast(err.message)), 250); };
    await load('');
  }

  // ---------- กลุ่มห้องเรียน ----------
  async function classTab() {
    const [rooms, d] = await Promise.all([GET('/api/chat/rooms'), GET('/api/chat/class')]);
    const cell = (c, aud) => {
      const rid = c[aud + '_room'];
      const label = aud === 'parents' ? 'ผู้ปกครอง' : 'นักเรียน';
      return rid ? `<span class="ch-cl"><a class="btn ghost" href="#/chat?r=${rid}">💬 ${label}</a><button type="button" class="ghost" data-sync="${c.id}" data-aud="${aud}" title="เพิ่ม/ลบสมาชิกตามทะเบียนห้องล่าสุด">🔄 ซิงก์</button></span>`
        : `<button type="button" data-sync="${c.id}" data-aud="${aud}">➕ สร้างกลุ่ม${label}</button>`;
    };
    app.innerHTML = `<div class="ch">${head('class', rooms)}
      <div class="card"><p class="muted small">กลุ่มห้องเรียนรวมครูประจำชั้นทุกคนของห้อง กับบัญชีผู้ปกครอง (หรือบัญชีนักเรียน) ที่อยู่ในทะเบียนห้อง เริ่มต้นตั้งเป็น <b>ห้องประกาศ</b> (เฉพาะครูส่งได้) เปลี่ยนได้ที่ ⚙️ ในห้อง
        ผู้ปกครองในกลุ่มจะไม่เห็นรายชื่อครอบครัวอื่น · เมื่อมีนักเรียนย้ายเข้า/ออก กด 🔄 ซิงก์</p></div>
      ${d.rows.map((c) => `<div class="card ch-crow"><div class="ch-crh"><b>ห้อง ${esc(c.label)}</b><span class="muted small">นักเรียน ${c.n_students} คน</span>${c.mine ? '' : '<span class="pill">ไม่ใช่ห้องของท่าน</span>'}</div>
        <div class="ch-cls"><div><small class="muted">กลุ่มผู้ปกครอง</small>${cell(c, 'parents')}</div><div><small class="muted">กลุ่มนักเรียน</small>${cell(c, 'students')}</div></div></div>`).join('')
        || '<div class="card empty">ท่านยังไม่ได้เป็นครูประจำชั้นในภาคเรียนนี้</div>'}</div>`;
    app.querySelectorAll('[data-sync]').forEach((b) => (b.onclick = async () => {
      try {
        const r = await api('POST', '/api/chat/class', { classroom_id: Number(b.dataset.sync), audience: b.dataset.aud });
        toast(r.created ? `สร้างกลุ่มแล้ว สมาชิก ${r.members} คน` : `ซิงก์แล้ว: เพิ่ม ${r.added} · ออก ${r.removed} · รวม ${r.members} คน`);
        if (r.created) location.hash = `#/chat?r=${r.id}`; else classTab();
      } catch (err) { toast(err.message); }
    }));
  }

  // ---------- รายงานข้อความ ----------
  async function reportsTab(all) {
    const rooms = await GET('/api/chat/rooms');
    const d = await GET('/api/chat/reports' + (all ? '?all=1' : ''));
    const img = (id) => (id ? `<a href="/api/chat/files/${id}" target="_blank" rel="noopener"><img class="ch-rimg" src="/api/chat/files/${id}" alt="รูป" loading="lazy"></a>` : '');
    app.innerHTML = `<div class="ch">${head('reports', { ...rooms, is_mod: true })}
      <div class="wb-bar"><label class="ch-chk"><input type="checkbox" id="chAll" ${all ? 'checked' : ''}> แสดงรายการที่ตรวจแล้ว</label></div>
      ${d.rows.map((r) => `<div class="card ch-rep${r.resolved_at ? ' done' : ''}">
        <div class="ch-rh"><b>🚩 ${esc(r.reason)}</b><small class="muted">รายงานโดย ${esc(r.reporter)} · ${esc(shortWhen(r.created_at))} · ${r.room_kind === 'dm' ? 'แชทส่วนตัว' : esc(r.room_title)}</small></div>
        <div class="ch-ctx">${r.context.map((m) => `<div class="${m.id === r.message_id ? 'hit' : ''}"><b>${esc(m.name)}</b> <small class="muted">${esc(hm(m.at))}</small><div>${linkify(m.body)}${img(m.file_id)}</div></div>`).join('')}</div>
        ${r.resolved_at ? `<p class="muted small">ตรวจแล้วโดย ${esc(r.resolver)}: ${r.action === 'removed' ? 'ลบข้อความ' : 'คงไว้'}</p>`
          : `<div class="row"><button type="button" class="danger" data-res="${r.id}" data-a="removed">🗑 ลบข้อความ</button><button type="button" class="ghost" data-res="${r.id}" data-a="keep">✓ คงไว้ (ไม่ผิด)</button></div>`}</div>`).join('')
        || '<div class="card empty">ไม่มีข้อความที่รอตรวจ</div>'}</div>`;
    $('#chAll').onchange = (e) => reportsTab(e.target.checked);
    app.querySelectorAll('[data-res]').forEach((b) => (b.onclick = async () => {
      if (b.dataset.a === 'removed' && !confirm('ลบข้อความนี้ออกจากห้องแชท?')) return;
      try { await api('POST', `/api/chat/reports/${b.dataset.res}/resolve`, { action: b.dataset.a }); toast('บันทึกแล้ว'); reportsTab(all); } catch (err) { toast(err.message); }
    }));
  }

  // ---------- ห้องแชท ----------
  async function room(id) {
    const d = await GET(`/api/chat/rooms/${id}/messages?full=1`);
    const R = d.room;
    const msgs = new Map(d.messages.map((m) => [m.id, m]));
    const pending = [];          // ข้อความที่กำลังส่ง / ส่งไม่สำเร็จ
    let reads = d.reads;
    let since = d.now;
    let more = d.more;
    let lastRead = 0;
    app.innerHTML = `<div class="ch ch-room">
      <div class="ch-top"><a href="#/chat" class="ch-back" aria-label="กลับ">‹</a>${av(R.title, R.kind)}
        <span class="ch-rb"><b>${esc(R.title)}</b><small class="muted">${esc(R.sub)}${R.post_policy === 'staff' ? ' · ห้องประกาศ' : ''}${R.muted ? ' · 🔕' : ''}</small></span>
        <a class="hb" href="#/chat?r=${id}&t=info" title="ข้อมูลห้อง" aria-label="ข้อมูลห้อง">⚙️</a></div>
      <div class="ch-msgs" id="chM"></div>
      ${R.can_post ? `<form class="ch-comp" id="chF"><button type="button" class="ch-img" id="chPic" title="ส่งรูป" aria-label="ส่งรูป">📷</button><input type="file" id="chFile" accept="image/jpeg,image/png,image/webp" hidden>
        <textarea id="chT" rows="1" maxlength="2000" placeholder="พิมพ์ข้อความ" enterkeyhint="send"></textarea><button type="submit" id="chSend" aria-label="ส่ง">➤</button></form>`
        : `<div class="ch-ro">${R.peer_off ? 'บัญชีคู่สนทนาถูกปิดใช้งานแล้ว' : 'ห้องประกาศ: เฉพาะครูส่งข้อความได้'}</div>`}
      <div class="ch-menu" id="chMenu" hidden></div></div>`;
    const box = $('#chM');
    const nearBottom = () => box.scrollHeight - box.scrollTop - box.clientHeight < 120;

    const readLabel = (m) => {
      if (m.uid !== me().id) return '';
      const n = reads.filter((r) => r >= m.id).length;
      if (!n) return '';
      return R.kind === 'dm' ? 'อ่านแล้ว' : `อ่าน ${n}`;
    };
    const bubble = (m) => {
      if (m.uid == null) return `<div class="ch-sys">${esc(m.body)}</div>`;
      const mine = m.uid === me().id;
      const body = m.deleted ? '<i class="muted">ข้อความถูกลบ</i>'
        : `${m.file_id ? `<img class="ch-pic" src="/api/chat/files/${m.file_id}" alt="รูปภาพ" loading="lazy" data-full="/api/chat/files/${m.file_id}">` : ''}${m.body ? `<div>${linkify(m.body)}</div>` : ''}`;
      const st = m.fail ? '<button type="button" class="ch-retry" data-cid="' + esc(m.cid) + '">⚠️ ส่งไม่สำเร็จ แตะเพื่อส่งใหม่</button>' : m.sending ? 'กำลังส่ง…' : `${readLabel(m)} ${hm(m.at)}`;
      return `<div class="ch-m${mine ? ' me' : ''}" data-id="${m.id || ''}">
        ${!mine && R.kind !== 'dm' ? `<span class="ch-who">${esc(m.name || '')}${m.kind === 'staff' ? '' : ''}</span>` : ''}
        <div class="ch-b${m.deleted ? ' del' : ''}">${body}</div><small class="ch-st">${st}</small></div>`;
    };
    const draw = (keep) => {
      const stick = !keep && nearBottom();
      const prevH = box.scrollHeight, prevTop = box.scrollTop;
      const list = [...msgs.values()].sort((a, b) => a.id - b.id).concat(pending);
      let day = '';
      let html = more ? '<button type="button" class="ghost ch-more" id="chMore">โหลดข้อความก่อนหน้า</button>' : '';
      for (const m of list) {
        const k = m.at ? dayKey(m.at) : day;
        if (k !== day) { day = k; html += `<div class="ch-day"><span>${esc(thaiDate(k))}</span></div>`; }
        html += bubble(m);
      }
      if (!list.length) html += `<div class="ch-sys">${R.can_post ? 'เริ่มพิมพ์ข้อความแรกได้เลย' : 'ยังไม่มีประกาศ'}</div>`;
      box.innerHTML = html;
      if (keep === 'top') box.scrollTop = box.scrollHeight - prevH + prevTop;
      else if (stick || keep === 'bottom') box.scrollTop = box.scrollHeight;
      else box.scrollTop = prevTop;
      const mb = $('#chMore');
      if (mb) mb.onclick = async () => {
        const first = Math.min(...msgs.keys());
        const o = await GET(`/api/chat/rooms/${id}/messages?before=${first}`);
        o.messages.forEach((m) => msgs.set(m.id, m));
        more = o.messages.length === 50;
        draw('top');
      };
    };
    const markRead = () => {
      const top = Math.max(0, ...msgs.keys());
      if (top > lastRead && document.visibilityState === 'visible') { lastRead = top; api('POST', `/api/chat/rooms/${id}/read`, { last_id: top }).then(() => bellTick && bellTick(true)).catch(() => {}); }
    };
    draw('bottom');
    markRead();

    // ดึงข้อความใหม่เป็นระยะ
    const poll = async () => {
      if (!location.hash.startsWith(`#/chat?r=${id}`) || location.hash.includes('t=info')) return;
      if (document.visibilityState === 'visible') {
        try {
          const top = Math.max(0, ...msgs.keys());
          const o = await GET(`/api/chat/rooms/${id}/messages?after=${top}&since=${encodeURIComponent(since)}`);
          if (!location.hash.startsWith(`#/chat?r=${id}`)) return;
          let changed = o.messages.length || o.deleted.length || String(o.reads) !== String(reads);
          o.messages.forEach((m) => msgs.set(m.id, m));
          o.deleted.forEach((i) => { const m = msgs.get(i); if (m && !m.deleted) { m.deleted = true; m.body = ''; m.file_id = null; } });
          reads = o.reads; since = o.now;
          if (changed) { draw(); markRead(); }
        } catch {}
      }
      timer = setTimeout(poll, POLL_ROOM);
    };
    timer = setTimeout(poll, POLL_ROOM);
    const onVis = () => { if (document.visibilityState === 'visible' && location.hash.startsWith(`#/chat?r=${id}`)) { stop(); poll(); } };
    document.addEventListener('visibilitychange', onVis);
    addEventListener('hashchange', () => document.removeEventListener('visibilitychange', onVis), { once: true });

    // ส่งข้อความ (กันส่งซ้ำด้วย cid · ส่งไม่ผ่านแตะส่งใหม่ได้)
    const push = async (p) => {
      p.sending = true; p.fail = false; draw('bottom');
      try {
        const r = await api('POST', `/api/chat/rooms/${id}/messages`, { body: p.body, file_id: p.file_id || null, cid: p.cid });
        pending.splice(pending.indexOf(p), 1);
        msgs.set(r.message.id, r.message);
        lastRead = Math.max(lastRead, r.message.id);
      } catch (err) {
        p.sending = false;
        if (!err.status || err.status >= 500 || err.status === 429) p.fail = true;
        else { pending.splice(pending.indexOf(p), 1); toast(err.message); }
      }
      draw('bottom');
    };
    const f = $('#chF');
    if (f) {
      const ta = $('#chT');
      const grow = () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 140) + 'px'; };
      ta.oninput = grow;
      ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); f.requestSubmit(); } };
      f.onsubmit = (e) => {
        e.preventDefault();
        const body = ta.value.trim();
        if (!body) return;
        ta.value = ''; grow();
        push({ cid: cidNew(), body, uid: me().id, at: null });
        ta.focus();
      };
      $('#chPic').onclick = () => $('#chFile').click();
      $('#chFile').onchange = async (e) => {
        const file = e.target.files[0];
        e.target.value = '';
        if (!file) return;
        const btn = $('#chPic');
        btn.classList.add('busy'); btn.disabled = true;
        try {
          const data = await shrink(file, d.max_img, 1280);
          const up = await api('POST', '/api/chat/files', { room_id: id, data });
          await push({ cid: cidNew(), body: ta.value.trim(), file_id: up.id, uid: me().id, at: null });
          ta.value = ''; grow();
        } catch (err) { toast(err.message); }
        btn.classList.remove('busy'); btn.disabled = false;
      };
    }

    // แตะข้อความ: คัดลอก / ลบ / รายงาน · แตะรูป: ดูเต็มจอ
    const menu = $('#chMenu');
    const openMenu = (el) => {
      const m = el && msgs.get(Number(el.dataset.id));
      if (!m || m.deleted) { menu.hidden = true; return; }
      const mine = m.uid === me().id;
      menu.innerHTML = `${m.body ? '<button type="button" data-a="copy">📋 คัดลอก</button>' : ''}${m.file_id ? '<button type="button" data-a="pic">🖼 ดูรูป</button>' : ''}
        ${mine || R.can_manage ? '<button type="button" data-a="del">🗑 ลบข้อความ</button>' : ''}
        ${!mine ? '<button type="button" data-a="rep">🚩 รายงานข้อความไม่เหมาะสม</button>' : ''}<button type="button" data-a="x" class="ghost">ปิด</button>`;
      menu.hidden = false;
      menu.onclick = async (ev) => {
        const a = ev.target.closest('button')?.dataset.a;
        if (!a) return;
        menu.hidden = true;
        try {
          if (a === 'copy') { await navigator.clipboard.writeText(m.body).catch(() => {}); toast('คัดลอกแล้ว'); }
          if (a === 'pic') openViewer(`/api/chat/files/${m.file_id}`);
          if (a === 'del') {
            if (!confirm('ลบข้อความนี้? ทุกคนในห้องจะเห็นว่า "ข้อความถูกลบ"')) return;
            await api('DELETE', `/api/chat/messages/${m.id}`);
            m.deleted = true; m.body = ''; m.file_id = null; draw(true);
          }
          if (a === 'rep') {
            const reason = prompt('เหตุผลที่รายงาน (ผู้บริหาร/ผู้ดูแลระบบจะตรวจสอบ)');
            if (!reason || !reason.trim()) return;
            await api('POST', `/api/chat/messages/${m.id}/report`, { reason: reason.trim() });
            toast('ส่งรายงานแล้ว ขอบคุณที่แจ้ง');
          }
        } catch (err) { toast(err.message); }
      };
    };
    // แตะข้อความ = เมนู · แตะรูป = ดูรูปเต็มจอ · กดค้าง/คลิกขวา = เมนู (รวมข้อความที่เป็นรูป)
    box.onclick = (e) => {
      const rt = e.target.closest('.ch-retry');
      if (rt) { const p = pending.find((z) => z.cid === rt.dataset.cid); if (p) push(p); return; }
      const pic = e.target.closest('.ch-pic');
      if (pic) { openViewer(pic.dataset.full); return; }
      if (e.target.closest('a')) return;
      openMenu(e.target.closest('.ch-m'));
    };
    box.oncontextmenu = (e) => {
      const el = e.target.closest('.ch-m');
      if (!el || !el.dataset.id) return;
      e.preventDefault();
      openMenu(el);
    };
  }

  function openViewer(src) {
    const v = document.createElement('div');
    v.className = 'ch-view';
    v.innerHTML = `<img src="${esc(src)}" alt="รูปภาพ"><button type="button" aria-label="ปิด">✕</button>`;
    v.onclick = () => v.remove();
    document.body.appendChild(v);
  }

  // ---------- ข้อมูลห้อง / สมาชิก ----------
  async function info(id) {
    const d = await GET(`/api/chat/rooms/${id}/messages?full=1`);
    const R = d.room;
    const mine = me().id;
    app.innerHTML = `<div class="ch"><div class="ch-top"><a href="#/chat?r=${id}" class="ch-back" aria-label="กลับ">‹</a>${av(R.title, R.kind)}<span class="ch-rb"><b>${esc(R.title)}</b><small class="muted">${esc(R.sub)}</small></span></div>
      <div class="card">
        <label class="ch-chk"><input type="checkbox" id="chMute" ${R.muted ? 'checked' : ''}> 🔕 ปิดเสียงห้องนี้ (ไม่นับในตัวเลขแจ้งเตือน)</label>
        ${R.can_manage ? `${R.kind === 'group' ? `<label>ชื่อกลุ่ม<input id="chTitle" maxlength="60" value="${esc(R.title)}"></label>` : ''}
          <label class="ch-chk"><input type="checkbox" id="chPol" ${R.post_policy === 'staff' ? 'checked' : ''}> เฉพาะครูส่งข้อความได้ (ห้องประกาศ)</label>
          <div class="row"><button type="button" id="chSave">บันทึก</button>${R.kind === 'class' ? '<button type="button" class="ghost" id="chSync">🔄 ซิงก์สมาชิกตามทะเบียนห้อง</button>' : ''}</div>` : ''}
        ${R.can_leave ? '<button type="button" class="danger ghost" id="chLeave">🚪 ออกจากกลุ่ม</button>' : ''}</div>
      ${R.kind !== 'dm' ? `<div class="card"><div class="ch-cgh">สมาชิก ${d.n_members} คน${d.members.length < d.n_members ? ' <span class="muted small">(แสดงเฉพาะครู)</span>' : ''}
          ${R.can_manage ? `<button type="button" class="ghost" id="chAdd">➕ เพิ่มสมาชิก</button>` : ''}</div>
        <div id="chAddBox" hidden><input id="chAq" type="search" placeholder="${R.kind === 'class' ? 'ค้นหาครูที่จะเพิ่ม' : 'ค้นหาชื่อ'}"><div id="chAr"></div></div>
        ${d.members.map((m) => `<div class="ch-ct">${av(m.name)}<span class="ch-rb"><b>${esc(m.name)}${m.id === mine ? ' (คุณ)' : ''}</b><small class="muted">${m.role === 'owner' ? 'ผู้สร้างกลุ่ม · ' : ''}${esc(m.sub || (m.kind === 'staff' ? 'ครู / บุคลากร' : m.kind === 'guardian' ? 'ผู้ปกครอง' : 'นักเรียน'))}${m.off ? ' · ปิดใช้งาน' : ''}</small></span>
          ${R.can_manage && m.id !== mine && m.role !== 'owner' ? `<button type="button" class="ghost small" data-rm="${m.id}" data-n="${esc(m.name)}">นำออก</button>` : ''}</div>`).join('')}</div>`
        : `<div class="card">${d.members.filter((m) => m.id !== mine).map((m) => `<div class="ch-ct">${av(m.name)}<span class="ch-rb"><b>${esc(m.name)}</b><small class="muted">${esc(m.sub || '')}</small></span></div>`).join('')}</div>`}
      <p class="muted small">ข้อความในแชทเป็นข้อมูลของโรงเรียน ใช้สื่อสารเรื่องการเรียนและดูแลนักเรียน หากพบข้อความไม่เหมาะสม แตะข้อความแล้วเลือก 🚩 รายงาน</p></div>`;
    const put = (b) => api('PUT', `/api/chat/rooms/${id}`, b);
    $('#chMute').onchange = async (e) => { try { await put({ muted: e.target.checked }); toast(e.target.checked ? 'ปิดเสียงแล้ว' : 'เปิดเสียงแล้ว'); } catch (err) { toast(err.message); } };
    const sv = $('#chSave');
    if (sv) sv.onclick = async () => {
      try { await put({ title: $('#chTitle')?.value, post_policy: $('#chPol').checked ? 'staff' : 'all' }); toast('บันทึกแล้ว'); info(id); } catch (err) { toast(err.message); }
    };
    const sy = $('#chSync');
    if (sy) sy.onclick = async () => {
      try { const r = await api('POST', '/api/chat/class', { classroom_id: R.classroom_id, audience: R.audience }); toast(`เพิ่ม ${r.added} · ออก ${r.removed} · รวม ${r.members} คน`); info(id); } catch (err) { toast(err.message); }
    };
    const lv = $('#chLeave');
    if (lv) lv.onclick = async () => {
      if (!confirm('ออกจากกลุ่มนี้? จะไม่เห็นข้อความในกลุ่มอีก')) return;
      try { await put({ leave: true }); toast('ออกจากกลุ่มแล้ว'); location.hash = '#/chat'; } catch (err) { toast(err.message); }
    };
    app.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => {
      if (!confirm(`นำ ${b.dataset.n} ออกจากกลุ่ม?`)) return;
      try { await put({ remove: [Number(b.dataset.rm)] }); toast('นำออกแล้ว'); info(id); } catch (err) { toast(err.message); }
    }));
    const ad = $('#chAdd');
    if (ad) {
      const inRoom = new Set(d.members.map((m) => m.id));
      let h;
      const search = async (q) => {
        const c = await GET('/api/chat/contacts?q=' + encodeURIComponent(q));
        const rows = c.groups.filter((g) => R.kind !== 'class' || g.key === 'staff').flatMap((g) => g.rows).filter((r) => !inRoom.has(r.id)).slice(0, 40);
        $('#chAr').innerHTML = rows.map((r) => `<div class="ch-ct">${av(r.name)}<span class="ch-rb"><b>${esc(r.name)}</b><small class="muted">${esc(r.sub || '')}</small></span><button type="button" class="small" data-add="${r.id}">เพิ่ม</button></div>`).join('') || '<div class="muted small">ไม่พบรายชื่อ</div>';
        $('#chAr').querySelectorAll('[data-add]').forEach((b) => (b.onclick = async () => {
          try { await put({ add: [Number(b.dataset.add)] }); toast('เพิ่มแล้ว'); info(id); } catch (err) { toast(err.message); }
        }));
      };
      ad.onclick = () => { $('#chAddBox').hidden = false; $('#chAq').focus(); search('').catch((e) => toast(e.message)); };
      $('#chAq').oninput = (e) => { clearTimeout(h); h = setTimeout(() => search(e.target.value.trim()).catch((err) => toast(err.message)), 250); };
    }
  }
}
