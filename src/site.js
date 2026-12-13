// เว็บไซต์โรงเรียน — หน้าสาธารณะ /site/ (ไม่ต้องเข้าระบบ) + หลังบ้านสำหรับงานเว็บไซต์ (บทบาท web)
//   สาธารณะเห็นเฉพาะ: ข้อมูลโรงเรียน, ข่าวที่เผยแพร่แล้ว, ปฏิทินวันหยุด, จำนวนนักเรียน/ครู (ตัวเลขรวม)
//   และรายชื่อบุคลากรเฉพาะเมื่อเปิด "แสดงบุคลากร" · ไม่มีข้อมูลรายบุคคลของนักเรียนเลย
import { all, one, run, audit, currentTerm, getSetting, setSetting } from './db.js';
import { requireUser, hasRole } from './auth.js';
import { json, need, readJson, todayTH, addDays } from './util.js';

const KINDS = { news: 'ข่าวประชาสัมพันธ์', activity: 'ภาพกิจกรรม', announce: 'ประกาศ' };
const STATUS = ['draft', 'published', 'hidden'];
const MIME = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_IMG = 450 * 1024;      // ไบต์ต่อรูป (หลังย่อในเครื่องผู้ใช้)
export const MAX_PER_POST = 12;
const isWeb = (u) => hasRole(u, 'web');
const webOnly = (u) => { requireUser(u); need(u.kind === 'staff' && isWeb(u), 'สำหรับงานเว็บไซต์ / ประชาสัมพันธ์', 403); };
const str = (v, n) => String(v ?? '').trim().slice(0, n);
const PUBLIC_CACHE = { 'cache-control': 'public, max-age=60' };
const SITE_FIELDS = { hero: 120, about: 4000, vision: 1000, mission: 2000, motto: 200, identity: 300, address: 300, phone: 60, email: 120, facebook: 300, website: 300, map_url: 500 };

const siteDefaults = () => ({ hero: '', about: '', vision: '', mission: '', motto: '', identity: '', address: '', phone: '', email: '', facebook: '', website: '', map_url: '', show_staff: false, show_stats: true });

function postOut(p) {
  return { id: p.id, kind: p.kind, kind_label: KINDS[p.kind], title: p.title, body: p.body, pinned: !!p.pinned, status: p.status,
    published_at: p.published_at, cover_id: p.cover_id, views: p.views, author: p.author || undefined, images: p.images || undefined,
    updated_at: p.updated_at };
}
const excerpt = (t, n = 160) => { const s = String(t || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n) + '…' : s; };

// ---------- สาธารณะ ----------
export async function publicSite(env) {
  const db = env.DB;
  const term = await currentTerm(db);
  const [school, site] = await Promise.all([getSetting(db, 'school', {}), getSetting(db, 'site', null)]);
  const s = { ...siteDefaults(), ...(site || {}) };
  const today = todayTH();
  const [posts, pinned, hol, stats, staff] = await Promise.all([
    all(db, `SELECT id, kind, title, body, pinned, published_at, cover_id, views FROM site_posts
      WHERE status = 'published' ORDER BY published_at DESC, id DESC LIMIT 9`),
    all(db, `SELECT id, kind, title, published_at FROM site_posts WHERE status = 'published' AND pinned = 1 AND kind = 'announce'
      ORDER BY published_at DESC LIMIT 5`),
    term ? all(db, 'SELECT on_date, label FROM holidays WHERE term_id = ? AND on_date BETWEEN ? AND ? ORDER BY on_date LIMIT 12', term.id, today, addDays(today, 120)) : [],
    s.show_stats && term ? one(db, `SELECT (SELECT COUNT(*) FROM enrollments e JOIN students st ON st.id = e.student_id AND st.status = 'active' WHERE e.term_id = ?) AS students,
        (SELECT COUNT(*) FROM users WHERE kind = 'staff' AND status = 'active') AS staff,
        (SELECT COUNT(*) FROM classrooms WHERE term_id = ?) AS rooms`, term.id, term.id).catch(() => null) : null,
    s.show_staff ? staffList(db) : null,
  ]);
  return json({
    school: { name: school.name || '', province: school.province || '', logo_url: school.logo_url || '' },
    site: s, term: term ? { year_be: term.year_be, term_no: term.term_no, starts_on: term.starts_on, ends_on: term.ends_on } : null,
    posts: posts.map((p) => ({ ...postOut(p), body: undefined, excerpt: excerpt(p.body) })),
    pinned, holidays: hol, stats, staff,
  }, 200, PUBLIC_CACHE);
}

