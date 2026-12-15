/* ==========================================================================
   여행 토탈 플래너 — 화면 조작 (assets/trip.js 로직 사용)
   · 사용자 입력은 textContent / createElement 로만 그립니다(innerHTML 금지).
   · 모든 변경은 즉시 localStorage 에 저장합니다.
   ========================================================================== */
(function () {
  'use strict';

  var C = window.TripCore;
  if (!C) return;

  var LANG_KEY = 'keulmae.trip.lang';
  var state = {
    trip: null,
    lang: 'ko',
    editingId: null,
    storageOk: true,
    wipeArmed: false,
    koText: {},
    sampleActive: false,   // 지금 화면이 '아직 손대지 않은 예시 일정'인지
    sampleSignature: ''    // 예시를 그대로 두었는지 비교할 지문
  };

  function $(id) { return document.getElementById(id); }
  function T(key, vars) { return C.translate(state.lang, key, vars); }

  /* ------------------------------------------------------------------ 저장 */
  function readLang() {
    try {
      var v = window.localStorage.getItem(LANG_KEY);
      if (v === 'ko' || v === 'en') return v;
    } catch (e) { /* 저장소 없음 */ }
    try {
      if (navigator.language && navigator.language.toLowerCase().indexOf('ko') !== 0) return 'en';
    } catch (e) { /* 무시 */ }
    return 'ko';
  }

  function writeLang(lang) {
    try { window.localStorage.setItem(LANG_KEY, lang); } catch (e) { /* 무시 */ }
  }

  function readSampleMark() {
    try { return window.localStorage.getItem(C.SAMPLE_KEY) === '1'; } catch (e) { return false; }
  }

  function writeSampleMark(on) {
    try {
      if (on) window.localStorage.setItem(C.SAMPLE_KEY, '1');
      else window.localStorage.removeItem(C.SAMPLE_KEY);
    } catch (e) { /* 저장소 없음 */ }
  }

  function loadTrip() {
    var raw = null;
    try { raw = window.localStorage.getItem(C.STORAGE_KEY); } catch (e) { state.storageOk = false; }
    if (raw) {
      var parsed = C.importJSON(raw);
      if (parsed.ok) {
        state.sampleActive = readSampleMark();
        return parsed.trip;
      }
    }
    /* 저장된 일정이 없으면 빈 화면 대신 '맛보기' 예시 일정으로 시작합니다. */
    var sample = C.sampleTrip(state.lang);
    state.sampleActive = true;
    state.sampleSignature = C.tripSignature(sample);
    writeSampleMark(true);
    return sample;
  }

  function save() {
    if (!state.trip) return;
    state.trip.updatedAt = C.nowISO();
    try {
      window.localStorage.setItem(C.STORAGE_KEY, C.exportJSON(state.trip, false));
      state.storageOk = true;
    } catch (e) {
      state.storageOk = false;
    }
    dropSampleIfEdited();
    renderStorageNote();
  }

  /** 예시 일정을 고치면 '예시' 안내를 내립니다 — 고친 순간부터는 사용자의 일정입니다. */
  function dropSampleIfEdited() {
    if (!state.sampleActive || !state.sampleSignature) return;
    if (C.tripSignature(state.trip) === state.sampleSignature) return;
    state.sampleActive = false;
    writeSampleMark(false);
    renderSampleBar();
  }

  function renderSampleBar() {
    var bar = $('sample-bar');
    if (!bar) return;
    bar.hidden = !state.sampleActive;
    if (!state.sampleActive) return;
    var name = state.trip && state.trip.name ? state.trip.name : '';
    var body = $('sample-body');
    if (body) body.textContent = T('sample.body', { name: name });
  }

  /** '예시 비우고 내 일정 시작' — 빈 3일 여행으로 바로 초기화합니다. */
  function startFreshTrip() {
    var fresh = C.createTrip({ days: 3, travellers: 1, baseCurrency: 'KRW' });
    fresh.checklist = C.makeChecklist(state.lang);
    state.sampleActive = false;
    state.sampleSignature = '';
    writeSampleMark(false);
    applyImported(fresh);
    showTab('planner');
    renderSampleBar();
    toast(T('toast.sampleReset'));
    var name = $('trip-name');
    if (name) { try { name.focus(); } catch (e) { /* 무시 */ } }
  }

  /** '예시 그대로 쓰기' — 안내만 내리고 예시 데이터는 그대로 둡니다. */
  function keepSample() {
    state.sampleActive = false;
    writeSampleMark(false);
    renderSampleBar();
  }

  function renderStorageNote() {
    var el = $('storage-note');
    if (!el) return;
    if (!state.storageOk) {
      el.textContent = T('data.noStorage');
      el.classList.add('warn');
      return;
    }
    el.classList.remove('warn');
    var stamp = '';
    try {
      var d = new Date(state.trip.updatedAt);
      stamp = d.getHours() + ':' + (d.getMinutes() < 10 ? '0' : '') + d.getMinutes();
    } catch (e) { stamp = ''; }
    el.textContent = T('data.saved') + (stamp ? ' · ' + T('data.savedAt', { time: stamp }) : '');
  }

  /* ------------------------------------------------------------------ 알림 */
  var toastTimer = null;
  function toast(msg, bad) {
    var el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('bad', !!bad);
    el.classList.add('on');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove('on'); }, 2600);
  }

  /* ------------------------------------------------------------ 언어 적용 */
  /* data-i18n(문구)과 data-i18n-attr(속성)만 가진 요소가 둘 다 있습니다.
     속성만 가진 요소(탭 목록·메뉴의 aria-label)도 언어를 바꿀 때 함께 처리합니다. */
  function nodeKey(el) {
    var key = el.getAttribute('data-i18n');
    return key || ('attr:' + el.getAttribute('data-i18n-attr'));
  }

  function captureKo() {
    var nodes = document.querySelectorAll('[data-i18n],[data-i18n-attr]');
    for (var i = 0; i < nodes.length; i += 1) {
      var el = nodes[i];
      var key = el.getAttribute('data-i18n');
      var attrs = el.getAttribute('data-i18n-attr');
      var k = nodeKey(el);
      if (key && !(k in state.koText)) state.koText[k] = el.innerHTML;
      if (attrs && !(k + '@attr' in state.koText)) {
        var map = {};
        attrs.split(',').forEach(function (pair) {
          var bits = pair.split(':');
          /* 짝은 '속성이름:i18n키' 입니다. 값을 읽을 때는 속성이름(bits[0])으로 읽어야 합니다. */
          if (bits.length === 2) map[bits[0].trim()] = el.getAttribute(bits[0].trim()) || '';
        });
        state.koText[k + '@attr'] = map;
      }
    }
  }

  function applyLangToStatic() {
    var nodes = document.querySelectorAll('[data-i18n],[data-i18n-attr]');
    for (var i = 0; i < nodes.length; i += 1) {
      var el = nodes[i];
      var key = el.getAttribute('data-i18n');
      var attrs = el.getAttribute('data-i18n-attr');
      var k = nodeKey(el);
      if (key) {
        var value = state.lang === 'ko'
          ? state.koText[k]
          : (C.I18N.en[k] != null ? C.I18N.en[k] : state.koText[k]);
        if (value != null) {
          if (value.indexOf('<') >= 0) {
            el.innerHTML = state.lang === 'ko' ? value : sanitizeHtml(value);
          } else {
            el.textContent = value;
          }
        }
      }
      if (attrs) {
        var saved = state.koText[k + '@attr'] || {};
        attrs.split(',').forEach(function (pair) {
          var bits = pair.split(':');
          if (bits.length !== 2) return;
          var attr = bits[0].trim();
          var akey = bits[1].trim();
          var av = state.lang === 'ko'
            ? saved[attr]
            : (C.I18N.en[akey] != null ? C.I18N.en[akey] : saved[attr]);
          if (av != null) el.setAttribute(attr, av);
        });
      }
    }
    document.documentElement.setAttribute('lang', state.lang);
    document.title = state.lang === 'en'
      ? 'Trip Total Planner — free offline travel planner (Keulmae Studio)'
      : '여행 토탈 플래너 — 일정·예산·체크리스트 (클매 스튜디오)';
    var ko = $('lang-ko'); var en = $('lang-en');
    if (ko) ko.setAttribute('aria-pressed', state.lang === 'ko' ? 'true' : 'false');
    if (en) en.setAttribute('aria-pressed', state.lang === 'en' ? 'true' : 'false');
  }

  /* EN 문구에 쓰는 <strong>/<br> 만 허용합니다(우리가 쓴 문구, 사용자 데이터 아님). */
  function sanitizeHtml(html) {
    return String(html).replace(/<(?!\/?(strong|b|br|em|code)\b)[^>]*>/gi, '');
  }

  function setLang(lang) {
    state.lang = lang === 'en' ? 'en' : 'ko';
    writeLang(state.lang);
    /* 아직 손대지 않은 예시라면 고른 언어의 예시로 다시 채웁니다. */
    if (state.sampleActive && C.tripSignature(state.trip) === state.sampleSignature) {
      var sample = C.sampleTrip(state.lang);
      state.trip = sample;
      state.sampleSignature = C.tripSignature(sample);
      save();
    }
    applyLangToStatic();
    renderAll();
  }

  /* ---------------------------------------------------------------- 여행 정보 */
  function renderMeta() {
    var t = state.trip;
    var name = $('trip-name');
    var start = $('trip-start');
    var days = $('trip-days');
    var people = $('trip-travellers');
    var budget = $('trip-budget');
    var cur = $('trip-currency');
    if (!name) return;
    if (document.activeElement !== name) name.value = t.name || '';
    if (document.activeElement !== start) start.value = t.startDate;
    if (document.activeElement !== days) days.value = String(t.days.length);
    if (document.activeElement !== people) people.value = String(t.travellers);
    if (document.activeElement !== budget) budget.value = t.budget ? String(t.budget) : '';
    cur.value = t.baseCurrency;

    var from = C.formatDate(t.startDate, state.lang);
    var to = C.formatDate(C.addDays(t.startDate, t.days.length - 1), state.lang);
    var summary = $('trip-summary');
    if (summary) {
      summary.textContent = (t.name ? t.name + ' · ' : '') + from + ' ~ ' + to + ' · ' +
        T('daysCount', { n: t.days.length }) + ' · ' + t.travellers + (state.lang === 'en' ? 'p' : '명');
    }
  }

  /* ------------------------------------------------------------------ 일정 */
  function catLabel(cat) { return T('cat.' + cat); }

  function renderDays() {
    var host = $('day-list');
    if (!host) return;
    var t = state.trip;
    host.textContent = '';
    var totalItems = 0;
    t.days.forEach(function (day) { totalItems += day.items.length; });
    var emptyHint = $('trip-empty');
    if (emptyHint) emptyHint.hidden = totalItems > 0;
    t.days.forEach(function (day, index) {
      var card = document.createElement('section');
      card.className = 'day';
      card.setAttribute('data-day', String(index));

      var head = document.createElement('header');
      head.className = 'day-head';

      var left = document.createElement('div');
      left.className = 'day-when';
      var n = document.createElement('span');
      n.className = 'day-n';
      n.textContent = T('day', { n: index + 1 });
      var d = document.createElement('span');
      d.className = 'day-date';
      d.textContent = C.formatDate(C.dayDate(t, index), state.lang);
      left.appendChild(n);
      left.appendChild(d);

      var meta = document.createElement('div');
      meta.className = 'day-meta';
      var sum = 0;
      day.items.forEach(function (it) { sum += C.convert(it.cost, it.currency, t.baseCurrency, t.rates); });
      var count = document.createElement('span');
      count.textContent = day.items.length ? T('items', { n: day.items.length }) : T('itemsNone');
      var money = document.createElement('span');
      money.className = 'day-sum';
      money.textContent = day.items.length ? C.formatMoney(sum, t.baseCurrency) : '';
      meta.appendChild(count);
      meta.appendChild(money);

      var actions = document.createElement('div');
      actions.className = 'day-actions';
      var addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'btn sm ghost';
      addBtn.setAttribute('data-act', 'add');
      addBtn.textContent = '+ ' + T('addToDay');
      var sortBtn = document.createElement('button');
      sortBtn.type = 'button';
      sortBtn.className = 'mini wide';
      sortBtn.setAttribute('data-act', 'sort');
      sortBtn.textContent = T('btn.sortTime');
      actions.appendChild(sortBtn);
      actions.appendChild(addBtn);

      head.appendChild(left);
      head.appendChild(meta);
      head.appendChild(actions);
      card.appendChild(head);

      var list = document.createElement('div');
      list.className = 'day-items';
      if (!day.items.length) {
        var empty = document.createElement('p');
        empty.className = 'day-empty';
        empty.textContent = T('emptyDay');
        list.appendChild(empty);
      }
      day.items.forEach(function (it) {
        list.appendChild(itemRow(it, index));
      });
      card.appendChild(list);
      host.appendChild(card);
    });
  }

  function itemRow(it, dayIndex) {
    var row = document.createElement('div');
    row.className = 'it cat-' + it.cat + (it.done ? ' done' : '');
    row.setAttribute('data-id', it.id);

    var time = document.createElement('span');
    time.className = 'it-time';
    time.textContent = it.time || '—';

    var chip = document.createElement('span');
    chip.className = 'chip cat';
    chip.textContent = catLabel(it.cat);

    var main = document.createElement('div');
    main.className = 'it-main';
    var title = document.createElement('b');
    title.className = 'it-title';
    title.textContent = it.title;
    main.appendChild(title);

    var subBits = [];
    if (it.place) subBits.push(it.place);
    if (it.address) subBits.push(it.address);
    if (it.booking) {
      // 이미 '예약 1234' 처럼 표기된 값에 또 붙이지 않습니다.
      var booking = String(it.booking).trim();
      var labelled = /^(예약|booking|reservation|confirmation)/i.test(booking);
      subBits.push(labelled ? booking : (state.lang === 'en' ? 'Booking ' : '예약 ') + booking);
    }
    if (subBits.length) {
      var sub = document.createElement('span');
      sub.className = 'it-sub';
      sub.textContent = subBits.join(' · ');
      main.appendChild(sub);
    }
    if (it.memo) {
      var memo = document.createElement('span');
      memo.className = 'it-memo';
      memo.textContent = it.memo;
      main.appendChild(memo);
    }

    var cost = document.createElement('span');
    cost.className = 'it-cost';
    cost.textContent = it.cost ? C.formatMoney(it.cost, it.currency) : '';

    var btns = document.createElement('div');
    btns.className = 'it-btns';
    [['up', '↑', 'btn.up'], ['down', '↓', 'btn.down'], ['edit', '✎', 'btn.edit'], ['del', '✕', 'btn.delete']]
      .forEach(function (spec) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'mini';
        b.setAttribute('data-act', spec[0]);
        b.setAttribute('aria-label', T(spec[2]));
        b.title = T(spec[2]);
        b.textContent = spec[1];
        btns.appendChild(b);
      });

    row.appendChild(time);
    row.appendChild(chip);
    row.appendChild(main);
    row.appendChild(cost);
    row.appendChild(btns);
    return row;
  }

  function openItemForm(dayIndex) {
    var box = $('item-details');
    if (box) box.open = true;
    if (dayIndex != null) {
      var sel = $('item-day');
      if (sel) sel.value = String(dayIndex);
    }
    var form = $('item-form');
    if (form && form.scrollIntoView) {
      try { form.scrollIntoView({ block: 'center' }); } catch (e) { /* 무시 */ }
    }
  }

  function closeItemForm() {
    var box = $('item-details');
    if (box) box.open = false;
  }

  function fillDaySelect() {
    var sel = $('item-day');
    if (!sel) return;
    var keep = sel.value;
    sel.textContent = '';
    state.trip.days.forEach(function (day, i) {
      var o = document.createElement('option');
      o.value = String(i);
      o.textContent = T('day', { n: i + 1 }) + ' · ' + C.formatDate(C.dayDate(state.trip, i), state.lang);
      sel.appendChild(o);
    });
    if (keep && Number(keep) < state.trip.days.length) sel.value = keep;
  }

  function setFormMode(mode, dayIndex) {
    var title = $('item-form-title');
    var submit = $('item-submit');
    var cancel = $('item-cancel');
    if (title) title.textContent = T(mode === 'edit' ? 'form.editTitle' : 'form.addTitle');
    if (submit) submit.textContent = T(mode === 'edit' ? 'form.save' : 'form.add');
    if (cancel) cancel.hidden = mode !== 'edit';
    if (mode === 'add') {
      state.editingId = null;
      $('item-id').value = '';
      var daySel = $('item-day');
      if (daySel && dayIndex != null) daySel.value = String(dayIndex);
    }
  }

  function readItemForm() {
    return {
      time: $('item-time').value,
      cat: $('item-cat').value,
      title: $('item-title').value,
      place: $('item-place').value,
      address: $('item-address').value,
      booking: $('item-booking').value,
      cost: $('item-cost').value,
      currency: $('item-currency').value,
      memo: $('item-memo').value
    };
  }

  function clearItemForm() {
    ['item-time', 'item-title', 'item-place', 'item-address', 'item-booking', 'item-cost', 'item-memo']
      .forEach(function (id) { var el = $(id); if (el) el.value = ''; });
    var cat = $('item-cat'); if (cat) cat.value = 'sight';
    var cur = $('item-currency'); if (cur) cur.value = state.trip.baseCurrency;
    state.editingId = null;
    var idField = $('item-id'); if (idField) idField.value = '';
    setFormMode('add');
  }

  function submitItem(ev) {
    if (ev) ev.preventDefault();
    var data = readItemForm();
    if (!String(data.title).trim()) { toast(T('toast.needTitle'), true); return; }
    var dayIndex = Number($('item-day').value) || 0;
    if (dayIndex < 0 || dayIndex >= state.trip.days.length) dayIndex = 0;

    if (state.editingId) {
      var oldDay = -1;
      state.trip.days.forEach(function (d, i) {
        if (C.findItem(state.trip, i, state.editingId)) oldDay = i;
      });
      if (oldDay >= 0 && oldDay !== dayIndex) C.moveItemToDay(state.trip, oldDay, state.editingId, dayIndex);
      var updated = C.updateItem(state.trip, dayIndex, state.editingId, data);
      if (!updated) { toast(T('toast.needTitle'), true); return; }
      toast(T('toast.saved'));
    } else {
      var added = C.addItem(state.trip, dayIndex, data);
      if (!added) { toast(T('toast.needTitle'), true); return; }
      toast(T('toast.added'));
    }
    save();
    clearItemForm();
    renderDays();
    renderBudget();
    closeItemForm();
  }

  function editItem(dayIndex, itemId) {
    var it = C.findItem(state.trip, dayIndex, itemId);
    if (!it) return;
    openItemForm(dayIndex);
    state.editingId = itemId;
    $('item-id').value = itemId;
    $('item-day').value = String(dayIndex);
    $('item-time').value = it.time;
    $('item-cat').value = it.cat;
    $('item-title').value = it.title;
    $('item-place').value = it.place;
    $('item-address').value = it.address;
    $('item-booking').value = it.booking;
    $('item-cost').value = it.cost ? String(it.cost) : '';
    $('item-currency').value = it.currency;
    $('item-memo').value = it.memo;
    setFormMode('edit');
    var form = $('item-form');
    if (form && form.scrollIntoView) {
      try { form.scrollIntoView({ block: 'center' }); } catch (e) { /* 무시 */ }
    }
    var title = $('item-title');
    if (title && title.focus) title.focus();
  }

  /* ------------------------------------------------------------------ 예산 */
  function renderBudget() {
    var s = C.budgetSummary(state.trip);
    var base = s.base;
    var set = function (id, text) { var el = $(id); if (el) el.textContent = text; };

    set('sum-budget', s.budget ? C.formatMoney(s.budget, base) : '—');
    set('sum-planned', C.formatMoney(s.planned, base));
    set('sum-spent', C.formatMoney(s.spent, base));
    set('sum-left', s.budget ? C.formatMoney(s.remaining, base) : '—');
    set('sum-planleft', s.budget ? C.formatMoney(s.plannedRemaining, base) : '—');
    set('sum-perday', s.perPersonPerDay ? C.formatMoney(s.perPersonPerDay, base) : '—');
    set('sum-pct', s.budget ? Math.round(s.usedRatio * 100) + '%' : '—');

    var bar = $('sum-bar');
    if (bar) {
      var fill = bar.querySelector('i');
      if (fill) fill.style.width = Math.max(0, Math.min(100, s.usedRatio * 100)).toFixed(1) + '%';
      bar.classList.toggle('done', s.budget > 0 && !s.overBudget && s.usedRatio >= 0.999);
      bar.classList.toggle('over', !!s.overBudget);
    }
    var note = $('sum-note');
    if (note) {
      note.textContent = s.budget ? (s.overBudget ? T('budget.over') : '') : T('budget.noBudget');
      note.classList.toggle('bad', !!s.overBudget);
    }

    var body = $('cat-body');
    if (body) {
      body.textContent = '';
      s.byCategory.forEach(function (row) {
        if (!row.planned && !row.spent && ['stay', 'food', 'sight', 'move'].indexOf(row.cat) < 0) return;
        var tr = document.createElement('tr');
        var th = document.createElement('th');
        th.scope = 'row';
        th.textContent = catLabel(row.cat);
        var p = document.createElement('td');
        p.className = 'num';
        p.textContent = row.planned ? C.formatMoney(row.planned, base) : '—';
        var x = document.createElement('td');
        x.className = 'num';
        x.textContent = row.spent ? C.formatMoney(row.spent, base) : '—';
        tr.appendChild(th);
        tr.appendChild(p);
        tr.appendChild(x);
        body.appendChild(tr);
      });
    }

    var rateUsd = $('rate-usd');
    if (rateUsd && document.activeElement !== rateUsd) rateUsd.value = String(state.trip.rates.USD);
    var rateJpy = $('rate-jpy');
    if (rateJpy && document.activeElement !== rateJpy) rateJpy.value = String(state.trip.rates.JPY);
    var rateNote = $('rate-note');
    if (rateNote) {
      rateNote.textContent = T('rate.note') + ' · $1 = ' + C.formatMoney(C.num(state.trip.rates.USD), 'KRW') +
        ' · ¥100 = ' + C.formatMoney(C.roundMoney(C.num(state.trip.rates.JPY) * 100, 'KRW'), 'KRW');
    }

    renderExpenses();
    renderDutch();
  }

  function renderExpenses() {
    var host = $('expense-list');
    if (!host) return;
    host.textContent = '';
    var list = state.trip.expenses || [];
    if (!list.length) {
      var p = document.createElement('p');
      p.className = 'muted small';
      p.textContent = T('expense.none');
      host.appendChild(p);
      return;
    }
    list.forEach(function (x) {
      var row = document.createElement('div');
      row.className = 'it exp';
      row.setAttribute('data-id', x.id);
      var chip = document.createElement('span');
      chip.className = 'chip cat';
      chip.textContent = catLabel(C.CATEGORIES.indexOf(x.cat) >= 0 ? x.cat : 'etc');
      var main = document.createElement('div');
      main.className = 'it-main';
      var b = document.createElement('b');
      b.textContent = x.title;
      main.appendChild(b);
      var amt = document.createElement('span');
      amt.className = 'it-cost';
      amt.textContent = C.formatMoney(x.amount, x.currency);
      if (x.currency !== state.trip.baseCurrency) {
        var conv = document.createElement('span');
        conv.className = 'it-sub';
        conv.textContent = '≈ ' + C.formatMoney(C.convert(x.amount, x.currency, state.trip.baseCurrency, state.trip.rates), state.trip.baseCurrency);
        main.appendChild(conv);
      }
      var btns = document.createElement('div');
      btns.className = 'it-btns';
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini';
      del.setAttribute('data-act', 'del-exp');
      del.setAttribute('aria-label', T('btn.delete'));
      del.title = T('btn.delete');
      del.textContent = '✕';
      btns.appendChild(del);
      row.appendChild(chip);
      row.appendChild(main);
      row.appendChild(amt);
      row.appendChild(btns);
      host.appendChild(row);
    });
  }

  function renderDutch() {
    var amountEl = $('dutch-amount');
    if (!amountEl) return;
    var s = C.budgetSummary(state.trip);
    var useSpent = !String(amountEl.value).trim();
    var amount = useSpent ? s.spent : C.num(amountEl.value);
    var people = $('dutch-people').value || state.trip.travellers;
    var cur = $('dutch-currency').value || state.trip.baseCurrency;
    var d = C.dutch(amount, people, cur);
    var set = function (id, text) { var el = $(id); if (el) el.textContent = text; };
    set('dutch-per', C.formatMoney(d.per, d.currency));
    set('dutch-rest', d.remainder ? C.formatMoney(d.remainder, d.currency) : '—');
    set('dutch-total', C.formatMoney(d.total, d.currency));
    set('dutch-people-label', String(d.people));
    var host = $('dutch-shares');
    if (host) {
      host.textContent = '';
      d.shares.forEach(function (v, i) {
        var chip = document.createElement('span');
        chip.className = 'chip';
        chip.textContent = (state.lang === 'en' ? 'Person ' : '') + (i + 1) + (state.lang === 'en' ? '' : '번') +
          ' ' + C.formatMoney(v, d.currency);
        host.appendChild(chip);
      });
    }
  }

  /* ------------------------------------------------------------ 체크리스트 */
  function renderChecklist() {
    var host = $('check-list');
    if (!host) return;
    host.textContent = '';
    var items = state.trip.checklist || [];
    if (!items.length) {
      var p = document.createElement('p');
      p.className = 'muted small';
      p.textContent = T('check.none');
      host.appendChild(p);
    }
    items.forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'chk' + (c.done ? ' done' : '');
      row.setAttribute('data-id', c.id);
      var input = document.createElement('input');
      input.type = 'checkbox';
      input.id = 'chk-' + c.id;
      input.checked = !!c.done;
      input.setAttribute('data-act', 'toggle');
      var label = document.createElement('label');
      label.setAttribute('for', input.id);
      label.textContent = c.text;
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini';
      del.setAttribute('data-act', 'del-check');
      del.setAttribute('aria-label', T('btn.delete'));
      del.title = T('btn.delete');
      del.textContent = '✕';
      row.appendChild(input);
      row.appendChild(label);
      row.appendChild(del);
      host.appendChild(row);
    });

    var pr = C.checklistProgress(items);
    var txt = $('check-progress');
    if (txt) txt.textContent = T('check.progress', { done: pr.done, total: pr.total, pct: pr.pct });
    var bar = $('check-bar');
    if (bar) {
      var fill = bar.querySelector('i');
      if (fill) fill.style.width = pr.pct + '%';
      bar.classList.toggle('done', pr.total > 0 && pr.done === pr.total);
    }
    var note = $('check-note');
    if (note) note.textContent = pr.total > 0 && pr.done === pr.total ? T('check.all') : '';
  }

  /* ---------------------------------------------------------- 생존 카드·팁 */
  function renderCards() {
    var host = $('cards');
    if (!host) return;
    host.textContent = '';
    C.PHRASE_GROUPS.forEach(function (group) {
      var block = document.createElement('div');
      block.className = 'card-group';
      var h = document.createElement('h3');
      h.textContent = T('cards.group.' + group);
      block.appendChild(h);
      var grid = document.createElement('div');
      grid.className = 'pcard-grid';
      C.PHRASES.filter(function (p) { return p.group === group; }).forEach(function (p) {
        var card = document.createElement('button');
        card.type = 'button';
        card.className = 'pcard';
        card.setAttribute('data-id', p.id);
        card.setAttribute('aria-label', p.ko + ' — ' + p.en);
        var ko = document.createElement('strong');
        ko.className = 'pcard-ko';
        ko.setAttribute('lang', 'ko');
        ko.textContent = p.ko;
        var rom = document.createElement('span');
        rom.className = 'pcard-rom';
        rom.textContent = p.rom;
        var en = document.createElement('span');
        en.className = 'pcard-en';
        en.textContent = p.en;
        card.appendChild(ko);
        card.appendChild(rom);
        card.appendChild(en);
        grid.appendChild(card);
      });
      block.appendChild(grid);
      host.appendChild(block);
    });
  }

  function renderTips() {
    var host = $('tips');
    if (!host) return;
    host.textContent = '';
    C.TRANSPORT_TIPS.forEach(function (tip) {
      var d = document.createElement('details');
      var s = document.createElement('summary');
      s.textContent = state.lang === 'en' ? tip.titleEn : tip.titleKo;
      d.appendChild(s);
      var body = document.createElement('div');
      body.className = 'body';
      var ul = document.createElement('ul');
      (state.lang === 'en' ? tip.linesEn : tip.linesKo).forEach(function (line) {
        var li = document.createElement('li');
        li.textContent = line;
        ul.appendChild(li);
      });
      body.appendChild(ul);
      d.appendChild(body);
      host.appendChild(d);
    });
  }

  function renderKit() {
    var name = $('kit-name');
    if (name) name.textContent = state.lang === 'en' ? C.KIT.nameEn : C.KIT.nameKo;
    var price = $('kit-price');
    if (price) price.textContent = '$' + C.KIT.priceUsd.toFixed(2);
    var host = $('kit-contents');
    if (host) {
      host.textContent = '';
      (state.lang === 'en' ? C.KIT.contentsEn : C.KIT.contentsKo).forEach(function (line) {
        var li = document.createElement('li');
        li.textContent = line;
        host.appendChild(li);
      });
    }
    var status = $('kit-status');
    if (status) status.textContent = T('kit.status');
  }

  function renderPartners() {
    var host = $('partner-list');
    if (!host) return;
    host.textContent = '';
    var dest = C.destinationOf(state.trip);
    C.PARTNERS.forEach(function (p) {
      var card = document.createElement('div');
      card.className = 'partner';
      card.setAttribute('data-status', p.status);
      var top = document.createElement('div');
      top.className = 'partner-top';
      var name = document.createElement('b');
      name.textContent = p.name;
      var chip = document.createElement('span');
      chip.className = 'chip ' + (p.status === 'active' ? 'on' : 'wait');
      chip.textContent = p.status === 'active'
        ? (state.lang === 'en' ? 'Affiliate active' : '제휴 연결됨')
        : (state.lang === 'en' ? 'Affiliate pending' : '제휴 승인 전');
      top.appendChild(name);
      top.appendChild(chip);

      var note = document.createElement('p');
      note.className = 'small muted';
      note.textContent = p.status === 'active'
        ? (state.lang === 'en'
          ? 'Links from this planner carry our affiliate ID; the price you pay is the same.'
          : '이 플래너에서 나가는 링크에 제휴 ID가 붙습니다. 결제 금액은 같습니다.')
        : (state.lang === 'en'
          ? 'We have not been approved as an affiliate yet, so we link to the official site with no tracking and no commission.'
          : '아직 제휴 승인 전이라, 추적·수수료 없는 공식 사이트로만 연결합니다. 승인 뒤에 이 자리에 제휴 링크가 들어갑니다.');

      var row = document.createElement('div');
      row.className = 'partner-links';

      var stay = p.kind === 'stay';
      var link = document.createElement('a');
      link.className = 'btn sm ghost';
      link.href = (p.status === 'active' ? C.partnerLink(p, '', state.lang) : null) || p.home;
      link.rel = p.status === 'active' ? 'sponsored noopener' : 'noopener';
      link.textContent = p.status === 'active'
        ? T(stay ? 'partner.browseStay' : 'partner.browseTour', { name: p.name })
        : p.name + (state.lang === 'en' ? ' official site ↗' : ' 공식 사이트 ↗');
      row.appendChild(link);

      /* 승인된 곳은 여행 목적지로 바로 검색해 줍니다 — "제주 3박 4일" → 제주 검색.
         도시 ID 표가 있는 파트너(Trip.com)는 표에 있는 목적지만 걸고, 모르는 목적지는
         목적지 없이 첫 화면으로 보냅니다(없는 검색 결과로 보내지 않음). */
      if (p.status === 'active') {
        var searchDest = dest && (!p.cityIds || C.cityIdOf(p, dest)) ? dest : '';
        var search = document.createElement('a');
        search.className = 'btn sm';
        search.href = C.partnerLink(p, searchDest, state.lang) || p.home;
        search.rel = 'sponsored noopener';
        search.textContent = searchDest
          ? T(stay ? 'partner.staySearch' : 'partner.search', { q: searchDest })
          : T(stay ? 'partner.staySearchNone' : 'partner.searchNone');
        row.appendChild(search);
      }

      card.appendChild(top);
      card.appendChild(note);
      card.appendChild(row);
      host.appendChild(card);
    });
  }

  /* ------------------------------------------------------------------ 전체 */
  function renderAll() {
    renderMeta();
    fillDaySelect();
    renderDays();
    renderBudget();
    renderChecklist();
    renderCards();
    renderTips();
    renderKit();
    renderPartners();
    renderStorageNote();
    renderSampleBar();
    setFormMode(state.editingId ? 'edit' : 'add');
  }

  /* ------------------------------------------------------------------ 탭 */
  function showTab(name) {
    var tabs = document.querySelectorAll('[data-tab]');
    for (var i = 0; i < tabs.length; i += 1) {
      var btn = tabs[i];
      var on = btn.getAttribute('data-tab') === name;
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
      btn.classList.toggle('on', on);
    }
    var panels = ['planner', 'budget', 'check', 'korea', 'data'];
    panels.forEach(function (p) {
      var el = $('panel-' + p);
      if (el) el.hidden = p !== name;
    });
  }

  /* --------------------------------------------------------------- 카드 크게 */
  var currentCard = null;
  function openCard(id) {
    var p = C.PHRASES.filter(function (x) { return x.id === id; })[0];
    if (!p) return;
    currentCard = p;
    var modal = $('card-modal');
    if (!modal) return;
    $('card-modal-ko').textContent = p.ko;
    $('card-modal-rom').textContent = p.rom;
    $('card-modal-en').textContent = p.en;
    $('card-modal-cue').textContent = p.cue;
    $('card-modal-reply').textContent = p.reply;
    modal.hidden = false;
    modal.classList.add('on');
    var close = $('card-close');
    if (close && close.focus) close.focus();
  }

  function closeCard() {
    var modal = $('card-modal');
    if (!modal) return;
    modal.hidden = true;
    modal.classList.remove('on');
    currentCard = null;
  }

  function speakCard() {
    if (!currentCard) return;
    try {
      if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) {
        toast(state.lang === 'en' ? 'This browser cannot read text aloud.' : '이 브라우저는 음성 읽기를 지원하지 않습니다.', true);
        return;
      }
      window.speechSynthesis.cancel();
      var u = new window.SpeechSynthesisUtterance(currentCard.ko);
      u.lang = 'ko-KR';
      u.rate = 0.9;
      window.speechSynthesis.speak(u);
    } catch (e) {
      toast(state.lang === 'en' ? 'Could not play audio.' : '소리를 재생하지 못했습니다.', true);
    }
  }

  /* --------------------------------------------------------------- 파일 입출력 */
  function doExport() {
    var text = C.exportJSON(state.trip);
    var name = C.exportFileName(state.trip);
    try {
      var blob = new Blob([text], { type: 'application/json' });
      if (window.URL && window.URL.createObjectURL) {
        var url = window.URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = name;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(function () { window.URL.revokeObjectURL(url); }, 2000);
      } else {
        throw new Error('no-blob');
      }
    } catch (e) {
      var box = $('import-text');
      if (box) box.value = text;
      toast(T('toast.exported') + ' (textarea)');
      return;
    }
    toast(T('toast.exported'));
  }

  function applyImported(trip) {
    state.trip = trip;
    if (!state.trip.checklist.length) state.trip.checklist = C.makeChecklist(state.lang);
    save();
    clearItemForm();
    renderAll();
  }

  function doImportText(text) {
    var res = C.importJSON(text);
    if (!res.ok) {
      toast(T('err.import') + ' — ' + T('err.' + res.error), true);
      return false;
    }
    state.sampleActive = false;
    state.sampleSignature = '';
    writeSampleMark(false);
    applyImported(res.trip);
    renderSampleBar();
    toast(T('toast.imported'));
    return true;
  }

  /* ------------------------------------------------------------------ 연결 */
  function bind() {
    var meta = $('trip-form');
    if (meta) {
      meta.addEventListener('input', function (ev) {
        var id = ev.target && ev.target.id;
        if (id === 'trip-name') { state.trip.name = C.str(ev.target.value, 60); renderMeta(); save(); }
        else if (id === 'trip-start') {
          if (C.setStartDate(state.trip, ev.target.value)) { renderMeta(); renderDays(); fillDaySelect(); save(); }
        }
      });
      meta.addEventListener('change', function (ev) {
        var id = ev.target && ev.target.id;
        if (id === 'trip-days') {
          var want = C.num(ev.target.value);
          var res = C.setDayCount(state.trip, want);
          if (!res.ok) {
            ev.target.value = String(state.trip.days.length);
            toast(T('toast.daysBlocked', { n: res.blockedItems }), true);
            return;
          }
          save(); renderAll();
        } else if (id === 'trip-travellers') {
          state.trip.travellers = C.clampInt(ev.target.value, 1, 20, 1);
          save(); renderMeta(); renderBudget();
        } else if (id === 'trip-budget') {
          state.trip.budget = Math.max(0, C.num(ev.target.value));
          save(); renderBudget();
        } else if (id === 'trip-currency') {
          var next = ev.target.value;
          if (C.CURRENCY[next] && next !== state.trip.baseCurrency) {
            // 예산은 기준 통화로 적힌 숫자입니다. 통화를 바꾸면 그 금액을 환산합니다.
            state.trip.budget = C.convert(state.trip.budget, state.trip.baseCurrency, next, state.trip.rates);
            state.trip.baseCurrency = next;
          }
          save(); renderAll();
        }
      });
      meta.addEventListener('submit', function (ev) { ev.preventDefault(); save(); });
    }

    var itemForm = $('item-form');
    if (itemForm) itemForm.addEventListener('submit', submitItem);
    var cancel = $('item-cancel');
    if (cancel) cancel.addEventListener('click', function () { clearItemForm(); renderDays(); closeItemForm(); });

    var dayList = $('day-list');
    if (dayList) {
      dayList.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('[data-act]') : null;
        if (!btn) return;
        var dayEl = btn.closest('[data-day]');
        if (!dayEl) return;
        var dayIndex = Number(dayEl.getAttribute('data-day'));
        var act = btn.getAttribute('data-act');
        if (act === 'add') {
          clearItemForm();
          openItemForm(dayIndex);
          var title = $('item-title');
          if (title && title.focus) title.focus();
        } else if (act === 'sort') {
          C.sortDayByTime(state.trip, dayIndex);
          save(); renderDays();
        } else {
          var row = btn.closest('[data-id]');
          if (!row) return;
          var id = row.getAttribute('data-id');
          if (act === 'up' || act === 'down') {
            C.moveItem(state.trip, dayIndex, id, act === 'up' ? -1 : 1);
            save(); renderDays();
          } else if (act === 'edit') {
            editItem(dayIndex, id);
          } else if (act === 'del') {
            C.deleteItem(state.trip, dayIndex, id);
            save(); renderDays(); renderBudget();
            toast(T('toast.deleted'));
          }
        }
      });
    }

    ['rate-usd', 'rate-jpy'].forEach(function (id) {
      var el = $(id);
      if (!el) return;
      el.addEventListener('change', function () {
        var v = C.num(el.value);
        if (v > 0) {
          if (id === 'rate-usd') state.trip.rates.USD = v;
          else state.trip.rates.JPY = v;
          state.trip.rates = C.normalizeRates(state.trip.rates);
          save(); renderAll();
        } else {
          renderBudget();
        }
      });
    });

    var expForm = $('expense-form');
    if (expForm) {
      expForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var title = $('expense-title').value;
        var amount = C.num($('expense-amount').value);
        if (!String(title).trim()) { toast(T('toast.needTitle'), true); return; }
        if (amount <= 0) { toast(T('toast.needAmount'), true); return; }
        state.trip.expenses.push({
          id: C.uid('e'),
          title: C.str(title, 80),
          amount: amount,
          currency: $('expense-currency').value,
          cat: $('expense-cat').value
        });
        $('expense-title').value = '';
        $('expense-amount').value = '';
        save(); renderBudget();
        toast(T('toast.added'));
      });
    }

    var expList = $('expense-list');
    if (expList) {
      expList.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('[data-act="del-exp"]') : null;
        if (!btn) return;
        var row = btn.closest('[data-id]');
        if (!row) return;
        var id = row.getAttribute('data-id');
        state.trip.expenses = state.trip.expenses.filter(function (x) { return x.id !== id; });
        save(); renderBudget();
        toast(T('toast.deleted'));
      });
    }

    ['dutch-amount', 'dutch-people', 'dutch-currency'].forEach(function (id) {
      var el = $(id);
      if (el) {
        el.addEventListener('input', renderDutch);
        el.addEventListener('change', renderDutch);
      }
    });
    var dutchFill = $('dutch-fill');
    if (dutchFill) {
      dutchFill.addEventListener('click', function () {
        $('dutch-amount').value = '';
        renderDutch();
      });
    }

    var checkForm = $('check-form');
    if (checkForm) {
      checkForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var input = $('check-input');
        if (!String(input.value).trim()) { toast(T('toast.needCheck'), true); return; }
        C.addCheck(state.trip, input.value);
        input.value = '';
        save(); renderChecklist();
      });
    }
    var checkList = $('check-list');
    if (checkList) {
      checkList.addEventListener('change', function (ev) {
        var el = ev.target;
        if (!el || el.getAttribute('data-act') !== 'toggle') return;
        var row = el.closest('[data-id]');
        if (!row) return;
        C.toggleCheck(state.trip, row.getAttribute('data-id'));
        save(); renderChecklist();
      });
      checkList.addEventListener('click', function (ev) {
        var btn = ev.target.closest ? ev.target.closest('[data-act="del-check"]') : null;
        if (!btn) return;
        var row = btn.closest('[data-id]');
        if (!row) return;
        C.deleteCheck(state.trip, row.getAttribute('data-id'));
        save(); renderChecklist();
      });
    }
    var refill = $('check-refill');
    if (refill) {
      refill.addEventListener('click', function () {
        var n = C.fillPresets(state.trip, state.lang);
        save(); renderChecklist();
        toast(n ? T('check.filled', { n: n }) : T('check.filled', { n: 0 }));
      });
    }

    var cards = $('cards');
    if (cards) {
      cards.addEventListener('click', function (ev) {
        var card = ev.target.closest ? ev.target.closest('.pcard') : null;
        if (card) openCard(card.getAttribute('data-id'));
      });
    }
    var cardClose = $('card-close');
    if (cardClose) cardClose.addEventListener('click', closeCard);
    var cardSpeak = $('card-speak');
    if (cardSpeak) cardSpeak.addEventListener('click', speakCard);
    var modal = $('card-modal');
    if (modal) {
      modal.addEventListener('click', function (ev) { if (ev.target === modal) closeCard(); });
    }
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') closeCard();
    });

    var tabs = document.querySelectorAll('[data-tab]');
    for (var i = 0; i < tabs.length; i += 1) {
      tabs[i].addEventListener('click', function (ev) {
        showTab(ev.currentTarget.getAttribute('data-tab'));
      });
    }

    var ko = $('lang-ko'); if (ko) ko.addEventListener('click', function () { setLang('ko'); });
    var en = $('lang-en'); if (en) en.addEventListener('click', function () { setLang('en'); });

    var exportBtn = $('export-btn');
    if (exportBtn) exportBtn.addEventListener('click', doExport);

    var importBtn = $('import-btn');
    if (importBtn) importBtn.addEventListener('click', function () {
      doImportText($('import-text').value);
    });
    var importFile = $('import-file');
    if (importFile) {
      importFile.addEventListener('change', function () {
        var file = importFile.files && importFile.files[0];
        if (!file) return;
        var reader = new FileReader();
        reader.onload = function () { doImportText(String(reader.result || '')); };
        reader.onerror = function () { toast(T('err.import'), true); };
        reader.readAsText(file);
      });
    }
    var demo = $('demo-btn');
    if (demo) {
      demo.addEventListener('click', function () {
        var sample = C.sampleTrip(state.lang);
        state.sampleActive = true;
        state.sampleSignature = C.tripSignature(sample);
        writeSampleMark(true);
        applyImported(sample);
        renderSampleBar();
        toast(T('toast.demo'));
        showTab('planner');
      });
    }

    var sampleReset = $('sample-reset');
    if (sampleReset) sampleReset.addEventListener('click', startFreshTrip);
    var sampleKeep = $('sample-keep');
    if (sampleKeep) sampleKeep.addEventListener('click', keepSample);
    var wipe = $('wipe-btn');
    if (wipe) {
      wipe.addEventListener('click', function () {
        if (!state.wipeArmed) {
          state.wipeArmed = true;
          wipe.classList.add('armed');
          wipe.textContent = T('data.wipeConfirm');
          return;
        }
        state.wipeArmed = false;
        wipe.classList.remove('armed');
        wipe.textContent = T('data.wipe');
        var fresh = C.createTrip({ days: 3, travellers: 1 });
        fresh.checklist = C.makeChecklist(state.lang);
        state.sampleActive = false;
        state.sampleSignature = '';
        writeSampleMark(false);
        applyImported(fresh);
        renderSampleBar();
        toast(T('toast.wiped'));
        showTab('planner');
      });
    }
  }

  /* ------------------------------------------------------------------ 설치 */
  function setupInstall() {
    var btn = $('install-btn');
    var deferred = null;
    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      deferred = ev;
      if (btn) {
        btn.hidden = false;
        btn.addEventListener('click', function () {
          if (!deferred) return;
          deferred.prompt();
          deferred = null;
          btn.hidden = true;
        }, { once: true });
      }
    });
    window.addEventListener('appinstalled', function () {
      if (btn) btn.hidden = true;
    });
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches && btn) {
      btn.hidden = true;
    }
  }

  function registerServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    var ok = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (!ok) return;
    try {
      navigator.serviceWorker.register('sw.js', { scope: './' }).catch(function () { /* 오프라인 캐시 없이도 동작 */ });
    } catch (e) { /* 무시 */ }
  }

  /* ------------------------------------------------------------------ 시작 */
  function init() {
    state.lang = readLang();
    state.trip = loadTrip();
    if (state.sampleActive) state.sampleSignature = C.tripSignature(state.trip);
    captureKo();
    bind();
    applyLangToStatic();
    renderAll();
    showTab('planner');
    setFormMode('add');
    setupInstall();
    registerServiceWorker();
    save();
  }

  window.TripPlannerUI = {
    state: state,
    render: renderAll,
    setLang: setLang,
    showTab: showTab,
    save: save,
    exportJSON: function () { return C.exportJSON(state.trip); },
    importText: doImportText
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
