-- ActionsTrue26 v0.4.4 : หัวใจครู (เวรครู + คะแนนการปฏิบัติหน้าที่) และธนาคารขยะ

INSERT OR IGNORE INTO roles (key, label) VALUES
  ('duty',  'งานเวรครู (หัวใจครู)'),
  ('waste', 'ธนาคารขยะ');

-- ---------- เวรครู ----------
-- ประเภทเวร เช่น เวรประตูเช้า เวรอาคาร เวรประจำวัน
CREATE TABLE duty_types (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  place       TEXT,
  starts      TEXT,                 -- HH:MM
  ends        TEXT,
  enabled     INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- ตารางเวรประจำสัปดาห์ของภาคเรียน (วันจันทร์=1 … ศุกร์=5)
CREATE TABLE duty_roster (
  term_id   INTEGER NOT NULL REFERENCES academic_terms(id),
  duty_id   INTEGER NOT NULL REFERENCES duty_types(id),
  weekday   INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  user_id   INTEGER NOT NULL REFERENCES users(id),
  PRIMARY KEY (term_id, duty_id, weekday, user_id)
);
CREATE INDEX idx_roster_user ON duty_roster(term_id, user_id);

-- การลงเวร 1 แถว = ครู 1 คน 1 เวร 1 วัน
--   done = มาปฏิบัติ · absent = ไม่มา · leave = ลา/ราชการ (ไม่นับเสีย) · swap = แลกเวร/มีผู้แทน
CREATE TABLE duty_checks (
  on_date     TEXT NOT NULL,
  duty_id     INTEGER NOT NULL REFERENCES duty_types(id),
  user_id     INTEGER NOT NULL REFERENCES users(id),
  status      TEXT NOT NULL CHECK (status IN ('done','absent','leave','swap')),
  at_time     TEXT,                 -- HH:MM ที่ลงชื่อ
  note        TEXT,
  checked_by  INTEGER REFERENCES users(id),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (on_date, duty_id, user_id)
);
CREATE INDEX idx_dcheck_user ON duty_checks(user_id, on_date);

INSERT INTO duty_types (name, place, starts, ends, sort_order) VALUES
  ('เวรประตูเช้า', 'ประตูหน้าโรงเรียน', '07:00', '08:00', 1),
  ('เวรประจำวัน', 'อาคารเรียน', '07:30', '16:30', 2),
  ('เวรประตูเย็น', 'ประตูหน้าโรงเรียน', '15:30', '16:30', 3);

-- ---------- ธนาคารขยะ (ไม่มีเงิน: ฝากขยะแลกคะแนนความดี · ขยะที่รวบรวมได้บริจาคให้ผู้เก็บขยะ) ----------
CREATE TABLE waste_types (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  unit        TEXT NOT NULL DEFAULT 'กก.',
  points      REAL NOT NULL DEFAULT 0 CHECK (points >= 0),    -- คะแนนความดี ต่อหน่วย
  icon        TEXT NOT NULL DEFAULT '♻️',
  enabled     INTEGER NOT NULL DEFAULT 1,
  sort_order  INTEGER NOT NULL DEFAULT 0
);

-- การฝาก 1 แถว = นักเรียน 1 คน 1 ประเภท ในการฝาก 1 ครั้ง (ครั้งเดียวกันใช้ good_log_id เดียวกัน)
CREATE TABLE waste_deposits (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  term_id     INTEGER NOT NULL REFERENCES academic_terms(id),
  student_id  INTEGER NOT NULL REFERENCES students(id),
  type_id     INTEGER REFERENCES waste_types(id),
  type_name   TEXT NOT NULL,        -- ชื่อประเภท ณ วันที่ฝาก
  unit        TEXT NOT NULL,
  qty         REAL NOT NULL CHECK (qty > 0),
  points      INTEGER NOT NULL DEFAULT 0,   -- คะแนนของการฝากครั้งนั้น เก็บไว้ที่แถวแรกของครั้ง
  good_log_id INTEGER REFERENCES good_logs(id),
  batch       TEXT NOT NULL,        -- รหัสการฝากครั้งนั้น
  on_date     TEXT NOT NULL,
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','void')),
  by_user     INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wdep_student ON waste_deposits(student_id, status);
CREATE INDEX idx_wdep_date ON waste_deposits(on_date);
CREATE INDEX idx_wdep_batch ON waste_deposits(batch);

-- ส่งมอบ/บริจาคขยะให้ผู้เก็บขยะ
CREATE TABLE waste_donations (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  on_date     TEXT NOT NULL,
  recipient   TEXT NOT NULL,        -- ผู้รับ เช่น ชื่อคนเก็บขยะ / ซาเล้ง
  type_id     INTEGER REFERENCES waste_types(id),
  type_name   TEXT NOT NULL,
  unit        TEXT NOT NULL,
  qty         REAL NOT NULL CHECK (qty > 0),
  batch       TEXT NOT NULL,
  note        TEXT,
  status      TEXT NOT NULL DEFAULT 'ok' CHECK (status IN ('ok','void')),
  by_user     INTEGER REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_wdon_date ON waste_donations(on_date);

INSERT INTO waste_types (name, unit, points, icon, sort_order) VALUES
  ('ขวดพลาสติกใส (PET)', 'กก.', 2, '🧴', 1),
  ('กระป๋องอะลูมิเนียม', 'กก.', 3, '🥫', 2),
  ('กระดาษ / ลังกระดาษ', 'กก.', 1, '📦', 3),
  ('ขวดแก้ว', 'กก.', 1, '🍾', 4),
  ('เหล็ก / โลหะอื่น', 'กก.', 1, '🔩', 5);
