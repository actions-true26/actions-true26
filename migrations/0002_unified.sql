-- ActionsTrue26 v0.2 : รวมระบบย่อยเดิม (ตารางสอน ธนาคารความดี เช็คสาย/กักแถว ข้อมูลบุคลากร) ไว้ในฐานข้อมูลเดียว
-- แทนชีต/ไฟล์เดิม: table, subject, DbTe, DataTePro, dbte, Scores, scorelogs, scoretotals, checklate, checklate_log

-- บุคลากร: รหัสครูแบบเดิม (เช่น T001) ใช้เข้าระบบแทนอีเมลได้ ---------------------
CREATE TABLE staff_profiles (
  user_id       INTEGER PRIMARY KEY REFERENCES users(id),
  staff_code    TEXT UNIQUE COLLATE NOCASE,
  position      TEXT,
  subject_group TEXT,                -- กลุ่มสาระ / ฝ่าย
  phone         TEXT,
  photo_url     TEXT
);

ALTER TABLE students ADD COLUMN nickname TEXT;
ALTER TABLE students ADD COLUMN photo_url TEXT;

INSERT OR IGNORE INTO roles (key, label) VALUES
  ('goodness_approver', 'อนุมัติคะแนนความดี'),
  ('gate',              'เช็คสาย/กักแถวที่ประตู');

-- ตารางสอน (แยกต่อภาคเรียน) --------------------------------------------------
CREATE TABLE subjects (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id    INTEGER NOT NULL REFERENCES academic_terms(id),
  code       TEXT NOT NULL,          -- รหัสวิชา เช่น ค21102 หรือชื่อกิจกรรม
  name       TEXT NOT NULL,
  grade_code TEXT REFERENCES grade_levels(code),
  periods    INTEGER,                -- คาบ/สัปดาห์ตามหลักสูตร
  UNIQUE (term_id, code)
);

CREATE TABLE timetable_entries (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id      INTEGER NOT NULL REFERENCES academic_terms(id),
  weekday      INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),  -- 1 = จันทร์
  slot         INTEGER NOT NULL CHECK (slot BETWEEN 1 AND 12),
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  subject_id   INTEGER REFERENCES subjects(id),
  teacher_id   INTEGER REFERENCES users(id),
  place        TEXT,                 -- ห้อง/สถานที่ ถ้าไม่ใช่ห้องประจำ
  UNIQUE (term_id, weekday, slot, classroom_id, teacher_id)
);
CREATE INDEX idx_tt_teacher ON timetable_entries(term_id, teacher_id, weekday);
CREATE INDEX idx_tt_class ON timetable_entries(term_id, classroom_id, weekday);

-- ธนาคารความดี -------------------------------------------------------------
CREATE TABLE good_items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  kind           TEXT NOT NULL CHECK (kind IN ('P','N')),   -- P = ความดี, N = หักคะแนน
  label          TEXT NOT NULL,
  points         INTEGER NOT NULL,
  icon           TEXT NOT NULL DEFAULT 'star',
  needs_approval INTEGER NOT NULL DEFAULT 0,
  enabled        INTEGER NOT NULL DEFAULT 1,
  sort_order     INTEGER NOT NULL DEFAULT 0
);
INSERT INTO good_items (kind, label, points, icon, needs_approval, sort_order) VALUES
  ('P', 'จิตอาสาทำความสะอาดโรงเรียน', 5, 'broom', 0, 1),
  ('P', 'ช่วยเหลือครูและเพื่อน', 3, 'hand', 0, 2),
  ('P', 'แต่งกายถูกระเบียบดีเด่น', 2, 'shirt', 0, 3),
  ('P', 'คัดแยกขยะถูกต้อง', 3, 'leaf', 0, 4),
  ('P', 'ตั้งใจเรียน ส่งงานครบ', 5, 'book', 0, 5),
  ('P', 'ร่วมกิจกรรมของโรงเรียน', 10, 'flag', 0, 6),
  ('P', 'เก็บของได้ส่งคืนเจ้าของ', 20, 'gift', 0, 7),
  ('P', 'ตัวแทนแข่งขันทักษะวิชาการ', 30, 'trophy', 1, 8),
  ('P', 'ได้รับรางวัลระดับจังหวัดขึ้นไป', 100, 'medal', 1, 9),
  ('N', 'แต่งกายผิดระเบียบ', -5, 'shirt', 0, 21),
  ('N', 'ใช้โทรศัพท์ในเวลาเรียน', -5, 'phone', 0, 22),
  ('N', 'ทิ้งขยะไม่เป็นที่', -3, 'leaf', 0, 23),
  ('N', 'ไม่ส่งงานตามกำหนด', -3, 'book', 0, 24),
  ('N', 'หนีเรียน/ไม่เข้าคาบ', -10, 'run', 0, 25),
  ('N', 'ทะเลาะวิวาท', -30, 'alert', 1, 26);

CREATE TABLE good_logs (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id      INTEGER NOT NULL REFERENCES academic_terms(id),
  student_id   INTEGER NOT NULL REFERENCES students(id),
  item_id      INTEGER REFERENCES good_items(id),
  label        TEXT NOT NULL,          -- เก็บชื่อรายการ ณ ตอนบันทึก (แก้รายการภายหลังไม่กระทบประวัติ)
  points       INTEGER NOT NULL,
  note         TEXT,
  on_date      TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','pending','void')),
  given_by     INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by  INTEGER REFERENCES users(id),
  reviewed_at  TEXT,
  source       TEXT NOT NULL DEFAULT 'teacher'   -- teacher | gate | system
);
CREATE INDEX idx_good_student ON good_logs(term_id, student_id, status);
CREATE INDEX idx_good_date ON good_logs(on_date);

-- เช็คสาย/กักแถวที่ประตู (แทนชีต checklate) -----------------------------------
CREATE TABLE gate_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id     INTEGER NOT NULL REFERENCES academic_terms(id),
  student_id  INTEGER NOT NULL REFERENCES students(id),
  on_date     TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('late','detention')),
  at_time     TEXT NOT NULL,          -- HH:MM เวลาไทย
  recorded_by INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (student_id, on_date, kind)
);
CREATE INDEX idx_gate_date ON gate_logs(on_date);
