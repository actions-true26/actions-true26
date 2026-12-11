-- ตัวย่อสถานะให้ตรงกับระบบเดิม (ม ข ส ล ป ย ก) และเปิด "ยอดเยี่ยม" แบบระบบเดิม
UPDATE attendance_codes SET short = 'ล' WHERE code = 4 AND short = 'ก';
UPDATE attendance_codes SET short = 'ก' WHERE code = 7 AND short = 'ก.';
UPDATE attendance_codes SET enabled = 1 WHERE code = 6;
