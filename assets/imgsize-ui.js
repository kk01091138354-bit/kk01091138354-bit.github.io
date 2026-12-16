/* ==========================================================================
   이미지 규격 변환기 — 화면 조작
   --------------------------------------------------------------------------
   · 사진은 이 브라우저 안에서만 열립니다(FileReader·ImageBitmap·canvas).
     서버 요청·분석 스크립트·외부 폰트가 하나도 없습니다.
   · 변환 규칙은 assets/imgsize.js(계산)에 있고, 이 파일은 화면과 canvas만 다룹니다.
   · canvas를 못 쓰는 브라우저에서는 설정은 되지만 미리보기·저장을 하지 않고
     이유를 화면에 적습니다(예전 브라우저·일부 임베디드 웹뷰).
   ========================================================================== */
(function (root, doc) {
  'use strict';

  var L = root.KeulmaeImgSize;
  if (!L || !doc) return;

  var MAX_PREVIEW = 560;
  var ENCODE_DELAY = 220;

  var state = {
    img: null,          // ImageBitmap 또는 HTMLImageElement
    meta: null,         // { name, width, height, size, type }
    preset: 'ig-square',
    customW: '1080',
    customH: '1080',
    mode: 'cover',
    zoom: 1,
    ox: 0,
    oy: 0,
    format: 'jpeg',
    quality: 0.9,
    blob: null,
    encodeTimer: 0,
    encoding: false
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

  function announce(message) {
    text(el.status, message);
  }

  /* ── 규격 버튼 ───────────────────────────────────────────── */

  function buildPresets() {
    var box = el.presets;
    if (!box) return;
    while (box.firstChild) box.removeChild(box.firstChild);
    L.PRESETS.forEach(function (preset) {
      var b = doc.createElement('button');
      b.type = 'button';
      b.className = 'preset';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', preset.id === state.preset ? 'true' : 'false');
      b.setAttribute('data-preset', preset.id);
      b.id = 'preset-' + preset.id;

      var name = doc.createElement('span');
      name.className = 'p-name';
      text(name, preset.label);

      var meta = doc.createElement('span');
      meta.className = 'p-meta';
      text(meta, preset.id === 'custom' ? '직접 입력' : preset.id === 'keep' ? '긴 변 ' + L.KEEP_LONG_SIDE + 'px' : preset.ratio + ' · ' + preset.w + '×' + preset.h);

      b.appendChild(name);
      b.appendChild(meta);
      b.addEventListener('click', function () { selectPreset(preset.id); });
      box.appendChild(b);
    });
  }

  function selectPreset(id) {
    state.preset = id;
    Array.prototype.forEach.call(el.presets.querySelectorAll('.preset'), function (b) {
      b.setAttribute('aria-checked', b.getAttribute('data-preset') === id ? 'true' : 'false');
    });
    show(el.customBox, id === 'custom');
    text(el.presetHint, L.presetHint(id));
    text(el.presetName, L.findPreset(id).label);
    update();
  }

  /* ── 상태 → 화면 ─────────────────────────────────────────── */

  function currentTarget() {
    return L.targetSize(state.preset, state.meta, { customW: state.customW, customH: state.customH });
  }

  function update() {
    var target = currentTarget();
    var hasImage = !!(state.img && state.meta);

    if (!target.ok) {
      text(el.outDims, '—');
      text(el.outSize, '—');
      text(el.outNote, target.message);
      text(el.outName, '');
      el.download.disabled = true;
      show(el.previewEmpty, true);
      text(el.previewEmpty, target.message);
      return;
    }

    text(el.outDims, target.w + ' × ' + target.h + 'px');
    text(el.ratioOut, L.ratioLabel(target.w, target.h));

    if (!hasImage) {
      text(el.outSize, '—');
      text(el.outNote, L.ERROR_TEXT.empty);
      text(el.outName, '');
      el.download.disabled = true;
      el.download.textContent = '이 크기로 저장';
      show(el.previewEmpty, true);
      text(el.previewEmpty, '사진을 고르면 여기에 결과가 보입니다.');
      return;
    }

    show(el.previewEmpty, false);
    drawPreview(target);
    scheduleEncode(target);
    updateName(target);
    show(el.qualityWrap, L.findFormat(state.format).lossy);
  }

  function updateName(target) {
    if (!state.meta) return;
    var name = L.outputName(state.meta.name, target.w, target.h, state.format);
    text(el.outName, '저장 파일 이름: ' + name);
    el.download.setAttribute('data-name', name);
  }

  /* ── canvas ─────────────────────────────────────────────── */

  function context2d(canvas) {
    if (!canvas || typeof canvas.getContext !== 'function') return null;
    try {
      return canvas.getContext('2d');
    } catch (err) {
      return null;
    }
  }

  function drawTo(ctx, canvasW, canvasH, target, mode, img, meta) {
    ctx.save();
    ctx.clearRect(0, 0, canvasW, canvasH);
    if (mode === 'contain') {
      var box = L.containRect(meta.width, meta.height, canvasW, canvasH);
      ctx.fillStyle = '#0A0F1C';
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, box.x, box.y, box.w, box.h);
    } else {
      var rect = L.cropRect(meta.width, meta.height, target.w, target.h, state.zoom, state.ox, state.oy);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, rect.x, rect.y, rect.w, rect.h, 0, 0, canvasW, canvasH);
    }
    ctx.restore();
  }

  function drawPreview(target) {
    var canvas = el.preview;
    var ctx = context2d(canvas);
    if (!ctx) {
      show(el.previewEmpty, true);
      text(el.previewEmpty, L.ERROR_TEXT['no-canvas']);
      return false;
    }
    var box = L.fitBox(target.w, target.h, MAX_PREVIEW, MAX_PREVIEW);
    if (canvas.width !== box.w) canvas.width = box.w;
    if (canvas.height !== box.h) canvas.height = box.h;
    drawTo(ctx, box.w, box.h, target, state.mode, state.img, state.meta);
    return true;
  }

  function scheduleEncode(target) {
    if (state.encodeTimer) root.clearTimeout(state.encodeTimer);
    state.encodeTimer = root.setTimeout(function () { encode(target); }, ENCODE_DELAY);
  }

  function encode(target) {
    var canvas = doc.createElement('canvas');
    canvas.width = target.w;
    canvas.height = target.h;
    var ctx = context2d(canvas);
    if (!ctx) {
      text(el.outSize, '—');
      text(el.outNote, L.ERROR_TEXT['no-canvas']);
      el.download.disabled = true;
      return;
    }
    state.encoding = true;
    text(el.outSize, '계산 중…');
    drawTo(ctx, target.w, target.h, target, state.mode, state.img, state.meta);

    var format = L.findFormat(state.format);
    var quality = L.qualityFor(state.format, state.quality);

    function done(blob) {
      state.encoding = false;
      if (!blob) {
        text(el.outSize, '—');
        text(el.outNote, '이 브라우저에서는 ' + format.label.split(' ')[0] + ' 저장을 지원하지 않습니다. 다른 형식을 골라 주세요.');
        el.download.disabled = true;
        return;
      }
      state.blob = blob;
      text(el.outSize, L.formatBytes(blob.size));
      var percent = L.sizePercent(state.meta.size, blob.size);
      var limit = L.findPreset(state.preset).limitMB;
      var parts = [];
      if (percent !== null) {
        parts.push(percent <= 100 ? '원본의 ' + percent + '%' : '원본보다 ' + (percent - 100) + '% 큽니다');
      }
      if (limit) parts.push('이 서비스 권장 용량은 ' + limit + 'MB 이하');
      parts.push('사진 고유정보(촬영 위치·기기)는 저장 과정에서 빠집니다');
      text(el.outNote, parts.join(' · '));
      el.download.disabled = false;
      el.download.textContent = '이 크기로 저장';
      announce('결과가 준비되었습니다. ' + target.w + ' 곱하기 ' + target.h + ' 픽셀, ' + L.formatBytes(blob.size));
    }

    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob(done, format.mime, quality);
    } else {
      done(null);
    }
  }

  /** -1~1 위치 값을 사람이 읽는 말로 */
  function offsetLabel(value, minus, plus) {
    var percent = Math.round(Math.abs(value) * 100);
    if (percent < 3) return '가운데';
    return (value < 0 ? minus : plus) + ' ' + percent + '%';
  }

  /* ── 파일 열기 ───────────────────────────────────────────── */

  function loadFile(file) {
    var check = L.validateFile(file);
    if (!check.ok) {
      text(el.fileMsg, check.message);
      show(el.fileMsg, true);
      announce(check.message);
      return;
    }
    show(el.fileMsg, false);

    function ready(drawable, width, height) {
      applyImage({ name: file.name, width: width, height: height, size: file.size, type: file.type }, drawable);
      announce(file.name + ' 사진을 열었습니다. ' + width + ' 곱하기 ' + height + ' 픽셀.');
    }

    if (typeof root.createImageBitmap === 'function') {
      root.createImageBitmap(file).then(function (bitmap) {
        ready(bitmap, bitmap.width, bitmap.height);
      }).catch(function () {
        fallbackImage(file, ready);
      });
    } else {
      fallbackImage(file, ready);
    }
  }

  function fallbackImage(file, ready) {
    var url = null;
    try {
      url = root.URL && root.URL.createObjectURL ? root.URL.createObjectURL(file) : null;
    } catch (err) {
      url = null;
    }
    if (!url) {
      text(el.fileMsg, '이 브라우저에서는 사진을 열 수 없습니다. 최신 브라우저에서 다시 시도해 주세요.');
      show(el.fileMsg, true);
      return;
    }
    var image = new root.Image();
    image.onload = function () {
      ready(image, image.naturalWidth || image.width, image.naturalHeight || image.height);
      try { root.URL.revokeObjectURL(url); } catch (err) { /* 무시 */ }
    };
    image.onerror = function () {
      text(el.fileMsg, '사진을 읽지 못했습니다. 다른 파일로 시도해 주세요.');
      show(el.fileMsg, true);
      try { root.URL.revokeObjectURL(url); } catch (err) { /* 무시 */ }
    };
    image.src = url;
  }

  /** 화면·시험에서 함께 쓰는 진입점: 이미 열린 사진을 상태에 넣습니다. */
  function applyImage(meta, drawable) {
    state.img = drawable;
    state.meta = {
      name: meta.name || 'image',
      width: Math.max(1, Math.round(meta.width || 1)),
      height: Math.max(1, Math.round(meta.height || 1)),
      size: Math.max(0, Math.round(meta.size || 0)),
      type: meta.type || ''
    };
    text(el.srcName, state.meta.name);
    text(el.srcDims, state.meta.width + ' × ' + state.meta.height + 'px');
    text(el.srcSize, state.meta.size ? L.formatBytes(state.meta.size) : '—');
    show(el.srcInfo, true);
    show(el.pick, false);
    show(el.dropHint, false);
    el.download.textContent = '이 크기로 저장';
    update();
  }

  function clearImage() {
    state.img = null;
    state.meta = null;
    state.blob = null;
    if (state.encodeTimer) root.clearTimeout(state.encodeTimer);
    show(el.srcInfo, false);
    show(el.pick, true);
    show(el.dropHint, true);
    el.file.value = '';
    text(el.outSize, '—');
    el.download.disabled = true;
    update();
    announce('사진을 비웠습니다.');
  }

  /* ── 저장 ───────────────────────────────────────────────── */

  function download() {
    if (!state.blob || !state.meta) return;
    var name = el.download.getAttribute('data-name') || L.outputName(state.meta.name, 1, 1, state.format);
    var url = null;
    try {
      url = root.URL && root.URL.createObjectURL ? root.URL.createObjectURL(state.blob) : null;
    } catch (err) {
      url = null;
    }
    if (!url) {
      announce('이 브라우저에서는 파일 저장을 지원하지 않습니다. 화면을 길게 눌러 이미지를 저장해 주세요.');
      return;
    }
    var a = doc.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    doc.body.appendChild(a);
    a.click();
    doc.body.removeChild(a);
    root.setTimeout(function () {
      try { root.URL.revokeObjectURL(url); } catch (err) { /* 무시 */ }
    }, 4000);
    announce(name + ' 파일을 저장했습니다.');
  }

  /* ── 이벤트 ─────────────────────────────────────────────── */

  function bindRange(input, onValue) {
    if (!input) return;
    input.addEventListener('input', function () {
      onValue(input.value);
      update();
    });
  }

  function init() {
    el = {
      presets: $('presets'),
      customBox: $('custom-box'),
      customW: $('custom-w'),
      customH: $('custom-h'),
      presetHint: $('preset-hint'),
      presetName: $('preset-name'),
      drop: $('drop'),
      srcInfo: $('src-info'),
      srcName: $('src-name'),
      srcDims: $('src-dims'),
      srcSize: $('src-size'),
      file: $('img-file'),
      pick: $('img-pick'),
      dropHint: $('drop-hint'),
      panXVal: $('pan-x-val'),
      panYVal: $('pan-y-val'),
      clear: $('img-clear'),
      fileMsg: $('file-msg'),
      zoom: $('zoom'),
      zoomVal: $('zoom-val'),
      panX: $('pan-x'),
      panY: $('pan-y'),
      format: $('format'),
      quality: $('quality'),
      qualityVal: $('quality-val'),
      qualityWrap: $('quality-wrap'),
      preview: $('preview'),
      previewEmpty: $('preview-empty'),
      outDims: $('out-dims'),
      outSize: $('out-size'),
      outNote: $('out-note'),
      outName: $('out-name'),
      ratioOut: $('out-ratio'),
      download: $('download'),
      reset: $('reset'),
      status: $('status')
    };

    buildPresets();
    text(el.presetHint, L.presetHint(state.preset));
    text(el.presetName, L.findPreset(state.preset).label);

    if (el.pick && el.file) {
      el.pick.addEventListener('click', function () { el.file.click(); });
    }
    if (el.file) {
      el.file.addEventListener('change', function () {
        var file = el.file.files && el.file.files[0];
        if (file) loadFile(file);
      });
    }
    if (el.clear) el.clear.addEventListener('click', clearImage);

    if (el.drop) {
      ['dragenter', 'dragover'].forEach(function (type) {
        el.drop.addEventListener(type, function (e) {
          e.preventDefault();
          el.drop.classList.add('is-over');
        });
      });
      ['dragleave', 'drop'].forEach(function (type) {
        el.drop.addEventListener(type, function (e) {
          e.preventDefault();
          el.drop.classList.remove('is-over');
        });
      });
      el.drop.addEventListener('drop', function (e) {
        var file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
        if (file) loadFile(file);
      });
    }

    [['custom-w', 'customW'], ['custom-h', 'customH']].forEach(function (pair) {
      var input = $(pair[0]);
      if (!input) return;
      input.addEventListener('input', function () {
        state[pair[1]] = input.value;
        update();
      });
    });

    ['mode-cover', 'mode-contain'].forEach(function (id) {
      var radio = $(id);
      if (!radio) return;
      radio.addEventListener('change', function () {
        if (radio.checked) {
          state.mode = id === 'mode-contain' ? 'contain' : 'cover';
          if (el.panX) el.panX.disabled = state.mode !== 'cover';
          if (el.panY) el.panY.disabled = state.mode !== 'cover';
          if (el.zoom) el.zoom.disabled = state.mode !== 'cover';
          update();
        }
      });
    });

    bindRange(el.zoom, function (value) {
      state.zoom = L.clamp(Number(value) / 100, 1, L.MAX_ZOOM);
      text(el.zoomVal, Math.round(state.zoom * 100) + '%');
    });
    bindRange(el.panX, function (value) {
      state.ox = L.clamp(Number(value) / 100, -1, 1);
      text(el.panXVal, offsetLabel(state.ox, '왼쪽', '오른쪽'));
    });
    bindRange(el.panY, function (value) {
      state.oy = L.clamp(Number(value) / 100, -1, 1);
      text(el.panYVal, offsetLabel(state.oy, '위', '아래'));
    });

    if (el.format) {
      el.format.addEventListener('change', function () {
        state.format = el.format.value;
        update();
      });
    }
    bindRange(el.quality, function (value) {
      state.quality = L.clamp(Number(value) / 100, 0.4, 1);
      text(el.qualityVal, Math.round(state.quality * 100) + '%');
    });

    if (el.download) el.download.addEventListener('click', download);

    if (el.reset) {
      el.reset.addEventListener('click', function () {
        state.zoom = 1;
        state.ox = 0;
        state.oy = 0;
        if (el.zoom) el.zoom.value = '100';
        if (el.panX) el.panX.value = '0';
        if (el.panY) el.panY.value = '0';
        text(el.zoomVal, '100%');
        text(el.panXVal, '가운데');
        text(el.panYVal, '가운데');
        update();
        announce('자르는 위치를 가운데·원본 크기로 되돌렸습니다.');
      });
    }

    update();
  }

  root.KeulmaeImgSizeUI = {
    init: init,
    applyImage: applyImage,
    clearImage: clearImage,
    selectPreset: selectPreset,
    update: update,
    download: download,
    state: state
  };

  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this, typeof document !== 'undefined' ? document : null);
