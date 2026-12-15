/* ==========================================================================
   여행 토탈 플래너 — 로직 (일정·예산·정산·체크리스트·생존 카드·백업)
   --------------------------------------------------------------------------
   이 파일은 브라우저(window.TripCore)와 Node(module.exports) 양쪽에서 씁니다.
   화면 없이도 검증할 수 있도록 계산·정규화·가져오기는 전부 여기에 둡니다.

   설계 원칙
   · 서버·로그인 없음. 모든 데이터는 브라우저 localStorage 에만 있습니다.
   · 금액은 통화별 최소 단위로 반올림해 계산합니다(KRW·JPY 0자리, USD 2자리).
   · 저장 파일(JSON)은 반드시 sanitizeTrip()을 거쳐 들여옵니다.
     길이·개수·숫자 범위를 잘라 악의적이거나 깨진 파일이 화면을 망가뜨리지 않게 합니다.
   · 제휴 링크는 '설정 구조'만 둡니다. status 가 'active' 가 아니면 링크를 만들지
     않습니다(승인 전 허위 제휴 링크 금지). affiliate_guide.md 참고.
   ========================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var STORAGE_KEY = 'keulmae.trip.v1';
  /* 첫 방문 예시 여행을 보여 주고 있다는 표시(값 '1'). 사용자가 고치거나 비우면 지웁니다. */
  var SAMPLE_KEY = 'keulmae.trip.sample';
  var MAX_JSON = 2000000; // 2MB — localStorage 한도 안쪽

  var CATEGORIES = ['stay', 'food', 'sight', 'move', 'etc'];

  var CURRENCY = {
    KRW: { code: 'KRW', symbol: '₩', decimals: 0, locale: 'ko-KR', label: '대한민국 원' },
    USD: { code: 'USD', symbol: '$', decimals: 2, locale: 'en-US', label: 'US Dollar' },
    JPY: { code: 'JPY', symbol: '¥', decimals: 0, locale: 'ja-JP', label: '日本円' }
  };
  var CURRENCY_CODES = ['KRW', 'USD', 'JPY'];

  /* ---------------------------------------------------------------- 기본값 */
  /* 환율은 '1단위 = 몇 원'입니다. 실시간 시세가 아니라 사용자가 고치는 기본값입니다. */
  function defaultRates() {
    return { KRW: 1, USD: 1400, JPY: 9.2 };
  }

  /* ------------------------------------------------------------ 작은 도구들 */
  function uid(prefix) {
    return (prefix || 'x') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function nowISO() { return new Date().toISOString(); }

  function isISODate(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !!parseISO(s);
  }

  function parseISO(s) {
    if (typeof s !== 'string') return null;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    var t = Date.UTC(y, mo - 1, d);
    var back = new Date(t);
    if (back.getUTCMonth() + 1 !== mo || back.getUTCDate() !== d) return null;
    return { y: y, m: mo, d: d };
  }

  function addDays(iso, n) {
    var p = parseISO(iso) || parseISO(todayISO());
    var t = Date.UTC(p.y, p.m - 1, p.d) + (Number(n) || 0) * 86400000;
    var d = new Date(t);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  var WEEK_KO = ['일', '월', '화', '수', '목', '금', '토'];
  var WEEK_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var MONTH_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  function weekday(iso, lang) {
    var p = parseISO(iso);
    if (!p) return '';
    var w = new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
    return (lang === 'en' ? WEEK_EN : WEEK_KO)[w];
  }

  /** '12/21 (일)' / 'Dec 21 (Sun)' */
  function formatDate(iso, lang) {
    var p = parseISO(iso);
    if (!p) return '';
    if (lang === 'en') return MONTH_EN[p.m - 1] + ' ' + p.d + ' (' + weekday(iso, 'en') + ')';
    return p.m + '/' + p.d + ' (' + weekday(iso, 'ko') + ')';
  }

  /** '2026.12.21 (월)' — 파일 이름·머리말용 */
  function formatLongDate(iso, lang) {
    var p = parseISO(iso);
    if (!p) return '';
    if (lang === 'en') return MONTH_EN[p.m - 1] + ' ' + p.d + ', ' + p.y;
    return p.y + '.' + pad2(p.m) + '.' + pad2(p.d) + ' (' + weekday(iso, 'ko') + ')';
  }

  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : 0;
    var s = String(v == null ? '' : v).replace(/[^0-9.\-]/g, '');
    if (!s || s === '-' || s === '.') return 0;
    var n = Number(s);
    return isFinite(n) ? n : 0;
  }

  function clampInt(v, min, max, fallback) {
    var n = Math.floor(num(v));
    if (!isFinite(n) || n === 0) n = fallback != null ? fallback : min;
    if (n < min) n = min;
    if (n > max) n = max;
    return n;
  }

  function str(v, max) {
    var s = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
    if (max && s.length > max) s = s.slice(0, max);
    return s;
  }

  function clampTime(v) {
    var s = String(v == null ? '' : v).trim();
    if (!s) return '';
    var m = /^(\d{1,2}):(\d{1,2})$/.exec(s);
    if (!m) return '';
    var h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return '';
    return pad2(h) + ':' + pad2(mi);
  }

  function timeMinutes(t) {
    var m = /^(\d{2}):(\d{2})$/.exec(t || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : 9999;
  }

  /* --------------------------------------------------------------- 통화 계산 */
  function curInfo(code) { return CURRENCY[code] || CURRENCY.KRW; }

  function roundMoney(amount, code) {
    var d = curInfo(code).decimals;
    var f = Math.pow(10, d);
    var n = num(amount);
    return Math.round(n * f) / f;
  }

  function formatMoney(amount, code) {
    var info = curInfo(code);
    var v = roundMoney(amount, info.code);
    var neg = v < 0;
    var body;
    try {
      body = Math.abs(v).toLocaleString(info.locale, {
        minimumFractionDigits: info.decimals,
        maximumFractionDigits: info.decimals
      });
    } catch (e) {
      body = Math.abs(v).toFixed(info.decimals);
    }
    /* -₩35,000 처럼 부호를 기호 앞에 둡니다. */
    return (neg ? '-' : '') + info.symbol + body;
  }

  /** 지수 표기 없이 짧게 (그래프 라벨용) */
  function formatCompact(amount, code) {
    var v = Math.abs(num(amount));
    if (v >= 1000000 && code === 'KRW') return Math.round(v / 10000) + '만';
    return formatMoney(amount, code);
  }

  function normalizeRates(rates) {
    var out = defaultRates();
    if (rates && typeof rates === 'object') {
      for (var i = 0; i < CURRENCY_CODES.length; i += 1) {
        var c = CURRENCY_CODES[i];
        var r = num(rates[c]);
        if (c === 'KRW') { out.KRW = 1; continue; }
        if (r > 0 && r < 1e6) out[c] = r;
      }
    }
    out.KRW = 1;
    return out;
  }

  function convert(amount, from, to, rates) {
    var r = normalizeRates(rates);
    var a = num(amount);
    var f = r[from] != null ? r[from] : 0;
    var t = r[to] != null ? r[to] : 0;
    if (!f || !t) return 0;
    return roundMoney((a * f) / t, to);
  }

  function sumBase(entries, base, rates) {
    var total = 0;
    for (var i = 0; i < (entries || []).length; i += 1) {
      var e = entries[i] || {};
      total += convert(e.amount, e.currency || base, base, rates);
    }
    return roundMoney(total, base);
  }

  /* ------------------------------------------------------------------ 여행 */
  function createTrip(opts) {
    opts = opts || {};
    var dayCount = clampInt(opts.days, 1, 30, 3);
    var trip = {
      version: VERSION,
      id: opts.id || uid('t'),
      name: str(opts.name, 60) || '',
      startDate: isISODate(opts.startDate) ? opts.startDate : todayISO(),
      travellers: clampInt(opts.travellers, 1, 20, 1),
      baseCurrency: CURRENCY[opts.baseCurrency] ? opts.baseCurrency : 'KRW',
      budget: Math.max(0, num(opts.budget)),
      rates: normalizeRates(opts.rates),
      days: [],
      expenses: [],
      checklist: [],
      updatedAt: nowISO()
    };
    for (var i = 0; i < dayCount; i += 1) trip.days.push({ id: uid('d'), items: [] });
    return trip;
  }

  function dayDate(trip, index) { return addDays(trip.startDate, index); }

  function dayItemCount(trip, index) {
    var day = trip && trip.days ? trip.days[index] : null;
    return day && day.items ? day.items.length : 0;
  }

  /** 일수 조정. 줄이려는 마지막 날들에 일정이 있으면 거부합니다(데이터 보호). */
  function setDayCount(trip, count) {
    var n = clampInt(count, 1, 30, (trip && trip.days ? trip.days.length : 1));
    var cur = trip.days.length;
    if (n === cur) return { ok: true, trip: trip, changed: false };
    if (n > cur) {
      for (var i = cur; i < n; i += 1) trip.days.push({ id: uid('d'), items: [] });
      trip.updatedAt = nowISO();
      return { ok: true, trip: trip, changed: true };
    }
    var blockedItems = 0;
    for (var j = n; j < cur; j += 1) blockedItems += trip.days[j].items.length;
    if (blockedItems > 0) {
      return { ok: false, error: 'days_have_items', blockedItems: blockedItems, trip: trip };
    }
    trip.days = trip.days.slice(0, n);
    trip.updatedAt = nowISO();
    return { ok: true, trip: trip, changed: true };
  }

  function setStartDate(trip, iso) {
    if (!isISODate(iso)) return false;
    trip.startDate = iso;
    trip.updatedAt = nowISO();
    return true;
  }

  function newItem(patch) {
    patch = patch || {};
    return {
      id: patch.id || uid('i'),
      time: clampTime(patch.time),
      cat: CATEGORIES.indexOf(patch.cat) >= 0 ? patch.cat : 'sight',
      title: str(patch.title, 120).trim(),
      place: str(patch.place, 120),
      address: str(patch.address, 200),
      booking: str(patch.booking, 60),
      cost: Math.min(Math.max(0, num(patch.cost)), 1e12),
      currency: CURRENCY[patch.currency] ? patch.currency : 'KRW',
      memo: str(patch.memo, 300),
      done: !!patch.done
    };
  }

  function findItem(trip, dayIndex, itemId) {
    var day = trip.days[dayIndex];
    if (!day) return null;
    for (var i = 0; i < day.items.length; i += 1) if (day.items[i].id === itemId) return day.items[i];
    return null;
  }

  /** 일정 추가 — 제목이 비면 추가하지 않습니다. */
  function addItem(trip, dayIndex, patch) {
    if (!trip || !trip.days[dayIndex]) return null;
    var item = newItem(patch);
    if (!item.title) return null;
    trip.days[dayIndex].items.push(item);
    trip.updatedAt = nowISO();
    return item;
  }

  function updateItem(trip, dayIndex, itemId, patch) {
    var item = findItem(trip, dayIndex, itemId);
    if (!item) return null;
    patch = patch || {};
    if (patch.title != null) {
      var nextTitle = str(patch.title, 120).trim();
      if (!nextTitle) return null; // 제목을 비우는 수정은 거부(원래 값 유지)
      item.title = nextTitle;
    }
    if (patch.time != null) item.time = clampTime(patch.time);
    if (patch.cat != null) item.cat = CATEGORIES.indexOf(patch.cat) >= 0 ? patch.cat : item.cat;
    if (patch.place != null) item.place = str(patch.place, 120);
    if (patch.address != null) item.address = str(patch.address, 200);
    if (patch.booking != null) item.booking = str(patch.booking, 60);
    if (patch.cost != null) item.cost = Math.max(0, num(patch.cost));
    if (patch.currency != null) item.currency = CURRENCY[patch.currency] ? patch.currency : item.currency;
    if (patch.memo != null) item.memo = str(patch.memo, 300);
    if (patch.done != null) item.done = !!patch.done;
    trip.updatedAt = nowISO();
    return item;
  }

  function deleteItem(trip, dayIndex, itemId) {
    var day = trip.days[dayIndex];
    if (!day) return false;
    for (var i = 0; i < day.items.length; i += 1) {
      if (day.items[i].id === itemId) {
        day.items.splice(i, 1);
        trip.updatedAt = nowISO();
        return true;
      }
    }
    return false;
  }

  /** 같은 날 안에서 순서 바꾸기. dir 은 -1(위) / +1(아래). */
  function moveItem(trip, dayIndex, itemId, dir) {
    var day = trip.days[dayIndex];
    if (!day) return false;
    var i = -1;
    for (var k = 0; k < day.items.length; k += 1) if (day.items[k].id === itemId) { i = k; break; }
    if (i < 0) return false;
    var j = i + (dir < 0 ? -1 : 1);
    if (j < 0 || j >= day.items.length) return false;
    var tmp = day.items[i];
    day.items[i] = day.items[j];
    day.items[j] = tmp;
    trip.updatedAt = nowISO();
    return true;
  }

  /** 다른 날로 옮기기(그 날의 끝에 붙입니다). */
  function moveItemToDay(trip, fromIndex, itemId, toIndex) {
    if (!trip.days[fromIndex] || !trip.days[toIndex] || fromIndex === toIndex) return false;
    var item = findItem(trip, fromIndex, itemId);
    if (!item) return false;
    deleteItem(trip, fromIndex, itemId);
    trip.days[toIndex].items.push(item);
    trip.updatedAt = nowISO();
    return true;
  }

  /** 하루 안 시간순 정렬 — 시간이 없는 항목은 뒤로. */
  function sortDayByTime(trip, dayIndex) {
    var day = trip.days[dayIndex];
    if (!day) return false;
    day.items.sort(function (a, b) { return timeMinutes(a.time) - timeMinutes(b.time); });
    trip.updatedAt = nowISO();
    return true;
  }

  /* ------------------------------------------------------------------ 예산 */
  function plannedEntries(trip) {
    var out = [];
    for (var d = 0; d < trip.days.length; d += 1) {
      var day = trip.days[d];
      for (var i = 0; i < day.items.length; i += 1) {
        var it = day.items[i];
        out.push({ cat: it.cat, amount: it.cost, currency: it.currency, day: d, id: it.id });
      }
    }
    return out;
  }

  function budgetSummary(trip) {
    var base = trip.baseCurrency || 'KRW';
    var rates = normalizeRates(trip.rates);
    var byCat = {};
    CATEGORIES.forEach(function (c) { byCat[c] = { planned: 0, spent: 0 }; });

    var planned = plannedEntries(trip);
    var plannedTotal = 0;
    planned.forEach(function (e) {
      var v = convert(e.amount, e.currency || base, base, rates);
      plannedTotal += v;
      if (byCat[e.cat]) byCat[e.cat].planned += v;
    });

    var spentTotal = 0;
    (trip.expenses || []).forEach(function (x) {
      var v = convert(x.amount, x.currency || base, base, rates);
      spentTotal += v;
      var c = byCat[x.cat] ? x.cat : 'etc';
      byCat[c].spent += v;
    });

    var budget = Math.max(0, num(trip.budget));
    var rows = CATEGORIES.map(function (c) {
      return {
        cat: c,
        planned: roundMoney(byCat[c].planned, base),
        spent: roundMoney(byCat[c].spent, base)
      };
    });

    return {
      base: base,
      budget: roundMoney(budget, base),
      planned: roundMoney(plannedTotal, base),
      spent: roundMoney(spentTotal, base),
      remaining: roundMoney(budget - spentTotal, base),
      plannedRemaining: roundMoney(budget - plannedTotal, base),
      usedRatio: budget > 0 ? spentTotal / budget : 0,
      plannedRatio: budget > 0 ? plannedTotal / budget : 0,
      overBudget: budget > 0 && spentTotal > budget,
      overPlan: budget > 0 && plannedTotal > budget,
      byCategory: rows,
      days: trip.days.length,
      perPersonPerDay: trip.days.length && trip.travellers
        ? roundMoney(plannedTotal / trip.days.length / trip.travellers, base)
        : 0
    };
  }

  /** 1/N 더치페이 — 최소 단위로 나누고 나머지를 앞사람에게 1단위씩 붙입니다. */
  function dutch(total, people, currency) {
    var code = CURRENCY[currency] ? currency : 'KRW';
    var n = clampInt(people, 1, 50, 1);
    var d = curInfo(code).decimals;
    var f = Math.pow(10, d);
    var minor = Math.round(Math.max(0, num(total)) * f);
    var baseMinor = Math.floor(minor / n);
    var restMinor = minor - baseMinor * n;
    var shares = [];
    for (var i = 0; i < n; i += 1) shares.push((baseMinor + (i < restMinor ? 1 : 0)) / f);
    return {
      currency: code,
      people: n,
      total: minor / f,
      per: baseMinor / f,
      remainder: restMinor / f,
      shares: shares
    };
  }

  /* ------------------------------------------------------------- 체크리스트 */
  var CHECKLIST_PRESETS = [
    { key: 'passport', ko: '여권 (유효기간 6개월 이상)', en: 'Passport (6+ months valid)' },
    { key: 'visa', ko: '비자·K-ETA·전자입국신고 확인', en: 'Visa / K-ETA / e-Arrival Card' },
    { key: 'ticket', ko: '항공권·탑승권 (모바일 저장)', en: 'Flight ticket / boarding pass saved' },
    { key: 'insurance', ko: '여행자보험 가입·증서 사진', en: 'Travel insurance + photo of policy' },
    { key: 'sim', ko: '유심·eSIM 또는 로밍', en: 'SIM / eSIM / roaming' },
    { key: 'adapter', ko: '전원 어댑터 (한국 C·F형 220V)', en: 'Power adapter (Korea type C/F, 220V)' },
    { key: 'battery', ko: '보조배터리 (기내 반입 100Wh 이하)', en: 'Power bank (under 100Wh, carry-on)' },
    { key: 'card', ko: '카드·현금 (소액권 섞어서)', en: 'Cards + some cash in small notes' },
    { key: 'meds', ko: '상비약·처방약 (영문 처방전)', en: 'Medicines + English prescription' },
    { key: 'copy', ko: '여권 사본·얼굴 사진', en: 'Passport copy + ID photo' },
    { key: 'booking', ko: '숙소·투어 예약 확인서', en: 'Hotel / tour confirmation' },
    { key: 'transit', ko: '교통카드 (티머니) 준비·충전', en: 'Transit card (T-money) ready + loaded' },
    { key: 'clothes', ko: '계절 옷·우산', en: 'Seasonal clothes + umbrella' },
    { key: 'charger', ko: '충전기·케이블', en: 'Charger + cable' }
  ];

  function makeChecklist(lang) {
    var useEn = lang === 'en';
    return CHECKLIST_PRESETS.map(function (p) {
      return { id: uid('c'), key: p.key, text: useEn ? p.en : p.ko, done: false, preset: true };
    });
  }

  function addCheck(trip, text) {
    var s = str(text, 120).trim();
    if (!s) return null;
    var item = { id: uid('c'), key: '', text: s, done: false, preset: false };
    trip.checklist.push(item);
    trip.updatedAt = nowISO();
    return item;
  }

  function toggleCheck(trip, id) {
    for (var i = 0; i < trip.checklist.length; i += 1) {
      if (trip.checklist[i].id === id) {
        trip.checklist[i].done = !trip.checklist[i].done;
        trip.updatedAt = nowISO();
        return trip.checklist[i];
      }
    }
    return null;
  }

  function deleteCheck(trip, id) {
    for (var i = 0; i < trip.checklist.length; i += 1) {
      if (trip.checklist[i].id === id) {
        trip.checklist.splice(i, 1);
        trip.updatedAt = nowISO();
        return true;
      }
    }
    return false;
  }

  /** 프리셋을 다시 채웁니다. 이미 있는 프리셋(key)은 건드리지 않습니다. */
  function fillPresets(trip, lang) {
    var have = {};
    trip.checklist.forEach(function (c) { if (c.key) have[c.key] = true; });
    var added = 0;
    makeChecklist(lang).forEach(function (c) {
      if (have[c.key]) return;
      var preset = CHECKLIST_PRESETS.filter(function (p) { return p.key === c.key; })[0];
      if (preset) { c.text = lang === 'en' ? preset.en : preset.ko; }
      trip.checklist.push(c);
      added += 1;
    });
    if (added) trip.updatedAt = nowISO();
    return added;
  }

  function checklistProgress(items) {
    var total = (items || []).length;
    var done = (items || []).filter(function (c) { return c.done; }).length;
    return { done: done, total: total, pct: total ? Math.round((done / total) * 100) : 0 };
  }

  /* ------------------------------------------------------- 방한 생존 카드 */
  /* 문구는 studio/us_product_2 의 포인팅 카드(2026-12 제작)에서 가져왔습니다. */
  var PHRASES = [
    { id: 'p_table', group: 'food', ko: '두 명이요', rom: 'du myeong-i-yo', en: 'A table for two, please.',
      cue: 'Hold up two fingers. One person: 한 명이요 (han myeong-i-yo).', reply: '네, 이쪽으로 — this way' },
    { id: 'p_order', group: 'food', ko: '이거 주세요', rom: 'igeo juseyo', en: 'This one, please.',
      cue: 'Point at the menu photo or the next table’s plate.', reply: '네, 잠시만요 — one moment' },
    { id: 'p_bill', group: 'food', ko: '계산해 주세요', rom: 'gyesanhae juseyo', en: 'The bill, please.',
      cue: 'At a counter, just say 계산 (gyesan). Pay at the till.', reply: '네, 여기요 — here you are' },
    { id: 'p_card', group: 'food', ko: '카드로 될까요?', rom: 'kadeuro doelkkayo?', en: 'Can I pay by card?',
      cue: 'If no: 현금으로 할게요 (hyeongeumeuro halgeyo) — I’ll pay cash.', reply: '네, 가능합니다 — yes, that works' },
    { id: 'p_water', group: 'food', ko: '물 주세요', rom: 'mul juseyo', en: 'Water, please.',
      cue: 'Most restaurants give free water and side dishes (반찬).', reply: '네, 여기 있어요 — here you are' },
    { id: 'p_mild', group: 'food', ko: '안 맵게 해주세요', rom: 'an maepge haejuseyo', en: 'Not spicy, please.',
      cue: '“Mild” can still be spicy. Add: 아주 안 맵게 (very mild). Also written 맵지 않게.', reply: '덜 맵게 해드릴게요 — I’ll make it milder' },
    { id: 'p_pork', group: 'food', ko: '돼지고기 빼주세요', rom: 'dwaejigogi ppaejuseyo', en: 'No pork, please.',
      cue: 'Beef: 소고기, seafood: 해산물. Soup base often hides pork.', reply: '네, 빼드릴게요 — I’ll leave it out' },
    { id: 'p_meat', group: 'food', ko: '고기 빼주세요', rom: 'gogi ppaejuseyo', en: 'No meat, please.',
      cue: 'Vegetarian is not common; temple food (사찰음식) always is.', reply: '네, 알겠습니다 — understood' },
    { id: 'p_allergy', group: 'help', ko: '땅콩 알레르기가 있어요', rom: 'ttangkong allereugi-ga isseoyo', en: 'I’m allergic to peanuts.',
      cue: 'Nuts: 견과류, shellfish: 조개류. Show this before ordering, not after.', reply: '알겠습니다. 이건 드시면 안 돼요 — don’t eat this' },
    { id: 'p_taxi', group: 'move', ko: '여기로 가 주세요', rom: 'yeogiro ga juseyo', en: 'Please take me to this address.',
      cue: 'Show the map pin as well — the pin beats the address.', reply: '네, 알겠습니다 — understood' },
    { id: 'p_fare', group: 'move', ko: '얼마예요?', rom: 'eolmayeyo?', en: 'How much is it?',
      cue: 'The meter is the price. Receipt: 영수증 주세요.', reply: '만 원이요 — 10,000 won' },
    { id: 'p_luggage', group: 'move', ko: '짐 맡길 수 있어요?', rom: 'jim matgil su isseoyo?', en: 'Can I leave my luggage here?',
      cue: 'Station locker: 물품보관함. Hotel: 짐 보관.', reply: '네, 맡아 드릴게요 — yes, we’ll keep it' },
    { id: 'p_toilet', group: 'move', ko: '화장실 어디예요?', rom: 'hwajangsil eodiyeyo?', en: 'Where is the toilet?',
      cue: 'Stations and cafés usually have one; convenience stores often do not.', reply: '저쪽이요 — over there' },
    { id: 'p_english', group: 'help', ko: '영어 할 수 있어요?', rom: 'yeongeo hal su isseoyo?', en: 'Can you speak English?',
      cue: 'Ask with a smile first; if the answer is no, the card does the rest.', reply: '조금요 — a little' },
    { id: 'p_doctor', group: 'help', ko: '아파요. 병원에 가야 해요', rom: 'apayo. byeongwone gaya haeyo', en: 'I’m sick. I need to see a doctor.',
      cue: 'Show at a hotel desk or pharmacy; they will point or call.', reply: '어디가 아프세요? — where does it hurt?' },
    { id: 'p_help', group: 'help', ko: '도와주세요', rom: 'dowajuseyo', en: 'Please help me.',
      cue: 'Ambulance 119, police 112. Tourist helpline 1330 has English operators.', reply: '괜찮으세요? — are you okay?' }
  ];

  var PHRASE_GROUPS = ['food', 'move', 'help'];

  /* 2026-12 기준, us_product_2 가이드에서 공식 출처로 확인한 내용입니다. */
  var TRANSPORT_TIPS = [
    {
      id: 'airport',
      titleKo: '공항에서 서울까지',
      titleEn: 'Incheon Airport → Seoul',
      linesKo: [
        'AREX 직통: ₩13,000, 서울역까지 43분, 좌석 지정. B1 매표소·발권기.',
        'AREX 일반(완행): ₩4,750(1터미널) / ₩5,350(2터미널), 59~66분, 티머니로 바로 탑승.',
        '짐이 많으면 공항철도 → 서울역에서 택시로 갈아타는 편이 리무진보다 빠를 때가 많습니다.'
      ],
      linesEn: [
        'AREX Express: ₩13,000, 43 min to Seoul Station, reserved seat. Counter or machine at B1.',
        'AREX all-stop: ₩4,750 (T1) / ₩5,350 (T2), 59–66 min, tap in with T-money.',
        'With heavy bags, AREX to Seoul Station then a taxi often beats the limousine bus.'
      ]
    },
    {
      id: 'tmoney',
      titleKo: '티머니 vs 기후동행카드',
      titleEn: 'T-money vs Climate Card',
      linesKo: [
        '티머니: 편의점에서 카드 ₩3,000 + 충전. 지하철·버스·택시 모두 결제됩니다.',
        '기후동행카드 단기권: 3일 ₩10,000 / 5일 ₩15,000, 서울 지하철·버스 무제한(충전한 날부터 계산).',
        '하루 3회 이상 타면 단기권이 이득. 도착일 저녁에 충전하면 하루를 잃습니다.'
      ],
      linesEn: [
        'T-money: ₩3,000 card at any convenience store, then load cash. Works on subway, bus and taxi.',
        'Climate Card short pass: 3 days ₩10,000 / 5 days ₩15,000, unlimited Seoul subway and bus, counted from the day you load it.',
        'Three or more rides a day makes the pass pay. Loading at 7pm on arrival day wastes a day.'
      ]
    },
    {
      id: 'ktx',
      titleKo: 'KTX·시외버스',
      titleEn: 'KTX and intercity buses',
      linesKo: [
        '2026년 9월 KTX·SRT가 통합되어 한 시스템에서 예약합니다(요금 약 10% 인하).',
        '서울–부산 2시간 18분~2시간 50분, ₩53,400~54,400. 예매는 약 한 달 전부터.',
        '경주는 KTX역이 시내에서 30분 떨어져 있어, 시외버스가 더 편할 때가 있습니다.'
      ],
      linesEn: [
        'KTX and SRT merged in September 2026: one booking system, fares about 10% lower.',
        'Seoul–Busan 2h18–2h50, ₩53,400–54,400. Sales open about a month ahead.',
        'Gyeongju’s KTX station is 30 min out of town; the express bus often wins.'
      ]
    },
    {
      id: 'taxi',
      titleKo: '택시·길찾기',
      titleEn: 'Taxi and directions',
      linesKo: [
        '카드·티머니 모두 됩니다. 미터기가 안 켜지면 “미터기 켜 주세요”.',
        '주소보다 지도 핀을 보여 주세요. 카카오맵·네이버지도 모두 무료입니다.',
        '밤 12시 이후에는 심야 할증이 붙습니다.'
      ],
      linesEn: [
        'Cards and T-money both work. If the meter stays off, say “미터기 켜 주세요”.',
        'Show a map pin, not an address. Kakao Map and Naver Map are free.',
        'After midnight a late-night surcharge applies.'
      ]
    },
    {
      id: 'help',
      titleKo: '급할 때 번호',
      titleEn: 'When something goes wrong',
      linesKo: [
        '119 구급·소방, 112 경찰. 영어 통역이 연결됩니다.',
        '1330 관광 통역 안내(24시간, 영어·일본어·중국어). 길·가게·병원 문의 모두.',
        '여권 분실: 1345 출입국·외국인종합안내센터 → 가까운 경찰서 신고서 먼저.'
      ],
      linesEn: [
        '119 ambulance and fire, 112 police. English interpretation is available.',
        '1330 tourist helpline, 24h, English/Japanese/Chinese — directions, shops, clinics.',
        'Lost passport: report at the nearest police station first, then call 1345 immigration.'
      ]
    },
    {
      id: 'money',
      titleKo: '돈·택스리펀드',
      titleEn: 'Money and tax refunds',
      linesKo: [
        '시장·노점은 현금이 편합니다. 편의점·카페는 카드가 기본.',
        '택스리펀드: 매장에서 여권을 보여 주고 영수증을 받은 뒤 공항 키오스크에서 환급.',
        'ATM은 은행 지점·편의점 안 기계가 영어 메뉴가 있습니다.'
      ],
      linesEn: [
        'Markets and stalls prefer cash; convenience stores and cafés take cards.',
        'Tax refund: show your passport at the shop, keep the receipt, claim at the airport kiosk.',
        'ATMs inside banks and convenience stores have English menus.'
      ]
    }
  ];

  /* --------------------------------------------------- 예약 제휴 '슬롯' 설정
     · Klook — 2026-12-14 제휴 최종 승인(aid=148088, aff_adid=1648289).
       승인된 형식(affiliate.klook.com/redirect?aid=…&aff_adid=…&k_site=대상URL)으로 감싸서 내보냅니다.
     · Trip.com — 2026-12-15 11:27 제휴 승인. Alliance ID 11726226 · Site ID 338403836.
       대시보드가 만들어 준 링크의 추적 파라미터를 그대로 씁니다: `Allianceid` + `SID`(대소문자 유지).
       숙소 목록은 `?keyword=검색어` 가 아니라 **`?city=도시ID`** 로만 결과가 나옵니다
       (keyword 형식은 2026-12-15 실제로 열어 보니 "0 properties found"). 그래서 아래 cityIds 표를 씁니다.
       표에 없는 목적지는 추적된 숙소 첫 화면(searchFallback)으로 보내고, 화면에서는 목적지를 걸지 않은
       버튼으로 보여 줍니다(작동하지 않는 검색인 척하지 않습니다).
     · Agoda — 아직 심사 중(status:'pending'). 승인 전에는 링크를 만들지 않습니다.
     승인되면 affiliateId·param 을 채우고 status:'active' 로 바꾸면 같은 자리에서 링크가 생성됩니다. */
  var PARTNERS = [
    {
      id: 'agoda', name: 'Agoda', kind: 'stay', status: 'pending', affiliateId: '', param: 'tag',
      home: 'https://www.agoda.com/', search: 'https://www.agoda.com/search?text={q}'
    },
    {
      id: 'klook', name: 'Klook', kind: 'tour', status: 'active',
      affiliateId: '148088', affAdId: '1648289',
      redirect: 'https://affiliate.klook.com/redirect',
      home: 'https://www.klook.com/',
      search: 'https://www.klook.com/ko/search/result/?query={q}',
      searchEn: 'https://www.klook.com/search/result/?query={q}'
    },
    {
      id: 'tripcom', name: 'Trip.com', kind: 'stay', status: 'active',
      affiliateId: '11726226', param: 'Allianceid',
      extraParams: [['SID', '338403836'], ['trip_sub1', 'travel_planner'], ['trip_sub3', 'D22217610']],
      home: 'https://www.trip.com/',
      search: 'https://www.trip.com/hotels/list?city={city}',
      searchFallback: 'https://www.trip.com/hotels',
      /** 2026-12-15 Trip.com 제휴 대시보드 링크 생성기에서 발급받은 도시 ID(도시명 소문자·공백 제거 키). */
      cityIds: {
        seoul: 274, '서울': 274,
        jeju: 737, '제주': 737, '제주시': 737, '제주도': 737,
        busan: 253, '부산': 253,
        tokyo: 228, '도쿄': 228,
        osaka: 219, '오사카': 219,
        fukuoka: 248, '후쿠오카': 248,
        bangkok: 359, '방콕': 359,
        danang: 1356, '다낭': 1356,
        taipei: 617, '타이베이': 617
      }
    }
  ];

  /** 목적지 이름에서 Trip.com 도시 ID 를 찾습니다. 모르면 빈 문자열. */
  function cityIdOf(partner, query) {
    if (!partner || !partner.cityIds) return '';
    var key = String(query == null ? '' : query).toLowerCase().replace(/\s+/g, '');
    if (!key) return '';
    if (partner.cityIds[key] != null) return partner.cityIds[key];
    var found = '';
    Object.keys(partner.cityIds).some(function (name) {
      if (name.length > 1 && key.indexOf(name) >= 0) { found = partner.cityIds[name]; return true; }
      return false;
    });
    return found;
  }

  /** 검색어가 있으면 검색 결과 주소, 없으면 공식 홈 주소. */
  function partnerTarget(partner, query, lang) {
    if (!partner) return '';
    var tpl = (lang === 'en' && partner.searchEn) ? partner.searchEn : (partner.search || '');
    if (query && tpl) {
      if (tpl.indexOf('{city}') >= 0) {
        var cid = cityIdOf(partner, str(query, 80));
        if (!cid) return partner.searchFallback || partner.home || '';
        return tpl.split('{city}').join(String(cid));
      }
      if (tpl.indexOf('{q}') >= 0) return tpl.replace('{q}', encodeURIComponent(str(query, 80)));
    }
    return partner.home || '';
  }

  /** 주소에 추적 파라미터를 붙입니다(값이 비면 붙이지 않음). */
  function appendParam(url, name, value) {
    if (!url || !name || value == null || value === '') return url;
    return url + (url.indexOf('?') >= 0 ? '&' : '?') + name + '=' + encodeURIComponent(String(value));
  }

  /** 승인된 파트너만 실제 링크를 만듭니다. 제휴 리다이렉트가 있으면 그 형식으로 감쌉니다. */
  function partnerLink(partner, query, lang) {
    if (!partner || partner.status !== 'active') return null;
    var target = partnerTarget(partner, query, lang);
    if (!target) return null;
    if (partner.redirect && partner.affiliateId) {
      var url = partner.redirect + '?aid=' + encodeURIComponent(partner.affiliateId);
      if (partner.affAdId) url += '&aff_adid=' + encodeURIComponent(partner.affAdId);
      return url + '&k_site=' + encodeURIComponent(target);
    }
    var link = target;
    if (partner.affiliateId && partner.param) link = appendParam(link, partner.param, partner.affiliateId);
    (partner.extraParams || []).forEach(function (pair) { link = appendParam(link, pair[0], pair[1]); });
    return link;
  }

  /** 여행 이름에서 목적지만 남깁니다 — "제주 3박 4일" → "제주", "Jeju, 3 nights" → "Jeju". */
  function destinationOf(trip) {
    var n = str(trip && trip.name ? trip.name : '', 60);
    n = n.replace(/\d+\s*(박|일|nights?|days?)/gi, ' ');
    n = n.replace(/[,·|/]+/g, ' ');
    n = n.replace(/\s+/g, ' ').trim();
    return n;
  }

  var KIT = {
    id: 'seoul-korea-kit-2027',
    nameKo: '『서울·한국 인사이더 여행 키트 2027』',
    nameEn: 'Seoul & Korea Insider Travel Kit (2027)',
    priceUsd: 14.9,
    priceKofiUsd: 13.9,
    /** 2026-12-15 00:30 itch.io·Ko-fi에 실제 공개된 상품입니다(스토어 페이지에서 확인). */
    status: 'published',
    itchUrl: 'https://keulmaestudio.itch.io/seoul-korea-insider-travel-kit-2027?utm_source=keulmae_tools&utm_medium=detail_card&utm_campaign=trip_planner_travel_kit',
    kofiUrl: 'https://ko-fi.com/s/0a5b6c623c?utm_source=keulmae_tools&utm_medium=detail_card&utm_campaign=trip_planner_travel_kit',
    contentsKo: [
      '가이드 PDF 59쪽 — 2026년 12월에 직접 확인한 숫자로 쓴 영문 가이드',
      '예산·일정 자동 계산 워크북 11탭 (엑셀·구글시트)',
      '포인팅 카드 16장 인쇄용 PDF',
      '7일 예시 일정 파일'
    ],
    contentsEn: [
      '59-page guide, written in English from numbers checked in December 2026',
      '11-tab budget and itinerary workbook (Excel / Google Sheets)',
      '16 pointing cards, print-ready PDF',
      'A worked 7-day sample plan'
    ]
  };

  /* ---------------------------------------------------------- 저장·백업 */
  function exportPayload(trip) {
    return {
      app: 'keulmae-trip-planner',
      version: VERSION,
      exportedAt: nowISO(),
      trip: trip
    };
  }

  function exportJSON(trip, pretty) {
    return JSON.stringify(exportPayload(trip), null, pretty === false ? 0 : 2);
  }

  function exportFileName(trip) {
    var name = (trip && trip.name ? trip.name : 'trip').replace(/[\\/:*?"<>|\n\r\t]/g, '').replace(/\s+/g, '-').slice(0, 40);
    return 'trip-' + (name || 'plan') + '-' + todayISO() + '.json';
  }

  function sanitizeTrip(raw) {
    if (!raw || typeof raw !== 'object' || !Array.isArray(raw.days)) return null;
    var daysIn = raw.days.slice(0, 60);
    if (!daysIn.length) return null;
    var trip = createTrip({
      name: str(raw.name, 60),
      startDate: isISODate(raw.startDate) ? raw.startDate : todayISO(),
      travellers: raw.travellers,
      baseCurrency: raw.baseCurrency,
      budget: raw.budget,
      rates: raw.rates
    });
    trip.days = [];
    daysIn.forEach(function (d) {
      var day = { id: uid('d'), items: [] };
      var items = d && Array.isArray(d.items) ? d.items.slice(0, 100) : [];
      items.forEach(function (it) {
        if (!it || typeof it !== 'object') return;
        var item = newItem(it);
        if (item.title) day.items.push(item);
      });
      trip.days.push(day);
    });
    if (!trip.days.length) return null;

    var expenses = Array.isArray(raw.expenses) ? raw.expenses.slice(0, 500) : [];
    trip.expenses = expenses.map(function (x) {
      if (!x || typeof x !== 'object') return null;
      var title = str(x.title, 80);
      if (!title) return null;
      return {
        id: uid('e'),
        title: title,
        amount: Math.min(Math.abs(num(x.amount)), 1e12),
        currency: CURRENCY[x.currency] ? x.currency : trip.baseCurrency,
        cat: CATEGORIES.indexOf(x.cat) >= 0 ? x.cat : 'etc'
      };
    }).filter(Boolean);

    var checks = Array.isArray(raw.checklist) ? raw.checklist.slice(0, 200) : [];
    trip.checklist = checks.map(function (c) {
      if (!c || typeof c !== 'object') return null;
      var text = str(c.text, 120).trim();
      if (!text) return null;
      return {
        id: uid('c'),
        key: str(c.key, 24),
        text: text,
        done: !!c.done,
        preset: !!c.preset
      };
    }).filter(Boolean);

    trip.version = VERSION;
    trip.updatedAt = nowISO();
    return trip;
  }

  function importJSON(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, error: 'empty' };
    if (text.length > MAX_JSON) return { ok: false, error: 'too_big' };
    var data;
    try { data = JSON.parse(text); } catch (e) { return { ok: false, error: 'invalid_json' }; }
    var raw = data && data.trip ? data.trip : data;
    var trip = sanitizeTrip(raw);
    if (!trip) return { ok: false, error: 'not_a_trip' };
    return { ok: true, trip: trip };
  }

  /* ------------------------------------------------------- 첫 방문 예시 여행
     저장된 일정이 없을 때 첫 화면에 이 일정을 그대로 채워 보여 줍니다(맛보기).
     금액은 모두 '예상' 값이고 실제 요금·영업시간이 아닙니다. 사용자는 그대로 고쳐 쓰거나
     '예시 비우고 내 일정 시작'으로 비우고 자기 일정을 시작할 수 있습니다. */
  function sampleTrip(lang) {
    var en = lang === 'en';
    var trip = createTrip({
      name: en ? 'Jeju, 3 nights' : '제주 3박 4일',
      startDate: addDays(todayISO(), 21),
      days: 4,
      travellers: 2,
      baseCurrency: 'KRW',
      budget: 1400000,
      rates: defaultRates()
    });
    /* [날짜, 시간, 분류, 이름, 장소, 예약번호, 예상비용, 메모] */
    var rows = [
      [0, '08:40', 'move', en ? 'Flight: Gimpo to Jeju' : '김포 → 제주 항공',
        en ? 'Gimpo Airport, domestic' : '김포공항 국내선', '7C-121', 148000,
        en ? '15 kg baggage · at the gate 40 min early' : '수하물 15kg · 탑승 40분 전 도착'],
      [0, '10:30', 'move', en ? 'Pick up the rental car' : '렌터카 인수',
        en ? 'Jeju Airport rental car house' : '제주공항 렌터카하우스', 'RC-2211', 176000,
        en ? '4 days, compact SUV, insurance included' : '4일 소형 SUV · 자차 보험 포함'],
      [0, '12:30', 'food', en ? 'Lunch: pork noodle soup' : '점심: 고기국수',
        en ? 'Noodle street, Jeju City' : '제주시 국수거리', '', 26000,
        en ? 'Use the public car park' : '주차는 공영주차장'],
      [0, '15:00', 'stay', en ? 'Check in (3 nights)' : '숙소 체크인 (3박)',
        en ? 'Coastal stay in Aewol' : '애월 해안가 숙소', 'AB-77120', 420000,
        en ? 'Check-in 15:00 · check-out 11:00' : '체크인 15:00 · 체크아웃 11:00'],
      [0, '18:30', 'food', en ? 'Dinner: black pork BBQ' : '저녁: 흑돼지 구이',
        en ? 'Black pork street, Aewol' : '애월 흑돼지거리', '', 64000,
        en ? 'For two · booking advised' : '2인 · 예약 권장'],
      [1, '09:00', 'sight', en ? 'Seongsan Ilchulbong sunrise peak' : '성산일출봉',
        en ? 'Seongsan Ilchulbong' : '성산일출봉', '', 10000,
        en ? 'Entry for two · 40 min round trip' : '입장료 2인 · 오르내리는 데 40분 안팎'],
      [1, '12:00', 'food', en ? 'Lunch: seafood pot' : '점심: 해물뚝배기',
        en ? 'Near Seongsan harbour' : '성산항 근처', '', 34000, ''],
      [1, '14:00', 'move', en ? 'Ferry to Udo, loop the island' : '우도 배편 + 섬 한 바퀴',
        en ? 'Seongsan ferry terminal' : '성산항 여객터미널', '', 32000,
        en ? '15 min crossing · bring ID' : '배편 15분 · 신분증 지참'],
      [1, '19:00', 'food', en ? 'Dinner: raw mackerel' : '저녁: 고등어회',
        en ? 'Near Seogwipo Olle market' : '서귀포 올레시장 근처', '', 45000, ''],
      [2, '10:00', 'sight', en ? 'Hallasan, Eorimok trail' : '한라산 어리목 탐방로',
        en ? 'Hallasan Eorimok' : '한라산 어리목', '', 0,
        en ? 'Free · check closures on the day' : '무료 · 통제 여부 당일 확인'],
      [2, '13:30', 'food', en ? 'Lunch: sea-snail noodles' : '점심: 보말칼국수',
        en ? 'Near Sanbangsan' : '산방산 근처', '', 22000, ''],
      [2, '16:00', 'sight', en ? 'Osulloc tea fields' : '오설록 녹차밭',
        en ? 'Osulloc Tea Museum' : '오설록 티 뮤지엄', '', 10000,
        en ? 'Entry for two' : '2인 입장'],
      [3, '10:00', 'etc', en ? 'Gifts at Dongmun market' : '동문시장 기념품',
        en ? 'Dongmun market' : '동문재래시장', '', 40000,
        en ? 'Bring some cash in small notes' : '현금은 소액권으로 준비'],
      [3, '14:30', 'move', en ? 'Flight: Jeju to Gimpo' : '제주 → 김포 항공',
        en ? 'Jeju Airport' : '제주공항', '7C-124', 148000,
        en ? 'Return the car 2 hours before' : '렌터카 반납은 2시간 전']
    ];
    rows.forEach(function (r) {
      addItem(trip, r[0], {
        time: r[1], cat: r[2], title: r[3], place: r[4], booking: r[5],
        cost: r[6], currency: 'KRW', memo: r[7]
      });
    });
    trip.expenses = [
      { id: uid('e'), title: en ? 'Airport parking, 3 days' : '공항 주차 3일', amount: 27000, currency: 'KRW', cat: 'move' },
      { id: uid('e'), title: en ? 'Convenience store and coffee' : '편의점·커피', amount: 12500, currency: 'KRW', cat: 'food' },
      { id: uid('e'), title: en ? 'Fuel' : '주유', amount: 48000, currency: 'KRW', cat: 'move' }
    ];
    var checks = en
      ? [
        ['Flight booked and the name checked', true],
        ['Hotel confirmation saved offline', true],
        ['Rental car booked · driving licence packed', true],
        ['Check the Udo ferry times', false],
        ['Check Hallasan trail closures', false],
        ['Travel insurance', false],
        ['Jeju weather and clothes', false],
        ['Book airport parking', false]
      ]
      : [
        ['항공권 예약 확인 (이름·시간)', true],
        ['숙소 예약 확인서 저장', true],
        ['렌터카 예약 · 운전면허 지참', true],
        ['우도 배편 시간 확인', false],
        ['한라산 탐방로 통제 여부 확인', false],
        ['여행자 보험 가입', false],
        ['제주 날씨·복장 확인', false],
        ['공항 주차 예약', false]
      ];
    trip.checklist = checks.map(function (c) {
      return { id: uid('c'), key: '', text: c[0], done: !!c[1], preset: false };
    });
    return trip;
  }

  /* 저장된 여행이 '아직 손대지 않은 예시'인지 비교할 지문(fingerprint).
     id·저장 시각처럼 의미 없는 값은 빼고, 사용자가 고칠 수 있는 값만 담습니다. */
  function tripSignature(trip) {
    if (!trip) return '';
    return JSON.stringify({
      name: trip.name, startDate: trip.startDate, travellers: trip.travellers,
      baseCurrency: trip.baseCurrency, budget: trip.budget, rates: trip.rates,
      days: (trip.days || []).map(function (d) {
        return (d.items || []).map(function (i) {
          return [i.time, i.cat, i.title, i.place, i.address, i.booking, i.cost, i.currency, i.memo, i.done];
        });
      }),
      expenses: (trip.expenses || []).map(function (x) { return [x.title, x.amount, x.currency, x.cat]; }),
      checklist: (trip.checklist || []).map(function (c) { return [c.text, c.done]; })
    });
  }

  /* 예전 이름 호환 — '예시 여행' 버튼은 이제 같은 맛보기 일정을 불러옵니다. */
  function demoTrip(lang) { return sampleTrip(lang); }

  /* ------------------------------------------------------------------ 문구 */
  var I18N = {
    ko: {
      'app.name': '여행 토탈 플래너',
      'day': '{n}일차',
      'dayShort': 'D{n}',
      'items': '일정 {n}개',
      'itemsNone': '아직 일정이 없습니다',
      'emptyDay': '이 날은 비어 있습니다. 아래 “일정 추가”로 채워 보세요.',
      'emptyTrip': '여행을 시작하려면 먼저 여행 이름과 날짜를 정하고, 일정을 하나씩 추가하세요.',
      'addToDay': '일정 추가',
      'cat.stay': '숙소', 'cat.food': '식당', 'cat.sight': '명소', 'cat.move': '이동', 'cat.etc': '기타',
      'form.addTitle': '일정 추가',
      'form.editTitle': '일정 수정',
      'form.add': '일정 추가', 'form.save': '저장', 'form.cancel': '취소',
      'daysCount': '{n}일',
      'btn.up': '위로', 'btn.down': '아래로', 'btn.edit': '수정', 'btn.delete': '삭제',
      'btn.sortTime': '시간순 정렬',
      'budget.title': '예산', 'budget.planned': '계획 합계', 'budget.spent': '실제 지출',
      'budget.left': '남은 예산', 'budget.planLeft': '계획 기준 남은 금액', 'budget.used': '예산 사용률',
      'budget.over': '예산을 넘었습니다', 'budget.noBudget': '총 예산을 넣으면 남은 금액을 계산합니다.',
      'budget.perDay': '1인 1일 계획',
      'expense.add': '지출 기록', 'expense.title': '무엇에 썼나요', 'expense.amount': '금액',
      'expense.list': '지출 기록', 'expense.none': '아직 기록이 없습니다.',
      'dutch.title': '1/N 더치페이', 'dutch.per': '1인 부담', 'dutch.rest': '나머지',
      'dutch.note': '나누어떨어지지 않는 금액은 앞사람부터 1단위씩 더 냅니다.',
      'rate.title': '환율 (직접 수정)', 'rate.note': '실시간 시세가 아닙니다. 여행 전에 직접 확인해 고치세요.',
      'check.title': '체크리스트', 'check.progress': '{done}/{total} 완료 ({pct}%)',
      'check.add': '항목 추가', 'check.input': '새 체크 항목', 'check.refill': '기본 항목 채우기',
      'check.filled': '기본 항목 {n}개를 추가했습니다.',
      'check.all': '다 챙겼습니다. 좋은 여행 되세요!',
      'check.none': '기본 항목을 채우거나 직접 추가하세요.',
      'cards.title': '보여 주면 통하는 카드',
      'cards.hint': '카드를 누르면 크게 보입니다. 소리 버튼은 한국어로 읽어 줍니다.',
      'cards.group.food': '식당·주문', 'cards.group.move': '이동·길찾기', 'cards.group.help': '도움·건강',
      'cards.speak': '읽어 주기', 'cards.close': '닫기',
      'tips.title': '교통·생활 팁',
      'data.export': 'JSON 내보내기', 'data.import': 'JSON 가져오기',
      'data.importHint': '내보낸 파일을 고르거나, 내용을 붙여 넣으세요.',
      'data.importBtn': '가져오기', 'data.demo': '예시 일정 다시 불러오기', 'data.wipe': '전체 지우기',
      'data.wipeConfirm': '한 번 더 누르면 지웁니다',
      'data.saved': '브라우저에 자동 저장됨',
      'data.savedAt': '마지막 저장 {time}',
      'data.noStorage': '이 브라우저에서는 자동 저장을 쓸 수 없습니다. 작업 뒤 JSON으로 내보내세요.',
      'toast.added': '일정을 추가했습니다.',
      'toast.saved': '저장했습니다.',
      'toast.deleted': '삭제했습니다.',
      'toast.exported': 'JSON 파일을 내보냈습니다.',
      'toast.imported': '여행 데이터를 가져왔습니다.',
      'toast.demo': '예시 일정을 불러왔습니다.',
      'toast.sampleReset': '예시를 비우고 새 일정을 시작합니다.',
      'sample.tag': '예시',
      'sample.heading': '예시 일정을 먼저 채워 두었습니다',
      'sample.body': '{name} 예시입니다. 그대로 고쳐 쓰면 내 일정이 되고, 오른쪽 버튼을 누르면 1초 만에 비우고 새로 시작합니다. 금액은 모두 예상값입니다.',
      'sample.reset': '예시 비우고 내 일정 시작',
      'sample.keep': '예시 그대로 쓰기',
      'brand.kicker': '만든 곳',
      'brand.title': '클매 스튜디오',
      'brand.one': '생활·여행·재무 무료 웹도구와 업무 자동화를 만드는 1인 스튜디오입니다. 도구는 로그인 없이 무료로 열어 두고, 더 깊은 가이드와 자동화 제작으로 운영합니다.',
      'brand.ch1': '유튜브 「장부냥」',
      'brand.ch2': '유튜브 「K감동튜브」',
      'brand.tools': '무료 도구 4종',
      'brand.agency': '홈페이지 제작',
      'brand.strip': '클매 스튜디오 — 생활·여행·재무 무료 도구를 만드는 1인 스튜디오',
      'brand.more': '스튜디오 소개 보기',
      'partner.search': '{q} 투어·티켓 찾기 ↗',
      'partner.searchNone': '투어·티켓 검색 ↗',
      'partner.staySearch': '{q} 숙소 찾기 ↗',
      'partner.staySearchNone': '숙소 검색 ↗',
      'partner.num': '예약',
      'partner.title': '숙소·투어는 어디서 예약하나요',
      'partner.body': 'Klook과 Trip.com은 제휴가 승인되어 링크에 제휴 ID가 붙고, 예약이 완료되면 스튜디오가 수수료를 받습니다 — 결제 금액은 같습니다. Agoda는 아직 심사 중이라 추적·수수료 없는 공식 링크입니다. 이 플래너는 예약을 대신하지 않습니다.',
      'partner.foot': '가격·재고·환불 규정은 각 사이트에서 직접 확인하세요. 이 도구는 예약 정보를 저장할 뿐 결제하지 않습니다.',
      'partner.browseStay': '{name} 숙소 보기 ↗',
      'partner.browseTour': '{name} 투어·티켓 보기 ↗',
      'toast.wiped': '모두 지웠습니다.',
      'toast.needTitle': '일정 이름을 넣어 주세요.',
      'toast.needAmount': '금액을 넣어 주세요.',
      'toast.needCheck': '체크할 항목을 넣어 주세요.',
      'toast.daysBlocked': '마지막 날들에 일정이 {n}개 있어 일수를 줄이지 못했습니다. 일정을 옮기거나 지운 뒤 다시 시도하세요.',
      'toast.reordered': '순서를 바꿨습니다.',
      'err.empty': '비어 있는 파일입니다.',
      'err.too_big': '파일이 너무 큽니다(2MB 이하).',
      'err.invalid_json': 'JSON 형식이 아닙니다.',
      'err.not_a_trip': '이 앱의 여행 파일이 아닙니다.',
      'err.import': '가져오지 못했습니다',
      'kit.title': '풀버전이 필요하면',
      'kit.cta': 'itch.io에서 사기 ↗',
      'kit.status': '지금 판매 중입니다 — itch.io $14.90 · Ko-fi $13.90. 이 플래너는 계속 무료입니다.',
      'cta.kicker': '예산 다음에',
      'cta.title': '일정과 예산이 나왔다면, 예약 전에 확인할 것들',
      'cta.body': '공항철도 요금, 1/N 계산, 약국·식당에서 보여 주는 한국어 카드 16장까지 담은 59쪽 영문 가이드와 11탭 예산 워크북을 판매 중입니다. 이 플래너에서 계산한 값 그대로 넣어 씁니다.',
      'cta.btn': 'itch.io에서 보기 ↗',
      'cta.note': '이 플래너는 계속 무료입니다. 링크에 붙은 표시는 유입 경로만 알려 주며, 여행 정보와는 무관합니다.'
    },
    en: {
      'app.name': 'Trip Total Planner',
      'day': 'Day {n}',
      'dayShort': 'D{n}',
      'items': '{n} items',
      'itemsNone': 'No plans yet',
      'emptyDay': 'Nothing on this day yet. Use “Add a plan” below.',
      'emptyTrip': 'Set the trip name and dates first, then add plans one by one.',
      'addToDay': 'Add a plan',
      'cat.stay': 'Stay', 'cat.food': 'Food', 'cat.sight': 'Sight', 'cat.move': 'Travel', 'cat.etc': 'Other',
      'form.addTitle': 'Add a plan',
      'form.editTitle': 'Edit plan',
      'form.add': 'Add plan', 'form.save': 'Save', 'form.cancel': 'Cancel',
      'daysCount': '{n} days',
      'btn.up': 'Move up', 'btn.down': 'Move down', 'btn.edit': 'Edit', 'btn.delete': 'Delete',
      'btn.sortTime': 'Sort by time',
      'budget.title': 'Budget', 'budget.planned': 'Planned', 'budget.spent': 'Spent',
      'budget.left': 'Left to spend', 'budget.planLeft': 'Left on plan', 'budget.used': 'Budget used',
      'budget.over': 'Over budget', 'budget.noBudget': 'Add a total budget to see what is left.',
      'budget.perDay': 'Per person, per day',
      'expense.add': 'Log an expense', 'expense.title': 'What did you pay for', 'expense.amount': 'Amount',
      'expense.list': 'Expenses', 'expense.none': 'Nothing logged yet.',
      'dutch.title': 'Split 1/N', 'dutch.per': 'Each pays', 'dutch.rest': 'Remainder',
      'dutch.note': 'When it does not divide evenly, the first people pay one unit more.',
      'rate.title': 'Exchange rates (edit)', 'rate.note': 'Not live rates. Check and edit before you travel.',
      'check.title': 'Checklist', 'check.progress': '{done}/{total} done ({pct}%)',
      'check.add': 'Add item', 'check.input': 'New checklist item', 'check.refill': 'Add the basics',
      'check.filled': 'Added {n} basic items.',
      'check.all': 'All packed. Have a good trip!',
      'check.none': 'Add the basics, or type your own.',
      'cards.title': 'Point and be understood',
      'cards.hint': 'Tap a card to enlarge it. The speaker reads it in Korean.',
      'cards.group.food': 'Restaurant', 'cards.group.move': 'Getting around', 'cards.group.help': 'Help & health',
      'cards.speak': 'Read aloud', 'cards.close': 'Close',
      'tips.title': 'Getting around',
      'data.export': 'Export JSON', 'data.import': 'Import JSON',
      'data.importHint': 'Choose an exported file, or paste its contents.',
      'data.importBtn': 'Import', 'data.demo': 'Load the sample trip again', 'data.wipe': 'Erase everything',
      'data.wipeConfirm': 'Press once more to erase',
      'data.saved': 'Saved in this browser',
      'data.savedAt': 'Last saved {time}',
      'data.noStorage': 'This browser blocks auto-save. Export your trip as JSON when you finish.',
      'toast.added': 'Plan added.',
      'toast.saved': 'Saved.',
      'toast.deleted': 'Deleted.',
      'toast.exported': 'JSON file exported.',
      'toast.imported': 'Trip imported.',
      'toast.demo': 'Sample trip loaded.',
      'toast.sampleReset': 'Sample cleared. Starting a fresh trip.',
      'sample.tag': 'Sample',
      'sample.heading': 'We filled in a sample trip first',
      'sample.body': 'This is the “{name}” sample. Edit it and it becomes your plan, or press the button to clear it and start your own in one tap. All amounts are estimates.',
      'sample.reset': 'Clear the sample and start mine',
      'sample.keep': 'Keep the sample',
      'brand.kicker': 'Made by',
      'brand.title': 'Keulmae Studio',
      'brand.one': 'A one-person studio building free everyday, travel and money web tools — and the automation work behind them. The tools stay free with no login; the deeper guides and custom automation pay for them.',
      'brand.ch1': 'YouTube “Jangbunyang”',
      'brand.ch2': 'YouTube “K감동튜브”',
      'brand.tools': 'All four free tools',
      'brand.agency': 'Website work',
      'brand.strip': 'Keulmae Studio — a one-person studio building free everyday, travel and money tools',
      'brand.more': 'About the studio',
      'partner.search': 'Find {q} tours and tickets ↗',
      'partner.searchNone': 'Find tours and tickets ↗',
      'partner.staySearch': 'Find {q} stays ↗',
      'partner.staySearchNone': 'Find stays ↗',
      'partner.browseStay': 'Hotels on {name} ↗',
      'partner.browseTour': 'Tours on {name} ↗',
      'toast.wiped': 'Everything erased.',
      'toast.needTitle': 'Give the plan a name.',
      'toast.needAmount': 'Enter an amount.',
      'toast.needCheck': 'Type something to check off.',
      'toast.daysBlocked': '{n} plans sit on the last days, so the day count stays. Move or delete them first.',
      'toast.reordered': 'Order changed.',
      'err.empty': 'The file is empty.',
      'err.too_big': 'The file is too large (2MB max).',
      'err.invalid_json': 'That is not valid JSON.',
      'err.not_a_trip': 'That is not a trip file from this app.',
      'err.import': 'Could not import',
      'kit.title': 'Want the full guide?',
      'kit.cta': 'Buy on itch.io ↗',
      'kit.status': 'On sale now — $14.90 on itch.io, $13.90 on Ko-fi. This planner stays free.',
      'cta.kicker': 'After the budget',
      'cta.title': 'Plan and budget done — now the things to check before you book',
      'cta.body': 'A 59-page English guide with airport train fares, 1/N splits and 16 Korean pointing cards for pharmacies and restaurants, plus an 11-tab budget workbook. The numbers you just worked out go straight into it.',
      'cta.btn': 'See it on itch.io ↗',
      'cta.note': 'This planner stays free. The tag on the link only names where the click came from; it carries none of your trip.',

      /* ---------- 정적 HTML 문구(data-i18n) ---------- */
      'nav.studio': 'Studio', 'nav.tools': 'Free tools', 'nav.agency': 'Websites', 'nav.store': 'Store',
      'nav.home': 'Home', 'nav.label': 'Main menu', 'foot.menu': 'Footer menu',
      'tablist.label': 'Planner tabs', 'skip': 'Skip to content',
      'hero.kicker': 'Free tool 04 — Travel',
      'hero.title': 'Trip Total Planner<br>Itinerary, budget and packing in one screen',
      'hero.lead': 'After you book the flight, what is left is three spreadsheets and a notes app. This tool keeps <strong>plans, stays, meals, sights, budget and packing</strong> on one screen, plus <strong>Korean pointing cards</strong> for ordering food and showing allergies. No login, no server: everything stays in your browser, and once it is on your home screen it opens in airplane mode.',
      'hero.start': 'Start planning',
      'hero.install': 'Install on home screen',
      'hero.howto': 'How to install',
      'hero.chip1': 'Works offline', 'hero.chip2': 'No login', 'hero.chip3': '한국어 / English', 'hero.chip4': 'Auto-saved',
      'tab.planner': 'Itinerary', 'tab.budget': 'Budget', 'tab.check': 'Checklist',
      'tab.korea': 'Korea survival kit', 'tab.data': 'Backup',
      'trip.name': 'Trip name', 'trip.namePh': 'Tokyo, 3 nights',
      'trip.start': 'Start date', 'trip.days': 'Days', 'trip.people': 'Travellers',
      'trip.budget': 'Total budget', 'trip.currency': 'Currency',
      'item.legend': 'Add or edit a plan', 'item.summary': 'Add or change a plan',
      'item.summaryHint': 'open only when you need it', 'item.day': 'Day', 'item.time': 'Time', 'item.cat': 'Type',
      'item.title': 'Plan', 'item.titlePh': 'Gyeongbokgung, hanbok rental',
      'item.place': 'Place', 'item.address': 'Address', 'item.booking': 'Booking no.',
      'item.cost': 'Est. cost', 'item.currency': 'Currency', 'item.memo': 'Note',
      'item.memoPh': 'Last entry 17:00 · rental 2 hours',
      'item.hint': 'Everything is saved in this browser as you type.',
      'partner.num': 'Booking',
      'partner.title': 'Where to book stays and tours',
      'partner.body': 'This planner does not book anything for you. Below are links out to the booking sites. Klook and Trip.com are approved affiliates, so their links carry our ID and the price you pay is the same. Agoda is still under review, so that slot links to the official site with no tracking and no commission.',
      'partner.foot': 'Check price, availability and refund rules on each site. This tool stores your booking details; it does not pay for them.',
      'budget.total': 'Total budget',
      'budget.byCat': 'Planned and spent by type (converted to your currency)',
      'budget.cat': 'Type', 'budget.plannedCol': 'Planned', 'budget.spentCol': 'Spent',
      'expense.titlePh': 'Airport train for two',
      'dutch.amount': 'Amount to split', 'dutch.amountPh': 'Blank = total spent',
      'dutch.people': 'People', 'dutch.total': 'Total', 'dutch.fill': 'Use total spent',
      'check.tipNum': 'TIP',
      'check.tipTitle': 'The night before, check these three',
      'check.tip1': '1. Passport valid six months past your return — rules differ, but six months clears all of them.',
      'check.tip2': '2. The name spelling on your hotel confirmation — the most common check-in snag.',
      'check.tip3': '3. Overseas card block lifted — one look at your banking app before you leave.',
      'check.tip4': 'A general packing list. Your destination, airline and visa conditions may differ.',
      'korea.kicker': 'For visitors to Korea',
      'korea.title': 'Show your screen, be understood',
      'korea.lead': 'When the menu has no photos, when the driver does not read English, when explaining symptoms to a pharmacist is too hard. Turn the screen up and point at the Korean. How to say it, and what the other person will probably say back, are both here.',
      'tips.title': 'Getting around and daily life',
      'tips.source': 'Checked against official sources in December 2026. Fares and rules change; check once more before you fly.',
      'kit.num': 'Full guide', 'kit.kofi': 'Ko-fi ($13.90) ↗',
      'data.exportNote': 'One trip is one file. Download it before you change phones or clear browser data; mail it to yourself or drop it in the cloud and that is your backup.',
      'data.demoNote': 'Load the Jeju 3-night sample again to look around. It overwrites what is here now.',
      'data.file': 'Choose a file', 'data.paste': 'Or paste the contents',
      'data.importNote': 'Importing replaces the whole trip. Export first if you want to keep it. Up to 2MB; broken values are trimmed on the way in.',
      'data.privacyTitle': 'Privacy',
      'data.privacy': 'This page sends nothing to a server. Booking numbers, addresses and notes stay in this browser, and the site owner cannot see them. Do not use it on a shared computer; if you did, press “Erase everything”.',
      'howto.kicker': 'Install',
      'howto.title': 'On your home screen it opens like an app',
      'howto.lead': 'There is no file to download. Use “Add to home screen” in your browser menu, and after one visit the plans open in airplane mode.',
      'howto.androidTitle': 'Android · Chrome',
      'howto.androidBody': 'Menu <b>⋮</b> → <b>Install app</b> or <b>Add to home screen</b>. Installed, it opens without the address bar and keeps the offline cache.',
      'howto.iosTitle': 'iPhone · Safari',
      'howto.iosBody': 'Share → <b>Add to Home Screen</b>. iOS shows no install prompt, so this is the only route. Open it from the new icon, not from Safari.',
      'howto.pcTitle': 'PC · Edge / Chrome',
      'howto.pcBody': 'The install icon in the address bar, or menu → <b>Install</b>. Keep it in its own window beside you while you travel.',
      'howto.note': 'Offline, only screens you have already opened will load. The first visit needs a connection.',
      'why.num': 'Why free', 'why.title': 'The tool is free; the links pay for it',
      'why.body': 'No login, no ads. The approved Klook and Trip.com affiliate commissions on tour, ticket and hotel links run it; the price you pay does not change. Agoda links stay untracked official links until its review finishes.',
      'why.foot': 'So this tool is not for sale. Only the deeper guide is.',
      'next.num': 'Next', 'next.title': 'After the trip comes the settling up',
      'next.body': 'Leave the expense log as it is and run 1/N split in the Budget tab: it shows who overpaid and by how much. The exported JSON is the starting point for the next trip.',
      'next.more': 'See the other free tools',
      'foot.tagline': 'Automation · Websites · AI content · Digital assets.',
      'foot.tax': 'Tax threshold calculator', 'foot.resume': 'Resume checker',
      'foot.trip': 'Trip planner', 'foot.contact': 'Contact',
      'foot.disclaimer': 'For reference only. It does not book or pay for anything, and fares, rates and transit details change. What you type stays in your browser and is never sent to a server.'
    }
  };

  function translate(lang, key, vars) {
    var table = I18N[lang] || I18N.ko;
    var s = table[key] != null ? table[key] : (I18N.ko[key] != null ? I18N.ko[key] : key);
    if (vars) {
      Object.keys(vars).forEach(function (k) {
        s = s.split('{' + k + '}').join(String(vars[k]));
      });
    }
    return s;
  }

  var api = {
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    MAX_JSON: MAX_JSON,
    CATEGORIES: CATEGORIES,
    CURRENCY: CURRENCY,
    CURRENCY_CODES: CURRENCY_CODES,
    defaultRates: defaultRates,
    uid: uid,
    todayISO: todayISO,
    nowISO: nowISO,
    isISODate: isISODate,
    addDays: addDays,
    formatDate: formatDate,
    formatLongDate: formatLongDate,
    weekday: weekday,
    num: num,
    str: str,
    clampInt: clampInt,
    clampTime: clampTime,
    timeMinutes: timeMinutes,
    roundMoney: roundMoney,
    formatMoney: formatMoney,
    formatCompact: formatCompact,
    normalizeRates: normalizeRates,
    convert: convert,
    sumBase: sumBase,
    createTrip: createTrip,
    dayDate: dayDate,
    dayItemCount: dayItemCount,
    setDayCount: setDayCount,
    setStartDate: setStartDate,
    newItem: newItem,
    findItem: findItem,
    addItem: addItem,
    updateItem: updateItem,
    deleteItem: deleteItem,
    moveItem: moveItem,
    moveItemToDay: moveItemToDay,
    sortDayByTime: sortDayByTime,
    plannedEntries: plannedEntries,
    budgetSummary: budgetSummary,
    dutch: dutch,
    CHECKLIST_PRESETS: CHECKLIST_PRESETS,
    makeChecklist: makeChecklist,
    addCheck: addCheck,
    toggleCheck: toggleCheck,
    deleteCheck: deleteCheck,
    fillPresets: fillPresets,
    checklistProgress: checklistProgress,
    PHRASES: PHRASES,
    PHRASE_GROUPS: PHRASE_GROUPS,
    TRANSPORT_TIPS: TRANSPORT_TIPS,
    PARTNERS: PARTNERS,
    partnerLink: partnerLink,
    partnerTarget: partnerTarget,
    cityIdOf: cityIdOf,
    destinationOf: destinationOf,
    KIT: KIT,
    exportJSON: exportJSON,
    exportFileName: exportFileName,
    sanitizeTrip: sanitizeTrip,
    importJSON: importJSON,
    demoTrip: demoTrip,
    sampleTrip: sampleTrip,
    tripSignature: tripSignature,
    SAMPLE_KEY: SAMPLE_KEY,
    I18N: I18N,
    translate: translate
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.TripCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
