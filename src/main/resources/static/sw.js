'use strict';
/* 서비스 워커 (홈 화면에 설치한 앱용). 오프라인 안내 + 하루여행 오프라인 보기.
 * - 요청은 서버로 그대로 보낸다 (네트워크 우선). 하루한판·하루가계부 화면과 데이터는 저장해 두지 않는다
 *   (저장본 화면은 데이터를 못 불러와 빈 화면처럼 보이고, 가계부 숫자가 옛 값으로 보이면 안 되므로).
 * - 하루여행만 예외: /trip 화면과 그 화면 파일은 서버에서 받을 때마다 저장해 두고, 서버에 닿지 않을 때만 저장본을 쓴다.
 *   여행 데이터(JSON)와 티켓 파일은 trip.js 가 'haru-trip-data' · 'haru-trip-files' 에 저장한다. 여기서는 /files/ 를 받지 못하면 그 저장본을 준다.
 *   (예전에 화면 파일을 캐시 우선으로 저장했다가 옛 화면이 남은 적이 있다 → 항상 네트워크 우선)
 * - 그 밖의 화면 이동이 실패하면(인터넷 끊김·서버 중단) offline.html 을 보여 준다.
 * - 신호만 잡히고 안 되는 인터넷에서 멈추지 않게, 하루여행 화면 파일은 4초 안에 안 오면 저장본을 먼저 보여 준다 (받으면 저장은 계속).
 * 저장 목록이 바뀌면 VERSION 을 올린다 (예전 저장본은 activate 때 지운다. 여행 저장본은 남긴다).
 */
const VERSION = 'haru-v5';
const KEEP = [VERSION, 'haru-trip-data', 'haru-trip-files'];
const OFFLINE = ['/offline.html', '/offline.js', '/style.css', '/theme.js', '/favicon.svg'];
const TRIP_FILES = ['/trip.js', '/menu.js', '/style.css', '/theme.js', '/favicon.svg', '/manifest.json'];

// 하루여행 화면 (오프라인 보기에 필요한 화면 파일)
const TRIP_SHELL = ['/trip', ...TRIP_FILES];
// 저장된 응답으로 쓸 수 있는지 (로그인 화면으로 넘어간 응답은 안 됨)
const usable = res => res && res.ok && !res.redirected && res.type === 'basic';

// 설치할 때 하루여행 화면도 미리 받아 둔다 (로그인돼 있을 때만 받아지고, 실패해도 설치는 계속).
// 예전엔 버전을 올리면 화면 파일이 다음에 하루여행을 열 때까지 비어서, 그사이 오프라인이면 저장본을 못 열었다
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(async c => {
    await c.addAll(OFFLINE);
    await Promise.all(TRIP_SHELL.map(async url => {
      try {
        const res = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
        if (usable(res)) await c.put(url, res);
      } catch (err) { /* 인터넷 없음: 예전 저장본을 activate 에서 옮긴다 */ }
    }));
  }).then(() => self.skipWaiting()));
});

// 예전 저장본을 지우기 전에, 새 저장소에 없는 하루여행 화면 파일은 옮겨 둔다
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const cur = await caches.open(VERSION);
    for (const key of (await caches.keys()).filter(k => !KEEP.includes(k))) {
      const old = await caches.open(key);
      for (const url of TRIP_SHELL) {
        if (await cur.match(url)) continue;
        const res = await old.match(url);
        if (res) await cur.put(url, res);
      }
      await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const SLOW_MS = 4000;

/**
 * 네트워크 우선. 받으면 key 로 저장(로그인 화면으로 넘어간 응답은 저장하지 않음).
 * 못 받으면 바로, 4초 넘게 걸리면 그때 저장본 (저장본이 없으면 네트워크를 끝까지 기다린다)
 */
function networkFirst(req, key) {
  const saved = () => caches.match(key, { cacheName: VERSION });
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = res => { if (!done) { done = true; resolve(res); } };
    fetch(req).then(res => {
      if (usable(res)) {
        const copy = res.clone();
        caches.open(VERSION).then(c => c.put(key, copy));
      }
      finish(res);
    }, async err => {
      const s = await saved();
      if (s) finish(s);
      else if (!done) { done = true; reject(err); }
    });
    setTimeout(async () => { const s = await saved(); if (s) finish(s); }, SLOW_MS);
  });
}

self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return;
  if (req.mode === 'navigate') {
    if (url.pathname === '/trip') {
      e.respondWith(networkFirst(req, '/trip').catch(() => caches.match('/offline.html')));
    } else {
      e.respondWith(fetch(req).catch(() => caches.match('/offline.html')));
    }
  } else if (TRIP_FILES.includes(url.pathname)) {
    e.respondWith(networkFirst(req, url.pathname));
  } else if (OFFLINE.includes(url.pathname)) {
    // 오프라인 안내 화면이 쓰는 파일: 서버가 안 되면 저장본
    e.respondWith(fetch(req).catch(() => caches.match(req, { ignoreSearch: true })));
  } else if (url.pathname.startsWith('/files/')) {
    // 티켓 파일: 서버가 안 되면 하루여행이 저장해 둔 것
    e.respondWith(fetch(req).catch(async err => (await caches.match(url.pathname, { cacheName: 'haru-trip-files' })) || Promise.reject(err)));
  }
});
