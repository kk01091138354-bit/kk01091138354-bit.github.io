/* ==========================================================================
   여행 토탈 플래너 — 서비스 워커 (오프라인 캐시)
   · 범위: /tools/ — 이 폴더의 페이지만 제어합니다.
   · 전략
     - 설치: 앱 껍데기(html·css·js·아이콘)를 미리 받아 둡니다.
     - 이동(navigate): 네트워크 먼저, 실패하면 캐시의 페이지.
     - 스타일·스크립트·매니페스트: 네트워크 먼저(작은 파일이라 체감 차이 없음),
       실패하면 캐시. → 새로 배포한 코드가 캐시에 갇히지 않습니다.
     - 그 밖(아이콘 등): 캐시 먼저, 뒤에서 조용히 갱신.
   · CACHE 이름은 build.py 가 빌드 시각으로 채웁니다(20261215105136).
     배포할 때마다 이름이 바뀌므로 새 캐시가 설치되고 예전 캐시는 지워집니다.
   ========================================================================== */
'use strict';

var CACHE = 'keulmae-trip-20261215105136';
var SHELL = [
  './trip-planner.html',
  './trip-planner.webmanifest',
  './trip-icon-192.png',
  './trip-icon-512.png',
  './trip-icon-180.png',
  './trip-icon-maskable-512.png',
  '../assets/site.css',
  '../assets/trip.css',
  '../assets/trip.js',
  '../assets/trip-ui.js',
  '../assets/site.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      // 한 파일이 없어도 설치는 계속합니다(부분 캐시라도 오프라인에 도움이 됩니다).
      return Promise.all(SHELL.map(function (url) {
        return cache.add(new Request(url, { cache: 'reload' })).catch(function () { return null; });
      }));
    }).then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (k) {
        return k === CACHE ? null : caches.delete(k);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

function putInCache(req, res) {
  if (!res || res.status !== 200) return;
  var copy = res.clone();
  caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
}

/** 네트워크 먼저(캐시 재검증), 실패하면 캐시. */
function networkFirst(req, fallbackUrl) {
  /* GitHub Pages 가 자산을 10분간 캐시하도록 알려 줍니다(max-age=600).
     그대로 쓰면 배포 직후에도 옛 파일이 최대 10분 남습니다.
     서비스 워커에서만 'no-cache'(=서버에 바뀌었는지 물어보기)로 요청합니다.
     바뀌지 않았으면 304라서 비용은 거의 없습니다. */
  var fresh;
  try { fresh = new Request(req, { cache: 'no-cache' }); } catch (e) { fresh = req; }
  return fetch(fresh).then(function (res) {
    putInCache(req, res);
    return res;
  }).catch(function () {
    return caches.match(req).then(function (hit) {
      if (hit) return hit;
      return fallbackUrl ? caches.match(fallbackUrl) : undefined;
    });
  });
}

/** 캐시 먼저, 뒤에서 갱신(다음 방문에 새 파일). */
function cacheFirst(req) {
  return caches.match(req).then(function (hit) {
    var network = fetch(req).then(function (res) {
      putInCache(req, res);
      return res;
    }).catch(function () { return hit; });
    return hit || network;
  });
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(networkFirst(req, './trip-planner.html'));
    return;
  }

  var dest = req.destination || '';
  if (dest === 'style' || dest === 'script' || dest === 'manifest' || /\.(css|js|webmanifest)(\?|$)/.test(url.pathname)) {
    event.respondWith(networkFirst(req));
    return;
  }

  event.respondWith(cacheFirst(req));
});
