/* ==========================================================================
   쇼츠 자막·해시태그 변환기 — 화면 조작
   --------------------------------------------------------------------------
   · 입력한 대본·자막·제목은 이 브라우저 안에서만 처리합니다(서버 요청 0).
   · 규칙은 assets/captions.js(계산)에 있고, 이 파일은 화면과 내려받기만 다룹니다.
   · 결과는 textContent/value 로만 넣습니다(입력값을 HTML로 해석하지 않음).
   ========================================================================== */
(function (root, doc) {
  'use strict';

  var L = root.KeulmaeCaptions;
  if (!L || !doc) return;

  var MODES = {
    script: {
      label: '대본·문장 (줄바꿈은 자막 경계)',
      placeholder: '대본을 붙여 넣으세요. 줄바꿈마다 자막이 나뉘고, 긴 문장은 읽는 속도에 맞춰 잘립니다.\n예) 안녕하세요. 오늘은 카드값 이야기입니다.',
      button: '자막 만들기'
    },
    convert: {
      label: 'SRT 또는 VTT 자막 붙여 넣기',
      placeholder: '1\n00:00:00,000 --> 00:00:02,000\n안녕하세요.\n\n2\n00:00:02,000 --> 00:00:04,000\n오늘은 카드값 이야기입니다.',
      button: '변환하기'
    },
    tags: {
      label: '영상 제목·핵심 문장',
      placeholder: '예) 7월 입사, 1~6월 카드값은 공제 0원',
      button: '해시태그 만들기'
    }
  };

  var EXAMPLES = {
    script: '안녕하세요. 오늘은 3.3% 원천징수 이야기입니다.\n프리랜서라면 결제 금액에서 3.3%를 떼고 받습니다.\n이 계산기가 실수령액을 바로 보여 드립니다.',
    convert: '1\n00:00:00,000 --> 00:00:01,200\n안녕하세요.\n\n2\n00:00:01,200 --> 00:00:04,200\n오늘은 카드값 이야기입니다.\n\n3\n00:00:04,200 --> 00:00:06,000\n끝까지 들어 주세요.',
    tags: '7월 입사, 1~6월 카드값은 공제 0원'
  };

  var state = {
    mode: 'script',
    result: '',
    filename: '',
    mime: 'text/plain',
    timer: 0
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

  function message(message) {
    if (!el.msg) return;
    if (message) {
      text(el.msg, message);
      show(el.msg, true);
    } else {
      text(el.msg, '');
      show(el.msg, false);
    }
  }

  function currentMode() {
    if (el.modeScript && el.modeScript.checked) return 'script';
    if (el.modeConvert && el.modeConvert.checked) return 'convert';
    if (el.modeTags && el.modeTags.checked) return 'tags';
    return 'script';
  }

  function syncMode() {
    state.mode = currentMode();
    var info = MODES[state.mode];
    show(el.optScript, state.mode === 'script');
    show(el.optConvert, state.mode === 'convert');
    show(el.optTags, state.mode === 'tags');
    if (el.inputLabel) text(el.inputLabel, info.label);
    if (el.input) {
      el.input.setAttribute('placeholder', info.placeholder);
      el.input.setAttribute('aria-label', info.label);
    }
    if (el.run) text(el.run, info.button);
    message('');
  }

  function clearResult() {
    state.result = '';
    state.filename = '';
    if (el.output) el.output.value = '';
    if (el.outName) text(el.outName, '아직 만든 결과가 없습니다.');
    text(el.stat1Val, '—');
    text(el.stat2Val, '—');
    if (el.copy) el.copy.disabled = true;
    if (el.download) el.download.disabled = true;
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

  function runScript(input) {
    var res = L.buildSubtitle(input, {
      maxChars: numberOr(el.maxChars && el.maxChars.value, L.DEFAULTS.maxChars),
      cps: numberOr(el.cps && el.cps.value, L.DEFAULTS.cps),
      format: el.subFormat && el.subFormat.value === 'vtt' ? 'vtt' : 'srt'
    });
    if (!res.cues.length) {
      clearResult();
      message('대본을 붙여 넣어 주세요.');
      announce('만들 자막이 없습니다.');
      return;
    }
    setResult(res.output, 'shorts-caption.' + res.format, res.format === 'vtt' ? 'text/vtt' : 'application/x-subrip');
    setStats('자막 수', res.stats.cueCount + '개', '총 길이', L.formatClock(res.stats.totalMs));
    message('');
    announce('자막 ' + res.stats.cueCount + '개를 만들었습니다. 총 길이 ' + L.formatClock(res.stats.totalMs) + '.');
  }

  function runConvert(input) {
    var target = el.convFormat ? el.convFormat.value : 'text';
    var conv = L.convertSubtitles(input, target);
    if (!conv.ok) {
      clearResult();
      message('SRT·VTT 자막 형식을 찾지 못했습니다. 타임코드와 화살표(-->)가 있는 자막을 붙여 넣어 주세요.');
      announce('변환할 자막이 없습니다.');
      return;
    }
    var ext = target === 'vtt' ? 'vtt' : target === 'srt' ? 'srt' : 'txt';
    var mime = target === 'vtt' ? 'text/vtt' : target === 'srt' ? 'application/x-subrip' : 'text/plain';
    setResult(conv.output, 'subtitle.' + ext, mime);
    var st = L.subtitleStats(conv.cues);
    if (target === 'text') {
      setStats('자막 수', st.cueCount + '개', '대사 길이', st.charCount.toLocaleString('en-US') + '자');
    } else {
      setStats('자막 수', st.cueCount + '개', '총 길이', L.formatClock(st.totalMs));
    }
    message('');
    announce(conv.format.toUpperCase() + ' 자막 ' + st.cueCount + '개를 ' + (target === 'text' ? '대본으로' : target.toUpperCase() + '로') + ' 바꿨습니다.');
  }

  function runTags(input) {
    var tags = L.generateHashtags(
      { title: input, keywords: el.tagKeywords ? el.tagKeywords.value : '' },
      {
        count: numberOr(el.tagCount && el.tagCount.value, L.DEFAULTS.count),
        includeBase: el.tagBase ? !!el.tagBase.checked : true
      }
    );
    var output = L.formatHashtags(tags);
    if (!output) {
      clearResult();
      message('제목이나 핵심 단어를 한두 개 넣어 주세요.');
      announce('만들 해시태그가 없습니다.');
      return;
    }
    setResult(output, 'hashtags.txt', 'text/plain');
    setStats('해시태그', tags.length + '개', '글자 수', output.length.toLocaleString('en-US') + '자');
    message('');
    announce('해시태그 ' + tags.length + '개를 만들었습니다.');
  }

  function run() {
    if (!el.input) return;
    var input = el.input.value;
    if (!String(input).trim()) {
      clearResult();
      message(state.mode === 'tags' ? '제목이나 핵심 단어를 입력해 주세요.' : '내용을 붙여 넣어 주세요.');
      announce('입력이 비어 있습니다.');
      return;
    }
    if (String(input).length > L.DEFAULTS.maxInput) {
      clearResult();
      message('입력이 너무 깁니다(5만 자까지). 나눠서 넣어 주세요.');
      announce('입력이 너무 깁니다.');
      return;
    }
    if (state.mode === 'convert') runConvert(input);
    else if (state.mode === 'tags') runTags(input);
    else runScript(input);
  }

  function schedule() {
    if (state.timer) root.clearTimeout(state.timer);
    state.timer = root.setTimeout(function () {
      state.timer = 0;
      if (el.input && String(el.input.value).trim()) run();
      else {
        clearResult();
        message('');
      }
    }, 180);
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
            announce('결과를 복사했습니다.');
            return;
          }
        }
      } catch (e) { /* 아래 안내로 넘어갑니다 */ }
      announce('자동으로 복사하지 못했습니다. 결과 상자를 눌러 직접 복사해 주세요.');
    }
    try {
      if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
        root.navigator.clipboard.writeText(value).then(function () {
          announce('결과를 복사했습니다.');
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
    a.download = state.filename || 'shorts-caption.txt';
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

  function fillExample() {
    if (!el.input) return;
    state.mode = currentMode();
    el.input.value = EXAMPLES[state.mode] || '';
    if (state.mode === 'tags' && el.tagKeywords) el.tagKeywords.value = '연말정산, 중도입사, 카드공제';
    run();
  }

  function clearAll() {
    if (el.input) el.input.value = '';
    if (el.tagKeywords) el.tagKeywords.value = '';
    clearResult();
    message('');
    announce('입력과 결과를 지웠습니다.');
  }

  function init() {
    el.input = $('cap-input');
    el.inputLabel = $('cap-input-label');
    el.maxChars = $('max-chars');
    el.cps = $('cps');
    el.cpsVal = $('cps-val');
    el.subFormat = $('sub-format');
    el.convFormat = $('conv-format');
    el.tagKeywords = $('tag-keywords');
    el.tagCount = $('tag-count');
    el.tagBase = $('tag-base');
    el.optScript = $('opt-script');
    el.optConvert = $('opt-convert');
    el.optTags = $('opt-tags');
    el.modeScript = $('mode-script');
    el.modeConvert = $('mode-convert');
    el.modeTags = $('mode-tags');
    el.run = $('run');
    el.clear = $('cap-clear');
    el.example = $('cap-example');
    el.form = $('cap-form');
    el.output = $('cap-output');
    el.outName = $('cap-out-name');
    el.msg = $('cap-msg');
    el.copy = $('copy');
    el.download = $('download');
    el.status = $('status');
    el.stat1Label = $('stat1-label');
    el.stat1Val = $('stat1-val');
    el.stat2Label = $('stat2-label');
    el.stat2Val = $('stat2-val');

    if (!el.input) return;

    [el.modeScript, el.modeConvert, el.modeTags].forEach(function (radio) {
      if (radio) radio.addEventListener('change', function () {
        syncMode();
        if (String(el.input.value).trim()) run();
        else clearResult();
      });
    });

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
      text(el.cpsVal, Number(el.cps.value).toFixed(1).replace(/\.0$/, '') + '자/초');
      schedule();
    });
    [el.input, el.maxChars, el.tagKeywords].forEach(function (node) {
      if (node) node.addEventListener('input', schedule);
    });
    [el.subFormat, el.convFormat, el.tagCount, el.tagBase].forEach(function (node) {
      if (node) node.addEventListener('change', schedule);
    });

    if (el.cps && el.cpsVal) text(el.cpsVal, Number(el.cps.value).toFixed(1).replace(/\.0$/, '') + '자/초');

    clearResult();
    syncMode();
    announce('입력한 내용은 이 브라우저 밖으로 나가지 않습니다.');
  }

  root.KeulmaeCaptionsUI = {
    init: init,
    run: run,
    syncMode: syncMode,
    clearResult: clearResult,
    copyOutput: copyOutput,
    download: download,
    fillExample: fillExample,
    state: state
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this, typeof document !== 'undefined' ? document : null);
