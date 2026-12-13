// ส่งออกหน้าจอเป็น รูปภาพ / PDF / พิมพ์ (แบบระบบเดิม: html2canvas + jsPDF โหลดเมื่อกดใช้ครั้งแรก)
// และไฟล์ตัวอย่างสำหรับนำเข้าข้อมูล (CSV UTF-8 เปิดด้วย Excel / Google Sheets ได้)

const LIBS = {
  h2c: 'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js',
  pdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
};
const loaded = {};
const load = (src) => (loaded[src] ||= new Promise((res, rej) => {
  const s = document.createElement('script');
  s.src = src;
  s.onload = res;
  s.onerror = () => { delete loaded[src]; rej(new Error('โหลดตัวช่วยส่งออกไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่')); };
  document.head.appendChild(s);
}));

const stamp = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace(/[-:T]/g, '');
const safeName = (n) => String(n || 'actions').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, ' ').trim() || 'actions';

function saveBlob(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

async function capture(el) {
  await load(LIBS.h2c);
  document.body.classList.add('exporting');
  try {
    return await window.html2canvas(el, {
      scale: Math.min(2, window.devicePixelRatio || 2),
      backgroundColor: '#ffffff',
      useCORS: true,
      logging: false,
      windowWidth: Math.max(el.scrollWidth, 360),
      ignoreElements: (n) => n.classList && (n.classList.contains('noexport') || n.classList.contains('xbar')),
    });
  } finally {
    document.body.classList.remove('exporting');
  }
}

export async function exportImage(el, name) {
  const canvas = await capture(el);
  const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
  saveBlob(blob, `${safeName(name)} ${stamp()}.png`);
}

export async function exportPdf(el, name) {
  const canvas = await capture(el);
  await load(LIBS.pdf);
  const { jsPDF } = window.jspdf;
  const landscape = canvas.width > canvas.height * 1.15;
  const doc = new jsPDF({ orientation: landscape ? 'l' : 'p', unit: 'mm', format: 'a4', compress: true });
  const pw = doc.internal.pageSize.getWidth();
  const ph = doc.internal.pageSize.getHeight();
  const m = 8;
  const w = pw - m * 2;
  const pxPerMm = canvas.width / w;
  const pageH = Math.floor((ph - m * 2) * pxPerMm);
  // ยาวเกิน 1 หน้า: ตัดเป็นหลายหน้า
  for (let y = 0, p = 0; y < canvas.height; y += pageH, p++) {
    const h = Math.min(pageH, canvas.height - y);
    const part = document.createElement('canvas');
    part.width = canvas.width;
    part.height = h;
    part.getContext('2d').drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
    if (p) doc.addPage();
    doc.addImage(part.toDataURL('image/jpeg', 0.92), 'JPEG', m, m, w, h / pxPerMm);
  }
  doc.save(`${safeName(name)} ${stamp()}.pdf`);
}

// ปุ่มชุดเดียวใช้ทุกหน้า: <div class="xbar" data-xt="#id" data-xname="ชื่อไฟล์">
export const xbar = (target, name, { print = true } = {}) => `
  <div class="xbar noprint" data-xt="${target}" data-xname="${String(name).replace(/"/g, '')}">
    <button type="button" class="ghost" data-x="png">🖼️ รูปภาพ</button>
    <button type="button" class="ghost" data-x="pdf">📄 PDF</button>
    ${print ? '<button type="button" class="ghost" data-x="print">🖨️ พิมพ์</button>' : ''}
  </div>`;

export function installExport(toast) {
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('.xbar [data-x]');
    if (!b) return;
    const bar = b.closest('.xbar');
    const el = document.querySelector(bar.dataset.xt) || document.querySelector('#app');
    const name = bar.dataset.xname || document.title;
    if (b.dataset.x === 'print') return print();
    const label = b.textContent;
    b.disabled = true;
    b.textContent = 'กำลังสร้าง…';
    try {
      if (b.dataset.x === 'png') await exportImage(el, name);
      else await exportPdf(el, name);
    } catch (err) {
      toast(err.message || 'ส่งออกไม่สำเร็จ');
    } finally {
      b.disabled = false;
      b.textContent = label;
    }
  });
}

