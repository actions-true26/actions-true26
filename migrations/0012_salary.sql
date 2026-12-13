-- ActionsTrue26 v0.4.7 : สลิปเงินเดือน (แทนระบบสลิปเงินเดือนเดิม)
--   งานการเงินนำเข้าไฟล์ Excel/CSV ต่อเดือน → ตรวจ → เผยแพร่ · ครูเห็นเฉพาะสลิปของตัวเอง
--   ไม่เก็บเลขบัญชีธนาคารและเลขประจำตัวประชาชน (คอลัมน์เหล่านี้ถูกตัดทิ้งตอนนำเข้า)
--   จำนวนเงินเก็บเป็น "สตางค์" (จำนวนเต็ม) กันปัดเศษผิด

INSERT OR IGNORE INTO roles (key, label) VALUES ('finance', 'งานการเงิน (สลิปเงินเดือน)');

-- ชุดสลิป 1 ชุด = 1 รอบจ่าย (เช่น เงินเดือน ธ.ค. 2569 · ตกเบิก ธ.ค. 2569)
CREATE TABLE salary_batches (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  period        TEXT NOT NULL,                 -- YYYY-MM (ค.ศ.)
  title         TEXT NOT NULL DEFAULT 'เงินเดือน',
  pay_date      TEXT,                          -- YYYY-MM-DD
  items         TEXT NOT NULL,                 -- JSON [{name, kind:'in'|'out'}] ลำดับคอลัมน์รายการ
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  created_by    INTEGER REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  published_by  INTEGER REFERENCES users(id),
  published_at  TEXT,
  UNIQUE (period, title)
);

CREATE TABLE salary_slips (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id   INTEGER NOT NULL REFERENCES salary_batches(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  amounts    TEXT NOT NULL,                    -- JSON [สตางค์,...] ตรงลำดับกับ items ของชุด
  gross      INTEGER NOT NULL,                 -- รวมรับ (สตางค์)
  deduct     INTEGER NOT NULL,                 -- รวมหัก (สตางค์)
  net        INTEGER NOT NULL,                 -- รับสุทธิ (สตางค์)
  viewed_at  TEXT,                             -- เจ้าของเปิดดูครั้งแรก
  UNIQUE (batch_id, user_id)
);
CREATE INDEX idx_salary_slips_user ON salary_slips(user_id);
