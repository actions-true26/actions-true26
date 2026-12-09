-- ActionsTrue26 v0.1 : โครงฐานข้อมูลเริ่มต้น
-- กติกา: migration เพิ่มได้อย่างเดียว ห้ามแก้ไฟล์ที่ออกไปแล้ว ห้ามลบ/เปลี่ยนชื่อคอลัมน์ในรุ่นเดียวกัน

-- ระบบ ---------------------------------------------------------------
CREATE TABLE app_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,          -- JSON
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_by INTEGER
);

CREATE TABLE audit_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         TEXT NOT NULL DEFAULT (datetime('now')),
  user_id    INTEGER,
  action     TEXT NOT NULL,          -- เช่น settings.update, attendance.mark
  entity     TEXT,
  entity_id  TEXT,
  before     TEXT,                   -- JSON
  after      TEXT                    -- JSON
);
CREATE INDEX idx_audit_at ON audit_log(at);

CREATE TABLE error_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      TEXT NOT NULL DEFAULT (datetime('now')),
  route   TEXT,
  message TEXT                       -- ห้ามมีข้อมูลนักเรียน (ตัดก่อนบันทึก)
);
CREATE INDEX idx_error_at ON error_log(at);

-- ผู้ใช้และสิทธิ์ -----------------------------------------------------------
CREATE TABLE users (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  kind         TEXT NOT NULL CHECK (kind IN ('staff','student','guardian')),
  display_name TEXT NOT NULL,
  email        TEXT UNIQUE COLLATE NOCASE,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','disabled')),
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE auth_identities (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  provider   TEXT NOT NULL CHECK (provider IN ('password','google','line','microsoft')),
  subject    TEXT NOT NULL,          -- password: email, google: sub
  secret     TEXT,                   -- password: pbkdf2$iter$salt$hash
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (provider, subject)
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,       -- เก็บเฉพาะ hash ของ token
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at TEXT NOT NULL,
  user_agent TEXT
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE invites (
  token_hash TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  expires_at TEXT NOT NULL,
  used_at    TEXT
);

CREATE TABLE login_attempts (
  key        TEXT NOT NULL,          -- email หรือ ip
  at         TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_login_attempts ON login_attempts(key, at);

CREATE TABLE roles (
  key   TEXT PRIMARY KEY,
  label TEXT NOT NULL
);
INSERT INTO roles (key, label) VALUES
  ('admin',      'ผู้ดูแลระบบ'),
  ('director',   'ผู้บริหาร'),
  ('registrar',  'งานทะเบียน'),
  ('timetable',  'งานตารางสอน'),
  ('discipline', 'งานกิจการนักเรียน (สาย/กักแถว)'),
  ('teacher',    'ครู');

CREATE TABLE user_roles (
  user_id  INTEGER NOT NULL REFERENCES users(id),
  role_key TEXT NOT NULL REFERENCES roles(key),
  PRIMARY KEY (user_id, role_key)
);

-- ปฏิทิน -----------------------------------------------------------------
CREATE TABLE academic_terms (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  year_be     INTEGER NOT NULL,      -- ปีการศึกษา พ.ศ.
  term_no     INTEGER NOT NULL CHECK (term_no IN (1,2,3)),
  starts_on   TEXT NOT NULL,         -- YYYY-MM-DD
  ends_on     TEXT NOT NULL,
  is_current  INTEGER NOT NULL DEFAULT 0,
  UNIQUE (year_be, term_no)
);

CREATE TABLE holidays (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id INTEGER NOT NULL REFERENCES academic_terms(id),
  on_date TEXT NOT NULL,
  label   TEXT NOT NULL,
  UNIQUE (term_id, on_date)
);

CREATE TABLE period_slots (
  term_id  INTEGER NOT NULL REFERENCES academic_terms(id),
  slot     INTEGER NOT NULL CHECK (slot BETWEEN 0 AND 12), -- 0 = เข้าแถว
  label    TEXT NOT NULL,
  starts   TEXT NOT NULL,            -- HH:MM
  ends     TEXT NOT NULL,
  PRIMARY KEY (term_id, slot)
);

-- ชั้นเรียน ---------------------------------------------------------------
CREATE TABLE grade_levels (
  code       TEXT PRIMARY KEY,       -- เช่น P1, M4, K2
  label      TEXT NOT NULL,          -- เช่น ป.1, ม.4
  stage      TEXT NOT NULL CHECK (stage IN ('kindergarten','primary','lower_secondary','upper_secondary')),
  sort_order INTEGER NOT NULL
);

CREATE TABLE classrooms (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id     INTEGER NOT NULL REFERENCES academic_terms(id),
  grade_code  TEXT NOT NULL REFERENCES grade_levels(code),
  room_no     INTEGER NOT NULL,
  label       TEXT NOT NULL,         -- เช่น ม.4/2
  UNIQUE (term_id, grade_code, room_no)
);

CREATE TABLE classroom_teachers (
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  user_id      INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (classroom_id, user_id)
);

CREATE TABLE students (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  student_code TEXT NOT NULL UNIQUE, -- เลขประจำตัวนักเรียน
  prefix       TEXT,
  first_name   TEXT NOT NULL,
  last_name    TEXT NOT NULL,
  gender       TEXT CHECK (gender IN ('M','F') OR gender IS NULL),
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','moved','graduated','left')),
  user_id      INTEGER REFERENCES users(id)
);

CREATE TABLE enrollments (
  student_id   INTEGER NOT NULL REFERENCES students(id),
  term_id      INTEGER NOT NULL REFERENCES academic_terms(id),
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  number       INTEGER,              -- เลขที่
  PRIMARY KEY (student_id, term_id)
);
CREATE INDEX idx_enroll_class ON enrollments(classroom_id);

CREATE TABLE guardians (
  student_id INTEGER NOT NULL REFERENCES students(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  relation   TEXT,
  PRIMARY KEY (student_id, user_id)
);

-- เช็กชื่อ -----------------------------------------------------------------
CREATE TABLE attendance_codes (
  code       INTEGER PRIMARY KEY,
  label      TEXT NOT NULL,
  short      TEXT NOT NULL,
  counts_as  TEXT NOT NULL CHECK (counts_as IN ('present','absent','late','leave')),
  enabled    INTEGER NOT NULL DEFAULT 1
);
INSERT INTO attendance_codes (code, label, short, counts_as, enabled) VALUES
  (1, 'มา',        'ม', 'present', 1),
  (2, 'ขาด',       'ข', 'absent',  1),
  (3, 'สาย',       'ส', 'late',    1),
  (4, 'ลากิจ',     'ก', 'leave',   1),
  (5, 'ลาป่วย',    'ป', 'leave',   1),
  (6, 'ยอดเยี่ยม', 'ย', 'present', 0),
  (7, 'กักแถว',    'ก.', 'late',   0);

CREATE TABLE attendance_sessions (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  classroom_id INTEGER NOT NULL REFERENCES classrooms(id),
  on_date      TEXT NOT NULL,
  slot         INTEGER NOT NULL,     -- 0 = เข้าแถว, 1-12 = คาบ
  taken_by     INTEGER REFERENCES users(id),
  taken_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (classroom_id, on_date, slot)
);
CREATE INDEX idx_att_sess_date ON attendance_sessions(on_date);

CREATE TABLE attendance_marks (
  session_id   INTEGER NOT NULL REFERENCES attendance_sessions(id),
  student_id   INTEGER NOT NULL REFERENCES students(id),
  code         INTEGER NOT NULL REFERENCES attendance_codes(code),
  note         TEXT,
  marked_by    INTEGER REFERENCES users(id),
  marked_at    TEXT NOT NULL DEFAULT (datetime('now')),
  client_op_id TEXT,
  PRIMARY KEY (session_id, student_id)
);

-- กันส่งซ้ำตอนออฟไลน์: op ที่เคยรับแล้วจะถูกข้าม
CREATE TABLE applied_ops (
  op_id      TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- เกณฑ์ (ความดี/สาย/กักแถว) แยกต่อเทอม เริ่มนับใหม่ทุกเทอม -------------------
CREATE TABLE rule_sets (
  term_id  INTEGER NOT NULL REFERENCES academic_terms(id),
  kind     TEXT NOT NULL CHECK (kind IN ('goodness','late','detention')),
  rules    TEXT NOT NULL,            -- JSON
  PRIMARY KEY (term_id, kind)
);