// ---------- ไฟล์ตัวอย่างสำหรับนำเข้า ----------
export const TEMPLATES = {
  students: {
    file: 'ไฟล์ตัวอย่าง นักเรียน',
    head: ['เลขประจำตัว', 'คำนำหน้า', 'ชื่อ', 'นามสกุล', 'เพศ', 'ชั้น', 'ห้อง', 'เลขที่'],
    rows: [
      ['10001', 'เด็กชาย', 'ตัวอย่าง', 'ใจดี', 'ชาย', 'ม.1', '1', '1'],
      ['10002', 'เด็กหญิง', 'ตัวอย่าง', 'รักเรียน', 'หญิง', 'ม.1', '1', '2'],
      ['10003', 'นาย', 'ตัวอย่าง', 'มีสุข', 'ชาย', 'ม.4', '2', '1'],
      ['10004', 'นางสาว', 'ตัวอย่าง', 'สดใส', 'หญิง', 'ม.4', '2', '2'],
    ],
    help: 'เลขประจำตัว ชื่อ นามสกุล ชั้น ห้อง ต้องมี · ชั้นเขียนได้ทั้ง ม.1 / มัธยมศึกษาปีที่ 1 / ป.3 / อ.2 · ไฟล์จาก DMC ใช้ได้ถ้ามีหัวตารางเหล่านี้',
  },
  staff: {
    file: 'ไฟล์ตัวอย่าง ครูและบุคลากร',
    head: ['ชื่อ-สกุล', 'อีเมล', 'รหัสครู', 'ครูประจำชั้น', 'ตำแหน่ง', 'กลุ่มสาระ', 'โทร', 'บทบาท'],
    rows: [
      ['นายตัวอย่าง ผู้บริหาร', 'director@example.com', 'T900', '', 'ผู้อำนวยการ', '', '', 'ผู้บริหาร'],
      ['นางตัวอย่าง ใจดี', 'teacher1@example.com', 'T001', 'ม.1/1', 'ครู', 'คณิตศาสตร์', '', ''],
      ['นายตัวอย่าง รักสอน', 'teacher2@example.com', 'T002', 'ม.4/2', 'ครูชำนาญการ', 'ภาษาไทย', '', 'ตารางสอน'],
      ['นางสาวตัวอย่าง มีวินัย', 'teacher3@example.com', 'T003', '', 'ครู', 'กิจการนักเรียน', '', 'กิจการนักเรียน, เช็คสาย'],
    ],
    help: 'ชื่อ-สกุล และอีเมล ต้องมี · รหัสครูใช้เข้าระบบและใช้ในตารางสอน · บทบาท: ผู้บริหาร, ตารางสอน, ทะเบียน, กิจการนักเรียน, เช็คสาย, อนุมัติความดี, วัดผล, กิจกรรม, เวร, ธนาคารขยะ, เว็บไซต์, การเงิน (ใส่ได้หลายอย่าง คั่นด้วยจุลภาค)',
  },
  timetable: {
    file: 'ไฟล์ตัวอย่าง ตารางสอน',
    head: ['ครู', 'วัน', 'คาบ', 'ห้อง', 'รหัสวิชา', 'ชื่อวิชา', 'สถานที่'],
    rows: [
      ['T001', 'จันทร์', '1', 'ม.1/1', 'ค21101', 'คณิตศาสตร์', ''],
      ['T001', 'จันทร์', '2', 'ม.1/1', 'ค21101', 'คณิตศาสตร์', ''],
      ['T002', 'อังคาร', '3', 'ม.4/2', 'ท31101', 'ภาษาไทย', 'ห้อง 421'],
      ['T003', 'พุธ', '5', 'ม.4/2', 'พ31101', 'สุขศึกษา', 'โรงยิม'],
    ],
    help: 'ครู = รหัสครู หรืออีเมล หรือชื่อ-สกุล (ตรงกับที่นำเข้าไว้) · วัน = จันทร์–ศุกร์ หรือ 1–5 · คาบติดกันวิชาเดียวกันให้ใส่แยกแถวละคาบ · สถานที่เว้นว่างได้',
  },
  duty: {
    file: 'ไฟล์ตัวอย่าง ตารางเวรครู',
    head: ['ครู', 'เวร', 'วัน'],
    rows: [
      ['T001', 'เวรประตูเช้า', 'จันทร์'],
      ['T002', 'เวรประตูเช้า', 'จันทร์'],
      ['T003', 'เวรประจำวัน', 'อังคาร'],
      ['T001', 'เวรประตูเย็น', 'พฤหัสบดี'],
    ],
    help: 'แถวละ ครู 1 คน 1 เวร 1 วัน · ครู = รหัสครู อีเมล หรือชื่อ-สกุล · วัน = จันทร์–ศุกร์ หรือ 1–5 · ชื่อเวรที่ยังไม่มีจะถูกสร้างให้อัตโนมัติ',
  },
  waste: {
    file: 'ไฟล์ตัวอย่าง ฝากธนาคารขยะ',
    head: ['เลขประจำตัว', 'ประเภทขยะ', 'ปริมาณ', 'วันที่'],
    rows: [
      ['10001', 'ขวดพลาสติกใส (PET)', '1.5', ''],
      ['10001', 'กระป๋องอะลูมิเนียม', '0.4', ''],
      ['10002', 'กระดาษ / ลังกระดาษ', '3', '2026-12-10'],
    ],
    help: 'ประเภทขยะต้องตรงกับชื่อในแท็บ "ประเภทขยะ" · ปริมาณตามหน่วยของประเภทนั้น (เช่น กก.) · วันที่เว้นว่าง = วันนี้ หรือใส่แบบ 2026-12-31 · ระบบคิดคะแนนความดีให้อัตโนมัติ',
  },
  salary: {
    file: 'ไฟล์ตัวอย่าง สลิปเงินเดือน',
    head: ['รหัสครู', 'ชื่อ-สกุล', 'เงินเดือน', 'เงินวิทยฐานะ', 'เงินช่วยค่าครองชีพ', 'ภาษี', 'กบข.', 'สหกรณ์ออมทรัพย์', 'ฌกส.', 'รับสุทธิ'],
    rows: [
      ['T001', 'นางตัวอย่าง ใจดี', '25,000.00', '3,500.00', '', '850.00', '750.00', '5,000.00', '120.00', '21,780.00'],
      ['T002', 'นายตัวอย่าง รักสอน', '18,500.00', '', '1,000.00', '', '555.00', '2,000.00', '120.00', '16,825.00'],
      ['T003', 'นางสาวตัวอย่าง มีวินัย', '15,800.00', '', '1,500.00', '', '474.00', '', '120.00', '16,706.00'],
    ],
    help: 'แถวละ 1 คน · ระบุตัวด้วยรหัสครู (หรือชื่อ-สกุล/อีเมลที่ตรงกับในระบบ) · คอลัมน์เงินตั้งชื่อได้เองตามที่โรงเรียนใช้ เพิ่ม/ลดได้ · ระบบเดาว่าเป็นรายรับหรือรายการหักจากชื่อ (เช่น ภาษี กบข. สหกรณ์ ฌกส. หัก...) และแก้ได้ก่อนนำเข้า · คอลัมน์ "รับสุทธิ" ใส่หรือไม่ก็ได้ ถ้าใส่ระบบจะตรวจยอดให้ · ไม่ต้องใส่เลขบัญชีหรือเลขบัตรประชาชน (ระบบไม่เก็บ)',
  },
  clubs: {
    file: 'ไฟล์ตัวอย่าง ชุมนุม',
    head: ['ชื่อชุมนุม', 'ครูที่ปรึกษา', 'จำนวนรับ', 'ระดับชั้น', 'สถานที่', 'รายละเอียด'],
    rows: [
      ['ชุมนุมดนตรีสากล', 'T001', '30', '', 'ห้องดนตรี', 'ฝึกกีตาร์ เบส กลอง'],
      ['ชุมนุมหุ่นยนต์', 'T002, T003', '25', 'ม.4 ม.5 ม.6', 'ห้องคอม 2', ''],
      ['ชุมนุมนิทานภาษาไทย', 'T003', '40', 'ม.1 ม.2 ม.3', 'ห้องสมุด', ''],
    ],
    help: 'ชื่อชุมนุม และครูที่ปรึกษา (รหัสครู หลายคนคั่นด้วยจุลภาค) ต้องมี · จำนวนรับเว้นว่าง = 30 · ระดับชั้นเว้นว่าง = รับทุกชั้น · ชื่อซ้ำกับที่มีอยู่จะอัปเดตข้อมูลเดิม',
  },
};

const csvCell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
export function downloadTemplate(key) {
  const t = TEMPLATES[key];
  const text = [t.head, ...t.rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
  // BOM ให้ Excel อ่านภาษาไทยถูก
  saveBlob(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }), `${t.file}.csv`);
}

export const templateBox = (key) => {
  const t = TEMPLATES[key];
  return `<div class="tpl">
    <div class="tpl-hd"><b>📥 ไฟล์ตัวอย่าง</b><button type="button" class="soft" data-tpl="${key}">ดาวน์โหลด ${t.file.replace('ไฟล์ตัวอย่าง ', '')} (.csv)</button></div>
    <div class="scroll"><table class="tpl-t"><thead><tr>${t.head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
      <tbody>${t.rows.slice(0, 2).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>
    <p class="tiny muted">${t.help}<br>กรอกต่อจากแถวตัวอย่าง (ลบแถวตัวอย่างออก) แล้ว <b>บันทึกเป็น CSV UTF-8</b> · Google Sheets: ไฟล์ → ดาวน์โหลด → CSV</p>
  </div>`;
};

export function installTemplates() {
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tpl]');
    if (b) downloadTemplate(b.dataset.tpl);
  });
}
