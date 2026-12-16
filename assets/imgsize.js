/* ==========================================================================
   이미지 규격 변환기 — SNS·썸네일 크롭/리사이즈 계산 로직
   --------------------------------------------------------------------------
   원칙
   · 사진은 서버로 보내지 않습니다. 이 파일은 계산만 하고, 실제 픽셀 처리는
     브라우저의 canvas가 합니다(assets/imgsize-ui.js).
   · 규격 값은 각 서비스가 공개한 권장 크기입니다. 비율이 같아도 서비스마다
     잘라 보여 주는 위치가 달라서, '권장 크기'를 그대로 출력하는 편이 안전합니다.
   · 이 파일은 브라우저(window.KeulmaeImgSize)와 Node(module.exports) 양쪽에서 씁니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var CHECKED = '2026-12-16';

  /* 원본 파일 상한 — 브라우저 메모리에서 canvas로 한 장을 다루는 기준입니다. */
  var MAX_BYTES = 30 * 1024 * 1024;
  var MIN_TARGET = 16;
  var MAX_TARGET = 5000;
  var MAX_ZOOM = 4;
  var KEEP_LONG_SIDE = 1600;

  /*
    PRESETS — 서비스가 공개한 권장 크기
      ratio  : 가로:세로 (표시용)
      w, h   : 출력 픽셀
      limitMB: 서비스가 흔히 받는 파일 용량(안내용, 강제 아님)
      source : 근거를 확인한 공개 도움말
  */
  var PRESETS = Object.freeze([
    {
      id: 'ig-square', label: '인스타그램 피드', ratio: '1:1', w: 1080, h: 1080,
      use: '정사각 피드 사진', limitMB: 8,
      source: 'https://help.instagram.com/1631821640426723'
    },
    {
      id: 'ig-portrait', label: '인스타그램 세로', ratio: '4:5', w: 1080, h: 1350,
      use: '피드에서 가장 크게 보이는 세로 사진', limitMB: 8,
      source: 'https://help.instagram.com/1631821640426723'
    },
    {
      id: 'story', label: '스토리·릴스·쇼츠', ratio: '9:16', w: 1080, h: 1920,
      use: '세로 영상 썸네일·스토리 배경', limitMB: 8,
      source: 'https://support.google.com/youtube/answer/9528076'
    },
    {
      id: 'yt-thumb', label: '유튜브 썸네일', ratio: '16:9', w: 1280, h: 720,
      use: '영상 썸네일 (최소 1280×720)', limitMB: 2,
      source: 'https://support.google.com/youtube/answer/72431'
    },
    {
      id: 'x-post', label: 'X(트위터) 이미지', ratio: '16:9', w: 1600, h: 900,
      use: '타임라인에서 잘리지 않는 가로 사진', limitMB: 5,
      source: 'https://help.x.com/en/using-x/posting-gifs-and-photos'
    },
    {
      id: 'fb-link', label: '페이스북 링크 미리보기', ratio: '1.91:1', w: 1200, h: 628,
      use: '링크 공유 카드 이미지', limitMB: 8,
      source: 'https://developers.facebook.com/docs/sharing/webmasters/images'
    },
    {
      id: 'blog', label: '블로그 대표 이미지', ratio: '16:9', w: 1200, h: 675,
      use: '글 상단 대표 사진', limitMB: 10,
      source: 'https://developers.google.com/search/docs/appearance/structured-data/article'
    },
    {
      id: 'profile', label: '프로필·아바타', ratio: '1:1', w: 640, h: 640,
      use: '프로필 사진(원형으로 잘려도 얼굴이 남게)', limitMB: 5,
      source: 'https://help.instagram.com/1631821640426723'
    },
    {
      id: 'keep', label: '원본 비율 그대로', ratio: '원본', w: 0, h: 0,
      use: '자르지 않고 긴 변만 1600px로 줄이기', limitMB: 10,
      source: ''
    },
    {
      id: 'custom', label: '직접 입력', ratio: '직접', w: 0, h: 0,
      use: '가로·세로 픽셀을 직접 지정', limitMB: 10,
      source: ''
    }
  ]);

  var FORMATS = Object.freeze([
    { id: 'jpeg', label: 'JPEG (사진)', ext: 'jpg', mime: 'image/jpeg', lossy: true, note: '사진에 가장 작고 호환성이 좋습니다.' },
    { id: 'webp', label: 'WebP (더 작게)', ext: 'webp', mime: 'image/webp', lossy: true, note: '같은 화질에서 JPEG보다 작습니다. 구형 브라우저·일부 앱은 열지 못합니다.' },
    { id: 'png', label: 'PNG (무손실)', ext: 'png', mime: 'image/png', lossy: false, note: '글자·로고처럼 경계가 날카로운 이미지에 맞습니다. 사진은 용량이 큽니다.' }
  ]);

  var ERROR_TEXT = Object.freeze({
    'not-image': '이미지 파일이 아닙니다. JPG · PNG · WebP · GIF 사진을 골라 주세요.',
    'too-big': '파일이 30MB를 넘습니다. 사진 앱에서 한 번 줄인 뒤 다시 시도해 주세요.',
    empty: '이미지를 먼저 골라 주세요.',
    'no-canvas': '이 브라우저에서는 이미지를 그릴 수 없습니다. 최신 Chrome · Edge · Safari · Firefox에서 열어 주세요.',
    'custom-width': '가로 픽셀은 16~5000 사이 숫자로 적어 주세요.',
    'custom-height': '세로 픽셀은 16~5000 사이 숫자로 적어 주세요.'
  });

  /* ── 작은 도우미 ─────────────────────────────────────────── */

  function clamp(value, min, max) {
    var n = Number(value);
    if (!isFinite(n)) return min;
    return n < min ? min : n > max ? max : n;
  }

  function round1(n) {
    return Math.round(n * 10) / 10;
  }

  /** "1,080" · " 1080px " · "1080.4" → 1080 (정수, 실패하면 null) */
  function parsePixels(text) {
    if (text === null || text === undefined) return null;
    var cleaned = String(text).replace(/[^0-9.]/g, '');
    if (!cleaned) return null;
    var n = Number(cleaned);
    if (!isFinite(n) || n <= 0) return null;
    return Math.round(n);
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) { var t = b; b = a % b; a = t; }
    return a || 1;
  }

  /** 1080×1350 → "4:5", 1280×720 → "16:9" */
  function ratioLabel(w, h) {
    if (!w || !h) return '원본';
    var d = gcd(w, h);
    var a = Math.round(w / d);
    var b = Math.round(h / d);
    if (a > 40 || b > 40) return round1(w / h) + ':1';
    return a + ':' + b;
  }

  function formatBytes(bytes) {
    var n = Number(bytes);
    if (!isFinite(n) || n < 0) return '—';
    if (n < 1000) return n + ' B';
    if (n < 1000 * 1000) return round1(n / 1000) + ' KB';
    return (Math.round(n / 10000) / 100) + ' MB';
  }

  function swapExtension(name, ext) {
    var base = String(name || 'image').replace(/\.[^./\\]+$/, '');
    return base + '.' + ext;
  }

  /* ── 입력 검증 ───────────────────────────────────────────── */

  function validateFile(file) {
    if (!file || (!file.name && !file.type) || file.size === 0) {
      return { ok: false, code: 'empty', message: ERROR_TEXT.empty };
    }
    var type = String(file.type || '');
    if (!/^image\//.test(type)) {
      return { ok: false, code: 'not-image', message: ERROR_TEXT['not-image'] };
    }
    // 브라우저가 디코드할 수 없는 형식(SVG·HEIC 등)은 여기서 받지 않습니다.
    if (!/^image\/(jpeg|png|webp|gif|bmp|avif)$/.test(type)) {
      return { ok: false, code: 'not-image', message: ERROR_TEXT['not-image'] };
    }
    if (file.size > MAX_BYTES) {
      return { ok: false, code: 'too-big', message: ERROR_TEXT['too-big'] };
    }
    return { ok: true, code: 'ok', message: '' };
  }

  function customTarget(widthText, heightText) {
    var w = parsePixels(widthText);
    var h = parsePixels(heightText);
    if (w === null || w < MIN_TARGET || w > MAX_TARGET) {
      return { ok: false, code: 'custom-width', message: ERROR_TEXT['custom-width'] };
    }
    if (h === null || h < MIN_TARGET || h > MAX_TARGET) {
      return { ok: false, code: 'custom-height', message: ERROR_TEXT['custom-height'] };
    }
    return { ok: true, code: 'ok', w: w, h: h, message: '' };
  }

  /* ── 출력 크기 ───────────────────────────────────────────── */

  function findPreset(id) {
    for (var i = 0; i < PRESETS.length; i += 1) {
      if (PRESETS[i].id === id) return PRESETS[i];
    }
    return PRESETS[0];
  }

  /**
   * 출력 픽셀 크기.
   *   'keep'  — 원본 비율 그대로, 긴 변을 1600px로 (원본이 작으면 늘리지 않음)
   *   'custom'— 직접 입력한 값
   *   나머지  — 규격 값 그대로
   */
  function targetSize(presetId, source, opts) {
    var preset = findPreset(presetId);
    var options = opts || {};
    var sw = source && source.width ? Math.round(source.width) : 0;
    var sh = source && source.height ? Math.round(source.height) : 0;

    if (preset.id === 'custom') {
      var custom = customTarget(options.customW, options.customH);
      if (!custom.ok) return { ok: false, code: custom.code, message: custom.message, w: 0, h: 0 };
      return { ok: true, code: 'ok', w: custom.w, h: custom.h, message: '' };
    }

    if (preset.id === 'keep') {
      if (!sw || !sh) {
        return { ok: false, code: 'empty', message: ERROR_TEXT.empty, w: 0, h: 0 };
      }
      var longest = Math.max(sw, sh);
      var scale = longest > KEEP_LONG_SIDE ? KEEP_LONG_SIDE / longest : 1;
      return {
        ok: true, code: 'ok',
        w: Math.max(1, Math.round(sw * scale)),
        h: Math.max(1, Math.round(sh * scale)),
        message: ''
      };
    }

    return { ok: true, code: 'ok', w: preset.w, h: preset.h, message: '' };
  }

  /* ── 자르기 계산 ─────────────────────────────────────────── */

  /**
   * 원본에서 잘라 낼 사각형(원본 픽셀 기준).
   *   채우기(cover) — 비율을 맞추려고 넘치는 부분을 잘라 냅니다.
   *   zoom  1 = 원본에 들어가는 가장 큰 사각형, 4 = 그 1/4 크기로 확대
   *   ox, oy -1(왼쪽·위) ~ 1(오른쪽·아래) 로 자르는 위치 이동
   */
  function cropRect(sourceW, sourceH, targetW, targetH, zoom, ox, oy) {
    var sw = Math.max(1, Math.round(sourceW || 1));
    var sh = Math.max(1, Math.round(sourceH || 1));
    var tw = Math.max(1, Math.round(targetW || 1));
    var th = Math.max(1, Math.round(targetH || 1));
    var ratio = tw / th;

    var windowW;
    var windowH;
    if (sw / sh > ratio) {
      // 원본이 더 넓다 → 세로를 꽉 채우고 좌우를 자릅니다.
      windowH = sh;
      windowW = sh * ratio;
    } else {
      windowW = sw;
      windowH = sw / ratio;
    }

    var z = clamp(zoom, 1, MAX_ZOOM);
    windowW = windowW / z;
    windowH = windowH / z;

    var maxX = sw - windowW;
    var maxY = sh - windowH;
    var cx = clamp(ox, -1, 1);
    var cy = clamp(oy, -1, 1);
    var x = Math.round(maxX * ((cx + 1) / 2));
    var y = Math.round(maxY * ((cy + 1) / 2));

    var w = Math.max(1, Math.round(windowW));
    var h = Math.max(1, Math.round(windowH));
    x = Math.min(Math.max(0, x), Math.max(0, sw - w));
    y = Math.min(Math.max(0, y), Math.max(0, sh - h));

    return { x: x, y: y, w: w, h: h };
  }

  /** 맞추기(contain) — 자르지 않고 남는 자리는 배경색으로 채웁니다. */
  function containRect(sourceW, sourceH, targetW, targetH) {
    var sw = Math.max(1, Math.round(sourceW || 1));
    var sh = Math.max(1, Math.round(sourceH || 1));
    var tw = Math.max(1, Math.round(targetW || 1));
    var th = Math.max(1, Math.round(targetH || 1));
    var scale = Math.min(tw / sw, th / sh);
    var w = Math.max(1, Math.round(sw * scale));
    var h = Math.max(1, Math.round(sh * scale));
    return { x: Math.round((tw - w) / 2), y: Math.round((th - h) / 2), w: w, h: h };
  }

  /* ── 파일 이름·형식 ──────────────────────────────────────── */

  function findFormat(id) {
    for (var i = 0; i < FORMATS.length; i += 1) {
      if (FORMATS[i].id === id) return FORMATS[i];
    }
    return FORMATS[0];
  }

  /** 사진.jpg + 1080×1080 + jpg → 사진_1080x1080.jpg */
  function outputName(name, w, h, formatId) {
    var format = findFormat(formatId);
    var base = String(name || 'image')
      .replace(/\.[^./\\]+$/, '')
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '')
      .replace(/\s+/g, '-')
      .replace(/^[.\-]+|[.\-]+$/g, '');
    if (!base) base = 'image';
    if (base.length > 60) base = base.slice(0, 60).replace(/[.\-]+$/, '');
    return base + '_' + Math.round(w) + 'x' + Math.round(h) + '.' + format.ext;
  }

  function qualityFor(formatId, quality) {
    var format = findFormat(formatId);
    if (!format.lossy) return undefined;
    return clamp(quality === undefined || quality === null ? 0.9 : quality, 0.4, 1);
  }

  /** 저장 용량이 원본의 몇 %인지 */
  function sizePercent(before, after) {
    var b = Number(before);
    var a = Number(after);
    if (!isFinite(b) || !isFinite(a) || b <= 0) return null;
    return Math.round((a / b) * 100);
  }

  /** 미리보기 캔버스 안에 들어가는 크기(비율 유지) */
  function fitBox(w, h, boxW, boxH) {
    var sw = Math.max(1, Number(w) || 1);
    var sh = Math.max(1, Number(h) || 1);
    var bw = Math.max(1, Number(boxW) || 1);
    var bh = Math.max(1, Number(boxH) || 1);
    var scale = Math.min(bw / sw, bh / sh);
    return { w: Math.max(1, Math.round(sw * scale)), h: Math.max(1, Math.round(sh * scale)) };
  }

  /** 규격을 고를 때 보여 줄 한 줄 안내 */
  function presetHint(presetId) {
    var preset = findPreset(presetId);
    if (preset.id === 'keep') {
      return '자르지 않고 긴 변을 ' + KEEP_LONG_SIDE + 'px로 맞춥니다. 원본이 더 작으면 그대로 둡니다.';
    }
    if (preset.id === 'custom') {
      return '가로·세로를 직접 적으면 그 크기로 맞춥니다(16~' + MAX_TARGET + 'px).';
    }
    return preset.ratio + ' · ' + preset.w + '×' + preset.h + 'px · ' + preset.use;
  }

  var api = {
    CHECKED: CHECKED,
    MAX_BYTES: MAX_BYTES,
    MIN_TARGET: MIN_TARGET,
    MAX_TARGET: MAX_TARGET,
    MAX_ZOOM: MAX_ZOOM,
    KEEP_LONG_SIDE: KEEP_LONG_SIDE,
    PRESETS: PRESETS,
    FORMATS: FORMATS,
    ERROR_TEXT: ERROR_TEXT,
    clamp: clamp,
    parsePixels: parsePixels,
    gcd: gcd,
    ratioLabel: ratioLabel,
    formatBytes: formatBytes,
    swapExtension: swapExtension,
    validateFile: validateFile,
    customTarget: customTarget,
    findPreset: findPreset,
    targetSize: targetSize,
    cropRect: cropRect,
    containRect: containRect,
    findFormat: findFormat,
    outputName: outputName,
    qualityFor: qualityFor,
    sizePercent: sizePercent,
    fitBox: fitBox,
    presetHint: presetHint
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.KeulmaeImgSize = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
