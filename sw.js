/* Service Worker — يخزّن لعبة اختباء وبحث لتعمل بدون إنترنت بعد أول تحميل */
const CACHE = 'hide-seek-3d-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './three.min.js',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png'
];

// التثبيت: خزّن كل الأصول مسبقاً
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(ASSETS)).then(() => self.skipWaiting())
  );
});

// التفعيل: احذف النسخ القديمة من الكاش
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== CACHE).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});

// الجلب: الكاش أولاً، ثم الشبكة (ويُخزَّن الجديد)، والعودة لـ index عند الفشل
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then(cached => {
      if (cached) return cached;
      return fetch(e.request).then(resp => {
        // خزّن الردود الصالحة من نفس المصدر فقط
        if (resp && resp.status === 200 && resp.type === 'basic') {
          const copy = resp.clone();
          caches.open(CACHE).then(c => c.put(e.request, copy));
        }
        return resp;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
