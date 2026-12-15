/* ==========================================================================
   Invoice & Quote Studio — 계산·문서 로직
   --------------------------------------------------------------------------
   무설치 견적서(Quote)·인보이스(Invoice)·영수증(Receipt) 생성기의 핵심 로직.
   화면(invoice-ui.js)과 Node 테스트(tests/logic_invoice.mjs)가 같은 함수를 씁니다.

   계산 규칙
     · 줄 금액 = 수량 × 단가 (통화 최소 단위로 반올림)
     · 공급가액 = 줄 금액 합계 − 할인(정률 또는 정액, 공급가액을 넘지 않음)
     · 부가세 = 공급가액 × 10% (표준) / 0원 (영세율·면세)
     · 합계 = 공급가액 + 부가세
   통화: KRW·JPY는 소수 0자리, USD·EUR·GBP는 2자리.
   --------------------------------------------------------------------------
   서버 호출 없음. 모든 값은 브라우저 안에서만 계산됩니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var VERSION = 1;
  var STORAGE_KEY = 'keulmae.invoice.v1';

  var MODES = ['quote', 'invoice', 'receipt'];
  var LANGS = ['ko', 'en'];
  var VAT_MODES = ['standard', 'zero', 'exempt'];

  var CURRENCIES = {
    KRW: { decimals: 0, symbol: '₩', ko: '원', en: 'Korean won', prefix: true },
    USD: { decimals: 2, symbol: '$', ko: '달러', en: 'US dollars', prefix: true },
    EUR: { decimals: 2, symbol: '€', ko: '유로', en: 'euros', prefix: true },
    JPY: { decimals: 0, symbol: '¥', ko: '엔', en: 'Japanese yen', prefix: true },
    GBP: { decimals: 2, symbol: '£', ko: '파운드', en: 'pounds sterling', prefix: true }
  };

  var VAT_RATE = 0.10;

  /* ── 문구 ─────────────────────────────────────────────────────────────
     화면과 인쇄물에 그대로 나가는 글자입니다. 두 언어의 키가 같아야 합니다
     (테스트가 검사합니다). */
  var LABELS = {
    ko: {
      appName: 'Invoice & Quote Studio',
      kicker: '무료 도구 04 · 1인 사업자',
      title: '견적서·인보이스 만들기',
      lead: '견적서·인보이스·영수증을 브라우저에서 바로 만들고 A4로 인쇄하거나 PDF로 저장합니다. 항목·수량·단가를 고치면 오른쪽 종이에 즉시 반영됩니다.',
      privacy: '입력한 상호·연락처·금액은 이 브라우저에만 저장됩니다. 서버로 보내지 않고, 회원가입도 없습니다.',
      privacyLabel: '개인정보',
      funnelKicker: '무료로 더 쓰기',
      ctaKicker: '이 서류 다음에',
      ctaTitle: '청구서를 보냈다면, 받을 돈도 한 장에 모아야 합니다',
      ctaBody: 'The 2027 Solopreneur Money OS — 미수금·세금·현금흐름·주간 습관을 13탭으로 묶은 엑셀·구글시트 템플릿(영문)입니다. 견적서·청구서를 만드는 사람이 바로 이어서 쓰는 구성입니다.',
      ctaNote: '이 견적서 도구는 계속 무료입니다. 링크에 붙은 표시는 유입 경로만 알려 주며, 입력한 값과는 무관합니다.',
      ctaBtn: 'itch.io에서 보기 ↗',
      mode: '문서 종류',
      modeQuote: '견적서',
      modeInvoice: '인보이스',
      modeReceipt: '영수증',
      language: '언어',
      secDoc: '문서 정보',
      docNumber: '문서 번호',
      issueDate: '발행일',
      dueDate: '지급기한',
      validUntil: '유효기간',
      paidOn: '결제일',
      currency: '통화',
      secSupplier: '공급자 (나)',
      secClient: '공급받는자 (고객)',
      fName: '상호 또는 이름',
      fContact: '담당자',
      fEmail: '이메일',
      fPhone: '전화',
      fAddress: '주소',
      fTaxId: '사업자등록번호 / 세금 ID',
      fBank: '입금 계좌',
      secItems: '품목',
      colDesc: '품명',
      colSpec: '상세',
      colQty: '수량',
      colPrice: '단가',
      colAmount: '금액',
      addItem: '+ 품목 추가',
      removeItem: '이 품목 삭제',
      secAdjust: '할인·부가세',
      discountType: '할인 방식',
      discountNone: '없음',
      discountPercent: '정률 (%)',
      discountAmount: '정액',
      discountValue: '할인값',
      vatMode: '부가세',
      vatStandard: '표준 10%',
      vatZero: '영세율 0%',
      vatExempt: '면세',
      secNotes: '비고·조건',
      notes: '비고',
      terms: '결제 조건',
      btnPrint: '인쇄 / PDF 저장',
      btnExport: 'JSON 내보내기',
      btnImport: 'JSON 가져오기',
      btnSample: '예시 불러오기',
      btnClear: '빈 문서로 시작',
      btnAgain: '한 번 더 누르면 실행',
      statusSaved: '브라우저에 저장됨',
      statusSaveFail: '저장하지 못했습니다(브라우저 저장 공간 차단)',
      statusImported: '가져왔습니다',
      statusImportFail: '가져오지 못했습니다. JSON 파일인지 확인해 주세요.',
      statusSample: '예시를 불러왔습니다',
      statusCleared: '빈 문서로 시작합니다',
      importTitle: 'JSON 붙여넣기로 불러오기',
      importPlaceholder: '내보낸 JSON을 여기에 붙여넣고 아래 버튼을 누르세요.',
      importApply: '붙여넣은 JSON 불러오기',
      fromLabel: '공급자',
      toLabel: '공급받는자',
      sheetDocNo: '문서번호',
      sheetIssued: '발행일',
      subtotal: '공급가액',
      discount: '할인',
      vat: '부가세',
      total: '합계',
      amountWords: '금액',
      sheetNotes: '비고',
      sheetTerms: '결제 조건',
      sheetBank: '입금 계좌',
      paidStamp: '결제완료',
      emptyItems: '품목을 추가하면 여기에 계산서가 만들어집니다.',
      emptyField: '—',
      credit: '무료 도구 Invoice & Quote Studio로 작성',
      funnelTitle: '이 도구가 편했다면',
      funnelDesc: '같은 방식으로 만든 무료 도구와 자료를 모아 두었습니다. 유료 상품은 위 결과 화면 카드 하나뿐입니다.',
      numLibrary: '자료실',
      numDownload: '무료 다운로드',
      numWork: '제작 의뢰',
      numSite: '홈페이지',
      linkLibrary: '클매 스튜디오 자료실',
      linkLibraryDesc: '연말정산 계산기·자소서 점검기·여행 플래너까지, 로그인 없이 쓰는 무료 웹도구를 번호로 정리했습니다.',
      linkLedger: 'Store Ledger — 여러 스토어 장부 (무료)',
      linkLedgerDesc: 'itch.io·Ko-fi·BOOTH에서 파는 사람이 매출·수수료를 한 장에 모으는 무설치 HTML 도구입니다.',
      linkKmong: '반복 업무 자동화 제작 의뢰 (크몽)',
      linkKmongDesc: '엑셀·CSV 취합, 페이지 감시, 주간 리포트처럼 손으로 반복하는 일을 대신 만듭니다.',
      linkAgency: '홈페이지 제작·운영 대행',
      linkAgencyDesc: '원페이지 39만 원부터. 이 사이트와 이 도구가 작업 방식의 샘플입니다.',
      previewTitle: 'A4 미리보기'
    },
    en: {
      appName: 'Invoice & Quote Studio',
      kicker: 'Free tool 04 · solo business',
      title: 'Make a quote, invoice or receipt',
      lead: 'Create a quote, invoice or receipt in your browser, then print it on A4 or save it as PDF. Edit items, quantities and prices — the paper on the right updates as you type.',
      privacy: 'Names, contacts and amounts stay in this browser. Nothing is uploaded and there is no sign-up.',
      privacyLabel: 'Privacy',
      funnelKicker: 'More, still free',
      ctaKicker: 'After this document',
      ctaTitle: 'Sent the invoice — now collect what you are owed',
      ctaBody: 'The 2027 Solopreneur Money OS: receivables, taxes, cash flow and a two-line weekly habit in one 13-tab Excel / Google Sheets workbook (English). Made for the same person who writes quotes and invoices.',
      ctaNote: 'This invoice tool stays free. The tag on the link only names where the click came from; it carries none of what you typed.',
      ctaBtn: 'See it on itch.io ↗',
      mode: 'Document type',
      modeQuote: 'Quote',
      modeInvoice: 'Invoice',
      modeReceipt: 'Receipt',
      language: 'Language',
      secDoc: 'Document',
      docNumber: 'Document no.',
      issueDate: 'Issue date',
      dueDate: 'Payment due',
      validUntil: 'Valid until',
      paidOn: 'Paid on',
      currency: 'Currency',
      secSupplier: 'From (you)',
      secClient: 'Bill to (client)',
      fName: 'Business or name',
      fContact: 'Contact person',
      fEmail: 'Email',
      fPhone: 'Phone',
      fAddress: 'Address',
      fTaxId: 'Tax ID / VAT no.',
      fBank: 'Bank account',
      secItems: 'Line items',
      colDesc: 'Description',
      colSpec: 'Details',
      colQty: 'Qty',
      colPrice: 'Unit price',
      colAmount: 'Amount',
      addItem: '+ Add line',
      removeItem: 'Remove this line',
      secAdjust: 'Discount & tax',
      discountType: 'Discount',
      discountNone: 'None',
      discountPercent: 'Percent (%)',
      discountAmount: 'Fixed amount',
      discountValue: 'Discount value',
      vatMode: 'VAT',
      vatStandard: 'Standard 10%',
      vatZero: 'Zero-rated 0%',
      vatExempt: 'Exempt',
      secNotes: 'Notes & terms',
      notes: 'Notes',
      terms: 'Payment terms',
      btnPrint: 'Print / Save as PDF',
      btnExport: 'Export JSON',
      btnImport: 'Import JSON',
      btnSample: 'Load sample',
      btnClear: 'Start blank',
      btnAgain: 'Press again to confirm',
      statusSaved: 'Saved in this browser',
      statusSaveFail: 'Could not save (browser storage is blocked)',
      statusImported: 'Imported',
      statusImportFail: 'Import failed. Check that it is a JSON export.',
      statusSample: 'Sample loaded',
      statusCleared: 'Started a blank document',
      importTitle: 'Import by pasting JSON',
      importPlaceholder: 'Paste an exported JSON here, then press the button below.',
      importApply: 'Import pasted JSON',
      fromLabel: 'From',
      toLabel: 'Bill to',
      sheetDocNo: 'No.',
      sheetIssued: 'Issued',
      subtotal: 'Subtotal',
      discount: 'Discount',
      vat: 'VAT',
      total: 'Total',
      amountWords: 'In words',
      sheetNotes: 'Notes',
      sheetTerms: 'Terms',
      sheetBank: 'Bank',
      paidStamp: 'PAID',
      emptyItems: 'Add a line and the document appears here.',
      emptyField: '—',
      credit: 'Made with the free Invoice & Quote Studio',
      funnelTitle: 'If this saved you time',
      funnelDesc: 'Free tools and packs made the same way. The only paid item on this page is the single card under the preview.',
      numLibrary: 'Library',
      numDownload: 'Free download',
      numWork: 'Custom work',
      numSite: 'Service',
      linkLibrary: 'Keulmae Studio library',
      linkLibraryDesc: 'Free web tools — a tax threshold calculator, a resume checker and a trip planner — numbered in one place, no sign-in.',
      linkLedger: 'Store Ledger — multi-store bookkeeping (free)',
      linkLedgerDesc: 'An offline HTML tool that puts itch.io, Ko-fi and BOOTH sales and fees on one sheet.',
      linkKmong: 'Custom automation work (Kmong)',
      linkKmongDesc: 'Merging spreadsheets, watching pages, weekly reports — the repetitive work done for you.',
      linkAgency: 'Website build & maintenance',
      linkAgencyDesc: 'One-page sites from 390,000 KRW. This site and this tool are samples of how we work.',
      previewTitle: 'A4 preview'
    }
  };

  /* ── 작은 도구들 ─────────────────────────────────────────────────── */

  function isObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  function str(value, max) {
    if (value == null) return '';
    var s = String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
    return max ? s.slice(0, max) : s;
  }

  function num(value, max) {
    if (typeof value === 'string') value = value.replace(/[^0-9.\-]/g, '');
    var n = Number(value);
    if (!isFinite(n) || n < 0) return 0;
    if (max != null && n > max) n = max;
    return n;
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  function oneOf(value, list, fallback) {
    return list.indexOf(value) >= 0 ? value : fallback;
  }

  function decimalsOf(currency) {
    var c = CURRENCIES[currency];
    return c ? c.decimals : 0;
  }

  /** 통화 최소 단위로 반올림 (부동소수 오차를 1e-9로 눌러 둡니다) */
  function roundMoney(value, currency) {
    var d = decimalsOf(currency);
    var f = Math.pow(10, d);
    var n = Number(value);
    if (!isFinite(n)) return 0;
    return Math.round((n + (n >= 0 ? 1e-9 : -1e-9)) * f) / f;
  }

  function parseAmount(value) {
    return num(value, 1e15);
  }

  function parseQty(value) {
    var n = num(value, 1e6);
    return Math.round(n * 1000) / 1000;
  }

  function groupNumber(value, decimals) {
    var n = Math.abs(Number(value) || 0);
    var fixed = n.toFixed(decimals);
    var parts = fixed.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (value < 0 ? '-' : '') + parts.join('.');
  }

  function formatMoney(value, currency, lang) {
    var code = CURRENCIES[currency] ? currency : 'KRW';
    var c = CURRENCIES[code];
    var text = groupNumber(roundMoney(value, code), c.decimals);
    if (code === 'KRW' && lang === 'ko') return text + '원';
    if (c.prefix) return c.symbol + text;
    return text + ' ' + c.symbol;
  }

  function formatQty(qty) {
    var n = Number(qty) || 0;
    if (Math.abs(n - Math.round(n)) < 1e-9) return String(Math.round(n));
    return String(Math.round(n * 1000) / 1000);
  }

  var MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  /** 형식과 실제 달력을 모두 확인합니다 (2026-02-31 은 거짓) */
  function isDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return false;
    var y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    var dt = new Date(y, mo - 1, d);
    return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d;
  }

  function formatDate(iso, lang) {
    if (!isDate(iso)) return '';
    var parts = String(iso).split('-');
    var y = Number(parts[0]), mo = Number(parts[1]), d = Number(parts[2]);
    if (lang === 'en') return MONTHS_EN[mo - 1] + ' ' + d + ', ' + y;
    return y + '. ' + mo + '. ' + d + '.';
  }

  function todayISO() {
    var now = new Date();
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return now.getFullYear() + '-' + p(now.getMonth() + 1) + '-' + p(now.getDate());
  }

  /** 발행일 + 일수 (지급기한 기본값) */
  function addDays(iso, days) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
    if (!m) return '';
    var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    d.setDate(d.getDate() + Number(days || 0));
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }

  /* ── 금액을 글자로 ─────────────────────────────────────────────────
     견적서·인보이스에서 금액을 한글로 적는 칸은 사고를 줄입니다.
     한국어(KRW): "금 사십이만 원정" / 영어: "Forty-two thousand US dollars" */

  var KO_DIGITS = '일이삼사오육칠팔구';
  var KO_UNITS = ['', '십', '백', '천'];

  function koreanGroup(n) {
    var s = String(n);
    var out = '';
    for (var i = 0; i < s.length; i += 1) {
      var d = Number(s.charAt(i));
      if (!d) continue;
      var pos = s.length - 1 - i;
      var digit = d === 1 && pos > 0 ? '' : KO_DIGITS.charAt(d - 1);
      out += digit + KO_UNITS[pos];
    }
    return out;
  }

  function koreanWords(value) {
    var n = Math.floor(Math.abs(Number(value) || 0));
    if (!n) return '영';
    var big = ['', '만', '억', '조'];
    var groups = [];
    var rest = n;
    while (rest > 0 && groups.length < big.length) {
      groups.push(rest % 10000);
      rest = Math.floor(rest / 10000);
    }
    var out = '';
    for (var g = groups.length - 1; g >= 0; g -= 1) {
      if (!groups[g]) continue;
      out += koreanGroup(groups[g]) + big[g];
    }
    return out;
  }

  var EN_ONES = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
    'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
  var EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

  function englishUnder1000(n) {
    var out = [];
    if (n >= 100) {
      out.push(EN_ONES[Math.floor(n / 100)] + ' hundred');
      n %= 100;
    }
    if (n >= 20) {
      var t = EN_TENS[Math.floor(n / 10)];
      out.push(n % 10 ? t + '-' + EN_ONES[n % 10] : t);
    } else if (n > 0) {
      out.push(EN_ONES[n]);
    }
    return out.join(' ');
  }

  function englishWords(value) {
    var n = Math.floor(Math.abs(Number(value) || 0));
    if (!n) return 'zero';
    var scales = ['', 'thousand', 'million', 'billion', 'trillion'];
    var parts = [];
    var i = 0;
    while (n > 0 && i < scales.length) {
      var chunk = n % 1000;
      if (chunk) parts.unshift(englishUnder1000(chunk) + (scales[i] ? ' ' + scales[i] : ''));
      n = Math.floor(n / 1000);
      i += 1;
    }
    return parts.join(' ');
  }

  function capitalize(text) {
    return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }

  function amountInWords(value, currency, lang) {
    var code = CURRENCIES[currency] ? currency : 'KRW';
    var c = CURRENCIES[code];
    var rounded = roundMoney(value, code);
    if (!rounded) return '';
    if (lang === 'ko' && code === 'KRW') {
      return '금 ' + koreanWords(rounded) + ' 원정';
    }
    if (lang !== 'en') {
      // 한국어 문서에 외화를 쓸 때: "미화 1,234.00 달러"
      return groupNumber(rounded, c.decimals) + ' ' + c.ko;
    }
    var intPart = Math.floor(rounded);
    var frac = Math.round((rounded - intPart) * 100);
    var words = capitalize(englishWords(intPart)) + ' ' + c.en;
    if (c.decimals && frac) words += ' and ' + (frac < 10 ? '0' : '') + frac + '/100';
    return words;
  }

  /* ── 문서 만들기 ─────────────────────────────────────────────────── */

  function docNumber(mode, dateISO, seq) {
    var prefix = mode === 'invoice' ? 'INV' : mode === 'receipt' ? 'RCP' : 'QTE';
    var year = String(dateISO || todayISO()).slice(0, 4);
    var n = clamp(Math.floor(Number(seq) || 1), 1, 9999);
    return prefix + '-' + year + '-' + ('000' + n).slice(-3);
  }

  function createDoc(lang, options) {
    var opts = options || {};
    var L = oneOf(lang, LANGS, 'ko');
    var mode = oneOf(opts.mode, MODES, 'quote');
    var issue = opts.issueDate || todayISO();
    return {
      version: VERSION,
      lang: L,
      mode: mode,
      number: docNumber(mode, issue, 1),
      issueDate: issue,
      dueDate: addDays(issue, 14),
      currency: oneOf(opts.currency, Object.keys(CURRENCIES), 'KRW'),
      supplier: { name: '', contact: '', email: '', phone: '', address: '', taxId: '', bank: '' },
      client: { name: '', contact: '', email: '', phone: '', address: '' },
      items: [],
      discount: { type: 'none', value: 0 },
      vat: 'standard',
      notes: '',
      terms: ''
    };
  }

  function sampleDoc(lang) {
    var L = oneOf(lang, LANGS, 'ko');
    var doc = createDoc(L, { mode: 'quote', issueDate: todayISO() });
    if (L === 'ko') {
      doc.supplier = {
        name: '한결 디자인 스튜디오',
        contact: '김한결',
        email: 'hello@hangyeol.studio',
        phone: '010-0000-0000',
        address: '서울 마포구 성미산로 00, 3층',
        taxId: '000-00-00000',
        bank: '농협 000-0000-0000-00 (예금주 김한결)'
      };
      doc.client = {
        name: '(주)모아커피',
        contact: '박서연',
        email: 'seoyeon@moacoffee.kr',
        phone: '02-000-0000',
        address: '서울 성동구 연무장길 00, 2층'
      };
      doc.items = [
        { id: 'it-1', desc: '브랜드 로고 리뉴얼', spec: '시안 3종 · 최종 1종 · 인도 5일', qty: 1, price: 1200000 },
        { id: 'it-2', desc: '명함·레터헤드 디자인', spec: '양면 명함 2종 · 인쇄용 PDF', qty: 1, price: 450000 },
        { id: 'it-3', desc: '브랜드 가이드 정리', spec: 'A4 8쪽 · 컬러·타이포 규칙', qty: 1, price: 350000 }
      ];
      doc.discount = { type: 'percent', value: 5 };
      doc.notes = '시안 2차부터는 추가 비용이 발생합니다. 사용 범위는 상표 등록 후 전 세계 상업 이용으로 합니다.';
      doc.terms = '발행일로부터 14일 이내 입금. 계약금 30% 입금 후 착수합니다.';
    } else {
      doc.currency = 'USD';
      doc.supplier = {
        name: 'Hangyeol Design Studio',
        contact: 'Han-gyeol Kim',
        email: 'hello@hangyeol.studio',
        phone: '+82 10 0000 0000',
        address: '3F, 00 Seongmisan-ro, Mapo-gu, Seoul, Korea',
        taxId: '000-00-00000',
        bank: 'NongHyup 000-0000-0000-00 (Han-gyeol Kim)'
      };
      doc.client = {
        name: 'Moa Coffee Co.',
        contact: 'Seoyeon Park',
        email: 'seoyeon@moacoffee.kr',
        phone: '+82 2 000 0000',
        address: '2F, 00 Yeonmujang-gil, Seongdong-gu, Seoul'
      };
      doc.items = [
        { id: 'it-1', desc: 'Brand logo redesign', spec: '3 concepts · 1 final · 5 days', qty: 1, price: 900 },
        { id: 'it-2', desc: 'Business card & letterhead', spec: '2 card designs · print-ready PDF', qty: 1, price: 340 },
        { id: 'it-3', desc: 'Brand guideline sheet', spec: '8 pages A4 · colour & type rules', qty: 1, price: 260 }
      ];
      doc.discount = { type: 'percent', value: 5 };
      doc.notes = 'Revisions beyond round two are billed separately. Worldwide commercial use after trademark registration.';
      doc.terms = 'Net 14 from the issue date. 30% deposit starts the work.';
    }
    return doc;
  }

  /** 어떤 입력이 와도 화면이 깨지지 않는 문서로 정리합니다. */
  function normalizeDoc(raw, fallbackLang) {
    if (!isObject(raw)) return createDoc(fallbackLang);
    var lang = oneOf(raw.lang, LANGS, oneOf(fallbackLang, LANGS, 'ko'));
    var mode = oneOf(raw.mode, MODES, 'quote');
    var issue = isDate(raw.issueDate) ? String(raw.issueDate) : todayISO();
    var due = isDate(raw.dueDate) ? String(raw.dueDate) : '';
    var currency = CURRENCIES[raw.currency] ? raw.currency : 'KRW';
    var srcSupplier = isObject(raw.supplier) ? raw.supplier : {};
    var srcClient = isObject(raw.client) ? raw.client : {};
    var srcDiscount = isObject(raw.discount) ? raw.discount : {};
    var discountType = oneOf(srcDiscount.type, ['none', 'percent', 'amount'], 'none');
    var discountValue = discountType === 'percent'
      ? clamp(num(srcDiscount.value, 100), 0, 100)
      : discountType === 'amount' ? num(srcDiscount.value, 1e15) : 0;

    var items = [];
    var rawItems = Array.isArray(raw.items) ? raw.items.slice(0, 50) : [];
    rawItems.forEach(function (item, i) {
      if (!isObject(item)) return;
      var desc = str(item.desc, 120);
      var spec = str(item.spec, 120);
      if (!desc && !spec && !num(item.qty) && !num(item.price)) return;
      items.push({
        id: str(item.id, 32) || 'it-' + (i + 1),
        desc: desc,
        spec: spec,
        qty: parseQty(item.qty),
        price: roundMoney(num(item.price, 1e12), currency)
      });
    });

    return {
      version: VERSION,
      lang: lang,
      mode: mode,
      number: str(raw.number, 40) || docNumber(mode, issue, 1),
      issueDate: issue,
      dueDate: due,
      currency: currency,
      supplier: {
        name: str(srcSupplier.name, 80),
        contact: str(srcSupplier.contact, 40),
        email: str(srcSupplier.email, 80),
        phone: str(srcSupplier.phone, 40),
        address: str(srcSupplier.address, 200),
        taxId: str(srcSupplier.taxId, 40),
        bank: str(srcSupplier.bank, 120)
      },
      client: {
        name: str(srcClient.name, 80),
        contact: str(srcClient.contact, 40),
        email: str(srcClient.email, 80),
        phone: str(srcClient.phone, 40),
        address: str(srcClient.address, 200)
      },
      items: items,
      discount: { type: discountType, value: discountValue },
      vat: oneOf(raw.vat, VAT_MODES, 'standard'),
      notes: str(raw.notes, 600),
      terms: str(raw.terms, 400)
    };
  }

  /* ── 계산 ───────────────────────────────────────────────────────── */

  function totals(doc) {
    var currency = CURRENCIES[doc && doc.currency] ? doc.currency : 'KRW';
    var items = doc && Array.isArray(doc.items) ? doc.items : [];
    var lines = items.map(function (item) {
      var qty = parseQty(item.qty);
      var price = roundMoney(num(item.price, 1e12), currency);
      return { qty: qty, price: price, amount: roundMoney(qty * price, currency) };
    });
    var subtotal = lines.reduce(function (sum, l) { return sum + l.amount; }, 0);
    subtotal = roundMoney(subtotal, currency);

    var discount = doc && isObject(doc.discount) ? doc.discount : { type: 'none', value: 0 };
    var discountAmount = 0;
    if (discount.type === 'percent') {
      discountAmount = roundMoney(subtotal * clamp(num(discount.value, 100), 0, 100) / 100, currency);
    } else if (discount.type === 'amount') {
      discountAmount = roundMoney(Math.min(num(discount.value, 1e15), subtotal), currency);
    }
    var base = roundMoney(Math.max(0, subtotal - discountAmount), currency);
    var vatMode = oneOf(doc && doc.vat, VAT_MODES, 'standard');
    var vatRate = vatMode === 'standard' ? VAT_RATE : 0;
    var vat = vatMode === 'standard' ? roundMoney(base * VAT_RATE, currency) : 0;
    var total = roundMoney(base + vat, currency);
    return {
      currency: currency,
      lines: lines,
      count: lines.length,
      subtotal: subtotal,
      discount: discountAmount,
      discountType: discount.type,
      discountValue: num(discount.value, 1e15),
      base: base,
      vatMode: vatMode,
      vatRate: vatRate,
      vat: vat,
      total: total
    };
  }

  /* ── 저장·내보내기 ───────────────────────────────────────────────── */

  function exportJSON(doc) {
    return JSON.stringify({
      app: 'keulmae-invoice-studio',
      version: VERSION,
      exported_at: new Date().toISOString(),
      doc: normalizeDoc(doc, 'ko')
    }, null, 2);
  }

  /**
   * 내보낸 JSON을 읽습니다.
   * @returns {{ok: boolean, doc: object|null, error: string}}
   */
  function importJSON(text, fallbackLang) {
    var parsed;
    try {
      parsed = JSON.parse(String(text || ''));
    } catch (e) {
      return { ok: false, doc: null, error: 'invalid-json' };
    }
    var raw = isObject(parsed) && isObject(parsed.doc) ? parsed.doc : parsed;
    if (!isObject(raw)) return { ok: false, doc: null, error: 'invalid-shape' };
    var doc = normalizeDoc(raw, fallbackLang);
    if (!doc.items.length && !doc.supplier.name && !doc.client.name) {
      return { ok: false, doc: null, error: 'empty' };
    }
    return { ok: true, doc: doc, error: '' };
  }

  function labels(lang) {
    return LABELS[oneOf(lang, LANGS, 'ko')];
  }

  var api = {
    VERSION: VERSION,
    STORAGE_KEY: STORAGE_KEY,
    MODES: MODES,
    LANGS: LANGS,
    VAT_MODES: VAT_MODES,
    VAT_RATE: VAT_RATE,
    CURRENCIES: CURRENCIES,
    LABELS: LABELS,
    labels: labels,
    isObject: isObject,
    num: num,
    clamp: clamp,
    roundMoney: roundMoney,
    parseAmount: parseAmount,
    parseQty: parseQty,
    formatMoney: formatMoney,
    formatQty: formatQty,
    formatDate: formatDate,
    isDate: isDate,
    addDays: addDays,
    todayISO: todayISO,
    koreanWords: koreanWords,
    englishWords: englishWords,
    amountInWords: amountInWords,
    docNumber: docNumber,
    createDoc: createDoc,
    sampleDoc: sampleDoc,
    normalizeDoc: normalizeDoc,
    totals: totals,
    exportJSON: exportJSON,
    importJSON: importJSON
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.InvoiceCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
