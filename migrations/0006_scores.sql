-- ActionsTrue26 v0.4.0 : คะแนนเก็บรายวิชา + ปพ.5 (แทนชีต ComponentConfig / Scores ของ EClassRoom เดิม)
-- รายวิชา 1 ชุด = วิชา × ห้อง (subject_id ผูกกับภาคเรียนอยู่แล้ว)

INSERT OR IGNORE INTO roles (key, label) VALUES ('academic', 'งานวัดผล / วิชาการ');

CREATE TABLE score_components (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  subject_id   INTEGER NOT NULL REFERENCES subjects(id),
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  name         TEXT NOT NULL,
  max_score    REAL NOT NULL CHECK (max_score > 0 AND max_score <= 1000),
  round        INTEGER NOT NULL DEFAULT 1 CHECK (round IN (1, 2)),   -- 1 = ก่อนกลางภาค/กลางภาค · 2 = หลังกลางภาค/ปลายภาค
  sort         INTEGER NOT NULL DEFAULT 0,
  enabled      INTEGER NOT NULL DEFAULT 1,
  parent_id    INTEGER REFERENCES score_components(id),             -- ช่องย่อย: ผลรวมช่องย่อย × mul ÷ div = คะแนนช่องหลัก
  mul          REAL NOT NULL DEFAULT 1,
  div          REAL NOT NULL DEFAULT 1,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_comp_course ON score_components(subject_id, classroom_id);

CREATE TABLE scores (
  component_id INTEGER NOT NULL REFERENCES score_components(id) ON DELETE CASCADE,
  student_id   INTEGER NOT NULL REFERENCES students(id),
  score        REAL,
  updated_by   INTEGER REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (component_id, student_id)
);

-- ล็อก/ส่งผลการเรียน (ครูกดส่ง → งานวัดผลตรวจ) และเกรดพิเศษ (ร / มส / มผ) รายคน
CREATE TABLE course_status (
  subject_id   INTEGER NOT NULL REFERENCES subjects(id),
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  submitted_at TEXT, submitted_by INTEGER REFERENCES users(id),
  approved_at  TEXT, approved_by  INTEGER REFERENCES users(id),
  PRIMARY KEY (subject_id, classroom_id)
);
CREATE TABLE grade_overrides (
  subject_id   INTEGER NOT NULL REFERENCES subjects(id),
  student_id   INTEGER NOT NULL REFERENCES students(id),
  mark         TEXT NOT NULL CHECK (mark IN ('ร', 'มส', 'มผ', 'ผ')),
  note         TEXT,
  updated_by   INTEGER REFERENCES users(id),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (subject_id, student_id)
);