async function staffList(db) {
  return all(db, `SELECT u.display_name AS name, sp.position, sp.subject_group AS grp, sp.photo_url AS photo
    FROM users u JOIN staff_profiles sp ON sp.user_id = u.id WHERE u.kind = 'staff' AND u.status = 'active'
    ORDER BY CASE WHEN sp.position LIKE '%ผู้อำนวยการ%' AND sp.position NOT LIKE '%รอง%' THEN 0 WHEN sp.position LIKE '%รอง%' THEN 1 ELSE 2 END, sp.subject_group, u.display_name LIMIT 400`);
}

export async function publicPosts(env, url) {
  const kind = url.searchParams.get('kind');
  const page = Math.max(1, Math.min(200, Number(url.searchParams.get('page')) || 1));
  const q = str(url.searchParams.get('q'), 60);
  const per = 12;
  const where = ["status = 'published'"];
  const args = [];
  if (kind && KINDS[kind]) { where.push('kind = ?'); args.push(kind); }
  if (q) { where.push('(title LIKE ? OR body LIKE ?)'); args.push(`%${q}%`, `%${q}%`); }
  const [rows, cnt] = await Promise.all([
    all(env.DB, `SELECT id, kind, title, body, pinned, published_at, cover_id, views FROM site_posts WHERE ${where.join(' AND ')}
      ORDER BY published_at DESC, id DESC LIMIT ? OFFSET ?`, ...args, per, (page - 1) * per),
    one(env.DB, `SELECT COUNT(*) AS n FROM site_posts WHERE ${where.join(' AND ')}`, ...args),
  ]);
  return json({ page, pages: Math.max(1, Math.ceil(cnt.n / per)), total: cnt.n, rows: rows.map((p) => ({ ...postOut(p), body: undefined, excerpt: excerpt(p.body) })) }, 200, PUBLIC_CACHE);
}

export async function publicPost(env, id) {
  const db = env.DB;
  const p = await one(db, "SELECT * FROM site_posts WHERE id = ? AND status = 'published'", id);
  need(p, 'ไม่พบข่าวนี้', 404);
  await run(db, 'UPDATE site_posts SET views = views + 1 WHERE id = ?', id);
  const imgs = await all(db, 'SELECT id FROM site_images WHERE post_id = ? ORDER BY sort_order, id', id);
  const more = await all(db, "SELECT id, kind, title, published_at, cover_id FROM site_posts WHERE status = 'published' AND id <> ? ORDER BY published_at DESC LIMIT 4", id);
  // รูปหน้าปกขึ้นก่อน ที่เหลือตามลำดับที่จัดไว้
  const ids = imgs.map((i) => i.id).sort((a, b) => (b === p.cover_id) - (a === p.cover_id));
  return json({ post: postOut({ ...p, views: p.views + 1, images: ids }), more }, 200, PUBLIC_CACHE);
}

