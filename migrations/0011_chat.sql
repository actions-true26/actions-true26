-- ActionsTrue26 v0.4.6 : แชท (ครู ↔ ครู, ครูประจำชั้น ↔ ผู้ปกครอง/นักเรียน, กลุ่ม, กลุ่มห้องเรียน)
--   ความปลอดภัยของเด็ก: นักเรียนคุยได้เฉพาะครูประจำชั้น ไม่มีแชทนักเรียน ↔ นักเรียน หรือ ผู้ปกครอง ↔ ผู้ปกครอง
--   ข้อความที่ถูกรายงานส่งถึงผู้ดูแลระบบ/ผู้บริหารตรวจสอบ

-- ห้องแชท: dm = คุย 2 คน · group = กลุ่มที่ครูสร้าง · class = กลุ่มห้องเรียน (ครูประจำชั้น + ผู้ปกครอง หรือ + นักเรียน)
CREATE TABLE chat_rooms (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT NOT NULL CHECK (kind IN ('dm','group','class')),
  title         TEXT,
  dm_key        TEXT UNIQUE,                    -- dm: "เลขน้อย:เลขมาก" กันห้องซ้ำ
  classroom_id  INTEGER REFERENCES classrooms(id),
  audience      TEXT CHECK (audience IN ('parents','students')),
  post_policy   TEXT NOT NULL DEFAULT 'all' CHECK (post_policy IN ('all','staff')),  -- staff = เฉพาะครูส่งได้ (ห้องประกาศ)
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_msg_id   INTEGER NOT NULL DEFAULT 0,
  last_at       TEXT,
  UNIQUE (classroom_id, audience)
);

CREATE TABLE chat_members (
  room_id       INTEGER NOT NULL REFERENCES chat_rooms(id),
  user_id       INTEGER NOT NULL REFERENCES users(id),
  role          TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner','member')),
  last_read_id  INTEGER NOT NULL DEFAULT 0,
  muted         INTEGER NOT NULL DEFAULT 0,
  joined_at     TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (room_id, user_id)
);
CREATE INDEX idx_chat_member_user ON chat_members(user_id);

CREATE TABLE chat_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id     INTEGER NOT NULL REFERENCES chat_rooms(id),
  user_id     INTEGER REFERENCES users(id),      -- NULL = ข้อความระบบ (เช่น เพิ่มสมาชิก)
  body        TEXT NOT NULL DEFAULT '',
  file_id     INTEGER,
  cid         TEXT,                              -- รหัสจากเครื่องผู้ส่ง กันส่งซ้ำเมื่อเน็ตหลุด
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at  TEXT,
  UNIQUE (room_id, user_id, cid)
);
CREATE INDEX idx_chat_msg_room ON chat_messages(room_id, id);
CREATE INDEX idx_chat_msg_user ON chat_messages(user_id, created_at);

-- รูปในแชท (ย่อในเครื่องก่อนส่ง ไม่เกินราว 300 KB) ดูได้เฉพาะสมาชิกห้อง
CREATE TABLE chat_files (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id     INTEGER NOT NULL REFERENCES chat_rooms(id),
  user_id     INTEGER NOT NULL REFERENCES users(id),
  mime        TEXT NOT NULL,
  data        TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_chat_files_room ON chat_files(room_id);

-- รายงานข้อความไม่เหมาะสม
CREATE TABLE chat_reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id   INTEGER NOT NULL REFERENCES chat_messages(id),
  user_id      INTEGER NOT NULL REFERENCES users(id),
  reason       TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  resolved_by  INTEGER REFERENCES users(id),
  resolved_at  TEXT,
  action       TEXT,                             -- keep | removed
  UNIQUE (message_id, user_id)
);
