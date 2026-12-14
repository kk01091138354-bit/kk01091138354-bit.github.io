/* ==========================================================================
   클매 스튜디오 — 공용 스크립트 (의존성 없음)
   · 푸터의 기준 연도
   · data-copy 버튼(값 복사)
   ========================================================================== */
(function () {
  'use strict';

  function ready(fn) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', fn, { once: true });
    } else {
      fn();
    }
  }

  ready(function () {
    var y = String(new Date().getFullYear());
    Array.prototype.forEach.call(document.querySelectorAll('[data-year]'), function (el) {
      el.textContent = y;
    });

    document.addEventListener('click', function (ev) {
      var btn = ev.target.closest ? ev.target.closest('[data-copy]') : null;
      if (!btn) return;
      ev.preventDefault();
      var value = btn.getAttribute('data-copy');
      var ok = btn.parentNode.querySelector('.copy-ok');
      function done(okFlag) {
        if (!ok) return;
        ok.textContent = okFlag ? '복사했습니다' : '복사할 수 없습니다 — 직접 선택해 주세요';
        ok.classList.add('on');
        setTimeout(function () { ok.classList.remove('on'); }, 2200);
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(value).then(function () { done(true); }, function () { done(false); });
      } else {
        done(false);
      }
    });
  });
})();
