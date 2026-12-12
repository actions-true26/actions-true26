-- ActionsTrue26 v0.3.9 : ครูแจ้งไปราชการ/ลา + จัดครูสอนแทน (แทนชีต leave และ sub ของระบบเดิม)

INSERT OR IGNORE INTO roles (key, label) VALUES
  ('deputy',     'รองผู้อำนวยการ'),
  ('group_head', 'หัวหน้ากลุ่มสาระ'),
  ('sub_helper', 'ผู้ช่วยจัดสอนแทน');

-- ไปราชการ / อบรม / ลา : pending รอรับทราบ → ack หัวหน้ากลุ่มสาระรับทราบ → endorsed รอง ผอ. เห็นชอบ → approved ผอ. อนุมัติ
CREATE TABLE staff_leaves (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  kind        TEXT NOT NULL,                 -- ไปราชการ | อบรม/สัมมนา | ลาป่วย | ลากิจ | อื่น ๆ
  topic       TEXT NOT NULL,                 -- เรื่อง / สถานที่
  from_date   TEXT NOT NULL,
  to_date     TEXT NOT NULL,
  slots       TEXT,                          -- "1,2,3" = เฉพาะบางคาบ, NULL = ทั้งวัน
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','ack','endorsed','approved','rejected','cancelled')),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  ack_by      INTEGER REFERENCES users(id), ack_at TEXT,
  dep_by      INTEGER REFERENCES users(id), dep_at TEXT, dep_note TEXT,
  appr_by     INTEGER REFERENCES users(id), appr_at TEXT, review_note TEXT
);
CREATE INDEX idx_leave_dates ON staff_leaves(from_date, to_date);
CREATE INDEX idx_leave_user ON staff_leaves(user_id);

-- สอนแทน: 1 แถว = 1 คาบ 1 ห้อง (ไม่ลบ ยกเลิกแล้วเก็บเป็นประวัติ)
CREATE TABLE substitutions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id      INTEGER NOT NULL REFERENCES academic_terms(id),
  on_date      TEXT NOT NULL,
  slot         INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 12),
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  subject_id   INTEGER REFERENCES subjects(id),
  owner_id     INTEGER NOT NULL REFERENCES users(id),   -- ครูที่ไม่อยู่
  sub_id       INTEGER NOT NULL REFERENCES users(id),   -- ครูผู้สอนแทน
  leave_id     INTEGER REFERENCES staff_leaves(id),
  note         TEXT,
  status       TEXT NOT NULL DEFAULT 'assigned' CHECK (status IN ('assigned','done','cancelled')),
  assigned_by  INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  seen_at      TEXT,
  cancelled_by INTEGER REFERENCES users(id), cancelled_at TEXT
);
CREATE INDEX idx_sub_date ON substitutions(on_date, slot);
CREATE INDEX idx_sub_sub ON substitutions(sub_id, on_date);
CREATE INDEX idx_sub_owner ON substitutions(owner_id, on_date);
