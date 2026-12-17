/* ==========================================================================
   유튜브 대본 기획서·읽기 시간 계산기 로직 (무료 웹도구 8호, 2026-12-17)
   --------------------------------------------------------------------------
   하는 일
   · 영상 유형(쇼츠·중간·롱폼)과 길이·말하기 속도로 후크 → 도입 → 문제 → 해결
     → 요약 타임라인의 초·목표 글자 수를 배분합니다.
   · 주제·대상·핵심 숫자·포인트 3개·CTA로 대본 템플릿(Markdown)을 만듭니다.
   · 붙여 넣은 대본의 글자 수(공백 포함/제외)·문장 수·예상 읽기 시간을 재고
     목표 길이와 비교합니다.
   · 모든 계산은 이 파일 안에서만 합니다. 서버 요청·외부 라이브러리가 없습니다.
   이 파일은 브라우저(window.KeulmaeScriptPlan)와 Node(module.exports) 양쪽에서 씁니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var DEFAULTS = Object.freeze({
    type: 'shorts',
    seconds: 45,
    cps: 5,            // 초당 글자 수(공백 제외) — 말하기 속도
    minCps: 2,
    maxCps: 8,
    minSeconds: 10,
    maxSeconds: 3600,
    maxInput: 20000,
    fitSlack: 0.1      // 목표 길이의 ±10%를 '딱 맞음'으로 봅니다.
  });

  var PRESETS = Object.freeze({
    shorts: Object.freeze({
      id: 'shorts', label: '쇼츠·릴스 (세로)',
      seconds: 45, minSeconds: 10, maxSeconds: 90, hookSec: 3,
      weights: Object.freeze({ intro: 15, problem: 25, solve: 40, summary: 20 })
    }),
    mid: Object.freeze({
      id: 'mid', label: '중간 영상 (1~3분)',
      seconds: 120, minSeconds: 30, maxSeconds: 300, hookSec: 6,
      weights: Object.freeze({ intro: 12, problem: 22, solve: 42, summary: 24 })
    }),
    long: Object.freeze({
      id: 'long', label: '롱폼 (5~15분)',
      seconds: 480, minSeconds: 180, maxSeconds: 3600, hookSec: 15,
      weights: Object.freeze({ intro: 10, problem: 20, solve: 45, summary: 25 })
    })
  });

  var SECTION_KEYS = Object.freeze(['hook', 'intro', 'problem', 'solve', 'summary']);

  var SECTION_LABELS = Object.freeze({
    hook: '후크', intro: '도입', problem: '문제', solve: '해결', summary: '요약'
  });

  var SECTION_HINTS = Object.freeze({
    hook: '첫 2초 안에 시선을 붙잡는 한 문장. 핵심 숫자가 있으면 여기서 꺼냅니다.',
    intro: '무엇을, 누구에게, 얼마나 다루는지 한 문장으로 예고합니다.',
    problem: '시청자가 겪는 상황과 왜 지금 봐야 하는지 적습니다.',
    solve: '핵심 포인트 3개 이하. 포인트마다 예시·숫자를 붙입니다.',
    summary: '한 문장 정리 + 다음 행동(CTA) 한 번.'
  });

  var HOOKS = Object.freeze({
    number: Object.freeze({ label: '숫자형', hint: '핵심 숫자를 먼저 던집니다.' }),
    question: Object.freeze({ label: '질문형', hint: '시청자에게 바로 질문을 던집니다.' }),
    twist: Object.freeze({ label: '반전형', hint: '통념을 뒤집는 한 문장으로 시작합니다.' }),
    empathy: Object.freeze({ label: '공감형', hint: '대상 시청자의 상황을 먼저 짚습니다.' }),
    mystery: Object.freeze({ label: '호기심형', hint: '끝까지 볼 이유를 남깁니다.' })
  });

  /* ── 공통 도우미 ─────────────────────────────────────────── */

  function clean(text) {
    return String(text === null || text === undefined ? '' : text)
      .replace(/^\uFEFF/, '')
      .replace(/\r\n?/g, '\n');
  }

  function pad(n, width) {
    var s = String(n);
    while (s.length < width) s = '0' + s;
    return s;
  }

  function cpChars(s) {
    return Array.from(String(s));
  }

  function cpLen(s) {
    return Array.from(String(s)).length;
  }

  function clampInt(value, lo, hi, fallback) {
    var n = Number(value);
    if (!isFinite(n)) n = fallback;
    n = Math.round(n);
    if (n < lo) n = lo;
    if (n > hi) n = hi;
    return n;
  }

  function clampNum(value, lo, hi, fallback) {
    var n = Number(value);
    if (!isFinite(n)) n = fallback;
    if (n < lo) n = lo;
    if (n > hi) n = hi;
    return n;
  }

  function withComma(n) {
    var s = String(Math.round(Number(n) || 0));
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  function normalizeType(type) {
    return PRESETS[type] ? type : DEFAULTS.type;
  }

  function normalizeHookType(kind) {
    return HOOKS[kind] ? kind : 'number';
  }

  /** "0:45" · "1:20" · "1:02:03" */
  function formatClock(sec) {
    var total = Math.max(0, Math.round(Number(sec) || 0));
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) return h + ':' + pad(m, 2) + ':' + pad(s, 2);
    return m + ':' + pad(s, 2);
  }

  /** 초를 정수로 나눠 합이 total 이 되게 합니다(최대 나머지 방식). */
  function allocate(total, weights) {
    var sum = 0;
    var i;
    for (i = 0; i < weights.length; i += 1) sum += Number(weights[i]) || 0;
    if (!(sum > 0)) sum = 1;
    var raw = weights.map(function (w) { return total * (Number(w) || 0) / sum; });
    var out = raw.map(function (v) { return Math.floor(v); });
    var used = out.reduce(function (a, b) { return a + b; }, 0);
    var order = raw.map(function (v, idx) { return { i: idx, frac: v - Math.floor(v) }; });
    order.sort(function (a, b) { return (b.frac - a.frac) || (a.i - b.i); });
    var k = 0;
    while (used < total && order.length) {
      out[order[k % order.length].i] += 1;
      used += 1;
      k += 1;
    }
    return out;
  }

  /* ── 타임라인 ─────────────────────────────────────────────── */

  /**
   * opts = { type, seconds, cps }
   * 후크는 고정(쇼츠 3초·중간 6초·롱폼 15초, 전체의 20%를 넘지 않음),
   * 나머지를 도입·문제·해결·요약 비중으로 나눕니다.
   */
  function buildTimeline(opts) {
    opts = opts || {};
    var type = normalizeType(opts.type);
    var preset = PRESETS[type];
    var seconds = clampInt(opts.seconds, preset.minSeconds, preset.maxSeconds, preset.seconds);
    var cps = clampNum(opts.cps, DEFAULTS.minCps, DEFAULTS.maxCps, DEFAULTS.cps);
    var hookSec = Math.min(preset.hookSec, Math.max(2, Math.floor(seconds * 0.2)));
    var rest = seconds - hookSec;
    var keys = ['intro', 'problem', 'solve', 'summary'];
    var weights = keys.map(function (k) { return preset.weights[k]; });
    var parts = allocate(rest, weights);

    var sections = [];
    var cursor = 0;
    function push(key, secs) {
      var start = cursor;
      var end = cursor + secs;
      sections.push({
        key: key,
        label: SECTION_LABELS[key],
        index: sections.length + 1,
        startSec: start,
        endSec: end,
        seconds: secs,
        startClock: formatClock(start),
        endClock: formatClock(end),
        chars: Math.round(end * cps) - Math.round(start * cps)
      });
      cursor = end;
    }
    push('hook', hookSec);
    keys.forEach(function (k, idx) { push(k, parts[idx]); });

    return {
      type: type,
      label: preset.label,
      seconds: seconds,
      cps: cps,
      hookSec: hookSec,
      targetChars: Math.round(seconds * cps),
      sections: sections
    };
  }

  /* ── 대본 템플릿 ──────────────────────────────────────────── */

  function withDot(s) {
    var t = String(s || '').trim();
    if (!t) return '';
    return /[.!?。！？]$/.test(t) ? t : t + '.';
  }

  function hasBatchim(word) {
    var chars = cpChars(String(word || '').trim());
    if (!chars.length) return false;
    var code = chars[chars.length - 1].charCodeAt(0);
    if (code < 0xAC00 || code > 0xD7A3) return false;
    return (code - 0xAC00) % 28 !== 0;
  }

  function buildHook(kind, c) {
    var topic = '"' + c.topic + '"';
    var num = c.keyNumber ? ' 핵심 숫자는 ' + c.keyNumber + '.' : '';
    switch (normalizeHookType(kind)) {
      case 'question':
        return topic + ', 혹시 궁금하셨나요?' + num;
      case 'twist':
        return topic + ', 반대로 알고 계셨나요?' + num;
      case 'empathy':
        return (c.target ? c.target + (hasBatchim(c.target) ? '이라면 ' : '라면 ') : '한 번쯤 ') + '겪어 봤을 ' + topic + ' 이야기입니다.' + num;
      case 'mystery':
        return topic + ', 끝까지 보면 이유가 보입니다.' + num;
      default:
        return (c.keyNumber ? '숫자 ' + c.keyNumber + '. ' : '') + topic + ', ' + c.seconds + '초면 충분합니다.';
    }
  }

  function buildIntro(topic, target, keyNumber, timeline) {
    var parts = ['오늘 다룰 주제는 "' + topic + '"입니다.'];
    if (target) parts.push('대상은 ' + target + '입니다.');
    parts.push(timeline.seconds + '초 안에 핵심만 정리합니다.');
    if (keyNumber) parts.push('먼저 기억할 숫자는 ' + keyNumber + '입니다.');
    return parts.join(' ');
  }

  function buildProblem(topic, keyNumber) {
    var parts = ['"' + topic + '" — 왜 문제일까요?', '시청자가 겪는 상황을 한 줄로 적어 보세요.'];
    if (keyNumber) parts.push('핵심 숫자 ' + keyNumber + '도 여기서 꺼내 보세요.');
    return parts.join(' ');
  }

  function buildSolve(points) {
    var labels = ['첫째', '둘째', '셋째'];
    var parts = ['해결은 세 가지입니다.'];
    for (var i = 0; i < 3; i += 1) {
      parts.push(labels[i] + ', ' + withDot(points[i] || '[핵심 포인트 ' + (i + 1) + ']'));
    }
    parts.push('각 포인트는 이 구간의 목표 글자 수에 맞춰 예시와 숫자를 곁들여 풀어 쓰세요.');
    return parts.join(' ');
  }

  function buildSummary(points, cta) {
    var filled = [];
    for (var i = 0; i < 3; i += 1) if (points[i]) filled.push(String(points[i]).replace(/[.!?。！？]$/, ''));
    var parts = ['정리합니다.'];
    if (filled.length) parts.push('핵심은 ' + filled.join(', ') + '입니다.');
    else parts.push('핵심 포인트 세 가지를 한 문장으로 다시 말해 보세요.');
    parts.push(cta ? withDot(cta) : '구독과 좋아요로 마무리하세요.');
    return parts.join(' ');
  }

  function renderMarkdown(plan) {
    var tl = plan.timeline;
    var lines = [];
    lines.push('# 유튜브 대본 기획서 — ' + plan.topic);
    lines.push('');
    lines.push('| 항목 | 내용 |');
    lines.push('|---|---|');
    lines.push('| 영상 유형 | ' + tl.label + ' · ' + formatClock(tl.seconds) + ' (' + tl.seconds + '초) |');
    lines.push('| 말하기 속도 | ' + tl.cps + '자/초 (분당 ' + withComma(tl.cps * 60) + '자) |');
    lines.push('| 목표 글자 수 | ' + withComma(tl.targetChars) + '자 (공백 제외) |');
    lines.push('| 대상 시청자 | ' + (plan.target || '—') + ' |');
    lines.push('| 후크 유형 | ' + HOOKS[plan.hookType].label + ' |');
    lines.push('| 핵심 숫자 | ' + (plan.keyNumber || '—') + ' |');
    lines.push('| 썸네일 문구 | ' + (plan.thumb ? plan.thumb + ' (' + cpLen(plan.thumb) + '자)' : '—') + ' |');
    lines.push('');
    lines.push('## 타임라인');
    lines.push('');
    lines.push('| 순서 | 구간 | 시간 | 초 | 목표 글자 수 |');
    lines.push('|---|---|---|---|---|');
    tl.sections.forEach(function (s) {
      lines.push('| ' + s.index + ' | ' + s.label + ' | ' + s.startClock + '–' + s.endClock + ' | ' + s.seconds + ' | ' + withComma(s.chars) + '자 |');
    });
    lines.push('');
    lines.push('## 대본 템플릿');
    plan.sections.forEach(function (s) {
      lines.push('');
      lines.push('### ' + s.index + '. ' + s.label + ' · ' + s.startClock + '–' + s.endClock + ' · ' + withComma(s.chars) + '자');
      lines.push('');
      lines.push(s.text);
      lines.push('');
      lines.push('> 쓰는 법: ' + SECTION_HINTS[s.key]);
    });
    lines.push('');
    lines.push('## 쓰기 전 점검');
    lines.push('');
    lines.push('- [ ] 첫 2초 안에 후크와 핵심 숫자가 나온다');
    lines.push('- [ ] 도입 → 문제 → 해결 → 요약 순서를 지켰다');
    lines.push('- [ ] 핵심 포인트는 3개 이하이다');
    lines.push('- [ ] 마지막 CTA는 한 번만 나온다');
    lines.push('- [ ] 목표 글자 수 ' + withComma(tl.targetChars) + '자 안팎(±10%)에 맞췄다');
    lines.push('');
    return lines.join('\n');
  }

  /**
   * input = { topic, target, hookType, keyNumber, point1..3, cta, thumb, type, seconds, cps }
   */
  function buildPlan(input) {
    input = input || {};
    var topic = clean(input.topic).trim().replace(/\s+/g, ' ').slice(0, 120);
    if (!topic) {
      return { ok: false, error: 'topic', message: '영상 주제를 입력해 주세요.' };
    }
    var target = clean(input.target).trim().replace(/\s+/g, ' ').slice(0, 80);
    var keyNumber = clean(input.keyNumber).trim().replace(/\s+/g, ' ').slice(0, 40);
    var points = [input.point1, input.point2, input.point3].map(function (p) {
      return clean(p).trim().replace(/\s+/g, ' ').slice(0, 80);
    });
    var cta = clean(input.cta).trim().replace(/\s+/g, ' ').slice(0, 60);
    var thumb = clean(input.thumb).trim().replace(/\s+/g, ' ').slice(0, 60);
    var hookType = normalizeHookType(input.hookType);
    var tl = buildTimeline({ type: input.type, seconds: input.seconds, cps: input.cps });

    var texts = {
      hook: buildHook(hookType, { topic: topic, target: target, keyNumber: keyNumber, seconds: tl.seconds }),
      intro: buildIntro(topic, target, keyNumber, tl),
      problem: buildProblem(topic, keyNumber),
      solve: buildSolve(points),
      summary: buildSummary(points, cta)
    };
    var sections = tl.sections.map(function (s) {
      return {
        key: s.key,
        label: s.label,
        index: s.index,
        startSec: s.startSec,
        endSec: s.endSec,
        seconds: s.seconds,
        startClock: s.startClock,
        endClock: s.endClock,
        chars: s.chars,
        text: texts[s.key],
        hint: SECTION_HINTS[s.key]
      };
    });
    var plan = {
      topic: topic,
      target: target,
      keyNumber: keyNumber,
      points: points,
      cta: cta,
      thumb: thumb,
      hookType: hookType,
      timeline: tl,
      sections: sections
    };
    plan.markdown = renderMarkdown(plan);
    plan.filename = 'script-plan.md';
    return {
      ok: true,
      topic: plan.topic,
      target: plan.target,
      keyNumber: plan.keyNumber,
      points: plan.points,
      cta: plan.cta,
      thumb: plan.thumb,
      hookType: plan.hookType,
      timeline: tl,
      sections: sections,
      markdown: plan.markdown,
      filename: plan.filename
    };
  }

  /* ── 대본 점검 (글자수·읽기 시간) ─────────────────────────── */

  /** 말하는 글자 수 — 공백을 뺀 글자 수 */
  function speakLen(text) {
    return cpLen(clean(text).replace(/\s+/g, ''));
  }

  function countChars(text) {
    var src = clean(text).replace(/\s+/g, ' ').trim();
    if (!src) return { withSpaces: 0, withoutSpaces: 0 };
    return { withSpaces: cpLen(src), withoutSpaces: speakLen(src) };
  }

  /** 문장부호(.?!。！？)나 줄바꿈으로 문장을 나눕니다. 소수점(3.3%)은 나누지 않음. */
  function splitDraftSentences(text) {
    var src = clean(text);
    if (!src.trim()) return [];
    var out = [];
    var terminators = '.!?。！？';
    var closers = '"\'”’」』)]';
    src.split(/\n+/).forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var chars = cpChars(t);
      var buf = '';
      var i;
      for (i = 0; i < chars.length; i += 1) {
        var ch = chars[i];
        buf += ch;
        if (terminators.indexOf(ch) < 0) continue;
        // 소수점(3.3%)은 문장 끝이 아님
        if (ch === '.' && /\d/.test(chars[i - 1] || '') && /\d/.test(chars[i + 1] || '')) continue;
        var next = chars[i + 1] || '';
        // 연속 문장부호(?!, ...)는 한 문장으로 붙여 둠
        if (next && terminators.indexOf(next) >= 0) continue;
        // 닫는 따옴표·괄호가 바로 오면 그다음이 공백·끝일 때 문장 끝
        if (next && closers.indexOf(next) >= 0) {
          var after = chars[i + 2] || '';
          if (!after || /\s/.test(after)) {
            buf += next;
            i += 1;
            out.push(buf.trim());
            buf = '';
          }
          continue;
        }
        if (!next || /\s/.test(next)) {
          var piece = buf.trim();
          if (piece) out.push(piece);
          buf = '';
        }
      }
      if (buf.trim()) out.push(buf.trim());
    });
    return out;
  }

  function estimateSeconds(text, cps) {
    var speed = clampNum(cps, DEFAULTS.minCps, DEFAULTS.maxCps, DEFAULTS.cps);
    return speakLen(text) / speed;
  }

  /**
   * opts = { cps, targetSeconds }
   * verdict: 'short' | 'fit' | 'long' (목표의 ±10%를 딱 맞음으로 봅니다)
   */
  function draftReport(text, opts) {
    opts = opts || {};
    var src = clean(text).trim();
    if (!src) return { ok: false };
    var cps = clampNum(opts.cps, DEFAULTS.minCps, DEFAULTS.maxCps, DEFAULTS.cps);
    var targetSeconds = clampInt(opts.targetSeconds, DEFAULTS.minSeconds, DEFAULTS.maxSeconds, DEFAULTS.seconds);
    var counts = countChars(src);
    var sentences = splitDraftSentences(src).length;
    var seconds = counts.withoutSpaces / cps;
    var targetChars = Math.round(targetSeconds * cps);
    var slack = targetSeconds * DEFAULTS.fitSlack;
    var verdict = seconds < targetSeconds - slack ? 'short' : seconds > targetSeconds + slack ? 'long' : 'fit';
    var diffSeconds = seconds - targetSeconds;
    var diffChars = counts.withoutSpaces - targetChars;
    var advice;
    if (verdict === 'short') {
      advice = '목표보다 ' + Math.round(Math.abs(diffSeconds)) + '초 짧습니다. 약 ' + withComma(Math.abs(diffChars)) + '자를 더하면 맞습니다.';
    } else if (verdict === 'long') {
      advice = '목표보다 ' + Math.round(Math.abs(diffSeconds)) + '초 깁니다. 약 ' + withComma(Math.abs(diffChars)) + '자를 덜어 내세요.';
    } else {
      advice = '목표 길이(' + formatClock(targetSeconds) + ')에 딱 맞습니다. 그대로 대본을 완성해 보세요.';
    }
    return {
      ok: true,
      withSpaces: counts.withSpaces,
      withoutSpaces: counts.withoutSpaces,
      sentences: sentences,
      seconds: seconds,
      targetSeconds: targetSeconds,
      targetChars: targetChars,
      cps: cps,
      percent: Math.round(seconds / targetSeconds * 100),
      verdict: verdict,
      diffSeconds: diffSeconds,
      diffChars: diffChars,
      advice: advice
    };
  }

  var api = {
    DEFAULTS: DEFAULTS,
    PRESETS: PRESETS,
    SECTION_KEYS: SECTION_KEYS,
    SECTION_LABELS: SECTION_LABELS,
    SECTION_HINTS: SECTION_HINTS,
    HOOKS: HOOKS,
    clean: clean,
    cpLen: cpLen,
    clampInt: clampInt,
    clampNum: clampNum,
    withComma: withComma,
    normalizeType: normalizeType,
    normalizeHookType: normalizeHookType,
    formatClock: formatClock,
    allocate: allocate,
    buildTimeline: buildTimeline,
    buildHook: buildHook,
    buildPlan: buildPlan,
    speakLen: speakLen,
    countChars: countChars,
    splitDraftSentences: splitDraftSentences,
    estimateSeconds: estimateSeconds,
    draftReport: draftReport
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KeulmaeScriptPlan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
