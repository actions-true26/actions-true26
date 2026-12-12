// เก็บหน้าเว็บไว้ใช้ตอนออฟไลน์ (ไม่เก็บ /api)
const CACHE = 'at26-shell-v0.4.3';
const SHELL = ['/', '/index.html', '/app.js?v=0.4.3', '/school.js?v=0.4.3', '/check.js?v=0.4.3', '/export.js?v=0.4.3', '/good.js?v=0.4.3', '/gate.js?v=0.4.3', '/stats.js?v=0.4.3', '/myclass.js?v=0.4.3', '/student.js?v=0.4.3', '/staff.js?v=0.4.3', '/score.js?v=0.4.3', '/req.js?v=0.4.3', '/club.js?v=0.4.3', '/reg.js?v=0.4.3', '/xlsx.js?v=0.4.3', '/style.css?v=0.4.3', '/manifest.webmanifest', '/icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  // ลองเน็ตก่อน ถ้าไม่มีเน็ตใช้ของในเครื่อง
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) caches.open(CACHE).then((c) => c.put(e.request, res.clone()));
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))),
  );
});
