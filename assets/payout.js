/* ==========================================================================
   정산 계산기 — 플랫폼별 수수료·실수령 계산 로직
   --------------------------------------------------------------------------
   근거(2026-12-14 각 플랫폼 공식 페이지에서 직접 확인, PLATFORMS의 source 참고)
   · 크몽   — 서비스 이용료 구간제 16.4%(70만원까지) / 9.4%(200만원까지) / 4.4%(초과),
              결제망 이용료 3.3%, 두 수수료 합계의 부가세 10%.
              공식 예시: 3,500,000원 판매 → 3,039,650원 정산
   · 리틀리 — 이용료 5%(누적 판매액에 따라 4→1%), PG 결제 수수료 2.9%,
              두 수수료의 부가세 10%. 공식 예시: 10,000원 → 9,131원
   · 유페이퍼 — 자체몰 판매분 유페이퍼 30% / 작가 70%, 개인 판매자는 소득세 원천징수 3.3%
   · itch.io — 오픈 수익 배분(기본 10%) + 결제 수수료 $0.30 + 2.9%
              공식 예시: $10 → $8.41
   · Ko-fi  — 상점·커미션 5% + 결제 수수료 약 3% + $0.30 (일회성 팁은 무료 플랜 0%)
   · BOOTH  — 다운로드 상품 5.6% + 45엔(원 단위 절상). 공식 예시: 1,000엔 → 899엔
   · Gumroad— 직접 링크 판매 10% + $0.50 (Discover 유입 30%)
   · Payhip — 무료 플랜 5% + PayPal/Stripe 표준 수수료
   --------------------------------------------------------------------------
   해외 플랫폼은 달러·엔으로 결제되므로, 같은 원화 판매가를 그 통화로 바꿔 계산한 뒤
   다시 원화로 환산해 나란히 비교합니다(환율은 화면에서 고칠 수 있습니다).
   이 파일은 브라우저(window.Payout)와 Node(module.exports) 양쪽에서 씁니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var CHECKED = '2026-12-14';

  var CURRENCIES = Object.freeze({
    KRW: { code: 'KRW', symbol: '₩', decimals: 0, locale: 'ko-KR' },
    USD: { code: 'USD', symbol: '$', decimals: 2, locale: 'en-US' },
    JPY: { code: 'JPY', symbol: '¥', decimals: 0, locale: 'ja-JP' }
  });

  /* 1 USD = ?원, 1 JPY = ?원 — 화면에서 고치는 값이라 기본값일 뿐입니다. */
  var DEFAULT_FX = Object.freeze({ USD: 1400, JPY: 9.2 });

  /*
    수수료 모델
      bands          : 구간제 플랫폼 수수료 [{upTo, rate}] — upTo는 그 구간의 상한(누적)
      platformRate   : 정률 플랫폼 수수료
      platformFixed  : 건당 고정 플랫폼 수수료
      ceilPlatformFee: 플랫폼 수수료 원 단위 절상(BOOTH)
      processorRate  : 결제(PG) 수수료율
      processorFixed : 결제 건당 고정 수수료
      vatOnFees      : 플랫폼+결제 수수료 합계에 붙는 부가세율
      withholding    : 원천징수율(개인 판매자)
      withholdingBase: 'gross' = 판매가 기준 / 'afterFees' = 수수료 뺀 금액 기준
  */
  var PLATFORMS = Object.freeze([
    {
      id: 'kmong',
      name: '크몽',
      short: '크몽',
      market: 'KR',
      currency: 'KRW',
      kind: '서비스·전자책',
      bands: [
        { upTo: 700000, rate: 0.164 },
        { upTo: 2000000, rate: 0.094 },
        { upTo: Infinity, rate: 0.044 }
      ],
      processorRate: 0.033,
      vatOnFees: 0.10,
      payout: '구매 확정 후 출금 신청, 본인 계좌',
      payoutDays: '확정 후 수일',
      minPayout: 0,
      example: { price: 3500000, net: 3039650 },
      note: '카테고리에 따라 비율이 다를 수 있습니다. 70만원까지는 16.4%로 가장 비쌉니다.',
      source: 'https://kmong.com/support/expert-center/posts/751'
    },
    {
      id: 'littly',
      name: '리틀리',
      short: '리틀리',
      market: 'KR',
      currency: 'KRW',
      kind: '전자책·디지털 파일',
      platformRate: 0.05,
      processorRate: 0.029,
      vatOnFees: 0.10,
      payout: '매주 금요일 자동 정산, 본인 계좌',
      payoutDays: '주 1회',
      minPayout: 0,
      example: { price: 10000, net: 9131 },
      note: '누적 판매 1,000만원부터 이용료 4%, 1억원부터 3%. 해외 카드 결제는 6.5%+3.9%+30¢.',
      source: 'https://start.litt.ly/solution/digital-file-sales'
    },
    {
      id: 'upaper',
      name: '유페이퍼 (자체몰)',
      short: '유페이퍼',
      market: 'KR',
      currency: 'KRW',
      kind: '전자책',
      platformRate: 0.30,
      withholding: 0.033,
      withholdingBase: 'afterFees',
      payout: '판매월 +2개월, 25일 계좌 입금',
      payoutDays: '약 2개월',
      minPayout: 33400,
      example: { price: 10000, net: 6769 },
      note: '제휴 서점(교보·예스24 등) 판매분은 작가 몫 60%. ISBN/ECN 없으면 부가세 10%가 더 붙습니다.',
      source: 'https://upaper.kr/ulook/1011258'
    },
    {
      id: 'itch',
      name: 'itch.io',
      short: 'itch.io',
      market: 'GLOBAL',
      currency: 'USD',
      kind: '게임·에셋·음원',
      platformRate: 0.10,
      processorRate: 0.029,
      processorFixed: 0.30,
      payout: 'PayPal 또는 Payoneer 출금',
      payoutDays: '요청 시',
      minPayout: 0,
      example: { price: 10, net: 8.41 },
      note: '수익 배분율은 0~100%로 직접 정할 수 있습니다(기본 10%). $2 미만은 고정 수수료 부담이 큽니다.',
      source: 'https://itch.io/docs/creators/payments'
    },
    {
      id: 'kofi',
      name: 'Ko-fi',
      short: 'Ko-fi',
      market: 'GLOBAL',
      currency: 'USD',
      kind: '상점·팁·커미션',
      platformRate: 0.05,
      processorRate: 0.03,
      processorFixed: 0.30,
      payout: '내 PayPal·Stripe 계정으로 즉시',
      payoutDays: '즉시',
      minPayout: 0,
      example: { price: 10, net: 8.90 },
      note: '일회성 팁만 받으면 무료 플랜에서 0%. 상점·멤버십·커미션은 5%입니다.',
      source: 'https://help.ko-fi.com/hc/en-us/articles/360002506494-Does-Ko-fi-take-a-fee'
    },
    {
      id: 'booth',
      name: 'BOOTH',
      short: 'BOOTH',
      market: 'JP',
      currency: 'JPY',
      kind: '디지털 파일·음원',
      platformRate: 0.056,
      platformFixed: 45,
      ceilPlatformFee: true,
      payout: 'PayPal(무료) 또는 은행 송금(200~300엔)',
      payoutDays: '신청 시',
      minPayout: 0,
      example: { price: 1000, net: 899 },
      note: '다운로드 상품 기준 5.6% + 45엔. 은행 송금이면 건당 200~300엔이 더 나갑니다.',
      source: 'https://booth.pixiv.help/hc/ja/articles/115004576874'
    },
    {
      id: 'gumroad',
      name: 'Gumroad',
      short: 'Gumroad',
      market: 'GLOBAL',
      currency: 'USD',
      kind: '전자책·템플릿',
      platformRate: 0.10,
      platformFixed: 0.50,
      payout: '한국 계좌(원화) 또는 PayPal',
      payoutDays: '주 1회(수요일)',
      minPayout: 10,
      example: { price: 10, net: 8.50 },
      note: '링크로 판 판매는 10%+$0.50, Gumroad Discover에서 새 고객이 사면 30%입니다.',
      source: 'https://gumroad.com/pricing'
    },
    {
      id: 'payhip',
      name: 'Payhip (무료 플랜)',
      short: 'Payhip',
      market: 'GLOBAL',
      currency: 'USD',
      kind: '전자책·템플릿',
      platformRate: 0.05,
      processorRate: 0.029,
      processorFixed: 0.30,
      payout: 'PayPal·Stripe 정산',
      payoutDays: '즉시',
      minPayout: 0,
      example: { price: 10, net: 8.91 },
      note: '유료 플랜($29/월)은 2%, $99/월은 0%. PayPal·Stripe 표준 수수료는 별도.',
      source: 'https://payhip.com/pricing'
    }
  ]);

  /* ── 수 계산 ───────────────────────────────────────────── */

  function num(v) {
    var n = Number(v);
    return isFinite(n) && n > 0 ? n : 0;
  }

  function roundTo(value, decimals) {
    var f = Math.pow(10, decimals);
    return Math.round(value * f) / f;
  }

  /** 구간제 수수료 — 각 구간의 상한까지만 그 구간 요율을 적용합니다. */
  function bandedFee(bands, amount) {
    if (!Array.isArray(bands) || !bands.length) return 0;
    var total = 0;
    var prev = 0;
    for (var i = 0; i < bands.length; i += 1) {
      var b = bands[i];
      var top = Math.min(amount, b.upTo);
      if (top > prev) total += (top - prev) * b.rate;
      prev = b.upTo;
      if (amount <= b.upTo) break;
    }
    return total;
  }

  function currencyOf(code) {
    return CURRENCIES[code] || CURRENCIES.KRW;
  }

  /** 원화 → 플랫폼 통화 (통화 최소 단위로 반올림) */
  function toNative(priceKRW, currency, fx) {
    var c = currencyOf(currency);
    var rate = currency === 'KRW' ? 1 : num(fx && fx[currency]);
    if (!rate) rate = DEFAULT_FX[currency] || 1;
    return roundTo(num(priceKRW) / rate, c.decimals);
  }

  /** 플랫폼 통화 → 원화 */
  function toKRW(amount, currency, fx) {
    var rate = currency === 'KRW' ? 1 : num(fx && fx[currency]);
    if (!rate) rate = DEFAULT_FX[currency] || 1;
    return num(amount) * rate;
  }

  /**
   * 한 플랫폼에서 판매가 price(플랫폼 통화)일 때의 수수료 내역.
   * 반환값의 금액은 모두 플랫폼 통화 기준입니다.
   */
  function breakdown(platform, price) {
    var p = platform || {};
    var c = currencyOf(p.currency);
    if (!platform) {
      return {
        currency: c.code, gross: 0, platformFee: 0, processorFee: 0, vat: 0,
        withholding: 0, total: 0, net: 0, feeRate: 0, heavyFixed: false
      };
    }
    var gross = Math.max(0, num(price));

    var platformFee = p.bands ? bandedFee(p.bands, gross) : gross * num(p.platformRate);
    if (p.ceilPlatformFee) platformFee = Math.ceil(platformFee);
    platformFee += num(p.platformFixed);

    var processorFee = gross * num(p.processorRate) + num(p.processorFixed);
    var vat = (platformFee + processorFee) * num(p.vatOnFees);

    var withholdingBase = p.withholdingBase === 'afterFees'
      ? Math.max(0, gross - platformFee - processorFee - vat)
      : gross;
    var withholding = withholdingBase * num(p.withholding);

    var total = platformFee + processorFee + vat + withholding;
    var net = roundTo(Math.max(0, gross - total), c.decimals);
    var fees = roundTo(gross ? total / gross : 0, 4);

    return {
      currency: c.code,
      gross: roundTo(gross, c.decimals),
      platformFee: roundTo(platformFee, c.decimals),
      processorFee: roundTo(processorFee, c.decimals),
      vat: roundTo(vat, c.decimals),
      withholding: roundTo(withholding, c.decimals),
      total: roundTo(total, c.decimals),
      net: net,
      feeRate: fees,
      /* 고정 수수료 때문에 실효 수수료율이 30%를 넘는 가격대인지 */
      heavyFixed: gross > 0 && fees > 0.30
    };
  }

  /**
   * 같은 원화 판매가를 각 플랫폼에 올렸을 때의 결과.
   * opts: { fx: {USD, JPY}, platforms: [...] }
   */
  function quoteAll(priceKRW, opts) {
    var o = opts || {};
    var list = o.platforms || PLATFORMS;
    var fx = o.fx || DEFAULT_FX;
    var rows = list.map(function (p) {
      var nativePrice = toNative(priceKRW, p.currency, fx);
      var b = breakdown(p, nativePrice);
      return {
        platform: p,
        id: p.id,
        name: p.name,
        currency: p.currency,
        nativePrice: nativePrice,
        breakdown: b,
        netKRW: toKRW(b.net, p.currency, fx),
        netNative: b.net
      };
    });
    /* 실수령이 큰 순서, 같으면 이름 순 — 순서가 흔들리지 않게 */
    rows.sort(function (a, b) {
      if (b.netKRW !== a.netKRW) return b.netKRW - a.netKRW;
      return a.name.localeCompare(b.name, 'ko');
    });
    return rows;
  }

  /** 목표 실수령액까지 필요한 판매 건수 (올림). 수익이 0이면 null. */
  function salesNeeded(goalKRW, netKRW) {
    var goal = num(goalKRW);
    var net = num(netKRW);
    if (!goal || !net) return null;
    var n = Math.ceil(goal / net - 1e-9);
    return n > 1000000 ? null : n;
  }

  /** 사용자가 직접 넣는 플랫폼 — 퍼센트 숫자(예: 15)를 받습니다. */
  function customPlatform(input) {
    var i = input || {};
    return {
      id: 'custom',
      name: String(i.name || '직접 입력').slice(0, 24) || '직접 입력',
      short: '직접 입력',
      market: 'CUSTOM',
      currency: CURRENCIES[i.currency] ? i.currency : 'KRW',
      kind: '직접 입력',
      platformRate: num(i.platformRatePct) / 100,
      processorRate: num(i.processorRatePct) / 100,
      processorFixed: num(i.processorFixed),
      vatOnFees: num(i.vatPct) / 100,
      payout: '플랫폼 안내 참고',
      payoutDays: '—',
      minPayout: 0,
      note: '직접 입력한 값으로 계산했습니다.',
      source: ''
    };
  }

  /* ── 표시 형식 ─────────────────────────────────────────── */

  function formatMoney(value, currency) {
    var c = currencyOf(currency);
    var v = roundTo(num(value) || (value === 0 ? 0 : 0), c.decimals);
    var body = v.toLocaleString(c.locale, {
      minimumFractionDigits: c.decimals,
      maximumFractionDigits: c.decimals
    });
    return c.symbol + body;
  }

  function formatPercent(ratio) {
    var v = (num(ratio) || 0) * 100;
    return (Math.round(v * 10) / 10).toFixed(1) + '%';
  }

  var api = {
    CHECKED: CHECKED,
    CURRENCIES: CURRENCIES,
    DEFAULT_FX: DEFAULT_FX,
    PLATFORMS: PLATFORMS,
    bandedFee: bandedFee,
    toNative: toNative,
    toKRW: toKRW,
    breakdown: breakdown,
    quoteAll: quoteAll,
    salesNeeded: salesNeeded,
    customPlatform: customPlatform,
    formatMoney: formatMoney,
    formatPercent: formatPercent,
    roundTo: roundTo
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.Payout = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
