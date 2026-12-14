/* ==========================================================================
   정산 계산기 — 화면 조작 (assets/payout.js 로직을 사용)
   · 입력값은 브라우저 안에서만 쓰고 서버로 보내지 않습니다(localStorage 저장만).
   · 표·카드의 글자는 모두 textContent/createElement로만 그립니다.
   ========================================================================== */
(function () {
  'use strict';

  var P = window.Payout;
  if (!P) return;

  var STORE_KEY = 'keulmae.payout.v1';
  var DEFAULTS = { price: 12000, fxUSD: 1400, fxJPY: 9.2, goal: 1000000, selected: '' };

  var state = {
    price: DEFAULTS.price,
    fxUSD: DEFAULTS.fxUSD,
    fxJPY: DEFAULTS.fxJPY,
    goal: DEFAULTS.goal,
    selected: '',
    userPicked: false,
    useCustom: false,
    custom: { name: '', platformRatePct: 10, processorRatePct: 3, processorFixed: 0, vatPct: 10 }
  };
  var rows = [];

  function $(id) { return document.getElementById(id); }
  function setText(id, text) { var el = $(id); if (el) el.textContent = text; }

  /* ── 숫자 읽기 ───────────────────────────────────────── */

  function digitsOf(value) {
    return String(value == null ? '' : value).replace(/[^0-9]/g, '');
  }

  function decimalsOf(value) {
    var raw = String(value == null ? '' : value).replace(/[^0-9.]/g, '');
    var n = parseFloat(raw);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function withCommas(n) {
    return Math.round(n).toLocaleString('ko-KR');
  }

  /* ── 플랫폼 목록 ─────────────────────────────────────── */

  function platformList() {
    var list = P.PLATFORMS.slice();
    if (state.useCustom) list.push(P.customPlatform(state.custom));
    return list;
  }

  function compute() {
    rows = P.quoteAll(state.price, { fx: { USD: state.fxUSD, JPY: state.fxJPY }, platforms: platformList() });
    return rows;
  }

  function selectedRow() {
    if (!rows.length) return null;
    var found = null;
    rows.forEach(function (r) { if (r.id === state.selected) found = r; });
    return found || rows[0];
  }

  /* ── 그리기 ─────────────────────────────────────────── */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function moneyKRW(value) {
    return '₩' + withCommas(value);
  }

  function won(value) {
    return withCommas(value) + '원';
  }

  function nativeLabel(row) {
    if (row.currency === 'KRW') return moneyKRW(row.nativePrice);
    return P.formatMoney(row.nativePrice, row.currency) + ' 기준';
  }

  function renderList() {
    var body = $('pay-rows');
    if (!body) return;
    while (body.firstChild) body.removeChild(body.firstChild);

    var top = rows[0];
    rows.forEach(function (row, index) {
      var tr = el('tr');
      tr.setAttribute('data-platform', row.id);
      if (top && row.id === top.id) tr.className = 'is-top';
      if (selectedRow() && row.id === selectedRow().id) tr.className += ' is-selected';

      var th = el('th');
      th.setAttribute('scope', 'row');
      var btn = el('button', 'pay-pick');
      btn.type = 'button';
      btn.setAttribute('data-pick', row.id);
      btn.setAttribute('aria-label', row.name + ' 자세히 보기');
      btn.appendChild(el('span', 'pay-name', row.name));
      btn.appendChild(el('span', 'pay-kind', row.platform.kind + ' · ' + nativeLabel(row)));
      if (top && row.id === top.id) btn.appendChild(el('span', 'pay-badge', '1위'));
      th.appendChild(btn);
      tr.appendChild(th);

      var net = el('td', 'num ' + (top && row.id === top.id ? 'best' : ''), moneyKRW(row.netKRW));
      tr.appendChild(net);

      var fee = el('td', 'num small', P.formatPercent(row.breakdown.feeRate));
      tr.appendChild(fee);

      tr.appendChild(el('td', 'small muted', row.platform.payout));

      body.appendChild(tr);
    });
  }

  function renderPick() {
    var row = selectedRow();
    if (!row) return;

    setText('pick-name', row.name);
    setText('pick-aside-name', row.name);
    setText('pick-net', moneyKRW(row.netKRW));
    setText('pick-rate', '수수료 ' + P.formatPercent(row.breakdown.feeRate) + ' · ' + nativeLabel(row));
    setText('pick-payout', row.platform.payout);
    setText('pick-note', row.platform.note || '');

    var badge = $('pick-badge');
    if (badge) {
      var isTop = rows[0] && rows[0].id === row.id;
      badge.textContent = isTop ? '실수령 1위' : '선택한 플랫폼';
      badge.className = 'chip ' + (isTop ? 'on' : 'wait');
    }

    var b = row.breakdown;
    setText('bd-gross', P.formatMoney(b.gross, row.currency));
    setText('bd-platform', P.formatMoney(b.platformFee, row.currency));
    setText('bd-processor', P.formatMoney(b.processorFee, row.currency));
    setText('bd-vat', P.formatMoney(b.vat, row.currency));
    setText('bd-withholding', P.formatMoney(b.withholding, row.currency));
    setText('bd-net', P.formatMoney(b.net, row.currency));
    setText('bd-net-krw', row.currency === 'KRW'
      ? '원화 결제라 환산이 없습니다'
      : '원화로 환산하면 ' + moneyKRW(row.netKRW) + ' (1' + (row.currency === 'USD' ? '달러' : '엔') + ' = ' + (row.currency === 'USD' ? state.fxUSD : state.fxJPY) + '원 기준)');

    var src = $('pick-source');
    if (src) {
      if (row.platform.source) {
        src.href = row.platform.source;
        src.textContent = '근거 보기 ↗';
        src.hidden = false;
      } else {
        src.hidden = true;
      }
    }

    var warn = $('pick-warn');
    if (warn) {
      warn.hidden = !b.heavyFixed;
      if (b.heavyFixed) {
        warn.textContent = '이 가격대는 건당 고정 수수료가 커서 수수료율이 ' + P.formatPercent(b.feeRate) + '입니다. 가격을 올리면 비율이 내려갑니다.';
      }
    }

    renderGoal(row);
  }

  function renderGoal(row) {
    var goal = state.goal;
    var n = P.salesNeeded(goal, row.netKRW);
    var box = $('goal-result');
    if (!box) return;
    if (n == null) {
      box.textContent = '판매가나 목표 금액을 넣으면 필요한 판매 건수를 계산합니다.';
      return;
    }
    var perMonth = '월 목표 ' + moneyKRW(goal) + ' → ';
    var label = row.name;
    box.textContent = perMonth + label + '에서 ' + n + '건';
    var sub = $('goal-sub');
    if (sub) {
      var second = rows[1];
      var nSecond = second ? P.salesNeeded(goal, second.netKRW) : null;
      if (!second || nSecond == null) {
        sub.textContent = '';
      } else if (nSecond === n) {
        sub.textContent = '2위 ' + second.name + '도 ' + nSecond + '건';
      } else {
        sub.textContent = '2위 ' + second.name + '은 ' + nSecond + '건 (' + Math.abs(nSecond - n) + '건 ' + (nSecond > n ? '더' : '덜') + ')';
      }
    }
  }

  function renderSummary() {
    var top = rows[0];
    if (!top) return;
    setText('sum-price', moneyKRW(state.price));
    setText('sum-best', top.name);
    setText('sum-best-net', moneyKRW(top.netKRW));
    var worst = rows[rows.length - 1];
    if (worst) {
      setText('sum-gap', moneyKRW(Math.max(0, top.netKRW - worst.netKRW)));
      setText('sum-worst', worst.name);
    }
  }

  function renderShare() {
    var row = selectedRow();
    if (!row) return;
    var n = P.salesNeeded(state.goal, row.netKRW);
    var lines = [];
    lines.push(won(state.price) + '짜리를 ' + row.name + '에서 팔면 ' + won(row.netKRW) + ' 남습니다.');
    lines.push('수수료 ' + P.formatPercent(row.breakdown.feeRate) + ' · 정산 ' + row.platform.payout);
    if (n != null) lines.push('월 ' + won(state.goal) + '을 벌려면 ' + n + '건.');
    lines.push('계산 기준 2026-12-14 · 클매 스튜디오 정산 계산기');
    setText('share-text', lines.join('\n'));
  }

  function drawCard() {
    var canvas = $('share-canvas');
    if (!canvas || !canvas.getContext) return;
    var ctx;
    try { ctx = canvas.getContext('2d'); } catch (e) { return; }
    if (!ctx) return;

    var W = canvas.width;
    var H = canvas.height;
    var sans = '"Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",system-ui,sans-serif';

    ctx.fillStyle = '#0B1120';
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#E8973F';
    ctx.fillRect(0, 0, W, 10);

    ctx.fillStyle = '#F5F0E7';
    ctx.font = '800 62px ' + sans;
    ctx.fillText('같은 가격, 다른 실수령', 72, 150);

    ctx.fillStyle = '#9AA7BF';
    ctx.font = '500 34px ' + sans;
    ctx.fillText(moneyKRW(state.price) + '짜리를 어디에 올리면 가장 많이 남을까', 72, 210);

    var top = rows.slice(0, 4);
    var best = top.length ? top[0].netKRW : 0;
    var barTop = 292;
    var barH = 96;
    var gap = 48;
    top.forEach(function (row, i) {
      var y = barTop + i * (barH + gap);
      var width = best ? Math.max(0.04, row.netKRW / best) : 0;
      var maxW = W - 144;

      ctx.fillStyle = '#131C2E';
      ctx.fillRect(72, y, maxW, barH);
      ctx.fillStyle = i === 0 ? '#E8973F' : '#33456A';
      ctx.fillRect(72, y, Math.round(maxW * width), barH);

      ctx.fillStyle = i === 0 ? '#1A1206' : '#F5F0E7';
      ctx.font = '800 40px ' + sans;
      ctx.fillText(row.name, 96, y + 62);

      ctx.textAlign = 'right';
      ctx.fillStyle = i === 0 ? '#1A1206' : '#F5F0E7';
      ctx.font = '800 40px ' + sans;
      ctx.fillText(moneyKRW(row.netKRW), W - 96, y + 62);
      ctx.textAlign = 'left';

      ctx.fillStyle = '#9AA7BF';
      ctx.font = '500 24px ' + sans;
      ctx.fillText('수수료 ' + P.formatPercent(row.breakdown.feeRate), 96, y + barH + 30);
    });

    var row = selectedRow();
    var y2 = barTop + 4 * (barH + gap) + 18;
    ctx.fillStyle = '#F5F0E7';
    ctx.font = '800 38px ' + sans;
    var n = row ? P.salesNeeded(state.goal, row.netKRW) : null;
    if (row && n != null) {
      ctx.fillText('월 ' + moneyKRW(state.goal) + ' → ' + row.name + ' ' + n + '건', 72, y2);
    }

    ctx.fillStyle = '#9AA7BF';
    ctx.font = '500 26px ' + sans;
    ctx.fillText('정산 계산기 · 클매 스튜디오 · 2026-12-14 기준', 72, H - 92);
    ctx.fillStyle = '#E8973F';
    ctx.font = '700 26px ' + sans;
    ctx.fillText('kk01091138354-bit.github.io/tools/payout-calc.html', 72, H - 50);
  }

  function render() {
    compute();
    /* 사용자가 직접 고른 플랫폼만 유지하고, 그 전에는 실수령 1위를 따라갑니다. */
    if (!state.userPicked || !rows.some(function (r) { return r.id === state.selected; })) {
      state.selected = rows.length ? rows[0].id : '';
    }
    renderList();
    renderPick();
    renderSummary();
    renderShare();
    drawCard();
    save();
  }

  /* ── 저장 ───────────────────────────────────────────── */

  function save() {
    try {
      window.localStorage.setItem(STORE_KEY, JSON.stringify({
        price: state.price, fxUSD: state.fxUSD, fxJPY: state.fxJPY, goal: state.goal,
        selected: state.selected, userPicked: state.userPicked, useCustom: state.useCustom, custom: state.custom
      }));
    } catch (e) { /* 저장이 막힌 브라우저에서는 그냥 계산만 합니다 */ }
  }

  function load() {
    var raw;
    try { raw = window.localStorage.getItem(STORE_KEY); } catch (e) { return; }
    if (!raw) return;
    var saved;
    try { saved = JSON.parse(raw); } catch (e) { return; }
    if (!saved || typeof saved !== 'object') return;
    if (saved.price > 0 && saved.price < 1e9) state.price = Math.round(saved.price);
    if (saved.fxUSD > 0 && saved.fxUSD < 1e6) state.fxUSD = saved.fxUSD;
    if (saved.fxJPY > 0 && saved.fxJPY < 1e4) state.fxJPY = saved.fxJPY;
    if (saved.goal > 0 && saved.goal < 1e10) state.goal = Math.round(saved.goal);
    if (typeof saved.selected === 'string' && saved.selected.length < 32) state.selected = saved.selected;
    state.useCustom = !!saved.useCustom;
    if (saved.custom && typeof saved.custom === 'object') {
      var c = saved.custom;
      state.custom = {
        name: String(c.name || '').slice(0, 24),
        platformRatePct: Number(c.platformRatePct) >= 0 ? Number(c.platformRatePct) : 10,
        processorRatePct: Number(c.processorRatePct) >= 0 ? Number(c.processorRatePct) : 3,
        processorFixed: Number(c.processorFixed) >= 0 ? Number(c.processorFixed) : 0,
        vatPct: Number(c.vatPct) >= 0 ? Number(c.vatPct) : 10
      };
    }
  }

  /* ── 입력 연결 ──────────────────────────────────────── */

  function readInputs() {
    state.price = Number(digitsOf($('price').value)) || 0;
    state.fxUSD = decimalsOf($('fx-usd').value) || DEFAULTS.fxUSD;
    state.fxJPY = decimalsOf($('fx-jpy').value) || DEFAULTS.fxJPY;
    state.goal = Number(digitsOf($('goal').value)) || 0;
    state.useCustom = !!($('use-custom') && $('use-custom').checked);
    state.custom = {
      name: String(($('custom-name') || {}).value || '').slice(0, 24),
      platformRatePct: decimalsOf(($('custom-platform') || {}).value),
      processorRatePct: decimalsOf(($('custom-processor') || {}).value),
      processorFixed: decimalsOf(($('custom-fixed') || {}).value),
      vatPct: decimalsOf(($('custom-vat') || {}).value)
    };
  }

  function fillInputs() {
    if ($('price')) $('price').value = withCommas(state.price);
    if ($('fx-usd')) $('fx-usd').value = String(state.fxUSD);
    if ($('fx-jpy')) $('fx-jpy').value = String(state.fxJPY);
    if ($('goal')) $('goal').value = withCommas(state.goal);
    if ($('use-custom')) $('use-custom').checked = state.useCustom;
    if ($('custom-name')) $('custom-name').value = state.custom.name;
    if ($('custom-platform')) $('custom-platform').value = String(state.custom.platformRatePct);
    if ($('custom-processor')) $('custom-processor').value = String(state.custom.processorRatePct);
    if ($('custom-fixed')) $('custom-fixed').value = String(state.custom.processorFixed);
    if ($('custom-vat')) $('custom-vat').value = String(state.custom.vatPct);
    if ($('custom-fields')) $('custom-fields').hidden = !state.useCustom;
  }

  function bind() {
    ['price', 'fx-usd', 'fx-jpy', 'goal', 'custom-name', 'custom-platform', 'custom-processor', 'custom-fixed', 'custom-vat']
      .forEach(function (id) {
        var input = $(id);
        if (!input) return;
        input.addEventListener('input', function () {
          if (id === 'price' || id === 'goal') {
            var caretEnd = input.selectionEnd === input.value.length;
            var raw = digitsOf(input.value);
            var formatted = raw ? withCommas(Number(raw)) : '';
            input.value = formatted;
            if (caretEnd) { try { input.setSelectionRange(formatted.length, formatted.length); } catch (e) { /* noop */ } }
          }
          readInputs();
          render();
        });
      });

    var customToggle = $('use-custom');
    if (customToggle) {
      customToggle.addEventListener('change', function () {
        readInputs();
        if ($('custom-fields')) $('custom-fields').hidden = !state.useCustom;
        render();
      });
    }

    var list = $('pay-rows');
    if (list) {
      list.addEventListener('click', function (event) {
        var btn = event.target.closest ? event.target.closest('[data-pick]') : null;
        if (!btn) return;
        state.selected = btn.getAttribute('data-pick');
        state.userPicked = true;
        render();
      });
    }

    var reset = $('reset-btn');
    if (reset) {
      reset.addEventListener('click', function () {
        state.price = DEFAULTS.price;
        state.fxUSD = DEFAULTS.fxUSD;
        state.fxJPY = DEFAULTS.fxJPY;
        state.goal = DEFAULTS.goal;
        state.selected = '';
        state.userPicked = false;
        state.useCustom = false;
        state.custom = { name: '', platformRatePct: 10, processorRatePct: 3, processorFixed: 0, vatPct: 10 };
        fillInputs();
        render();
      });
    }

    var copy = $('share-copy');
    if (copy) {
      copy.addEventListener('click', function () {
        var text = ($('share-text') || {}).textContent || '';
        var done = function () {
          copy.textContent = '복사했어요';
          window.setTimeout(function () { copy.textContent = '문장 복사'; }, 1600);
        };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(done, done);
        } else {
          var area = document.createElement('textarea');
          area.value = text;
          document.body.appendChild(area);
          area.select();
          try { document.execCommand('copy'); } catch (e) { /* noop */ }
          document.body.removeChild(area);
          done();
        }
      });
    }

    var savePng = $('share-download');
    if (savePng) {
      savePng.addEventListener('click', function () {
        var canvas = $('share-canvas');
        if (!canvas || !canvas.toBlob) return;
        canvas.toBlob(function (blob) {
          if (!blob) return;
          var a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = 'payout-' + state.price + 'krw.png';
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
        }, 'image/png');
      });
    }
  }

  function start() {
    if (!$('pay-rows')) return;
    load();
    fillInputs();
    bind();
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start);
  } else {
    start();
  }

  /* 검증용 최소 노출 */
  window.__payout = { state: state, rows: function () { return rows; }, render: render };
})();