// รูปภาพ: รูปของข่าวที่เผยแพร่แล้วดูได้ทุกคน · รูปของข่าวที่ยังไม่เผยแพร่ ดูได้เฉพาะงานเว็บไซต์
export async function image(env, req, user, id) {
  const img = await one(env.DB, 'SELECT i.mime, i.data, i.post_id, p.status FROM site_images i LEFT JOIN site_posts p ON p.id = i.post_id WHERE i.id = ?', id);
  need(img, 'ไม่พบรูป', 404);
  const pub = img.status === 'published';
  if (!pub) need(user && user.kind === 'staff' && isWeb(user), 'ไม่พบรูป', 404);
  const bin = Uint8Array.from(atob(img.data), (c) => c.charCodeAt(0));
  return new Response(bin, { headers: { 'content-type': img.mime, 'cache-control': pub ? 'public, max-age=604800, immutable' : 'private, no-store', 'x-content-type-options': 'nosniff' } });
}

// ---------- หลังบ้าน ----------
export async function adminList(env, url, user) {
  webOnly(user);
  const rows = await all(env.DB, `SELECT p.*, u.display_name AS author, (SELECT COUNT(*) FROM site_images i WHERE i.post_id = p.id) AS n_img
    FROM site_posts p LEFT JOIN users u ON u.id = p.author_id ORDER BY CASE p.status WHEN 'draft' THEN 0 ELSE 1 END, COALESCE(p.published_at, p.created_at) DESC LIMIT 300`);
  const site = { ...siteDefaults(), ...((await getSetting(env.DB, 'site', null)) || {}) };
  return json({ rows: rows.map((p) => ({ ...postOut(p), body: undefined, excerpt: excerpt(p.body, 100), n_img: p.n_img })), site, kinds: KINDS, max_img: MAX_IMG, max_per_post: MAX_PER_POST });
}

export async function adminGet(env, user, id) {
  webOnly(user);
  const p = await one(env.DB, 'SELECT * FROM site_posts WHERE id = ?', id);
  need(p, 'ไม่พบข่าว', 404);
  const imgs = await all(env.DB, 'SELECT id, bytes FROM site_images WHERE post_id = ? ORDER BY sort_order, id', id);
  return json({ post: postOut({ ...p, images: imgs.map((i) => i.id) }) });
}

