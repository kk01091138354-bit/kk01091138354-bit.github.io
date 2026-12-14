/* ==========================================================================
   연말정산 계산기 — 화면 조작 (assets/tax.js 로직을 사용)
   ========================================================================== */
(function () {
  'use strict';

  var Tax = window.YearEndTax;
  if (!Tax) return;

  var FIELDS = {
    salary: 'salary',
    credit: 'credit',
    debit: 'debit',
    market: 'market',
    transit: 'transit',
    culture: 'culture',
    children: 'children',
    self: 'med-self',
    family: 'med-family',
    glasses: 'med-glasses',
    glassesPeople: 'med-glasses-count',
    postpartum: 'med-postpartum',
    infertility: 'med-infertility'
  };

  function $(id) { return document.getElementById(id); }

  function readNumber(id) {
    var el = $(id);
    if (!el) return 0;
    var raw = String(el.value || '').replace(/[^0-9]/g, '');
    return raw ? Number(raw) : 0;
  }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function setBar(id, ratio, done) {
    var bar = $(id);
    if (!bar) return;
    var fill = bar.querySelector('i');
    if (fill) fill.style.width = Math.max(0, Math.min(100, ratio * 100)).toFixed(1) + '%';
    bar.classList.toggle('done', !!done);
  }

  function won(n) { return Tax.formatWon(n) + '원'; }

  function collect() {
    return {
      salary: readNumber(FIELDS.salary),
      credit: readNumber(FIELDS.credit),
      debit: readNumber(FIELDS.debit),
      market: readNumber(FIELDS.market),
      transit: readNumber(FIELDS.transit),
      culture: readNumber(FIELDS.culture),
      children: readNumber(FIELDS.children),
      self: readNumber(FIELDS.self),
      family: readNumber(FIELDS.family),
      glasses: readNumber(FIELDS.glasses),
      glassesPeople: readNumber(FIELDS.glassesPeople) || 1,
      postpartum: readNumber(FIELDS.postpartum),
      infertility: readNumber(FIELDS.infertility)
    };
  }

  function render() {
    var input = collect();
    var r = Tax.calculate(input);

    /* ---- 카드 ---- */
    setText('card-amount', won(r.card.amount));
    var cardNote = $('card-note');
    if (cardNote) {
      if (!r.card.threshold) {
        cardNote.textContent = '총급여를 입력하면 문턱과 공제액을 계산합니다.';
      } else if (!r.card.eligible) {
        cardNote.textContent = '아직 문턱을 넘지 못했습니다. ' + won(r.card.gap) + ' 더 쓰면 공제가 시작됩니다.';
      } else if (r.card.capReached) {
        cardNote.textContent = '한도에 걸렸습니다. 기본한도 ' + won(r.card.baseCap) + ' + 추가공제 ' + won(r.card.extra);
      } else {
        cardNote.textContent = '총급여 25% 문턱(' + won(r.card.threshold) + ')을 넘은 금액에 대해 계산했습니다.';
      }
    }
    setBar('bar-card', r.card.threshold ? r.card.total / r.card.threshold : 0, r.card.eligible);
    setText('card-ratio', r.card.threshold
      ? Math.round((r.card.total / r.card.threshold) * 100) + '% (사용 ' + won(r.card.total) + ' / 문턱 ' + won(r.card.threshold) + ')'
      : '—');

    setText('card-total', won(r.card.total));
    setText('card-threshold', won(r.card.threshold));
    setText('card-raw', won(r.card.rawDeduction));
    setText('card-excluded', '-' + won(r.card.excluded));
    setText('card-before-cap', won(r.card.beforeCap));
    setText('card-base-cap', won(r.card.baseCap));
    setText('card-extra', '+' + won(r.card.extra));

    /* ---- 의료비 ---- */
    setText('medical-credit', won(r.medical.amount));
    var medNote = $('medical-note');
    if (medNote) {
      if (!r.medical.threshold) {
        medNote.textContent = '총급여를 입력하면 3% 문턱을 계산합니다.';
      } else if (!r.medical.eligible) {
        medNote.textContent = '아직 문턱(총급여 3%)을 넘지 못했습니다. ' + won(r.medical.gap) + ' 남았습니다.';
      } else {
        medNote.textContent = '문턱(' + won(r.medical.threshold) + ')을 넘은 ' + won(r.medical.over) + '에 대해 계산했습니다.';
      }
    }
    setBar('bar-medical', r.medical.threshold ? r.medical.base / r.medical.threshold : 0, r.medical.eligible);
    setText('medical-ratio', r.medical.threshold
      ? Math.round((r.medical.base / r.medical.threshold) * 100) + '% (지출 ' + won(r.medical.base) + ' / 문턱 ' + won(r.medical.threshold) + ')'
      : '—');

    setText('medical-base', won(r.medical.base));
    setText('medical-threshold', won(r.medical.threshold));
    setText('medical-over', won(r.medical.over));
    setText('medical-15', won(r.medical.credit15));
    setText('medical-30', won(r.medical.credit30));

    /* ---- 합계 ---- */
    setText('total-saving', won(r.saving));
    setText('card-saving', won(r.cardSaving));
    setText('medical-saving', won(r.medicalSaving));
    setText('rate-note', '한계세율 ' + Math.round(r.rate * 100) + '% 추정');

    var updated = $('updated-at');
    if (updated) {
      var d = new Date();
      updated.textContent = d.getFullYear() + '. ' + String(d.getMonth() + 1).padStart(2, '0') + '. ' +
        String(d.getDate()).padStart(2, '0') + '. 계산';
    }
  }

  function boot() {
    var form = $('tax-form');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        render();
      });
      form.addEventListener('input', function () {
        window.clearTimeout(boot.timer);
        boot.timer = window.setTimeout(render, 160);
      });
      form.addEventListener('change', render);
    }
    var resetBtn = $('reset-btn');
    if (resetBtn) {
      resetBtn.addEventListener('click', function () {
        if (form) form.reset();
        render();
      });
    }
    render();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.TaxCheckUI = { render: render, collect: collect };
})();
