-- ActionsTrue26 v0.4.2 : ชุมนุม (กิจกรรมพัฒนาผู้เรียน) — แทนโปรเจกต์ Club ของระบบเดิม
--   งานกิจกรรมเปิด/ปิดรับสมัคร → นักเรียน/ผู้ปกครองเลือกชุมนุม (ภาคเรียนละ 1 ชุมนุม, มีที่นั่งจำกัด)
--   ครูที่ปรึกษาชุมนุมเช็คชื่อรายครั้ง → ประเมิน ผ / มผ (เวลาเข้าร่วม 80% ขึ้นไปเสนอ ผ ให้อัตโนมัติ)

INSERT OR IGNORE INTO roles (key, label) VALUES ('activity', 'งานกิจกรรมพัฒนาผู้เรียน (ชุมนุม)');

CREATE TABLE clubs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id     INTEGER NOT NULL REFERENCES academic_terms(id),
  name        TEXT NOT NULL,
  detail      TEXT,
  place       TEXT,
  capacity    INTEGER NOT NULL DEFAULT 30 CHECK (capacity BETWEEN 1 AND 500),
  grades      TEXT,                  -- "M1,M2,M3" = รับเฉพาะชั้นเหล่านี้, NULL = ทุกชั้น
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','full','closed')),
  created_by  INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (term_id, name)
);

CREATE TABLE club_teachers (
  club_id  INTEGER NOT NULL REFERENCES clubs(id),
  user_id  INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (club_id, user_id)
);

-- 1 คน 1 ชุมนุมต่อภาคเรียน
CREATE TABLE club_members (
  term_id     INTEGER NOT NULL REFERENCES academic_terms(id),
  student_id  INTEGER NOT NULL REFERENCES students(id),
  club_id     INTEGER NOT NULL REFERENCES clubs(id),
  joined_at   TEXT NOT NULL DEFAULT (datetime('now')),
  joined_by   INTEGER REFERENCES users(id),
  result      TEXT CHECK (result IN ('ผ','มผ') OR result IS NULL),
  result_by   INTEGER REFERENCES users(id), result_at TEXT,
  PRIMARY KEY (term_id, student_id)
);
CREATE INDEX idx_club_mem ON club_members(club_id);

CREATE TABLE club_sessions (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  club_id   INTEGER NOT NULL REFERENCES clubs(id),
  on_date   TEXT NOT NULL,
  topic     TEXT,
  taken_by  INTEGER REFERENCES users(id),
  taken_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (club_id, on_date)
);

CREATE TABLE club_marks (
  session_id  INTEGER NOT NULL REFERENCES club_sessions(id),
  student_id  INTEGER NOT NULL REFERENCES students(id),
  code        INTEGER NOT NULL REFERENCES attendance_codes(code),
  PRIMARY KEY (session_id, student_id)
);