export async function save(env, req, user) {
  webOnly(user);
  const db = env.DB;
  const b = await readJson(req);
  const title = str(b.title, 200);
  need(title, 'กรอกหัวข้อข่าว');
  need(KINDS[b.kind], 'ประเภทไม่ถูกต้อง');
  need(STATUS.includes(b.status), 'สถานะไม่ถูกต้อง');
  const body = str(b.body, 20000);
  const images = Array.isArray(b.images) ? [...new Set(b.images.map(Number).filter(Boolean))] : [];
  need(images.length <= MAX_PER_POST, `รูปไม่เกิน ${MAX_PER_POST} รูปต่อข่าว`);
  let id = Number(b.id) || null;
  const prev = id ? await one(db, 'SELECT * FROM site_posts WHERE id = ?', id) : null;
  if (id) need(prev, 'ไม่พบข่าว', 404);
  if (images.length) {
    const own = await all(db, `SELECT id, post_id FROM site_images WHERE id IN (${images.map(() => '?').join(',')})`, ...images);
    need(own.length === images.length && own.every((i) => i.post_id == null || i.post_id === id), 'รูปไม่ถูกต้อง');
  }
  const cover = images.includes(Number(b.cover_id)) ? Number(b.cover_id) : images[0] || null;
  const pubAt = b.status === 'published' ? (prev?.published_at || new Date().toISOString().slice(0, 19).replace('T', ' ')) : prev?.published_at || null;
  if (id) {
    await run(db, `UPDATE site_posts SET kind = ?, title = ?, body = ?, pinned = ?, status = ?, published_at = ?, cover_id = ?, updated_at = datetime('now') WHERE id = ?`,
      b.kind, title, body, b.pinned ? 1 : 0, b.status, pubAt, cover, id);
  } else {
    const r = await run(db, 'INSERT INTO site_posts (kind, title, body, pinned, status, published_at, cover_id, author_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      b.kind, title, body, b.pinned ? 1 : 0, b.status, pubAt, cover, user.id);
    id = r.meta.last_row_id;
  }
  // ผูกรูปกับข่าวตามลำดับที่ส่งมา · รูปที่เอาออกจากข่าวนี้ถูกลบ
  const stmts = images.map((iid, i) => db.prepare('UPDATE site_images SET post_id = ?, sort_order = ? WHERE id = ?').bind(id, i, iid));
  stmts.push(db.prepare(`DELETE FROM site_images WHERE post_id = ?${images.length ? ` AND id NOT IN (${images.map(() => '?').join(',')})` : ''}`).bind(id, ...images));
  await db.batch(stmts);
  await audit(db, user.id, prev ? 'site.post.update' : 'site.post.create', 'site_posts', id, prev ? { status: prev.status, title: prev.title } : undefined, { status: b.status, title });
  return json({ ok: true, id });
}

export async function remove(env, req, user, id) {
  webOnly(user);
  const db = env.DB;
  const p = await one(db, 'SELECT id, title, status FROM site_posts WHERE id = ?', id);
  need(p, 'ไม่พบข่าว', 404);
  await db.batch([db.prepare('DELETE FROM site_images WHERE post_id = ?').bind(id), db.prepare('DELETE FROM site_posts WHERE id = ?').bind(id)]);
  await audit(db, user.id, 'site.post.delete', 'site_posts', id, p, undefined);
  return json({ ok: true });
}

// อัปโหลดรูปทีละรูป (ย่อในเครื่องแล้ว) ได้ id กลับไปใส่ในข่าว · รูปที่ไม่ถูกผูกกับข่าวภายใน 1 วันจะถูกล้าง
export async function upload(env, req, user) {
  webOnly(user);
  const db = env.DB;
  const b = await readJson(req);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(b.data || ''));
  need(m && MIME.includes(m[1]), 'ไฟล์รูปไม่ถูกต้อง (รองรับ JPG, PNG, WebP)');
  const bytes = Math.floor((m[2].length * 3) / 4) - (m[2].endsWith('==') ? 2 : m[2].endsWith('=') ? 1 : 0);
  need(bytes > 100 && bytes <= MAX_IMG, `รูปใหญ่เกินไป (ไม่เกิน ${Math.round(MAX_IMG / 1024)} KB หลังย่อ)`);
  const head = atob(m[2].slice(0, 16));
  const sig = [...head].map((c) => c.charCodeAt(0));
  const okSig = (m[1] === 'image/jpeg' && sig[0] === 0xff && sig[1] === 0xd8) || (m[1] === 'image/png' && sig[0] === 0x89 && sig[1] === 0x50)
    || (m[1] === 'image/webp' && head.slice(0, 4) === 'RIFF' && head.slice(8, 12) === 'WEBP');
  need(okSig, 'ไฟล์ไม่ใช่รูปภาพ');
  await run(db, "DELETE FROM site_images WHERE post_id IS NULL AND created_at < datetime('now', '-1 day')");
  const r = await run(db, 'INSERT INTO site_images (mime, data, bytes, by_user) VALUES (?, ?, ?, ?)', m[1], m[2], bytes, user.id);
  return json({ ok: true, id: r.meta.last_row_id, bytes });
}

export async function putSite(env, req, user) {
  webOnly(user);
  const b = await readJson(req);
  const out = siteDefaults();
  for (const [k, n] of Object.entries(SITE_FIELDS)) out[k] = str(b[k], n);
  for (const k of ['facebook', 'website', 'map_url']) need(!out[k] || /^https:\/\/[^\s"'<>]+$/.test(out[k]), 'ลิงก์ต้องขึ้นต้นด้วย https://');
  need(!out.email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email), 'อีเมลไม่ถูกต้อง');
  out.show_staff = !!b.show_staff;
  out.show_stats = b.show_stats !== false;
  await setSetting(env.DB, 'site', out, user.id);
  await audit(env.DB, user.id, 'site.settings', 'settings', 'site', undefined, { show_staff: out.show_staff });
  return json({ ok: true, site: out });
}
