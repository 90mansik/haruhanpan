'use strict';
// 오프라인 안내 화면: 하루여행 저장본이 있으면 바로 갈 수 있게 (홈 화면 앱은 홈에서 시작해서, 끊기면 이 화면이 먼저 뜬다)
// 페이지 안 스크립트는 CSP(script-src 'self')에 막히므로 따로 파일로 둔다
if (window.caches) {
  caches.match('/trip-data/meta', { cacheName: 'haru-trip-data' }).then(r => {
    if (r) ['trip-offline', 'trip-offline-note'].forEach(id => document.getElementById(id).classList.remove('hidden'));
  }).catch(() => {});
}
document.getElementById('retry').addEventListener('click', () => location.reload());
