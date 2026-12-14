/* ==========================================================================
   Invoice & Quote Studio — 화면 조작
   assets/invoice.js(계산·문서)를 사용해 폼과 A4 종이를 연결합니다.
   사용자 입력은 textContent로만 그립니다(innerHTML 금지).
   ========================================================================== */
(function () {
  'use strict';

  var Core = window.InvoiceCore;
  if (!Core) return;

  var STORAGE = Core.STORAGE_KEY;
  var state = {
    doc: null,
    lang: 'ko',
    pending: {},
    statusTimer: null
  };

  function $(id) { return document.getElementById(id); }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function L() { return Core.labels(state.doc ? state.doc.lang : state.lang); }

  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ── 상태 표시 ─────────────────────────────────────────────── */
  function setStatus(text, kind, hold) {
    var node = $('inv-status');
    if (!node) return;
    node.textContent = text || '';
    node.setAttribute('data-state', kind || '');
    if (state.statusTimer) clearTimeout(state.statusTimer);
    if (text) {
      state.statusTimer = setTimeout(function () {
        node.textContent = '';
        node.removeAttribute('data-state');
      }, hold || 2600);
    }
  }

  /* ── 값 읽기/쓰기 ──────────────────────────────────────────── */
  function getPath(obj, path) {
    return path.split('.').reduce(function (o, k) {
      return o && typeof o === 'object' ? o[k] : undefined;
    }, obj);
  }

  function setPath(obj, path, value) {
    var keys = path.split('.');
    var last = keys.pop();
    var target = keys.reduce(function (o, k) {
      if (!o[k] || typeof o[k] !== 'object') o[k] = {};
      return o[k];
    }, obj);
    target[last] = value;
  }

  /* ── 저장 ──────────────────────────────────────────────────── */
  function save() {
    try {
      window.localStorage.setItem(STORAGE, JSON.stringify({
        app: 'keulmae-invoice-studio',
        saved_at: new Date().toISOString(),
        doc: state.doc
      }));
      return true;
    } catch (e) {
      return false;
    }
  }

  function load() {
    var raw = null;
    try {
      raw = window.localStorage.getItem(STORAGE);
    } catch (e) {
      raw = null;
    }
    if (!raw) return null;
    try {
      var parsed = JSON.parse(raw);
      if (!Core.isObject(parsed)) return null;
      return Core.normalizeDoc(parsed.doc ? parsed.doc : parsed, state.lang);
    } catch (e) {
      return null;
    }
  }

  /* ── 언어 ─────────────────────────────────────────────────── */
  function applyLabels() {
    var T = L();
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (node) {
      var key = node.getAttribute('data-i18n');
      if (T[key] != null) node.textContent = T[key];
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-ph]'), function (node) {
      var key = node.getAttribute('data-i18n-ph');
      if (T[key] != null) node.setAttribute('placeholder', T[key]);
    });
    document.documentElement.setAttribute('lang', state.doc.lang);
    document.title = T.title + ' | 클매 스튜디오';
    [['ko', 'inv-lang-ko'], ['en', 'inv-lang-en']].forEach(function (pair) {
      var btn = $(pair[1]);
      if (btn) btn.setAttribute('aria-pressed', state.doc.lang === pair[0] ? 'true' : 'false');
    });
    updateDueLabel();
  }

  function updateDueLabel() {
    var label = $('inv-due-label');
    if (!label) return;
    var T = L();
    var key = state.doc.mode === 'quote' ? 'validUntil' : state.doc.mode === 'invoice' ? 'dueDate' : 'paidOn';
    label.textContent = T[key];
  }

  /* ── 모드·언어 ─────────────────────────────────────────────── */
  function setMode(mode) {
    if (Core.MODES.indexOf(mode) < 0 || mode === state.doc.mode) return;
    var auto = /^(QTE|INV|RCP)-(\d{4})-(\d{3})$/.exec(state.doc.number || '');
    state.doc.mode = mode;
    if (auto) {
      state.doc.number = Core.docNumber(mode, state.doc.issueDate || Core.todayISO(), Number(auto[3]));
    }
    Core.MODES.forEach(function (m) {
      var btn = $('inv-mode-' + m);
      if (btn) btn.setAttribute('aria-pressed', m === mode ? 'true' : 'false');
    });
    var dueField = $('inv-due');
    if (dueField) {
      var wrap = dueField.parentNode;
      if (state.doc.mode === 'receipt') wrap.setAttribute('hidden', '');
      else wrap.removeAttribute('hidden');
    }
    updateDueLabel();
    syncFields();
    renderPaper();
    save();
  }

  function setLang(lang) {
    if (Core.LANGS.indexOf(lang) < 0 || lang === state.doc.lang) return;
    state.doc.lang = lang;
    applyLabels();
    renderItems();
    syncFields();
    renderPaper();
    save();
  }

  /* ── 폼 채우기 ─────────────────────────────────────────────── */
  function syncFields() {
    Array.prototype.forEach.call(document.querySelectorAll('[data-path]'), function (node) {
      var path = node.getAttribute('data-path');
      var value = getPath(state.doc, path);
      if (node.tagName === 'SELECT') {
        node.value = value == null ? '' : String(value);
      } else if (path === 'discount.value') {
        node.value = state.doc.discount.type === 'none' ? '' : (value ? String(value) : '');
      } else {
        node.value = value == null ? '' : String(value);
      }
    });
    var dv = $('inv-discount-value');
    if (dv) {
      dv.disabled = state.doc.discount.type === 'none';
      if (state.doc.discount.type === 'amount') dv.setAttribute('inputmode', 'numeric');
      else dv.setAttribute('inputmode', 'decimal');
    }
    var due = $('inv-due');
    if (due) {
      var wrap = due.parentNode;
      if (state.doc.mode === 'receipt') wrap.setAttribute('hidden', '');
      else wrap.removeAttribute('hidden');
    }
    updateSummary();
  }

  function updateSummary() {
    var T = Core.totals(state.doc);
    var node = $('inv-sum-total');
    if (node) node.textContent = Core.formatMoney(T.total, state.doc.currency, state.doc.lang);
  }

  /* ── 품목 행 ───────────────────────────────────────────────── */
  function renderItems() {
    var box = $('inv-items');
    if (!box) return;
    var T = L();
    var totals = Core.totals(state.doc);
    box.textContent = '';

    state.doc.items.forEach(function (item, index) {
      var row = el('div', 'inv-item');
      row.setAttribute('data-index', String(index));

      var desc = el('input', 'f-desc');
      desc.type = 'text';
      desc.value = item.desc;
      desc.maxLength = 120;
      desc.setAttribute('data-field', 'desc');
      desc.setAttribute('aria-label', T.colDesc + ' ' + (index + 1));

      var spec = el('input', 'f-spec');
      spec.type = 'text';
      spec.value = item.spec;
      spec.maxLength = 120;
      spec.setAttribute('data-field', 'spec');
      spec.setAttribute('aria-label', T.colSpec + ' ' + (index + 1));

      var qty = el('input', 'f-qty');
      qty.type = 'text';
      qty.inputMode = 'decimal';
      qty.value = Core.formatQty(item.qty);
      qty.setAttribute('data-field', 'qty');
      qty.setAttribute('aria-label', T.colQty + ' ' + (index + 1));

      var price = el('input', 'f-price');
      price.type = 'text';
      price.inputMode = 'numeric';
      price.value = item.price ? String(item.price) : '';
      price.setAttribute('data-field', 'price');
      price.setAttribute('aria-label', T.colPrice + ' ' + (index + 1));

      var amount = el('span', 'amt', Core.formatMoney(totals.lines[index] ? totals.lines[index].amount : 0, state.doc.currency, state.doc.lang));
      amount.setAttribute('data-amount', String(index));

      var del = el('button', 'inv-del', '×');
      del.type = 'button';
      del.setAttribute('aria-label', T.removeItem + ' ' + (index + 1));
      del.setAttribute('data-remove', String(index));

      row.appendChild(desc);
      row.appendChild(spec);
      row.appendChild(qty);
      row.appendChild(price);
      row.appendChild(amount);
      row.appendChild(del);
      box.appendChild(row);
    });

    var empty = $('inv-items-empty');
    if (empty) empty.hidden = state.doc.items.length > 0;
  }

  /* ── A4 종이 ───────────────────────────────────────────────── */
  function otherLangTitle(mode) {
    var other = state.doc.lang === 'ko' ? 'en' : 'ko';
    var O = Core.labels(other);
    return O['mode' + cap(mode)];
  }

  function partyBlock(title, who, opts) {
    var box = el('div', 'party');
    box.appendChild(el('h4', '', title));
    var name = el('p', 'nm', who.name || L().emptyField);
    box.appendChild(name);
    var lines = [];
    if (who.contact) lines.push(who.contact);
    if (who.email) lines.push(who.email);
    if (who.phone) lines.push(who.phone);
    if (who.address) lines.push(who.address);
    if (opts && opts.taxId && who.taxId) lines.push((state.doc.lang === 'ko' ? '사업자등록번호 ' : 'Tax ID ') + who.taxId);
    if (!lines.length) {
      box.appendChild(el('p', '', L().emptyField));
    } else {
      lines.forEach(function (line) { box.appendChild(el('p', '', line)); });
    }
    return box;
  }

  function renderPaper() {
    var paper = $('inv-paper');
    if (!paper) return;
    var doc = state.doc;
    var T = L();
    var totals = Core.totals(doc);
    paper.textContent = '';
    paper.setAttribute('lang', doc.lang);

    /* 머리 */
    var head = el('header', 'paper-head');
    var title = el('div', 'paper-title', T['mode' + cap(doc.mode)]);
    title.appendChild(el('small', '', otherLangTitle(doc.mode)));
    head.appendChild(title);

    var issuer = el('div', 'paper-issuer');
    issuer.appendChild(el('div', 'nm', doc.supplier.name || T.emptyField));
    var issuerLines = [];
    if (doc.supplier.contact) issuerLines.push(doc.supplier.contact);
    if (doc.supplier.email) issuerLines.push(doc.supplier.email);
    if (doc.supplier.phone) issuerLines.push(doc.supplier.phone);
    if (doc.supplier.address) issuerLines.push(doc.supplier.address);
    issuerLines.forEach(function (line) { issuer.appendChild(el('div', 'ln', line)); });
    head.appendChild(issuer);
    paper.appendChild(head);

    /* 문서 정보 */
    var meta = el('dl', 'paper-meta');
    function metaCell(label, value) {
      var cell = el('div');
      cell.appendChild(el('dt', '', label));
      cell.appendChild(el('dd', '', value || T.emptyField));
      meta.appendChild(cell);
    }
    metaCell(T.sheetDocNo, doc.number);
    metaCell(doc.mode === 'receipt' ? T.paidOn : T.sheetIssued, Core.formatDate(doc.issueDate, doc.lang));
    if (doc.mode !== 'receipt') {
      metaCell(doc.mode === 'quote' ? T.validUntil : T.dueDate, doc.dueDate ? Core.formatDate(doc.dueDate, doc.lang) : '');
    } else {
      meta.className = 'paper-meta two';
    }
    paper.appendChild(meta);

    /* 공급자 / 공급받는자 */
    var parties = el('div', 'paper-parties');
    parties.appendChild(partyBlock(T.fromLabel, doc.supplier, { taxId: true }));
    parties.appendChild(partyBlock(T.toLabel, doc.client, { taxId: false }));
    paper.appendChild(parties);

    /* 품목 표 */
    var table = el('table', 'paper-items');
    var thead = el('thead');
    var headRow = el('tr');
    [['#', 'n'], [T.colDesc, 'd'], [T.colQty, 'r'], [T.colPrice, 'r'], [T.colAmount, 'r']].forEach(function (pair) {
      var th = el('th', pair[1] === 'r' ? 'r' : '', pair[0]);
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    if (!doc.items.length) {
      var emptyRow = el('tr');
      var emptyCell = el('td', 'paper-empty', T.emptyItems);
      emptyCell.colSpan = 5;
      emptyRow.appendChild(emptyCell);
      tbody.appendChild(emptyRow);
    } else {
      doc.items.forEach(function (item, i) {
        var tr = el('tr');
        tr.appendChild(el('td', 'r', String(i + 1)));
        var descCell = el('td', 'd', item.desc || T.emptyField);
        if (item.spec) descCell.appendChild(el('span', 's', item.spec));
        tr.appendChild(descCell);
        tr.appendChild(el('td', 'r', Core.formatQty(item.qty)));
        tr.appendChild(el('td', 'r', Core.formatMoney(item.price, doc.currency, doc.lang)));
        tr.appendChild(el('td', 'r', Core.formatMoney(totals.lines[i].amount, doc.currency, doc.lang)));
        tbody.appendChild(tr);
      });
    }
    table.appendChild(tbody);
    paper.appendChild(table);

    /* 합계 */
    var sum = el('div', 'paper-totals');
    function sumRow(label, value, cls) {
      var row = el('div', 'row' + (cls ? ' ' + cls : ''));
      row.appendChild(el('span', 'k', label));
      row.appendChild(el('span', 'v', value));
      sum.appendChild(row);
    }
    sumRow(T.subtotal, Core.formatMoney(totals.subtotal, doc.currency, doc.lang));
    if (totals.discount > 0) {
      var label = T.discount;
      if (doc.discount.type === 'percent') label += ' (' + Core.formatQty(doc.discount.value) + '%)';
      sumRow(label, '-' + Core.formatMoney(totals.discount, doc.currency, doc.lang));
    }
    if (doc.vat === 'exempt') {
      sumRow(T.vat, T.vatExempt);
    } else {
      var vatLabel = T.vat + (doc.vat === 'zero' ? ' (0%)' : ' (10%)');
      sumRow(vatLabel, Core.formatMoney(totals.vat, doc.currency, doc.lang));
    }
    sumRow(T.total, Core.formatMoney(totals.total, doc.currency, doc.lang), 'sum');
    paper.appendChild(sum);

    var words = Core.amountInWords(totals.total, doc.currency, doc.lang);
    if (words) {
      var wordsLine = el('p', 'paper-words', T.amountWords + ': ' + words);
      paper.appendChild(wordsLine);
    }

    /* 비고·조건 */
    if (doc.notes || doc.terms) {
      var notes = el('div', 'paper-notes');
      if (doc.notes) {
        var n1 = el('div');
        n1.appendChild(el('h4', '', T.sheetNotes));
        n1.appendChild(el('p', '', doc.notes));
        notes.appendChild(n1);
      }
      if (doc.terms) {
        var n2 = el('div');
        n2.appendChild(el('h4', '', T.sheetTerms));
        n2.appendChild(el('p', '', doc.terms));
        notes.appendChild(n2);
      }
      paper.appendChild(notes);
    }

    /* 바닥 */
    var foot = el('footer', 'paper-foot');
    foot.appendChild(el('p', 'paper-credit', T.credit));
    if (doc.mode === 'receipt') foot.appendChild(el('div', 'paper-stamp', T.paidStamp));
    paper.appendChild(foot);

    updateSummary();
  }

  /* ── 가져오기·내보내기 ─────────────────────────────────────── */
  function applyImport(text) {
    var result = Core.importJSON(text, state.doc.lang);
    if (!result.ok) {
      setStatus(L().statusImportFail, 'err', 5000);
      return false;
    }
    setDoc(result.doc);
    setStatus(L().statusImported, 'ok');
    return true;
  }

  function setDoc(doc) {
    state.doc = Core.normalizeDoc(doc, state.lang);
    state.lang = state.doc.lang;
    applyLabels();
    Core.MODES.forEach(function (m) {
      var btn = $('inv-mode-' + m);
      if (btn) btn.setAttribute('aria-pressed', m === state.doc.mode ? 'true' : 'false');
    });
    syncFields();
    renderItems();
    renderPaper();
  }

  function fileName() {
    var number = String(state.doc.number || 'document').replace(/[^A-Za-z0-9._-]+/g, '-');
    return 'invoice-' + number + '-' + (state.doc.issueDate || Core.todayISO()) + '.json';
  }

  function exportJSON() {
    var text = Core.exportJSON(state.doc);
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var link = document.createElement('a');
      link.href = url;
      link.download = fileName();
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
      setStatus(L().btnExport + ' ✓', 'ok');
    } catch (e) {
      var box = $('inv-import-text');
      if (box) box.value = text;
      setStatus(L().statusImportFail, 'err');
    }
  }

  /* ── 두 번 눌러 실행 ───────────────────────────────────────── */
  function confirmThen(btn, run) {
    var id = btn.id;
    if (state.pending[id]) {
      clearTimeout(state.pending[id]);
      delete state.pending[id];
      applyLabels();
      run();
      return;
    }
    btn.textContent = L().btnAgain;
    state.pending[id] = setTimeout(function () {
      delete state.pending[id];
      applyLabels();
    }, 4000);
  }

  /* ── 이벤트 ───────────────────────────────────────────────── */
  function bind() {
    var form = $('inv-form');

    form.addEventListener('input', function (event) {
      var node = event.target;
      var path = node.getAttribute && node.getAttribute('data-path');
      if (!path) return;
      var value = node.value;
      if (path === 'discount.value') {
        setPath(state.doc, path, Core.parseAmount(value));
      } else if (path === 'number') {
        state.doc.number = String(value).slice(0, 40);
      } else {
        setPath(state.doc, path, value);
      }
      updateSummary();
      renderPaper();
      save();
    });

    form.addEventListener('change', function (event) {
      var node = event.target;
      var path = node.getAttribute && node.getAttribute('data-path');
      if (!path) return;
      if (path === 'currency') {
        state.doc.currency = node.value;
        renderItems();
        syncFields();
        renderPaper();
        save();
      } else if (path === 'discount.type') {
        state.doc.discount.type = node.value;
        if (node.value === 'none') state.doc.discount.value = 0;
        syncFields();
        renderPaper();
        save();
      } else if (path === 'vat') {
        state.doc.vat = node.value;
        renderPaper();
        save();
      } else if (path === 'issueDate') {
        var auto = /^(QTE|INV|RCP)-(\d{4})-(\d{3})$/.exec(state.doc.number || '');
        state.doc.issueDate = node.value;
        if (auto) state.doc.number = Core.docNumber(state.doc.mode, node.value || Core.todayISO(), Number(auto[3]));
        syncFields();
        renderPaper();
        save();
      }
    });

    /* 품목 입력 */
    $('inv-items').addEventListener('input', function (event) {
      var row = event.target.closest ? event.target.closest('.inv-item') : null;
      if (!row) return;
      var index = Number(row.getAttribute('data-index'));
      var item = state.doc.items[index];
      if (!item) return;
      var field = event.target.getAttribute('data-field');
      if (field === 'desc') item.desc = event.target.value.slice(0, 120);
      else if (field === 'spec') item.spec = event.target.value.slice(0, 120);
      else if (field === 'qty') item.qty = Core.parseQty(event.target.value);
      else if (field === 'price') item.price = Core.parseAmount(event.target.value);
      else return;
      var totals = Core.totals(state.doc);
      var amt = row.querySelector('.amt');
      if (amt) amt.textContent = Core.formatMoney(totals.lines[index] ? totals.lines[index].amount : 0, state.doc.currency, state.doc.lang);
      updateSummary();
      renderPaper();
      save();
    });

    $('inv-items').addEventListener('click', function (event) {
      var btn = event.target.closest ? event.target.closest('[data-remove]') : null;
      if (!btn) return;
      var index = Number(btn.getAttribute('data-remove'));
      state.doc.items.splice(index, 1);
      renderItems();
      renderPaper();
      save();
    });

    $('inv-add').addEventListener('click', function () {
      state.doc.items.push({ id: 'it-' + Date.now(), desc: '', spec: '', qty: 1, price: 0 });
      renderItems();
      var rows = $('inv-items').querySelectorAll('.inv-item');
      var last = rows[rows.length - 1];
      if (last) {
        var input = last.querySelector('.f-desc');
        if (input) input.focus();
      }
      renderPaper();
      save();
    });

    /* 모드·언어 */
    Core.MODES.forEach(function (m) {
      var btn = $('inv-mode-' + m);
      if (btn) btn.addEventListener('click', function () { setMode(m); });
    });
    [['ko', 'inv-lang-ko'], ['en', 'inv-lang-en']].forEach(function (pair) {
      var btn = $(pair[1]);
      if (btn) btn.addEventListener('click', function () { setLang(pair[0]); });
    });

    /* 인쇄·내보내기·가져오기 */
    $('inv-print').addEventListener('click', function () { window.print(); });
    $('inv-export').addEventListener('click', exportJSON);
    $('inv-import').addEventListener('click', function () {
      var file = $('inv-file');
      if (file) file.click();
    });
    $('inv-file').addEventListener('change', function (event) {
      var file = event.target.files && event.target.files[0];
      if (!file) return;
      var reader = new FileReader();
      reader.onload = function () {
        applyImport(String(reader.result || ''));
        event.target.value = '';
      };
      reader.onerror = function () { setStatus(L().statusImportFail, 'err', 5000); };
      reader.readAsText(file);
    });
    $('inv-import-apply').addEventListener('click', function () {
      var box = $('inv-import-text');
      if (!box || !box.value.trim()) {
        setStatus(L().statusImportFail, 'err', 4000);
        return;
      }
      if (applyImport(box.value)) box.value = '';
    });

    $('inv-sample').addEventListener('click', function () {
      confirmThen($('inv-sample'), function () {
        setDoc(Core.sampleDoc(state.doc.lang));
        setStatus(L().statusSample, 'ok');
        save();
      });
    });
    $('inv-clear').addEventListener('click', function () {
      confirmThen($('inv-clear'), function () {
        setDoc(Core.createDoc(state.doc.lang, { mode: state.doc.mode, currency: state.doc.currency }));
        save();
        setStatus(L().statusCleared, 'ok');
      });
    });
  }

  /* ── 시작 ─────────────────────────────────────────────────── */
  function detectLang() {
    var html = document.documentElement;
    var attr = html.getAttribute('data-default-lang');
    if (attr === 'auto') {
      var nav = (navigator.language || 'ko').toLowerCase();
      return nav.indexOf('ko') === 0 ? 'ko' : 'en';
    }
    var query = null;
    try {
      query = new URLSearchParams(window.location.search).get('lang');
    } catch (e) {
      query = null;
    }
    if (query && Core.LANGS.indexOf(query) >= 0) return query;
    return 'ko';
  }

  function start() {
    state.lang = detectLang();
    var saved = load();
    state.doc = saved || Core.sampleDoc(state.lang);
    state.lang = state.doc.lang;
    setDoc(state.doc);
    bind();
    if (!saved && save()) setStatus(L().statusSaved, 'ok', 1800);
  }

  window.InvoiceStudioUI = {
    state: state,
    renderPaper: renderPaper,
    renderItems: renderItems,
    syncFields: syncFields,
    setDoc: setDoc,
    setStatus: setStatus,
    applyImport: applyImport,
    exportJSON: exportJSON,
    save: save
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
})();
