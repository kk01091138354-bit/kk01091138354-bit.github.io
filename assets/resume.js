/* ==========================================================================
   이력서·자기소개서 점검 로직 (규칙 기반)
   --------------------------------------------------------------------------
   이 검사는 사람이 읽는 방식이 아니라 '규칙'으로 문장을 셉니다. AI가 쓴 글을
   판별하는 도구가 아니며, 규칙에 걸린 문장이 반드시 나쁜 것도 아닙니다.
   점수는 '고칠 곳을 찾는 기준'으로만 쓰세요.
   브라우저(window.ResumeCheck)와 Node(module.exports) 양쪽에서 씁니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var STANDARDS = Object.freeze({
    longSentence: 70,        // 이 글자수를 넘으면 한 문장이 길다고 봅니다
    targetSentenceAvg: 55,   // 평균 문장 길이 목표(공백 포함)
    defaultRange: [500, 1500], // 목표 글자수를 안 적었을 때의 참고 범위(공백 포함)
    goodStartMin: 4          // 같은 말로 시작하는 문장이 이만큼이면 지적
  });

  /* 상투적 표현 — 내용 없이 태도만 말하는 말들 */
  var GENERIC = [
    '성실', '열정', '책임감', '도전정신', '소통', '화합', '긍정적', '최선을 다하',
    '노력하겠', '배우겠', '성장하겠', '기여하겠', '귀사', '안녕하십니까', '다양한 경험',
    '폭넓은', '원활한', '유기적', '시너지', '누구보다', '한발 앞서', '항상', '언제나',
    '주인의식', '적극적으로', '열심히'
  ];

  /* 생성형 AI 문장에서 자주 반복되는 틀 */
  var AI_STYLE = [
    { label: '~를 통해', re: /(를|을)\s*통해/g, fix: '"통해"를 빼고 무엇을 직접 했는지로 바꿉니다. 예: "데이터를 통해 → 매출 데이터를 직접 뽑아"' },
    { label: '~에 있어서', re: /(에|에서는)\s*있어서/g, fix: '"~에서" 또는 "~할 때"로 줄입니다.' },
    { label: '결론적으로 / 종합적으로', re: /(결론적으로|종합적으로|요약하면)/g, fix: '자소서에는 결론 예고가 필요 없습니다. 마지막 문장을 사실로 끝냅니다.' },
    { label: '다양한', re: /다양한|다채로운/g, fix: '"다양한"을 지우고 실제 개수·분야를 씁니다.' },
    { label: '효과적·체계적·지속적으로', re: /(효과적|체계적|지속적|전략적)으로/g, fix: '부사 대신 결과 숫자를 씁니다. 예: "체계적으로 관리 → 월 1회 점검표로 3개월 연속 오류 0"' },
    { label: '더 나아가 / 나아가', re: /(더\s*)?나아가/g, fix: '문단을 잇는 말 대신 앞 문장의 결과를 다음 문장의 원인으로 씁니다.' },
    { label: '매우 / 상당히', re: /(매우|상당히|무척)/g, fix: '강조 부사를 빼고 근거를 씁니다.' },
    { label: '중요합니다 / 필수적입니다', re: /(중요합니다|중요하다|필수적|핵심입니다)/g, fix: '"중요하다"는 주장을 지우고 내가 한 행동으로 바꿉니다.' },
    { label: '할 수 있습니다', re: /(할|될)\s*수\s*있습니다/g, fix: '가능성 대신 이미 한 일을 씁니다.' },
    { label: '첫째·둘째 나열', re: /(첫째|둘째|셋째|마지막으로)/g, fix: '나열은 3개까지만, 나머지는 소제목이나 문단으로 나눕니다.' },
    { label: '기여할 수 있도록 하겠습니다', re: /기여할\s*수\s*있도록/g, fix: '"기여하겠습니다" 대신 입사 후 30일에 할 구체적인 일을 씁니다.' },
    { label: '역량을 발휘 / 가치를 창출', re: /(역량을\s*발휘|가치를\s*창출|선순환)/g, fix: '추상어를 지우고 직무명·도구명·숫자로 바꿉니다.' }
  ];

  /* 4050 지원자가 스스로를 깎는 표현 */
  var SELF_DOWN = [
    '나이가 많', '늦었지만', '어린 후배', '후배들에게 배', '체력은', '경력이 없',
    '부족하지만', '실력이 부족', '고령', '나이 때문에'
  ];

  var ACHIEVEMENT = [
    '개선', '단축', '절감', '증가', '달성', '향상', '수주', '매출', '확대', '절반',
    '배로', '정리', '자동화', '교체', '표준화', '재작성', '줄였', '줄인', '늘렸', '막았'
  ];

  var CONNECTIVES = ['그리고', '또한', '따라서', '더불어', '이에', '그러나', '하지만'];

  function codePoints(text) {
    return Array.from(String(text || '')).length;
  }

  function countOccurrences(text, needle) {
    if (!needle) return 0;
    var count = 0;
    var idx = text.indexOf(needle);
    while (idx !== -1) {
      count += 1;
      idx = text.indexOf(needle, idx + needle.length);
    }
    return count;
  }

  function countRegex(text, re) {
    var m = text.match(re);
    return m ? m.length : 0;
  }

  function splitSentences(text) {
    return String(text || '')
      .split(/[.?!。？！\n\r]+/)
      .map(function (s) { return s.trim(); })
      .filter(function (s) { return codePoints(s) > 1; });
  }

  function normalize(s) {
    return String(s).replace(/[\s.,?!·'"“”‘’()\[\]~\-]/g, '');
  }

  function clamp(n, lo, hi) { return Math.min(hi, Math.max(lo, n)); }

  function round1(n) { return Math.round(n * 10) / 10; }

  function analyze(text, options) {
    options = options || {};
    var target = Math.floor(Number(options.target) || 0);
    var raw = String(text || '');
    var charsWithSpace = codePoints(raw.trim());
    var charsNoSpace = codePoints(raw.replace(/\s/g, ''));
    var words = raw.trim() ? raw.trim().split(/\s+/).length : 0;
    var sentences = splitSentences(raw);
    var lengths = sentences.map(codePoints);
    var sentenceCount = sentences.length;
    var totalLen = lengths.reduce(function (a, b) { return a + b; }, 0);
    var avg = sentenceCount ? totalLen / sentenceCount : 0;
    var longSentences = sentences
      .filter(function (s) { return codePoints(s) > STANDARDS.longSentence; })
      .sort(function (a, b) { return codePoints(b) - codePoints(a); })
      .slice(0, 5)
      .map(function (s) { return { text: s, length: codePoints(s) }; });

    /* 숫자·성과 근거 */
    var numbers = countRegex(raw, /[0-9]+([.,][0-9]+)*\s*(%|퍼센트|개|건|명|년|개월|억|만|천|원|배|시간|분)?/g);
    var achievements = ACHIEVEMENT.reduce(function (a, w) { return a + countOccurrences(raw, w); }, 0);

    /* 상투어·AI 문체 */
    var genericHits = [];
    GENERIC.forEach(function (w) {
      var c = countOccurrences(raw, w);
      if (c) genericHits.push({ label: w, count: c });
    });
    var aiHits = [];
    AI_STYLE.forEach(function (item) {
      var c = countRegex(raw, item.re);
      if (c) aiHits.push({ label: item.label, count: c, fix: item.fix });
    });
    var selfHits = [];
    SELF_DOWN.forEach(function (w) {
      var c = countOccurrences(raw, w);
      if (c) selfHits.push({ label: w, count: c });
    });
    var connectives = CONNECTIVES.reduce(function (a, w) { return a + countOccurrences(raw, w); }, 0);
    var firstPerson = countOccurrences(raw, '저는') + countOccurrences(raw, '제가');

    /* 중복 문장·같은 시작 */
    var seen = {};
    sentences.forEach(function (s) {
      var key = normalize(s);
      if (key.length < 6) return;
      seen[key] = (seen[key] || 0) + 1;
    });
    var duplicates = Object.keys(seen)
      .filter(function (k) { return seen[k] > 1; })
      .map(function (k) {
        var sample = sentences.find(function (s) { return normalize(s) === k; }) || k;
        return { text: sample, count: seen[k] };
      });

    // 문장 첫 낱말이 반복되는지 봅니다("저는 ~" 으로 시작하는 문장이 여러 개 등).
    var starts = {};
    sentences.forEach(function (s) {
      var first = normalize(String(s).trim().split(/\s+/)[0] || '');
      if (first.length < 2) return;
      starts[first] = (starts[first] || 0) + 1;
    });
    var repeatedStart = null;
    Object.keys(starts).forEach(function (k) {
      if (starts[k] >= STANDARDS.goodStartMin && (!repeatedStart || starts[k] > repeatedStart.count)) {
        repeatedStart = { text: k, count: starts[k] };
      }
    });

    /* 점수 */
    var lengthScore;
    var targetInfo = { set: target > 0, target: target, diff: 0, ok: true };
    if (target > 0) {
      targetInfo.diff = charsWithSpace - target;
      var ratio = charsWithSpace / target;
      targetInfo.ok = ratio >= 0.85 && ratio <= 1.15;
      lengthScore = 30 * clamp(1 - Math.abs(ratio - 1) * 1.6, 0, 1);
    } else {
      var lo = STANDARDS.defaultRange[0];
      var hi = STANDARDS.defaultRange[1];
      if (charsWithSpace === 0) lengthScore = 0;
      else if (charsWithSpace < 200) lengthScore = 6;
      else if (charsWithSpace < lo) lengthScore = 30 * (0.35 + 0.65 * ((charsWithSpace - 200) / (lo - 200)));
      else if (charsWithSpace <= hi) lengthScore = 30;
      else if (charsWithSpace <= hi * 1.5) lengthScore = 24;
      else lengthScore = 16;
    }

    var sentenceScore = 25;
    if (sentenceCount) {
      if (avg > STANDARDS.targetSentenceAvg) {
        sentenceScore -= (avg - STANDARDS.targetSentenceAvg) * 0.55;
      }
      var longRatio = longSentences.length / sentenceCount;
      sentenceScore -= longRatio * 18;
      if (sentenceCount < 4 && charsWithSpace > 300) sentenceScore -= 4;
      sentenceScore = clamp(sentenceScore, 0, 25);
    }

    var concreteScore = 0;
    if (numbers === 0) concreteScore += 0;
    else if (numbers === 1) concreteScore += 7;
    else if (numbers === 2) concreteScore += 11;
    else concreteScore += 15;
    if (achievements === 0) concreteScore += 0;
    else if (achievements <= 2) concreteScore += 4;
    else if (achievements <= 4) concreteScore += 7;
    else concreteScore += 10;
    if (selfHits.length) concreteScore -= Math.min(6, selfHits.length * 2);
    concreteScore = clamp(concreteScore, 0, 25);

    var genericTotal = genericHits.reduce(function (a, h) { return a + h.count; }, 0);
    var aiTotal = aiHits.reduce(function (a, h) { return a + h.count; }, 0);
    var per500 = Math.max(1, charsNoSpace / 500);
    var stylePenalty = (genericTotal + aiTotal * 1.4) / per500;
    var styleScore = charsWithSpace ? clamp(20 - stylePenalty * 4.2, 0, 20) : 0;

    var total = Math.round(clamp(lengthScore + sentenceScore + concreteScore + styleScore, 0, 100));

    var issues = [];
    if (charsWithSpace === 0) {
      return {
        empty: true,
        charsWithSpace: 0, charsNoSpace: 0, words: 0,
        sentenceCount: 0, avgSentence: 0, longSentences: [], numbers: 0,
        achievements: 0, genericHits: [], aiHits: [], selfHits: [],
        duplicates: [], repeatedStart: null, connectives: 0, firstPerson: 0,
        target: targetInfo,
        scores: { length: 0, sentence: 0, concrete: 0, style: 0 },
        total: 0, grade: '-', gradeLabel: '검사할 내용이 없습니다',
        issues: []
      };
    }

    if (target > 0 && !targetInfo.ok) {
      issues.push({
        sev: 'high',
        title: '목표 글자수와 차이가 큽니다',
        detail: '목표 ' + target.toLocaleString('ko-KR') + '자 · 현재 ' + charsWithSpace.toLocaleString('ko-KR') +
          '자 (공백 포함, ' + (targetInfo.diff > 0 ? '+' : '') + targetInfo.diff.toLocaleString('ko-KR') + '자)',
        fix: '지원 항목의 실제 제한 글자수를 다시 확인하고, ' + (targetInfo.diff > 0 ? '중복 설명·예고 문장을 먼저 지웁니다.' : '가장 구체적인 사례 한 개를 3~4문장으로 늘립니다.')
      });
    }
    if (longSentences.length) {
      issues.push({
        sev: longSentences.length >= 2 ? 'high' : 'med',
        title: '한 문장이 깁니다 (' + longSentences.length + '개)',
        detail: '가장 긴 문장은 ' + longSentences[0].length + '자입니다. 읽는 사람이 숨 쉴 곳이 없습니다.',
        fix: '70자를 넘는 문장은 둘로 끊습니다. "~했고, ~했습니다"를 "~했습니다. 그 결과 ~"로 바꾸면 대부분 해결됩니다.'
      });
    }
    if (numbers === 0) {
      issues.push({
        sev: 'high',
        title: '숫자가 하나도 없습니다',
        detail: '기간·건수·금액·비율 중 무엇이든 숫자가 없으면 경험의 크기를 읽는 사람이 가늠할 수 없습니다.',
        fix: '가장 자신 있는 경험 하나에 "몇 년/몇 건/몇 %/몇 명"을 붙입니다. 정확한 수치가 없으면 "월 1회, 3년"처럼 확인 가능한 값이라도 씁니다.'
      });
    }
    if (achievements === 0) {
      issues.push({
        sev: 'med',
        title: '한 일은 있는데 결과가 없습니다',
        detail: '"담당했습니다"에서 끝나면 평가자는 무엇이 나아졌는지 알 수 없습니다.',
        fix: '문장마다 "그래서 무엇이 달라졌나"를 한 줄 붙입니다. 예: "정산 담당 → 마감일을 3일에서 1일로 줄였습니다."'
      });
    }
    if (genericTotal >= 3) {
      issues.push({
        sev: genericTotal >= 6 ? 'high' : 'med',
        title: '어디에나 쓸 수 있는 말이 ' + genericTotal + '번 나옵니다',
        detail: genericHits.slice(0, 5).map(function (h) { return h.label + ' ' + h.count + '회'; }).join(', '),
        fix: '지우고 그 자리에 그 경험에서만 나올 수 있는 사실을 넣습니다. 지워도 문장이 성립하면 그 문장은 없어도 됩니다.'
      });
    }
    if (aiTotal >= 3) {
      issues.push({
        sev: aiTotal >= 6 ? 'high' : 'med',
        title: 'AI가 자주 쓰는 문장 틀이 ' + aiTotal + '번 나옵니다',
        detail: aiHits.slice(0, 5).map(function (h) { return h.label + ' ' + h.count + '회'; }).join(', '),
        fix: aiHits[0] ? aiHits[0].fix : '틀에 맞춘 표현을 걷어냅니다.'
      });
    }
    if (duplicates.length) {
      issues.push({
        sev: 'med',
        title: '같은 문장이 반복됩니다',
        detail: '"' + duplicates[0].text.slice(0, 40) + '" 등 ' + duplicates.length + '개',
        fix: '한 번 쓴 문장은 다른 근거로 바꾸거나 삭제합니다.'
      });
    }
    if (repeatedStart) {
      issues.push({
        sev: 'low',
        title: '비슷한 말로 문장을 시작합니다',
        detail: '"' + repeatedStart.text + '"로 시작하는 문장이 ' + repeatedStart.count + '개입니다.',
        fix: '주어를 바꾸거나 원인·결과 순서로 문장을 다시 세웁니다.'
      });
    }
    if (selfHits.length) {
      issues.push({
        sev: 'med',
        title: '스스로를 깎는 표현이 있습니다',
        detail: selfHits.map(function (h) { return '"' + h.label + '"'; }).join(', '),
        fix: '나이는 약점이 아니라 기간입니다. "20년간 ~을 해 왔습니다"처럼 기간과 결과로 바꿉니다.'
      });
    }
    if (connectives >= 5) {
      issues.push({
        sev: 'low',
        title: '접속사가 ' + connectives + '번 나옵니다',
        detail: CONNECTIVES.filter(function (c) { return raw.indexOf(c) !== -1; }).join(', '),
        fix: '한 문단에 한 번 이하로 줄입니다. 접속사 없이도 이어지면 지웁니다.'
      });
    }
    if (firstPerson >= 4) {
      issues.push({
        sev: 'low',
        title: '"저는/제가"가 ' + firstPerson + '번 나옵니다',
        detail: '자기소개서는 이미 1인칭입니다. 반복하면 문장이 무거워집니다.',
        fix: '문장 첫머리의 "저는"을 지우고 행동으로 시작합니다.'
      });
    }

    var grade, gradeLabel;
    if (total >= 85) { grade = 'A'; gradeLabel = '읽기 좋습니다'; }
    else if (total >= 70) { grade = 'B'; gradeLabel = '조금만 다듬으면 좋습니다'; }
    else if (total >= 55) { grade = 'C'; gradeLabel = '손볼 곳이 많습니다'; }
    else { grade = 'D'; gradeLabel = '다시 쓰는 편이 빠릅니다'; }

    return {
      empty: false,
      charsWithSpace: charsWithSpace,
      charsNoSpace: charsNoSpace,
      words: words,
      sentenceCount: sentenceCount,
      avgSentence: round1(avg),
      maxSentence: lengths.length ? Math.max.apply(null, lengths) : 0,
      longSentences: longSentences,
      numbers: numbers,
      achievements: achievements,
      genericHits: genericHits,
      aiHits: aiHits,
      selfHits: selfHits,
      duplicates: duplicates,
      repeatedStart: repeatedStart,
      connectives: connectives,
      firstPerson: firstPerson,
      target: targetInfo,
      scores: {
        length: Math.round(lengthScore),
        sentence: Math.round(sentenceScore),
        concrete: Math.round(concreteScore),
        style: Math.round(styleScore)
      },
      total: total,
      grade: grade,
      gradeLabel: gradeLabel,
      issues: issues
    };
  }

  var api = { analyze: analyze, STANDARDS: STANDARDS, GENERIC: GENERIC, AI_STYLE: AI_STYLE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ResumeCheck = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
