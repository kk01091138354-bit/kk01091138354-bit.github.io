/* ==========================================================================
   여행 토탈 플래너 — 서비스 워커 (오프라인 캐시)
   · 범위: /tools/ — 이 폴더의 페이지만 제어합니다.
   · 전략
     - 설치: 앱 껍데기(html·css·js·아이콘)를 미리 받아 둡니다.
     - 이동(navigate): 네트워크 먼저, 실패하면 캐시의 페이지.
     - 그 외 같은 출처 GET: 캐시 먼저, 뒤에서 조용히 갱신.
   · 버전을 올리면(CACHE 를 바꾸면) 예전 캐시는 활성화 때 지워집니다.
   ========================================================================== */
'use strict';

var CACHE = 'keulmae-trip-v1';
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

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  var url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return res;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('./trip-planner.html');
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function (hit) {
      var network = fetch(req).then(function (res) {
        if (res && res.status === 200 && res.type === 'basic') {
          var copy = res.clone();
          caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        }
        return res;
      }).catch(function () { return hit; });
      return hit || network;
    })
  );
});
