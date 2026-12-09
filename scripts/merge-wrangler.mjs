// รวม wrangler.json: ใช้ของรุ่นใหม่เป็นหลัก แต่เก็บค่าที่เป็นของโรงเรียน (ชื่อ Worker, ID ฐานข้อมูล, โดเมน)
import { readFileSync, writeFileSync } from 'node:fs';

const [localPath, upstreamPath] = process.argv.slice(2);
const local = JSON.parse(readFileSync(localPath, 'utf8'));
const next = JSON.parse(readFileSync(upstreamPath, 'utf8'));

next.name = local.name;
if (local.routes) next.routes = local.routes;
if (local.workers_dev !== undefined) next.workers_dev = local.workers_dev;
for (const kind of ['d1_databases', 'kv_namespaces', 'r2_buckets']) {
  for (const item of next[kind] || []) {
    const mine = (local[kind] || []).find((x) => x.binding === item.binding);
    if (mine) for (const k of ['database_id', 'database_name', 'id', 'bucket_name']) if (mine[k] !== undefined) item[k] = mine[k];
  }
}
// ค่าใน vars ที่โรงเรียนแก้เอง (ยกเว้นเลขรุ่น) ให้คงไว้
next.vars = { ...(next.vars || {}), ...Object.fromEntries(Object.entries(local.vars || {}).filter(([k]) => k !== 'APP_VERSION' && k in (next.vars || {}) === false)) };
writeFileSync(upstreamPath, JSON.stringify(next, null, 2) + '\n');
console.log(`รวม wrangler.json แล้ว: ${next.name} รุ่น ${next.vars?.APP_VERSION}`);
