// งานเว็บไซต์ / ประชาสัมพันธ์ (หลังบ้านของเว็บไซต์โรงเรียน /site/)
//   #/web              รายการข่าวทั้งหมด (ร่าง / เผยแพร่ / ซ่อน)
//   #/web?id=new|ID    เขียน / แก้ข่าว + รูป (ย่อรูปในเครื่องก่อนส่ง)
//   #/web?t=site       ข้อมูลโรงเรียนบนเว็บไซต์ (เกี่ยวกับ วิสัยทัศน์ ติดต่อ แสดงบุคลากร)
const ST = { draft: ['ร่าง', 'warn'], published: ['เผยแพร่แล้ว', 'good'], hidden: ['ซ่อน', ''] };

// ย่อรูปให้ด้านยาวไม่เกิน 1600px แล้วลดคุณภาพจนขนาดไม่เกินเพดาน
export async function shrink(file, maxBytes, maxSide = 1600) {
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) throw new Error(`เปิดรูป ${file.name} ไม่ได้ (รองรับ JPG, PNG, WebP)`);
  let side = maxSide;
  for (let round = 0; round < 6; round++) {
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(bmp, 0, 0, c.width, c.height);
    for (const q of [0.85, 0.75, 0.65]) {
      const url = c.toDataURL('image/jpeg', q);
      if ((url.length - 23) * 0.75 <= maxBytes) return url;
    }
    side = Math.round(side * 0.75);
  }
  throw new Error(`รูป ${file.name} ใหญ่เกินไป`);
}

