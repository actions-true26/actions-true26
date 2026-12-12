-- ActionsTrue26 v0.4.1 : คำร้องลา / ขอออกนอกโรงเรียนของนักเรียน + การแจ้งเตือน (กระดิ่ง)

-- คำร้องของนักเรียน (ยื่นโดยผู้ปกครอง นักเรียน หรือครูประจำชั้นยื่นแทน)
--   ลาป่วย / ลากิจ : pending → approved (ครูประจำชั้น) → หน้าเช็คชื่อเติม "ลา" ให้อัตโนมัติ
--   ขอออกนอกโรงเรียน : pending → approved (ครูประจำชั้น) → out (ประตู/ฝ่ายปกครองบันทึกออก) → back (กลับเข้า)
CREATE TABLE student_requests (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id   INTEGER NOT NULL REFERENCES students(id),
  kind         TEXT NOT NULL CHECK (kind IN ('sick','personal','exit')),
  reason       TEXT NOT NULL,
  from_date    TEXT NOT NULL,
  to_date      TEXT NOT NULL,
  slots        TEXT,                 -- "3,4" = เฉพาะบางคาบ, NULL = ทั้งวัน
  exit_time    TEXT,                 -- ขอออก: เวลาออก HH:MM
  return_time  TEXT,                 -- ขอออก: เวลากลับโดยประมาณ (ว่าง = ไม่กลับ)
  pickup       TEXT,                 -- ผู้มารับ
  status       TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled','out','back')),
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  reviewed_by  INTEGER REFERENCES users(id), reviewed_at TEXT, review_note TEXT,
  out_by       INTEGER REFERENCES users(id), out_at TEXT,
  back_by      INTEGER REFERENCES users(id), back_at TEXT
);
CREATE INDEX idx_sreq_student ON student_requests(student_id, from_date);
CREATE INDEX idx_sreq_dates ON student_requests(from_date, to_date, status);

-- การแจ้งเตือนรายผู้ใช้ (กระดิ่งมุมขวาบน) เก็บ 90 วัน
CREATE TABLE notifications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  kind        TEXT NOT NULL,         -- req | leave | sub | score | sys
  title       TEXT NOT NULL,
  body        TEXT,
  link        TEXT,                  -- #/... ภายในแอป
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  read_at     TEXT
);
CREATE INDEX idx_noti_user ON notifications(user_id, read_at, id);
