/* ==========================================================================
   이력서·자기소개서 점검기 — 화면 조작 (assets/resume.js 로직 사용)
   ========================================================================== */
(function () {
  'use strict';

  var RC = window.ResumeCheck;
  if (!RC) return;

  function $(id) { return document.getElementById(id); }

  function setText(id, text) {
    var el = $(id);
    if (el) el.textContent = text;
  }

  function num(n) { return Number(n).toLocaleString('ko-KR'); }

  function clear(el) {
    while (el && el.firstChild) el.removeChild(el.firstChild);
  }

  function renderIssues(list) {
    var box = $('issues');
    if (!box) return;
    clear(box);
    if (!list.length) {
      var li = document.createElement('li');
      li.className = 'issue';
      li.innerHTML = '<div class="h"><b>걸리는 곳이 없습니다</b></div>' +
        '<p>문장 길이·숫자·상투어 검사에서 지적할 항목이 나오지 않았습니다. 다만 이 검사는 규칙 기반이라 ' +
        '경험의 진위나 직무 적합성은 판단하지 않습니다.</p>';
      box.appendChild(li);
      return;
    }
    list.forEach(function (issue) {
      var li = document.createElement('li');
      li.className = 'issue';
      var head = document.createElement('div');
      head.className = 'h';
      var sev = document.createElement('span');
      sev.className = 'sev ' + issue.sev;
      sev.textContent = issue.sev === 'high' ? '먼저' : (issue.sev === 'med' ? '권장' : '참고');
      var title = document.createElement('b');
      title.textContent = issue.title;
      head.appendChild(sev);
      head.appendChild(title);
      var detail = document.createElement('p');
      detail.textContent = issue.detail;
      var fix = document.createElement('div');
      fix.className = 'fix';
      var fixLabel = document.createElement('b');
      fixLabel.textContent = '고치는 법 — ';
      fix.appendChild(fixLabel);
      fix.appendChild(document.createTextNode(issue.fix));
      li.appendChild(head);
      li.appendChild(detail);
      li.appendChild(fix);
      box.appendChild(li);
    });
  }

  function renderHighlights(list) {
    var box = $('highlights');
    if (!box) return;
    clear(box);
    if (!list.length) {
      var li = document.createElement('li');
      li.textContent = '70자를 넘는 문장이 없습니다.';
      box.appendChild(li);
      return;
    }
    list.forEach(function (item) {
      var li = document.createElement('li');
      var mark = document.createElement('mark');
      mark.textContent = item.length + '자';
      li.appendChild(mark);
      li.appendChild(document.createTextNode(' ' + item.text.slice(0, 120) + (item.text.length > 120 ? '…' : '')));
      box.appendChild(li);
    });
  }

  function render() {
    var ta = $('resume-text');
    var sel = $('target-length');
    if (!ta) return;
    var target = sel ? Number(sel.value) || 0 : 0;
    var r = RC.analyze(ta.value, { target: target });

    var empty = $('result-empty');
    var body = $('result-body');
    if (empty) empty.hidden = !r.empty;
    if (body) body.hidden = r.empty;
    if (r.empty) return;

    setText('score-total', r.total);
    var grade = $('score-grade');
    if (grade) {
      grade.textContent = r.grade;
      grade.className = 'g g-' + r.grade.toLowerCase();
    }
    setText('score-label', r.gradeLabel);

    setText('count-with', num(r.charsWithSpace) + '자');
    setText('count-without', num(r.charsNoSpace) + '자');
    setText('count-words', num(r.words) + '단어');
    setText('count-sentences', num(r.sentenceCount) + '문장');
    setText('count-avg', r.avgSentence + '자');
    setText('count-max', r.maxSentence + '자');

    setText('sub-length', r.scores.length + ' / 30');
    setText('sub-sentence', r.scores.sentence + ' / 25');
    setText('sub-concrete', r.scores.concrete + ' / 25');
    setText('sub-style', r.scores.style + ' / 20');

    var targetLine = $('target-line');
    if (targetLine) {
      if (r.target.set) {
        var d = r.target.diff;
        targetLine.textContent = '목표 ' + num(r.target.target) + '자 · ' +
          (d === 0 ? '정확히 맞았습니다' : (d > 0 ? num(d) + '자 초과' : num(-d) + '자 부족'));
      } else {
        targetLine.textContent = '목표 글자수를 고르면 항목 제한에 맞는지도 봅니다.';
      }
    }

    renderIssues(r.issues);
    renderHighlights(r.longSentences);

    var meta = $('analyzed-at');
    if (meta) {
      var d2 = new Date();
      meta.textContent = d2.getFullYear() + '. ' + String(d2.getMonth() + 1).padStart(2, '0') + '. ' +
        String(d2.getDate()).padStart(2, '0') + '. 검사 · 브라우저에서만 계산';
    }
  }

  function boot() {
    var btn = $('check-btn');
    var ta = $('resume-text');
    var sel = $('target-length');
    var example = $('example-btn');
    var clearBtn = $('clear-btn');

    if (btn) {
      btn.addEventListener('click', function (ev) {
        ev.preventDefault();
        render();
      });
    }
    if (ta) {
      ta.addEventListener('input', function () {
        window.clearTimeout(boot.timer);
        boot.timer = window.setTimeout(render, 220);
      });
    }
    if (sel) sel.addEventListener('change', render);
    if (clearBtn && ta) {
      clearBtn.addEventListener('click', function (ev) {
        ev.preventDefault();
        ta.value = '';
        render();
        ta.focus();
      });
    }
    if (example && ta) {
      example.addEventListener('click', function (ev) {
        ev.preventDefault();
        ta.value = SAMPLE;
        render();
      });
    }
    var form = $('resume-form');
    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        render();
      });
    }
    render();
  }

  var SAMPLE =
    '안녕하십니까. 저는 20년 동안 제조 현장에서 품질 관리를 담당해 온 지원자입니다.\n' +
    '저는 다양한 경험을 통해 소통의 중요성을 배웠고, 귀사의 발전에 기여하고자 지원했습니다.\n' +
    '결론적으로 저는 성실함과 책임감을 바탕으로 어떤 업무든 최선을 다하겠습니다.';

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    boot();
  }

  window.ResumeCheckUI = { render: render, SAMPLE: SAMPLE };
})();
