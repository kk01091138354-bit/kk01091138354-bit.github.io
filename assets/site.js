/* ==========================================================================
   클매 스튜디오 — 공용 스크립트 (의존성 없음)
   · 푸터의 기준 연도
   · data-copy 버튼(값 복사)
   · 자료실: 분류 탭 + 검색 + 번호 앵커 (메인 페이지에만 있는 요소는 있으면 동작)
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

  /* ── 자료실 ───────────────────────────────────────────────
     카드에 붙은 class="lib-card" id="3" 을 그대로 번호로 씁니다.
     검색은 카드 안의 글자(제목·요약·판매처·가격)를 공백·기호를 지운 뒤 비교합니다. */
  function initLibrary() {
    var list = document.getElementById('lib-list');
    if (!list) return;

    var cards = Array.prototype.slice.call(list.querySelectorAll('.lib-card'));
    if (!cards.length) return;

    var groups = Array.prototype.slice.call(list.querySelectorAll('.lib-group'));
    var tabs = Array.prototype.slice.call(document.querySelectorAll('.lib-tab'));
    var input = document.getElementById('lib-q');
    var clearBtn = document.getElementById('lib-q-clear');
    var result = document.getElementById('lib-result');
    var empty = document.getElementById('lib-empty');
    var resetBtn = document.getElementById('lib-reset');
    var totalEl = document.getElementById('lib-total');

    var state = { cat: 'all', q: '' };
    var haystack = {};

    function norm(value) {
      return String(value == null ? '' : value)
        .toLowerCase()
        .replace(/[\s\u00a0]+/g, '')
        .replace(/[·•,.\-–—()\[\]{}'"“”‘’/\\:;!?~`^*+=<>|#]/g, '');
    }

    cards.forEach(function (card) {
      haystack[card.id] = norm(card.textContent);
    });

    function countFor(cat) {
      if (cat === 'all') return cards.length;
      return cards.filter(function (card) {
        return card.getAttribute('data-cat') === cat;
      }).length;
    }

    tabs.forEach(function (tab) {
      var ct = tab.querySelector('.ct');
      if (ct) ct.textContent = String(countFor(tab.getAttribute('data-filter')));
    });
    if (totalEl) totalEl.textContent = String(cards.length);

    function labelOf(cat) {
      var found = tabs.filter(function (tab) {
        return tab.getAttribute('data-filter') === cat;
      })[0];
      return found ? (found.getAttribute('data-label') || found.textContent.trim()) : '';
    }

    function apply() {
      var shown = 0;

      cards.forEach(function (card) {
        var catOk = state.cat === 'all' || card.getAttribute('data-cat') === state.cat;
        var qOk = !state.q || haystack[card.id].indexOf(state.q) !== -1;
        if (catOk && qOk) {
          card.removeAttribute('hidden');
          shown += 1;
        } else {
          card.setAttribute('hidden', '');
        }
      });

      // 카드가 하나도 안 남은 묶음은 제목까지 내리고, 남은 수만큼 숫자를 고칩니다.
      groups.forEach(function (group) {
        var left = Array.prototype.filter.call(group.querySelectorAll('.lib-card'), function (card) {
          return !card.hasAttribute('hidden');
        });
        var countEl = group.querySelector('.g-count');
        if (countEl) countEl.textContent = left.length + '개';
        if (left.length) group.removeAttribute('hidden');
        else group.setAttribute('hidden', '');
      });

      tabs.forEach(function (tab) {
        tab.setAttribute('aria-pressed', tab.getAttribute('data-filter') === state.cat ? 'true' : 'false');
      });

      if (empty) empty.hidden = shown !== 0;
      if (result) {
        if (state.q) {
          result.textContent = '“' + input.value.trim() + '” 검색 결과 ' + shown + '개';
        } else if (state.cat === 'all') {
          result.textContent = '전체 ' + shown + '개';
        } else {
          result.textContent = labelOf(state.cat) + ' ' + shown + '개';
        }
      }
    }

    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () {
        state.cat = tab.getAttribute('data-filter') || 'all';
        apply();
      });
    });

    if (input) {
      input.addEventListener('input', function () {
        state.q = norm(input.value);
        if (clearBtn) clearBtn.hidden = input.value === '';
        apply();
      });
    }

    if (clearBtn) {
      clearBtn.addEventListener('click', function () {
        if (!input) return;
        input.value = '';
        state.q = '';
        clearBtn.hidden = true;
        apply();
        input.focus();
      });
    }

    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        state.cat = 'all';
        state.q = '';
        if (input) input.value = '';
        if (clearBtn) clearBtn.hidden = true;
        apply();
      });
    }

    // 영상 설명란의 '/#3' 같은 번호 링크로 들어오면, 브라우저가 검색어를 복원해
    // 그 카드가 숨어 있어도 번호 자리를 보여 줍니다. (복원은 load 뒤에 일어나므로 두 번 확인)
    var hashIsCard = /^#\d+$/.test(window.location.hash);
    if (hashIsCard && window.history && 'scrollRestoration' in window.history) {
      // 새로고침해도 이전 스크롤 위치로 돌아가면 번호 자리를 놓칩니다.
      window.history.scrollRestoration = 'manual';
    }
    function revealHash() {
      var m = /^#(\d+)$/.exec(window.location.hash);
      if (!m) return;
      var target = document.getElementById(m[1]);
      if (!target) return;
      state.cat = 'all';
      state.q = '';
      if (input) input.value = '';
      if (clearBtn) clearBtn.hidden = true;
      apply();
      function jump() {
        if (target.scrollIntoView) target.scrollIntoView({ block: 'start' });
      }
      jump();
      // 브라우저가 스크롤 위치를 복원하는 순간이 있어, 한 박자 뒤에 다시 맞춥니다.
      window.setTimeout(jump, 120);
    }
    revealHash();
    if (document.readyState !== 'complete') {
      window.addEventListener('load', revealHash, { once: true });
    }

    apply();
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

    initLibrary();
  });
})();
