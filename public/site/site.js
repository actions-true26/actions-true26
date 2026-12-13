// เว็บไซต์โรงเรียน (สาธารณะ) — อ่านอย่างเดียวจาก /api/public/*
//   #/            หน้าแรก: ประกาศ · ข่าวล่าสุด · ตัวเลขโรงเรียน · ปฏิทิน · เกี่ยวกับ · ติดต่อ
//   #/news        ข่าวทั้งหมด (?kind=news|activity|announce &q= &page=)
//   #/post/ID     อ่านข่าว + ภาพ
//   #/about #/staff #/contact
const $ = (s, r = document) => r.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const MONTHS_L = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const KIND = { news: ['ข่าวประชาสัมพันธ์', 'k-news'], activity: ['ภาพกิจกรรม', 'k-act'], announce: ['ประกาศ', 'k-ann'] };
const thDate = (d, long) => {
  if (!d) return '';
  const [y, m, dd] = String(d).slice(0, 10).split('-').map(Number);
  return `${dd} ${(long ? MONTHS_L : MONTHS)[m - 1]} ${y + 543}`;
};
const img = (id, cls = '', alt = '') => (id ? `<img class="${cls}" src="/api/public/img/${id}" alt="${esc(alt)}" loading="lazy" decoding="async">` : `<span class="${cls} s-noimg" aria-hidden="true">🏫</span>`);
// เนื้อข่าว: ข้อความล้วน แบ่งย่อหน้า + ลิงก์ https อัตโนมัติ (ไม่รับ HTML จากผู้เขียน)
const bodyHtml = (t) => String(t || '').split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>').replace(/https:\/\/[^\s<]+/g, (u) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)}</p>`).join('');

let SITE = null;
const app = $('#s');

