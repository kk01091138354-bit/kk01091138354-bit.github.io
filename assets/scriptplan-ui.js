/* ==========================================================================
   유튜브 대본 기획서·읽기 시간 계산기 — 화면 조작
   --------------------------------------------------------------------------
   · 입력한 주제·대본·메모는 이 브라우저 안에서만 처리합니다(서버 요청 0).
   · 규칙은 assets/scriptplan.js(계산)에 있고, 이 파일은 화면과 내려받기만 다룹니다.
   · 결과는 textContent/value 로만 넣습니다(입력값을 HTML로 해석하지 않음).
   ========================================================================== */
(function (root, doc) {
  'use strict';

  var L = root.KeulmaeScriptPlan;
  if (!L || !doc) return;

  var EXAMPLE = {
    type: 'shorts',
    seconds: 45,
    cps: 5,
    topic: '쇼츠 첫 3초 후크 쓰는 법',
    target: '유튜브 쇼츠를 시작한 초보 크리에이터',
    hookType: 'number',
    keyNumber: '3초',
    point1: '첫 문장에 결과부터 말하기',
    point2: '숫자 하나를 화면에 크게 띄우기',
    point3: '마지막에 다음 편 예고 넣기',
    cta: '구독과 좋아요',
    thumb: '3초에 조회수가 갈린다'
  };

  var DRAFT_EXAMPLE = '쇼츠는 첫 3초가 조회수를 가릅니다. 시청자는 3초 안에 계속 볼지 말지 결정합니다. 오늘은 후크를 잘 쓰는 방법 세 가지를 45초 안에 정리합니다. 첫째, 첫 문장에 결과부터 말하세요. 궁금증을 만들지 말고 결론을 먼저 던지면 이탈이 줄어듭니다. 화면에는 한 줄에 한 가지 정보만 남기세요. 둘째, 숫자 하나를 화면에 크게 띄우세요. 눈이 숫자를 붙잡으면 손가락이 멈춥니다. 셋째, 마지막에 다음 편을 예고하세요. 정리하면 결과, 숫자, 예고입니다. 구독과 좋아요로 다음 편에서 만나요.';

  var state = {
    result: '',
    filename: '',
    mime: 'text/markdown',
    timer: 0,
    draftTimer: 0
  };

  var el = {};

  function $(id) { return doc.getElementById(id); }

  function text(node, value) {
    if (node) node.textContent = value === null || value === undefined ? '' : String(value);
  }

  function show(node, visible) {
    if (!node) return;
    if (visible) node.removeAttribute('hidden');
    else node.setAttribute('hidden', '');
  }

  function numberOr(value, fallback) {
    var n = Number(value);
    return isFinite(n) ? n : fallback;
  }

  function announce(message) {
    text(el.status, message);
  }

  function message(msg) {
    if (!el.msg) return;
    if (msg) {
      text(el.msg, msg);
      show(el.msg, true);
    } else {
      text(el.msg, '');
      show(el.msg, false);
    }
  }

  function readForm() {
    return {
      type: el.type ? el.type.value : L.DEFAULTS.type,
      seconds: numberOr(el.seconds && el.seconds.value, L.DEFAULTS.seconds),
      cps: numberOr(el.cps && el.cps.value, L.DEFAULTS.cps),
      topic: el.topic ? el.topic.value : '',
      target: el.target ? el.target.value : '',
      hookType: el.hook ? el.hook.value : 'number',
      keyNumber: el.number ? el.number.value : '',
      point1: el.point1 ? el.point1.value : '',
      point2: el.point2 ? el.point2.value : '',
      point3: el.point3 ? el.point3.value : '',
      cta: el.cta ? el.cta.value : '',
      thumb: el.thumb ? el.thumb.value : ''
    };
  }

  function clearResult() {
    state.result = '';
    state.filename = '';
    if (el.output) el.output.value = '';
    if (el.outName) text(el.outName, '아직 만든 기획서가 없습니다.');
    text(el.stat1Val, '—');
    text(el.stat2Val, '—');
    if (el.copy) el.copy.disabled = true;
    if (el.download) el.download.disabled = true;
    if (el.timelineBody) {
      while (el.timelineBody.firstChild) el.timelineBody.removeChild(el.timelineBody.firstChild);
      var tr = doc.createElement('tr');
      var td = doc.createElement('td');
      td.setAttribute('colspan', '4');
      td.className = 'sp-empty';
      td.textContent = '주제를 입력하면 여기에 시간 배분이 나옵니다.';
      tr.appendChild(td);
      el.timelineBody.appendChild(tr);
    }
  }

  function setStats(label1, value1, label2, value2) {
    text(el.stat1Label, label1);
    text(el.stat1Val, value1);
    text(el.stat2Label, label2);
    text(el.stat2Val, value2);
  }

  function setResult(output, filename, mime) {
    state.result = output;
    state.filename = filename;
    state.mime = mime;
    if (el.output) el.output.value = output;
    if (el.outName) text(el.outName, filename + ' · ' + output.length.toLocaleString('en-US') + '자');
    if (el.copy) el.copy.disabled = false;
    if (el.download) el.download.disabled = false;
  }

  function cell(tag, value, className) {
    var node = doc.createElement(tag);
    if (className) node.className = className;
    node.textContent = value === null || value === undefined ? '' : String(value);
    return node;
  }

  function renderTimeline(timeline) {
    if (!el.timelineBody) return;
    while (el.timelineBody.firstChild) el.timelineBody.removeChild(el.timelineBody.firstChild);
    timeline.sections.forEach(function (s) {
      var tr = doc.createElement('tr');
      tr.setAttribute('data-section', s.key);
      var th = cell('th', s.index + '. ' + s.label, 'sp-sec');
      th.setAttribute('scope', 'row');
      tr.appendChild(th);
      tr.appendChild(cell('td', s.startClock + '–' + s.endClock, 'sp-time'));
      tr.appendChild(cell('td', s.seconds + '초', 'sp-num'));
      tr.appendChild(cell('td', L.withComma(s.chars) + '자', 'sp-num'));
      el.timelineBody.appendChild(tr);
    });
  }

  function updateCpsLabel() {
    if (!el.cps) return;
    var cps = L.clampNum(el.cps.value, L.DEFAULTS.minCps, L.DEFAULTS.maxCps, L.DEFAULTS.cps);
    if (el.cpsVal) text(el.cpsVal, String(cps).replace(/\.0$/, '') + '자/초 · 분당 ' + L.withComma(cps * 60) + '자');
  }

  function run() {
    if (!el.topic) return;
    var input = readForm();
    var plan = L.buildPlan(input);
    if (!plan.ok) {
      clearResult();
      message(plan.message || '영상 주제를 입력해 주세요.');
      announce('만들 기획서가 없습니다.');
      return;
    }
    setStats('목표 글자 수', L.withComma(plan.timeline.targetChars) + '자', '예상 길이', L.formatClock(plan.timeline.seconds));
    renderTimeline(plan.timeline);
    setResult(plan.markdown, plan.filename, 'text/markdown');
    message('');
    announce('기획서를 만들었습니다. 목표 글자 수 ' + L.withComma(plan.timeline.targetChars) + '자, 예상 길이 ' + L.formatClock(plan.timeline.seconds) + '.');
    updateDraft();
  }

  function updateDraft() {
    if (!el.draftInput) return;
    var draft = String(el.draftInput.value || '');
    var cps = numberOr(el.cps && el.cps.value, L.DEFAULTS.cps);
    var seconds = numberOr(el.seconds && el.seconds.value, L.DEFAULTS.seconds);
    var report = L.draftReport(draft, { cps: cps, targetSeconds: seconds });
    if (!report.ok) {
      text(el.draftTime, '—');
      text(el.draftTimeSub, '목표 ' + L.formatClock(L.clampInt(seconds, L.DEFAULTS.minSeconds, L.DEFAULTS.maxSeconds, L.DEFAULTS.seconds)));
      text(el.draftChars, '0자');
      text(el.draftCharsSp, '0자');
      text(el.draftSentences, '0문장');
      text(el.draftPercent, '—');
      if (el.draftVerdict) el.draftVerdict.className = 'sp-verdict';
      text(el.draftVerdict, '대본을 붙여 넣으면 글자 수와 예상 읽기 시간을 계산합니다.');
      text(el.draftAdvice, '');
      return;
    }
    var secs = Math.round(report.seconds * 10) / 10;
    text(el.draftTime, L.formatClock(Math.round(report.seconds)));
    text(el.draftTimeSub, '정확히 ' + (Math.round(report.seconds * 10) / 10) + '초 · 목표 ' + L.formatClock(report.targetSeconds));
    text(el.draftChars, L.withComma(report.withoutSpaces) + '자');
    text(el.draftCharsSp, L.withComma(report.withSpaces) + '자');
    text(el.draftSentences, report.sentences + '문장');
    text(el.draftPercent, report.percent + '%');
    if (el.draftVerdict) {
      el.draftVerdict.className = 'sp-verdict is-' + report.verdict;
      text(el.draftVerdict, report.verdict === 'fit' ? '딱 맞음' : report.verdict === 'short' ? '짧음' : '긺');
    }
    text(el.draftAdvice, report.advice);
    void secs;
  }

  function schedule() {
    if (state.timer) root.clearTimeout(state.timer);
    state.timer = root.setTimeout(function () {
      state.timer = 0;
      if (el.topic && String(el.topic.value).trim()) run();
      else {
        clearResult();
        updateDraft();
      }
    }, 180);
  }

  function scheduleDraft() {
    if (state.draftTimer) root.clearTimeout(state.draftTimer);
    state.draftTimer = root.setTimeout(function () {
      state.draftTimer = 0;
      updateDraft();
    }, 120);
  }

  function copyOutput() {
    if (!state.result) return;
    var value = state.result;
    function fallback() {
      try {
        if (el.output && el.output.select) {
          el.output.focus();
          el.output.select();
          if (doc.execCommand && doc.execCommand('copy')) {
            announce('기획서를 복사했습니다.');
            return;
          }
        }
      } catch (e) { /* 아래 안내로 넘어갑니다 */ }
      announce('자동으로 복사하지 못했습니다. 결과 상자를 눌러 직접 복사해 주세요.');
    }
    try {
      if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
        root.navigator.clipboard.writeText(value).then(function () {
          announce('기획서를 복사했습니다.');
        }, fallback);
        return;
      }
    } catch (e) { /* fallback */ }
    fallback();
  }

  function download() {
    if (!state.result) return;
    var blob = null;
    try {
      if (typeof root.Blob === 'function') blob = new root.Blob([state.result], { type: state.mime + ';charset=utf-8' });
    } catch (e) { blob = null; }

    var a = doc.createElement('a');
    a.download = state.filename || 'script-plan.md';
    var url = '';
    if (blob && root.URL && typeof root.URL.createObjectURL === 'function') {
      url = root.URL.createObjectURL(blob);
      a.href = url;
    } else {
      a.href = 'data:' + encodeURIComponent(state.mime) + ';charset=utf-8,' + encodeURIComponent(state.result);
    }
    if (doc.body) doc.body.appendChild(a);
    a.click();
    if (a.parentNode) a.parentNode.removeChild(a);
    if (url && root.URL && typeof root.URL.revokeObjectURL === 'function') {
      root.setTimeout(function () { root.URL.revokeObjectURL(url); }, 1000);
    }
    announce((state.filename || '결과') + ' 파일로 내려받았습니다.');
  }

  function setField(node, value) {
    if (node) node.value = value;
  }

  function fillExample() {
    if (el.type) el.type.value = EXAMPLE.type;
    setField(el.seconds, String(EXAMPLE.seconds));
    setField(el.cps, String(EXAMPLE.cps));
    setField(el.topic, EXAMPLE.topic);
    setField(el.target, EXAMPLE.target);
    if (el.hook) el.hook.value = EXAMPLE.hookType;
    setField(el.number, EXAMPLE.keyNumber);
    setField(el.point1, EXAMPLE.point1);
    setField(el.point2, EXAMPLE.point2);
    setField(el.point3, EXAMPLE.point3);
    setField(el.cta, EXAMPLE.cta);
    setField(el.thumb, EXAMPLE.thumb);
    updateCpsLabel();
    run();
  }

  function clearAll() {
    [el.topic, el.target, el.number, el.point1, el.point2, el.point3, el.cta, el.thumb].forEach(function (node) {
      if (node) node.value = '';
    });
    clearResult();
    message('');
    announce('입력과 결과를 지웠습니다.');
    updateDraft();
  }

  function fillDraftExample() {
    if (!el.draftInput) return;
    el.draftInput.value = DRAFT_EXAMPLE;
    updateDraft();
    announce('예시 대본을 넣었습니다.');
  }

  function clearDraft() {
    if (el.draftInput) el.draftInput.value = '';
    updateDraft();
    announce('대본을 지웠습니다.');
  }

  function onTypeChange() {
    if (!el.type) return;
    var preset = L.PRESETS[el.type.value] || L.PRESETS[L.DEFAULTS.type];
    if (el.seconds) el.seconds.value = String(preset.seconds);
    if (el.secondsHint) {
      text(el.secondsHint, preset.label + ' 기본 ' + preset.seconds + '초(' + L.formatClock(preset.seconds) + '). ' + preset.minSeconds + '~' + preset.maxSeconds + '초.');
    }
    if (el.topic && String(el.topic.value).trim()) run();
    else updateDraft();
  }

  function init() {
    el.form = $('sp-form');
    el.type = $('sp-type');
    el.seconds = $('sp-seconds');
    el.secondsHint = $('sp-seconds-hint');
    el.cps = $('sp-cps');
    el.cpsVal = $('sp-cps-val');
    el.topic = $('sp-topic');
    el.target = $('sp-target');
    el.hook = $('sp-hook');
    el.hookHint = $('sp-hook-hint');
    el.number = $('sp-number');
    el.point1 = $('sp-point1');
    el.point2 = $('sp-point2');
    el.point3 = $('sp-point3');
    el.cta = $('sp-cta');
    el.thumb = $('sp-thumb');
    el.thumbHint = $('sp-thumb-hint');
    el.run = $('sp-run');
    el.example = $('sp-example');
    el.clear = $('sp-clear');
    el.msg = $('sp-msg');
    el.output = $('sp-output');
    el.outName = $('sp-out-name');
    el.copy = $('copy');
    el.download = $('download');
    el.status = $('status');
    el.stat1Label = $('stat1-label');
    el.stat1Val = $('stat1-val');
    el.stat2Label = $('stat2-label');
    el.stat2Val = $('stat2-val');
    el.timelineBody = $('sp-timeline-body');
    el.draftInput = $('draft-input');
    el.draftTime = $('draft-time');
    el.draftTimeSub = $('draft-time-sub');
    el.draftChars = $('draft-chars');
    el.draftCharsSp = $('draft-chars-sp');
    el.draftSentences = $('draft-sentences');
    el.draftPercent = $('draft-percent');
    el.draftVerdict = $('draft-verdict');
    el.draftAdvice = $('draft-advice');
    el.draftExample = $('draft-example');
    el.draftClear = $('draft-clear');

    if (!el.topic) return;

    if (el.form) {
      el.form.addEventListener('submit', function (event) {
        if (event && event.preventDefault) event.preventDefault();
        run();
      });
    }
    if (el.run) el.run.addEventListener('click', function (event) {
      if (event && event.preventDefault) event.preventDefault();
      run();
    });
    if (el.clear) el.clear.addEventListener('click', clearAll);
    if (el.example) el.example.addEventListener('click', fillExample);
    if (el.copy) el.copy.addEventListener('click', copyOutput);
    if (el.download) el.download.addEventListener('click', download);

    if (el.cps) el.cps.addEventListener('input', function () {
      updateCpsLabel();
      schedule();
      scheduleDraft();
    });
    [el.topic, el.target, el.number, el.point1, el.point2, el.point3, el.cta, el.thumb].forEach(function (node) {
      if (node) node.addEventListener('input', schedule);
    });
    if (el.seconds) el.seconds.addEventListener('input', function () {
      schedule();
      scheduleDraft();
    });
    [el.type, el.hook].forEach(function (node) {
      if (node) node.addEventListener('change', function () {
        if (node === el.type) onTypeChange();
        else schedule();
      });
    });

    if (el.draftInput) {
      el.draftInput.addEventListener('input', scheduleDraft);
    }
    if (el.draftExample) el.draftExample.addEventListener('click', fillDraftExample);
    if (el.draftClear) el.draftClear.addEventListener('click', clearDraft);

    updateCpsLabel();
    clearResult();
    updateDraft();
    announce('입력한 내용은 이 브라우저 밖으로 나가지 않습니다.');
  }

  root.KeulmaeScriptPlanUI = {
    init: init,
    run: run,
    clearResult: clearResult,
    updateDraft: updateDraft,
    copyOutput: copyOutput,
    download: download,
    fillExample: fillExample,
    state: state
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this, typeof document !== 'undefined' ? document : null);