export function install(x) {
  const { pages, GET, api, $, esc, toast, state, app, thaiDate } = x;
  const can = () => (state.me?.user.roles || []).some((r) => ['admin', 'web'].includes(r));

  pages.web = async (params) => {
    if (!can()) { app.innerHTML = '<div class="card empty">สำหรับงานเว็บไซต์ / ประชาสัมพันธ์</div>'; return; }
    const id = params.get('id');
    const t = id ? 'edit' : params.get('t') || 'posts';
    app.innerHTML = `<div class="wb"><div class="sc-hd"><span class="sc-hi">🌐</span><div><b>เว็บไซต์โรงเรียน</b><div class="sc-chips"><span>ข่าว · ภาพกิจกรรม · ประกาศ</span><a href="/site/" target="_blank" rel="noopener">เปิดเว็บไซต์ ↗</a></div></div></div>
      <div class="sc-tabs"><a href="#/web" class="${t === 'posts' || t === 'edit' ? 'on' : ''}">📰 ข่าวสาร</a><a href="#/web?t=site" class="${t === 'site' ? 'on' : ''}">🏫 ข้อมูลโรงเรียน</a></div><div id="wbBody"></div></div>`;
    const body = $('#wbBody');
    if (t === 'site') return siteTab(body);
    if (t === 'edit') return editTab(body, id === 'new' ? null : Number(id));
    return listTab(body);
  };

  async function listTab(body) {
    const d = await GET('/api/site/posts');
    let f = '';
    const draw = () => {
      const rows = d.rows.filter((r) => !f || r.status === f || r.kind === f);
      $('#wbList').innerHTML = rows.map((p) => `<a class="card wb-row" href="#/web?id=${p.id}">
          ${p.cover_id ? `<img src="/api/public/img/${p.cover_id}" alt="" loading="lazy">` : '<span class="wb-noimg">📰</span>'}
          <span class="wb-rb"><b>${p.pinned ? '📌 ' : ''}${esc(p.title)}</b><small class="muted">${esc(d.kinds[p.kind])} · ${p.published_at ? thaiDate(p.published_at.slice(0, 10)) : 'ยังไม่เผยแพร่'} · รูป ${p.n_img} · อ่าน ${p.views}</small>
          ${p.excerpt ? `<small>${esc(p.excerpt)}</small>` : ''}</span><span class="pill ${ST[p.status][1]}">${ST[p.status][0]}</span></a>`).join('') || '<div class="card empty">ยังไม่มีข่าว กด "เขียนข่าวใหม่"</div>';
    };
    body.innerHTML = `<div class="wb-bar"><a class="btn" href="#/web?id=new">✏️ เขียนข่าวใหม่</a>
        <select id="wbF"><option value="">ทั้งหมด (${d.rows.length})</option><option value="draft">ร่าง</option><option value="published">เผยแพร่แล้ว</option><option value="hidden">ซ่อน</option>
        ${Object.entries(d.kinds).map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select></div><div id="wbList"></div>`;
    $('#wbF').onchange = (e) => { f = e.target.value; draw(); };
    draw();
  }

  async function editTab(body, id) {
    const meta = await GET('/api/site/posts');
    const p = id ? (await GET(`/api/site/posts/${id}`)).post : { kind: 'news', title: '', body: '', pinned: false, status: 'draft', images: [], cover_id: null };
    let imgs = [...(p.images || [])];
    let cover = p.cover_id || imgs[0] || null;
    body.innerHTML = `<div class="card wb-ed"><form id="wbForm">
        <div class="row"><div><label>ประเภท</label><select name="kind">${Object.entries(meta.kinds).map(([k, l]) => `<option value="${k}" ${p.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          <div><label>สถานะ</label><div class="muted" style="padding-top:8px"><span class="pill ${ST[p.status][1]}">${ST[p.status][0]}</span>${p.views ? ` · อ่าน ${p.views} ครั้ง` : ''}</div></div></div>
        <label>หัวข้อ</label><input name="title" maxlength="200" required value="${esc(p.title)}" placeholder="เช่น ประกาศรับสมัครนักเรียน ปีการศึกษา 2570">
        <label>เนื้อหา</label><textarea name="body" rows="10" maxlength="20000" placeholder="พิมพ์เนื้อหา เว้นบรรทัดว่างเพื่อขึ้นย่อหน้าใหม่ ใส่ลิงก์ https:// ได้">${esc(p.body)}</textarea>
        <label class="rg-all"><input type="checkbox" name="pinned" ${p.pinned ? 'checked' : ''}> 📌 ปักหมุด (ประกาศที่ปักหมุดขึ้นแถบประกาศด้านบนเว็บไซต์)</label>
        <label>รูปภาพ <small class="muted">(สูงสุด ${meta.max_per_post} รูป · แตะ ★ เพื่อเลือกรูปหน้าปก · ระบบย่อรูปให้อัตโนมัติ)</small></label>
        <div class="wb-imgs" id="wbImgs"></div>
        <input type="file" id="wbFile" accept="image/jpeg,image/png,image/webp" multiple><p class="small muted" id="wbUp"></p>
        <div class="actions wb-acts">${id ? '<button type="button" class="ghost danger" id="wbDel">ลบข่าว</button>' : ''}<span class="sp"></span>
          ${p.status === 'published' ? `<a class="btn ghost" href="/site/#/post/${id}" target="_blank" rel="noopener">ดูบนเว็บ ↗</a><button type="button" class="ghost" data-s="hidden">ซ่อนจากเว็บ</button>` : '<button type="button" class="ghost" data-s="draft">บันทึกร่าง</button>'}
          <button type="button" data-s="published">${p.status === 'published' ? 'บันทึกการแก้ไข' : '🌐 เผยแพร่'}</button></div></form></div>`;
    const drawImgs = () => {
      $('#wbImgs').innerHTML = imgs.map((i, k) => `<div class="wb-img ${i === cover ? 'cv' : ''}"><img src="/api/public/img/${i}" alt="">
        <span><button type="button" data-a="cv" data-i="${i}" title="ตั้งเป็นรูปหน้าปก">★</button><button type="button" data-a="l" data-k="${k}" title="เลื่อนซ้าย" ${k ? '' : 'disabled'}>‹</button><button type="button" data-a="x" data-i="${i}" title="เอาออก">✕</button></span></div>`).join('') || '<p class="small muted">ยังไม่มีรูป</p>';
      $('#wbImgs').querySelectorAll('button').forEach((b) => (b.onclick = () => {
        const i = Number(b.dataset.i);
        if (b.dataset.a === 'cv') cover = i;
        if (b.dataset.a === 'x') { imgs = imgs.filter((z) => z !== i); if (cover === i) cover = imgs[0] || null; }
        if (b.dataset.a === 'l') { const k = Number(b.dataset.k); [imgs[k - 1], imgs[k]] = [imgs[k], imgs[k - 1]]; }
        drawImgs();
      }));
    };
    drawImgs();
    $('#wbFile').onchange = async (e) => {
      const files = [...e.target.files].slice(0, meta.max_per_post - imgs.length);
      if (!files.length) { toast(`รูปครบ ${meta.max_per_post} รูปแล้ว`); return; }
      const out = $('#wbUp');
      for (let n = 0; n < files.length; n++) {
        out.textContent = `กำลังย่อและอัปโหลดรูป ${n + 1}/${files.length}…`;
        try {
          const data = await shrink(files[n], meta.max_img);
          const r = await api('POST', '/api/site/images', { data });
          imgs.push(r.id); if (!cover) cover = r.id; drawImgs();
        } catch (er) { toast(er.message); }
      }
      out.textContent = '';
      e.target.value = '';
    };
    const f = $('#wbForm');
    const save = async (status) => {
      if (!f.title.value.trim()) { toast('กรอกหัวข้อข่าว'); f.title.focus(); return; }
      try {
        const r = await api('POST', '/api/site/posts', { id, kind: f.kind.value, title: f.title.value, body: f.body.value, pinned: f.pinned.checked, status, images: imgs, cover_id: cover });
        toast(status === 'published' ? 'เผยแพร่บนเว็บไซต์แล้ว' : status === 'hidden' ? 'ซ่อนจากเว็บไซต์แล้ว' : 'บันทึกร่างแล้ว');
        location.hash = id ? '#/web' : `#/web?id=${r.id}`;
      } catch (er) { toast(er.message); }
    };
    f.querySelectorAll('button[data-s]').forEach((b) => (b.onclick = () => save(b.dataset.s)));
    if (id) $('#wbDel').onclick = async () => {
      if (!confirm('ลบข่าวนี้และรูปทั้งหมดของข่าว? ลบแล้วกู้คืนไม่ได้')) return;
      try { await api('DELETE', `/api/site/posts/${id}`); toast('ลบแล้ว'); location.hash = '#/web'; } catch (er) { toast(er.message); }
    };
  }

  async function siteTab(body) {
    const { site: s } = await GET('/api/site/posts');
    const ta = (k, l, rows, ph = '') => `<label>${l}</label><textarea name="${k}" rows="${rows}" placeholder="${ph}">${esc(s[k])}</textarea>`;
    const inp = (k, l, ph = '', type = 'text') => `<label>${l}</label><input name="${k}" type="${type}" value="${esc(s[k])}" placeholder="${ph}">`;
    body.innerHTML = `<form class="card wb-ed" id="wbSite">
        <p class="small muted">ชื่อโรงเรียนและโลโก้ตั้งที่ ผู้ดูแลระบบ → ข้อมูลโรงเรียน · หน้านี้คือข้อมูลที่แสดงบนเว็บไซต์ <a href="/site/" target="_blank" rel="noopener">/site/</a></p>
        ${inp('hero', 'ข้อความต้อนรับ (ใต้ชื่อโรงเรียน)', 'เช่น โรงเรียนคุณธรรม มุ่งพัฒนาผู้เรียนสู่ความเป็นเลิศ')}
        ${inp('motto', 'ปรัชญา / คำขวัญ')}
        ${ta('about', 'ประวัติและข้อมูลโรงเรียน', 6)}
        <div class="row"><div>${ta('vision', 'วิสัยทัศน์', 3)}</div><div>${ta('identity', 'อัตลักษณ์ / เอกลักษณ์', 3)}</div></div>
        ${ta('mission', 'พันธกิจ', 4, 'แต่ละข้อขึ้นบรรทัดใหม่')}
        ${ta('address', 'ที่อยู่', 2)}
        <div class="row"><div>${inp('phone', 'โทรศัพท์', '0xx-xxx-xxxx', 'tel')}</div><div>${inp('email', 'อีเมล', '', 'email')}</div></div>
        <div class="row"><div>${inp('facebook', 'เพจ Facebook', 'https://facebook.com/…', 'url')}</div><div>${inp('website', 'เว็บไซต์หน่วยงาน (ถ้ามี)', 'https://…', 'url')}</div></div>
        ${inp('map_url', 'ลิงก์แผนที่ Google Maps', 'https://maps.app.goo.gl/…', 'url')}
        <label class="rg-all"><input type="checkbox" name="show_stats" ${s.show_stats ? 'checked' : ''}> แสดงจำนวนนักเรียน ครู และห้องเรียน (ตัวเลขรวม)</label>
        <label class="rg-all"><input type="checkbox" name="show_staff" ${s.show_staff ? 'checked' : ''}> แสดงทำเนียบบุคลากร (ชื่อ ตำแหน่ง รูป) บนเว็บไซต์สาธารณะ</label>
        <p class="tiny muted">เว็บไซต์ไม่แสดงข้อมูลรายบุคคลของนักเรียน</p>
        <div class="actions"><a class="btn ghost" href="/site/" target="_blank" rel="noopener">เปิดเว็บไซต์ ↗</a><span class="sp"></span><button type="submit">บันทึก</button></div></form>`;
    const f = $('#wbSite');
    f.onsubmit = async (e) => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f));
      d.show_staff = f.show_staff.checked; d.show_stats = f.show_stats.checked;
      try { await api('PUT', '/api/site/settings', d); toast('บันทึกข้อมูลเว็บไซต์แล้ว'); } catch (er) { toast(er.message); }
    };
  }
}
