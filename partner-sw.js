/* 메뉴잇 파트너 앱 서비스워커 — 홈 화면 설치용. 항상 최신 화면을 먼저 받고, 인터넷이 끊기면 마지막 화면을 보여줌.
   DB(Supabase) 요청은 건드리지 않음. */
const CACHE = 'menueat-partner-app-v3';
const SHELL = ['./partner.html', './partner-guide.html', './partner-manifest.json', './icon-192.png', './icon-512.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('menueat-partner-app-') && k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(fetch(r).then((res) => { if (res && res.ok && res.type === 'basic') { const c = res.clone(); caches.open(CACHE).then((x) => x.put(r, c)); } return res; })
    .catch(() => caches.match(r).then((hit) => hit || caches.match('./partner.html'))));
});
