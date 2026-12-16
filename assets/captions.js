/* ==========================================================================
   쇼츠 자막·해시태그 변환기 로직 (무료 웹도구 7호, 2026-12-17)
   --------------------------------------------------------------------------
   하는 일
   · 대본(텍스트) → SRT·VTT 자막: 읽는 속도(초당 글자 수)로 자막마다 시간을 배분합니다.
   · SRT·VTT 자막 → 대본 텍스트 / 다른 자막 형식으로 변환: 타임코드를 읽어 다시 씁니다.
   · 제목·키워드 → 해시태그 초안: 공백·기호를 지우고 중복을 없앱니다.
   · 모든 계산은 이 파일 안에서만 합니다. 서버 요청·외부 라이브러리가 없습니다.
   이 파일은 브라우저(window.KeulmaeCaptions)와 Node(module.exports) 양쪽에서 씁니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var DEFAULTS = Object.freeze({
    maxChars: 20,
    minChars: 8,
    maxCharsLimit: 40,
    cps: 5,            // 초당 글자 수(공백 제외) — 쇼츠 자막 기본값
    minCps: 1,
    maxCps: 15,
    minMs: 700,        // 자막 하나의 최소 표시 시간
    maxMs: 6000,       // 자막 하나의 최대 표시 시간
    count: 10,         // 해시태그 기본 개수
    maxInput: 50000    // 입력 상한(글자)
  });

  var BASE_TAGS = Object.freeze(['쇼츠', 'Shorts', '유튜브쇼츠']);

  var STOPWORDS = Object.freeze({
    '및': 1, '또는': 1, '그리고': 1, '하지만': 1, '그래서': 1, '그러나': 1,
    '이': 1, '그': 1, '저': 1, '것': 1, '수': 1, '때': 1, '더': 1, '왜': 1,
    '어떻게': 1, '무엇': 1, '어떤': 1, '진짜': 1, '완전': 1, '오늘': 1, '지금': 1,
    '다시': 1, '모두': 1, '때문에': 1, '위해': 1, '대한': 1, '관련': 1, '이번': 1,
    '그냥': 1, '너무': 1, '매우': 1, '아주': 1, '정말': 1, '여러분': 1, '우리': 1,
    '이것': 1, '저것': 1, '그것': 1, '있다': 1, '없다': 1, '한다': 1, '된다': 1,
    '입니다': 1, '합니다': 1, '해요': 1, '이에요': 1, '예요': 1
  });

  var PARTICLES = ['으로', '에서', '까지', '부터', '처럼', '보다', '라고', '라는',
    '와', '과', '은', '는', '이', '가', '을', '를', '의', '에', '로', '도', '만'];

  var ENTITIES = {
    '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"',
    '&#39;': "'", '&#x27;': "'", '&nbsp;': ' '
  };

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

  function collapse(s) {
    return String(s).replace(/[ \t\u00a0]+/g, ' ').trim();
  }

  /* ── 타임코드 ─────────────────────────────────────────────── */

  /**
   * "00:01:02,500" · "00:01:02.500" · "01:02.500" · "01:02" -> 밀리초.
   * 형식이 맞지 않거나 분·초가 60 이상이면 null.
   */
  function parseTimecode(value) {
    if (typeof value === 'number') {
      return isFinite(value) && value >= 0 ? Math.round(value) : null;
    }
    var s = String(value === null || value === undefined ? '' : value).trim().replace(',', '.');
    if (!s) return null;
    var m = /^(?:(\d{1,4}):)?(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(s);
    if (!m) return null;
    var h = m[1] ? parseInt(m[1], 10) : 0;
    var mi = parseInt(m[2], 10);
    var sec = parseInt(m[3], 10);
    if (mi > 59 || sec > 59) return null;
    var frac = m[4] ? parseInt((m[4] + '000').slice(0, 3), 10) : 0;
    return ((h * 60 + mi) * 60 + sec) * 1000 + frac;
  }

  function timeParts(ms) {
    ms = Math.max(0, Math.round(Number(ms) || 0));
    var h = Math.floor(ms / 3600000); ms -= h * 3600000;
    var m = Math.floor(ms / 60000); ms -= m * 60000;
    var s = Math.floor(ms / 1000); ms -= s * 1000;
    return { h: h, m: m, s: s, ms: ms };
  }

  function formatSrtTime(ms) {
    var p = timeParts(ms);
    return pad(p.h, 2) + ':' + pad(p.m, 2) + ':' + pad(p.s, 2) + ',' + pad(p.ms, 3);
  }

  function formatVttTime(ms) {
    var p = timeParts(ms);
    return pad(p.h, 2) + ':' + pad(p.m, 2) + ':' + pad(p.s, 2) + '.' + pad(p.ms, 3);
  }

  /** 0:00 · 0:05 · 1:23 · 1:02:03 처럼 사람이 읽는 길이 표기 */
  function formatClock(ms) {
    ms = Math.max(0, Math.round(Number(ms) || 0));
    var total = Math.floor(ms / 1000);
    var h = Math.floor(total / 3600);
    var m = Math.floor((total % 3600) / 60);
    var s = total % 60;
    if (h > 0) return h + ':' + pad(m, 2) + ':' + pad(s, 2);
    return m + ':' + pad(s, 2);
  }

  /* ── 자막 읽기 ────────────────────────────────────────────── */

  function decodeEntities(s) {
    return String(s).replace(/&(amp|lt|gt|quot|nbsp|#39|#x27);/gi, function (m) {
      return ENTITIES[m.toLowerCase()] || m;
    });
  }

  function stripMarkup(line) {
    return decodeEntities(String(line).replace(/<\/?[a-zA-Z][^>]*>/g, ''))
      .replace(/\u00a0/g, ' ')
      .trim();
  }

  /** WEBVTT 머리말이나 타임코드 쉼표 유무로 형식을 알아냅니다. */
  function detectFormat(text) {
    var s = clean(text);
    if (/^WEBVTT(?:[ \t]|$)/m.test(s)) return 'vtt';
    if (s.indexOf('-->') === -1) return null;
    var m = s.match(/(\d{1,2}:\d{1,2}(?::\d{1,2})?[.,]\d{1,3})\s*-->/);
    if (m && m[1].indexOf(',') !== -1) return 'srt';
    return 'vtt';
  }

  /** SRT·VTT 글을 {format, cues:[{start,end,text}]} 로 읽습니다. */
  function parseSubtitles(text) {
    var raw = clean(text).replace(/[ \t]+\n/g, '\n');
    var format = detectFormat(raw);
    var cues = [];
    if (!format) return { format: null, cues: cues };

    var blocks = raw.split(/\n{2,}/);
    blocks.forEach(function (block) {
      var lines = block.split('\n').map(function (l) {
        return l.replace(/\uFEFF/g, '').replace(/\s+$/, '');
      });
      while (lines.length && !lines[0].trim()) lines.shift();
      if (!lines.length) return;

      var first = lines[0].trim();
      if (/^WEBVTT/.test(first)) lines.shift();
      if (!lines.length) return;
      first = lines[0].trim();
      if (/^(NOTE|STYLE|REGION)(\s|$)/.test(first)) return;

      var arrowIdx = -1;
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].indexOf('-->') !== -1) { arrowIdx = i; break; }
      }
      if (arrowIdx === -1) return;

      var parts = lines[arrowIdx].split('-->');
      if (parts.length < 2) return;
      var start = parseTimecode(parts[0].trim());
      var end = parseTimecode(parts[1].trim().split(/\s+/)[0]);
      if (start === null || end === null || end <= start) return;

      var textLines = lines.slice(arrowIdx + 1).map(stripMarkup).filter(function (t) {
        return t.length > 0;
      });
      if (!textLines.length) return;

      cues.push({ start: start, end: end, text: textLines.join('\n') });
    });

    cues.sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    return { format: format, cues: cues };
  }

  function normalizeCues(cues) {
    if (!Array.isArray(cues)) return [];
    return cues.filter(function (c) {
      return c && typeof c.text === 'string' && c.text.trim() &&
        isFinite(c.start) && isFinite(c.end) && c.end > c.start;
    }).map(function (c) {
      return {
        start: Math.max(0, Math.round(c.start)),
        end: Math.max(0, Math.round(c.end)),
        text: clean(c.text).trim()
      };
    });
  }

  function toSrt(cues) {
    var list = normalizeCues(cues);
    if (!list.length) return '';
    return list.map(function (c, i) {
      return (i + 1) + '\n' + formatSrtTime(c.start) + ' --> ' + formatSrtTime(c.end) + '\n' + c.text;
    }).join('\n\n') + '\n';
  }

  function toVtt(cues) {
    var list = normalizeCues(cues);
    if (!list.length) return 'WEBVTT\n';
    return 'WEBVTT\n\n' + list.map(function (c) {
      return formatVttTime(c.start) + ' --> ' + formatVttTime(c.end) + '\n' + c.text;
    }).join('\n\n') + '\n';
  }

  /** 자막에서 글만 뽑아 대본으로 — 자막 하나가 한 줄이 됩니다. */
  function toPlainText(cues) {
    return normalizeCues(cues).map(function (c) {
      return c.text.replace(/\s*\n\s*/g, ' ').replace(/[ \t]+/g, ' ').trim();
    }).filter(Boolean).join('\n');
  }

  function subtitleStats(cues) {
    var list = normalizeCues(cues);
    var totalMs = 0;
    var charCount = 0;
    list.forEach(function (c) {
      totalMs += c.end - c.start;
      charCount += visibleChars(c.text);
    });
    return { cueCount: list.length, totalMs: totalMs, charCount: charCount };
  }

  /* ── 대본 → 자막 ──────────────────────────────────────────── */

  function visibleChars(s) {
    return cpLen(String(s).replace(/\s+/g, ''));
  }

  function isSentenceEnd(ch) {
    return '.?!。！？'.indexOf(ch) !== -1;
  }

  function isClosing(ch) {
    return '"\'”’)]}'.indexOf(ch) !== -1;
  }

  /** 한 줄을 문장 단위로 나눕니다. 소수점(3.3%)·줄임표는 문장 끝으로 보지 않습니다. */
  function splitSentences(paragraph) {
    var cps = cpChars(collapse(paragraph));
    var out = [];
    var buf = '';
    for (var i = 0; i < cps.length; i++) {
      var ch = cps[i];
      buf += ch;
      if (isSentenceEnd(ch)) {
        while (i + 1 < cps.length && (isSentenceEnd(cps[i + 1]) || cps[i + 1] === '…' || isClosing(cps[i + 1]))) {
          i += 1;
          buf += cps[i];
        }
        var next = i + 1 < cps.length ? cps[i + 1] : '';
        // "3.3%", "U.S" 처럼 마침표 뒤에 바로 글자·숫자가 오면 문장이 끝난 것이 아닙니다.
        if (ch === '.' && next && next !== ' ' && next !== '\n' && /[0-9A-Za-z가-힣]/.test(next)) continue;
        var piece = buf.trim();
        if (piece) out.push(piece);
        buf = '';
      }
    }
    var rest = buf.trim();
    if (rest) out.push(rest);
    return out;
  }

  function isBreakChar(ch) {
    return ch === ' ' || ch === ',' || ch === '·' || ch === '/' || ch === '|';
  }

  /** maxChars를 넘는 긴 문장을 어절·쉼표 경계에서 자릅니다. 경계가 없으면 글자 수대로 자릅니다. */
  function hardSplit(segment, maxChars) {
    var cps = cpChars(segment);
    var out = [];
    var i = 0;
    while (i < cps.length) {
      if (cps.length - i <= maxChars) {
        var tail = cps.slice(i).join('').trim();
        if (tail) out.push(tail.replace(/^[,·\/|\s]+/, ''));
        break;
      }
      var cut = -1;
      for (var k = maxChars; k >= 1; k--) {
        var prev = cps[i + k - 1];
        var next = cps[i + k];
        if (isBreakChar(prev)) { cut = k - 1; break; }
        if (isBreakChar(next)) { cut = k; break; }
      }
      if (cut <= 0) cut = maxChars;
      var chunk = cps.slice(i, i + cut).join('').trim().replace(/[,·\/|\s]+$/, '');
      if (chunk) out.push(chunk);
      i += cut;
      while (i < cps.length && isBreakChar(cps[i])) i += 1;
    }
    return out.filter(Boolean);
  }

  /** 한 줄(문단)을 maxChars 이하의 자막 조각으로 나눕니다. 짧은 문장은 합칩니다. */
  function splitParagraph(paragraph, maxChars) {
    var sentences = splitSentences(paragraph);
    var chunks = [];
    sentences.forEach(function (sent) {
      if (cpLen(sent) <= maxChars) {
        if (chunks.length && cpLen(chunks[chunks.length - 1]) + 1 + cpLen(sent) <= maxChars) {
          chunks[chunks.length - 1] = chunks[chunks.length - 1] + ' ' + sent;
        } else {
          chunks.push(sent);
        }
      } else {
        hardSplit(sent, maxChars).forEach(function (piece) { chunks.push(piece); });
      }
    });
    return chunks.filter(function (c) { return c.length > 0; });
  }

  /** 대본 전체 → 자막 글 목록. 줄바꿈은 자막 경계로 봅니다. */
  function splitScript(text, maxChars) {
    var m = clampInt(maxChars, DEFAULTS.minChars, DEFAULTS.maxCharsLimit, DEFAULTS.maxChars);
    var lines = clean(text).split('\n');
    var out = [];
    lines.forEach(function (line) {
      var t = collapse(line);
      if (!t) return;
      splitParagraph(t, m).forEach(function (c) { out.push(c); });
    });
    return out;
  }

  /**
   * 대본 → 자막 큐. 자막마다 시간 = (공백 제외 글자 수 ÷ 초당 글자 수),
   * 최소 minMs · 최대 maxMs로 자릅니다.
   */
  function buildCues(text, opts) {
    opts = opts || {};
    var maxChars = clampInt(opts.maxChars, DEFAULTS.minChars, DEFAULTS.maxCharsLimit, DEFAULTS.maxChars);
    var cps = clampNum(opts.cps, DEFAULTS.minCps, DEFAULTS.maxCps, DEFAULTS.cps);
    var minMs = opts.minMs !== undefined ? Math.max(100, Number(opts.minMs) || DEFAULTS.minMs) : DEFAULTS.minMs;
    var maxMs = opts.maxMs !== undefined ? Math.max(minMs, Number(opts.maxMs) || DEFAULTS.maxMs) : DEFAULTS.maxMs;
    var startMs = opts.startMs !== undefined && opts.startMs >= 0 ? Math.round(Number(opts.startMs)) : 0;

    var chunks = splitScript(text, maxChars);
    var t = startMs;
    return chunks.map(function (chunk) {
      var chars = visibleChars(chunk);
      var dur = chars > 0 ? Math.round((chars / cps) * 1000) : minMs;
      dur = Math.max(minMs, Math.min(maxMs, dur));
      dur = Math.round(dur / 10) * 10;
      var cue = { start: t, end: t + dur, text: chunk };
      t += dur;
      return cue;
    });
  }

  function buildSubtitle(text, opts) {
    opts = opts || {};
    var cues = buildCues(text, opts);
    var format = opts.format === 'vtt' ? 'vtt' : 'srt';
    var srt = toSrt(cues);
    var vtt = toVtt(cues);
    return {
      format: format,
      cues: cues,
      srt: srt,
      vtt: vtt,
      output: format === 'vtt' ? vtt : srt,
      stats: subtitleStats(cues)
    };
  }

  function convertSubtitles(text, target) {
    var parsed = parseSubtitles(text);
    if (!parsed.cues.length) return { ok: false, format: parsed.format, cues: [], output: '' };
    var output;
    if (target === 'vtt') output = toVtt(parsed.cues);
    else if (target === 'srt') output = toSrt(parsed.cues);
    else output = toPlainText(parsed.cues);
    return { ok: true, format: parsed.format, cues: parsed.cues, output: output };
  }

  /* ── 해시태그 ─────────────────────────────────────────────── */

  function normalizeTag(word) {
    var s = String(word === null || word === undefined ? '' : word).trim().replace(/^#+/, '');
    s = s.replace(/[^0-9A-Za-z_가-힣ㄱ-ㅎㅏ-ㅣ一-龥ぁ-んァ-ンー]/g, ' ');
    s = s.replace(/\s+/g, '');
    var cps = cpChars(s);
    if (cps.length > 24) s = cps.slice(0, 24).join('');
    return s;
  }

  function stripParticle(word) {
    if (cpLen(word) < 3) return word;
    for (var i = 0; i < PARTICLES.length; i++) {
      var p = PARTICLES[i];
      if (word.length > p.length + 1 && word.slice(-p.length) === p) {
        return word.slice(0, -p.length);
      }
    }
    return word;
  }

  function extractTitleWords(title) {
    var raw = String(title === null || title === undefined ? '' : title);
    var tokens = raw.split(/[\s,.;:!?'"“”‘’()\[\]{}<>\/\\|~`@#$%^&*+=_…·-]+/).filter(Boolean);
    var out = [];
    tokens.forEach(function (tok) {
      var w = stripParticle(normalizeTag(tok));
      if (cpLen(w) < 2) return;
      if (STOPWORDS[w]) return;
      if (out.indexOf(w) === -1) out.push(w);
    });
    return out;
  }

  function parseKeywords(input) {
    return String(input === null || input === undefined ? '' : input)
      .split(/[\n,]+/)
      .map(function (part) { return normalizeTag(part); })
      .filter(function (w) { return cpLen(w) >= 2; });
  }

  /**
   * 제목·키워드 → 해시태그 목록(앞의 # 없이).
   * input: 문자열(제목) 또는 {title, keywords}
   * opts: {count=10, includeBase=true}
   */
  function generateHashtags(input, opts) {
    opts = opts || {};
    if (typeof input === 'string') input = { title: input, keywords: '' };
    input = input || {};
    var count = clampInt(opts.count, 3, 20, DEFAULTS.count);
    var includeBase = opts.includeBase !== false;

    var specific = [];
    var seen = {};
    function pushSpecific(w) {
      var t = normalizeTag(w);
      if (!t || cpLen(t) < 2) return;
      var key = t.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      specific.push(t);
    }
    parseKeywords(input.keywords).forEach(pushSpecific);
    extractTitleWords(input.title).forEach(pushSpecific);

    var tags = [];
    function addTag(w) {
      if (tags.length >= count) return;
      if (tags.indexOf(w) !== -1) return;
      tags.push(w);
    }
    if (includeBase) {
      // 기본 태그 자리를 남겨 두고, 키워드·제목 낱말 → 기본 태그 → 남은 낱말 순서로 채웁니다.
      var reserve = Math.min(BASE_TAGS.length, count);
      var first = specific.slice(0, count - reserve);
      first.forEach(addTag);
      BASE_TAGS.forEach(addTag);
      specific.slice(first.length).forEach(addTag);
    } else {
      specific.forEach(addTag);
    }
    return tags.slice(0, count);
  }

  function formatHashtags(tags) {
    return (Array.isArray(tags) ? tags : []).map(function (t) {
      var n = normalizeTag(t);
      return n ? '#' + n : '';
    }).filter(Boolean).join(' ');
  }

  var api = {
    DEFAULTS: DEFAULTS,
    BASE_TAGS: BASE_TAGS,
    clean: clean,
    cpLen: cpLen,
    clampInt: clampInt,
    clampNum: clampNum,
    parseTimecode: parseTimecode,
    formatSrtTime: formatSrtTime,
    formatVttTime: formatVttTime,
    formatClock: formatClock,
    detectFormat: detectFormat,
    parseSubtitles: parseSubtitles,
    normalizeCues: normalizeCues,
    toSrt: toSrt,
    toVtt: toVtt,
    toPlainText: toPlainText,
    subtitleStats: subtitleStats,
    visibleChars: visibleChars,
    splitSentences: splitSentences,
    hardSplit: hardSplit,
    splitParagraph: splitParagraph,
    splitScript: splitScript,
    buildCues: buildCues,
    buildSubtitle: buildSubtitle,
    convertSubtitles: convertSubtitles,
    normalizeTag: normalizeTag,
    extractTitleWords: extractTitleWords,
    parseKeywords: parseKeywords,
    generateHashtags: generateHashtags,
    formatHashtags: formatHashtags
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KeulmaeCaptions = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
