// อ่านไฟล์ตาราง: CSV หรือ Excel (.xlsx) → แถว [[...], ...] โดยไม่ต้องใช้ไลบรารีภายนอก
//   .xlsx คือไฟล์ zip ของ XML: อ่านสารบัญ zip เอง แตกไฟล์ด้วย DecompressionStream ของเบราว์เซอร์
//   อ่านเฉพาะชีตแรก · .xls (Excel รุ่นเก่า) อ่านไม่ได้ ให้บันทึกเป็น .xlsx หรือ CSV ก่อน

export function parseCSV(text) {
  text = String(text).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',' || ch === '\t') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((c) => c.trim())) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some((c) => c.trim())) rows.push(row);
  return rows;
}

async function unzip(buf, want) {
  const dv = new DataView(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('ไฟล์ Excel เสียหรือไม่ใช่ .xlsx');
  const n = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const out = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(buf, p + 46, nlen));
    p += 46 + nlen + xlen + clen;
    if (!want(name)) continue;
    const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
    const raw = new Uint8Array(buf, start, csize);
    if (method === 0) out[name] = dec.decode(raw);
    else if (method === 8) out[name] = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
  }
  return out;
}

const colIdx = (ref) => { let n = 0; for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export async function readXlsx(buf) {
  const f = await unzip(buf, (n) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n));
  const xml = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const shared = f['xl/sharedStrings.xml'] ? [...xml(f['xl/sharedStrings.xml']).getElementsByTagName('si')].map((si) => [...si.getElementsByTagName('t')].map((t) => t.textContent).join('')) : [];
  // ชีตแรกตามลำดับในสมุดงาน
  let sheet = 'xl/worksheets/sheet1.xml';
  if (f['xl/workbook.xml'] && f['xl/_rels/workbook.xml.rels']) {
    const first = xml(f['xl/workbook.xml']).getElementsByTagName('sheet')[0];
    const rid = first?.getAttribute('r:id') || first?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const rel = [...xml(f['xl/_rels/workbook.xml.rels']).getElementsByTagName('Relationship')].find((r) => r.getAttribute('Id') === rid);
    if (rel) { const t = rel.getAttribute('Target').replace(/^\//, ''); sheet = t.startsWith('xl/') ? t : 'xl/' + t; }
  }
  if (!f[sheet]) sheet = Object.keys(f).filter((k) => k.startsWith('xl/worksheets/')).sort()[0];
  if (!f[sheet]) throw new Error('ไม่พบชีตข้อมูลในไฟล์ Excel');
  const rows = [];
  for (const r of xml(f[sheet]).getElementsByTagName('row')) {
    const row = [];
    let auto = 0;
    for (const c of r.getElementsByTagName('c')) {
      const ref = c.getAttribute('r');
      const i = ref ? colIdx(ref) : auto;
      auto = i + 1;
      const t = c.getAttribute('t');
      const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
      let val;
      if (t === 's') val = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') val = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
      else if (t === 'b') val = v === '1' ? 'TRUE' : 'FALSE';
      else val = v;
      while (row.length < i) row.push('');
      row[i] = String(val);
    }
    if (row.some((x) => x.trim())) rows.push(row);
  }
  return rows;
}

// ใช้ได้ทุกหน้านำเข้า: เลือกไฟล์ .csv หรือ .xlsx ก็ได้
export async function readTable(file) {
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.xls')) throw new Error('ไฟล์ .xls (Excel รุ่นเก่า) อ่านไม่ได้ เปิดใน Excel แล้ว "บันทึกเป็น" .xlsx หรือ CSV UTF-8 ก่อน');
  const buf = await file.arrayBuffer();
  const head = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
  if (name.endsWith('.xlsx') || (head[0] === 0x50 && head[1] === 0x4b)) return readXlsx(buf);
  let text = new TextDecoder('utf-8').decode(buf);
  // ไฟล์ CSV ที่ Excel บันทึกแบบภาษาไทยเดิม (TIS-620/Windows-874)
  if (text.includes('\uFFFD')) { try { text = new TextDecoder('windows-874').decode(buf); } catch {} }
  return parseCSV(text);
}

export const TABLE_ACCEPT = '.csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
