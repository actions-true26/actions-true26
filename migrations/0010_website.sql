-- ActionsTrue26 v0.4.5 : เว็บไซต์โรงเรียน (หน้าสาธารณะ ไม่ต้องเข้าระบบ) + ข่าว/กิจกรรม/ประกาศ

INSERT OR IGNORE INTO roles (key, label) VALUES ('web', 'งานเว็บไซต์ / ประชาสัมพันธ์');

-- ข่าว 1 แถว: news = ข่าวประชาสัมพันธ์ · activity = ภาพกิจกรรม · announce = ประกาศ
CREATE TABLE site_posts (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL DEFAULT 'news' CHECK (kind IN ('news','activity','announce')),
  title         TEXT NOT NULL,
  body          TEXT NOT NULL DEFAULT '',
  pinned        INTEGER NOT NULL DEFAULT 0,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','hidden')),
  published_at  TEXT,
  cover_id      INTEGER,
  views         INTEGER NOT NULL DEFAULT 0,
  author_id     INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_posts_pub ON site_posts(status, published_at);

-- รูปภาพ (ย่อขนาดในเครื่องผู้ใช้ก่อนส่ง เป็น JPEG/PNG/WebP ไม่เกินราว 400 KB)
CREATE TABLE site_images (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id     INTEGER REFERENCES site_posts(id),
  mime        TEXT NOT NULL,
  data        TEXT NOT NULL,          -- base64
  bytes       INTEGER NOT NULL,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  by_user     INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_img_post ON site_images(post_id, sort_order);