async function get(path) {
  const r = await fetch(path, { headers: { accept: 'application/json' } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(d.error || 'โหลดข้อมูลไม่สำเร็จ'), { status: r.status });
  return d;
}

const card = (p) => `<a class="s-card" href="#/post/${p.id}">${img(p.cover_id, 's-cimg', p.title)}
  <span class="s-cb"><span class="s-kind ${KIND[p.kind][1]}">${KIND[p.kind][0]}</span>${p.pinned ? '<span class="s-pin">📌 ปักหมุด</span>' : ''}
  <b>${esc(p.title)}</b>${p.excerpt ? `<small>${esc(p.excerpt)}</small>` : ''}<em>${thDate(p.published_at)}</em></span></a>`;

function shell() {
  const sc = SITE.school;
  document.title = sc.name || 'เว็บไซต์โรงเรียน';
  $('#sName').textContent = sc.name || 'โรงเรียน';
  $('#sProv').textContent = sc.province ? `จังหวัด${sc.province.replace(/^จังหวัด/, '')}` : '';
  if (sc.logo_url && /^https:\/\//.test(sc.logo_url)) $('#sLogo').src = sc.logo_url;
  $('#sNavStaff').hidden = !SITE.staff;
  const pin = SITE.pinned || [];
  const tick = $('#sTick');
  tick.hidden = !pin.length;
  tick.innerHTML = pin.length ? `<b>📢 ประกาศ</b><span>${pin.map((p) => `<a href="#/post/${p.id}">${esc(p.title)}</a>`).join('<i>•</i>')}</span>` : '';
  const s = SITE.site;
  $('#sFoot').innerHTML = `<div class="s-fin"><div><b>${esc(sc.name)}</b>${s.address ? `<p>${esc(s.address)}</p>` : ''}
      <p>${[s.phone && `☎ ${esc(s.phone)}`, s.email && `✉ <a href="mailto:${esc(s.email)}">${esc(s.email)}</a>`].filter(Boolean).join(' · ')}</p></div>
    <div class="s-flinks">${s.facebook ? `<a href="${esc(s.facebook)}" target="_blank" rel="noopener noreferrer">Facebook</a>` : ''}${s.website ? `<a href="${esc(s.website)}" target="_blank" rel="noopener noreferrer">เว็บไซต์หน่วยงาน</a>` : ''}<a href="/">เข้าสู่ระบบ Actions</a></div></div>
    <small>ข้อมูลบนเว็บไซต์นี้เผยแพร่โดยงานประชาสัมพันธ์ของโรงเรียน</small>`;
}

const sec = (title, inner, more) => `<section class="s-sec"><div class="s-sh"><h2>${title}</h2>${more || ''}</div>${inner}</section>`;

function aboutHtml(s) {
  const blk = (t, v) => (v ? `<div class="s-ab"><h3>${t}</h3>${bodyHtml(v)}</div>` : '');
  return blk('ประวัติและข้อมูลโรงเรียน', s.about) + `<div class="s-abg">${blk('วิสัยทัศน์', s.vision)}${blk('พันธกิจ', s.mission)}${blk('ปรัชญา / คำขวัญ', s.motto)}${blk('อัตลักษณ์', s.identity)}</div>`;
}
function contactHtml(s) {
  return `<div class="s-contact"><div>${s.address ? `<p><b>ที่อยู่</b><br>${esc(s.address)}</p>` : ''}${s.phone ? `<p><b>โทรศัพท์</b><br><a href="tel:${esc(s.phone.replace(/[^\d+]/g, ''))}">${esc(s.phone)}</a></p>` : ''}
    ${s.email ? `<p><b>อีเมล</b><br><a href="mailto:${esc(s.email)}">${esc(s.email)}</a></p>` : ''}${s.facebook ? `<p><b>Facebook</b><br><a href="${esc(s.facebook)}" target="_blank" rel="noopener noreferrer">เพจโรงเรียน</a></p>` : ''}
    ${!s.address && !s.phone && !s.email ? '<p class="s-muted">ยังไม่ได้ใส่ข้อมูลติดต่อ</p>' : ''}</div>
    ${s.map_url ? `<a class="s-btn" href="${esc(s.map_url)}" target="_blank" rel="noopener noreferrer">🗺️ เปิดแผนที่</a>` : ''}</div>`;
}

const pages = {
  async home() {
    const s = SITE.site;
    const st = SITE.stats;
    const posts = SITE.posts;
    app.innerHTML = `<section class="s-hero"><div><h1>${esc(SITE.school.name || 'โรงเรียน')}</h1>${s.hero ? `<p class="s-lead">${esc(s.hero)}</p>` : ''}${s.motto ? `<p class="s-motto">“${esc(s.motto)}”</p>` : ''}
        <div class="s-hbtn"><a class="s-btn" href="#/news">ข่าวสารล่าสุด</a><a class="s-btn ghost" href="#/about">รู้จักโรงเรียน</a></div></div>
        ${st ? `<div class="s-stats"><div><b>${(st.students || 0).toLocaleString('th-TH')}</b><small>นักเรียน</small></div><div><b>${(st.staff || 0).toLocaleString('th-TH')}</b><small>ครูและบุคลากร</small></div><div><b>${st.rooms || 0}</b><small>ห้องเรียน</small></div></div>` : ''}</section>
      ${sec('ข่าวและกิจกรรมล่าสุด', posts.length ? `<div class="s-grid">${posts.map(card).join('')}</div>` : '<p class="s-muted">ยังไม่มีข่าว</p>', '<a href="#/news">ดูทั้งหมด ›</a>')}
      <div class="s-two">
        ${sec('ปฏิทินโรงเรียน', `<div class="s-cal">${SITE.term ? `<p class="s-term">ภาคเรียนที่ ${SITE.term.term_no}/${SITE.term.year_be}${SITE.term.ends_on ? ` · ${thDate(SITE.term.starts_on)} – ${thDate(SITE.term.ends_on)}` : ''}</p>` : ''}
          ${SITE.holidays.length ? SITE.holidays.map((h) => { const [y, m, d] = h.on_date.split('-').map(Number); return `<div class="s-day"><span><b>${d}</b><small>${MONTHS[m - 1]}</small></span><p>${esc(h.label)}<small>วันหยุด</small></p></div>`; }).join('') : '<p class="s-muted">ยังไม่มีวันหยุดในช่วงนี้</p>'}</div>`)}
        ${sec('ติดต่อโรงเรียน', contactHtml(s))}
      </div>
      ${s.vision || s.about ? sec('เกี่ยวกับโรงเรียน', `<div class="s-abshort">${s.vision ? `<h3>วิสัยทัศน์</h3>${bodyHtml(s.vision)}` : bodyHtml(String(s.about).slice(0, 400) + (s.about.length > 400 ? '…' : ''))}</div>`, '<a href="#/about">อ่านต่อ ›</a>') : ''}`;
  },

  async news(q) {
    const kind = q.get('kind') || '';
    const page = Number(q.get('page')) || 1;
    const term = q.get('q') || '';
    const d = await get(`/api/public/posts?page=${page}${kind ? `&kind=${kind}` : ''}${term ? `&q=${encodeURIComponent(term)}` : ''}`);
    const link = (p) => `#/news?page=${p}${kind ? `&kind=${kind}` : ''}${term ? `&q=${encodeURIComponent(term)}` : ''}`;
    app.innerHTML = sec(kind ? KIND[kind]?.[0] || 'ข่าวสาร' : 'ข่าวสารทั้งหมด', `
      <form class="s-search" id="sQ"><input type="search" name="q" value="${esc(term)}" placeholder="ค้นหาข่าว"><button type="submit" class="s-btn">ค้นหา</button></form>
      <div class="s-chips">${[['', 'ทั้งหมด'], ...Object.entries(KIND).map(([k, v]) => [k, v[0]])].map(([k, l]) => `<a href="#/news${k ? `?kind=${k}` : ''}" class="${k === kind ? 'on' : ''}">${l}</a>`).join('')}</div>
      ${d.rows.length ? `<div class="s-grid">${d.rows.map(card).join('')}</div>` : '<p class="s-muted">ไม่พบข่าว</p>'}
      ${d.pages > 1 ? `<div class="s-pager">${page > 1 ? `<a class="s-btn ghost" href="${link(page - 1)}">‹ ก่อนหน้า</a>` : ''}<span>หน้า ${page} / ${d.pages}</span>${page < d.pages ? `<a class="s-btn ghost" href="${link(page + 1)}">ถัดไป ›</a>` : ''}</div>` : ''}`);
    $('#sQ').onsubmit = (e) => { e.preventDefault(); location.hash = `#/news?q=${encodeURIComponent(e.target.q.value.trim())}${kind ? `&kind=${kind}` : ''}`; };
  },

  async post(q, id) {
    const { post: p, more } = await get(`/api/public/posts/${Number(id)}`);
    document.title = `${p.title} · ${SITE.school.name}`;
    const imgs = p.images || [];
    app.innerHTML = `<article class="s-post"><a class="s-back" href="#/news">‹ ข่าวทั้งหมด</a>
        <span class="s-kind ${KIND[p.kind][1]}">${KIND[p.kind][0]}</span><h1>${esc(p.title)}</h1>
        <p class="s-meta">${thDate(p.published_at, true)} · อ่าน ${p.views.toLocaleString('th-TH')} ครั้ง</p>
        ${imgs.length ? `<figure class="s-hero-img">${img(imgs[0], '', p.title)}</figure>` : ''}
        <div class="s-body">${bodyHtml(p.body)}</div>
        ${imgs.length > 1 ? `<div class="s-gal">${imgs.slice(1).map((i) => `<button type="button" class="s-gi" data-i="${i}">${img(i)}</button>`).join('')}</div>` : ''}
        <div class="s-act"><button type="button" class="s-btn ghost" id="sShare">🔗 แชร์ข่าวนี้</button><button type="button" class="s-btn ghost" onclick="print()">🖨️ พิมพ์ / PDF</button></div></article>
      ${more.length ? sec('ข่าวอื่น ๆ', `<div class="s-grid sm">${more.map(card).join('')}</div>`) : ''}`;
    $('#sShare').onclick = async () => {
      const url = location.href;
      try { if (navigator.share) await navigator.share({ title: p.title, url }); else { await navigator.clipboard.writeText(url); toast('คัดลอกลิงก์แล้ว'); } } catch { /* ยกเลิก */ }
    };
    app.querySelectorAll('.s-gi, .s-hero-img img').forEach((b) => (b.onclick = () => viewer(imgs, b.dataset.i ? imgs.indexOf(Number(b.dataset.i)) : 0)));
  },

  async about() {
    const s = SITE.site;
    app.innerHTML = sec('เกี่ยวกับโรงเรียน', s.about || s.vision || s.mission ? aboutHtml(s) : '<p class="s-muted">ยังไม่ได้ใส่ข้อมูล</p>');
  },

  async staff() {
    if (!SITE.staff) return pages.home();
    const groups = new Map();
    for (const t of SITE.staff) { const g = /ผู้อำนวยการ/.test(t.position || '') ? 'ผู้บริหาร' : t.grp || 'บุคลากร'; (groups.get(g) || groups.set(g, []).get(g)).push(t); }
    app.innerHTML = sec('ทำเนียบบุคลากร', [...groups].map(([g, list]) => `<h3 class="s-gh">${esc(g)} <small>${list.length} คน</small></h3>
      <div class="s-staff">${list.map((t) => `<div class="s-person">${t.photo && /^https:\/\//.test(t.photo) ? `<img src="${esc(t.photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : `<span class="s-av">${esc((t.name || '?').replace(/^(นาย|นางสาว|นาง|ดร\.|ว่าที่ร้อยตรี)\s*/, '').slice(0, 1))}</span>`}
        <b>${esc(t.name)}</b><small>${esc(t.position || '')}</small></div>`).join('')}</div>`).join(''));
  },

  async contact() {
    app.innerHTML = sec('ติดต่อโรงเรียน', contactHtml(SITE.site));
  },
};

function viewer(ids, i) {
  const bg = document.createElement('div');
  bg.className = 's-view';
  const draw = () => { bg.innerHTML = `<img src="/api/public/img/${ids[i]}" alt=""><button type="button" class="s-vx" aria-label="ปิด">✕</button>${ids.length > 1 ? `<button type="button" class="s-vp" aria-label="ก่อนหน้า">‹</button><button type="button" class="s-vn" aria-label="ถัดไป">›</button><span class="s-vc">${i + 1} / ${ids.length}</span>` : ''}`; };
  draw();
  bg.onclick = (e) => {
    if (e.target.classList.contains('s-vp')) { i = (i - 1 + ids.length) % ids.length; draw(); }
    else if (e.target.classList.contains('s-vn')) { i = (i + 1) % ids.length; draw(); }
    else if (e.target.tagName !== 'IMG') bg.remove();
  };
  document.addEventListener('keydown', function k(e) { if (!document.body.contains(bg)) return document.removeEventListener('keydown', k); if (e.key === 'Escape') bg.remove(); if (e.key === 'ArrowRight') { i = (i + 1) % ids.length; draw(); } if (e.key === 'ArrowLeft') { i = (i - 1 + ids.length) % ids.length; draw(); } });
  document.body.appendChild(bg);
}

function toast(t) {
  let el = $('#sToast');
  if (!el) { el = document.createElement('div'); el.id = 'sToast'; el.className = 's-toast'; document.body.appendChild(el); }
  el.textContent = t; el.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200);
}

async function route() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const parts = path.split('/').filter(Boolean);
  const name = parts[0] || 'home';
  const q = new URLSearchParams(qs || '');
  $('#sNav').classList.remove('open');
  $('#sBurger').setAttribute('aria-expanded', 'false');
  const key = name === 'news' && q.get('kind') ? (q.get('kind') === 'activity' ? 'activity' : q.get('kind') === 'announce' ? 'announce' : 'news') : name;
  document.querySelectorAll('#sNav a[data-r]').forEach((a) => a.classList.toggle('on', a.dataset.r === key));
  try {
    if (!SITE) { SITE = await get('/api/public/site'); shell(); }
    document.title = SITE.school.name || 'เว็บไซต์โรงเรียน';
    await (pages[name] || pages.home)(q, parts[1]);
  } catch (e) {
    app.innerHTML = `<div class="s-err"><b>${e.status === 404 ? 'ไม่พบหน้านี้' : 'โหลดข้อมูลไม่สำเร็จ'}</b><p>${esc(e.message)}</p><a class="s-btn" href="#/">กลับหน้าแรก</a></div>`;
  }
  window.scrollTo(0, 0);
}

$('#sBurger').onclick = () => { const o = $('#sNav').classList.toggle('open'); $('#sBurger').setAttribute('aria-expanded', String(o)); };
window.addEventListener('hashchange', route);
route();
