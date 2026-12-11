-- บันทึกการติดตาม / ดูแลช่วยเหลือนักเรียน (ครูที่ปรึกษา / ผู้บริหาร)
CREATE TABLE IF NOT EXISTS student_notes (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  on_date TEXT NOT NULL,
  method TEXT NOT NULL,
  detail TEXT NOT NULL,
  result TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_student_notes_student ON student_notes(student_id, on_date);
