/* ==========================================================================
   연말정산 카드·의료비 문턱 계산 로직 (2026년 귀속)
   --------------------------------------------------------------------------
   근거
   · 신용카드 등 사용금액 소득공제: 조세특례제한법 제126조의2
     (시행 2026.9.18 / 2025.12.23 개정 반영)
     - 최저사용금액 = 총급여액의 25%
     - 공제율: 신용 15% · 직불/현금영수증 30% · 전통시장 40% · 대중교통 40%
               · 문화체육 30%(총급여 7천만원 이하만)
     - 기본한도: 총급여 7천만원 이하 300만원 / 초과 250만원
                (부양자녀 1명 350/275만원, 2명 이상 400/300만원)
     - 추가한도: 전통시장+대중교통(+문화체육, 7천만원 이하) 합계액,
                 7천만원 이하 300만원 / 초과 200만원
   · 의료비 세액공제: 소득세법 제59조의4 제2항, 시행령 제118조의5
     - 총급여액의 3% 초과분, 일반 15% · 미숙아 20% · 난임시술비 30%
     - 부양가족 일반 의료비 연 700만원 한도
     - 시력보정용 안경·콘택트렌즈 1인당 연 50만원, 산후조리원 출산 1회당 200만원
   · 근로소득공제·기본세율: 소득세법 제47조·제55조 (2026년 귀속)
   --------------------------------------------------------------------------
   이 파일은 브라우저(window.YearEndTax)와 Node(module.exports) 양쪽에서 씁니다.
   ========================================================================== */
(function (root) {
  'use strict';

  var RATES = Object.freeze({
    minSpendRatio: 0.25,
    cardCredit: 0.15,
    cardDebit: 0.30,
    cardMarket: 0.40,
    cardTransit: 0.40,
    cardCulture: 0.30,
    cardLowEarnerLine: 70000000,
    cardCapLow: 3000000,
    cardCapHigh: 2500000,
    cardCapLowChild1: 3500000,
    cardCapLowChild2: 4000000,
    cardCapHighChild1: 2750000,
    cardCapHighChild2: 3000000,
    cardAddCapLow: 3000000,
    cardAddCapHigh: 2000000,
    medicalThreshold: 0.03,
    medicalRate: 0.15,
    infertilityRate: 0.30,
    familyMedicalCap: 7000000,
    glassesCap: 500000,
    postpartumCap: 2000000,
    localIncomeTaxRate: 0.1
  });

  var BRACKETS = [
    { upTo: 14000000, rate: 0.06 },
    { upTo: 50000000, rate: 0.15 },
    { upTo: 88000000, rate: 0.24 },
    { upTo: 150000000, rate: 0.35 },
    { upTo: 300000000, rate: 0.38 },
    { upTo: 500000000, rate: 0.40 },
    { upTo: 1000000000, rate: 0.42 },
    { upTo: Infinity, rate: 0.45 }
  ];

  /** 숫자로 안전하게 (음수·NaN·문자열 콤마 처리) */
  function amount(value) {
    if (typeof value === 'string') value = value.replace(/[^0-9.-]/g, '');
    var n = Number(value);
    if (!isFinite(n) || n < 0) return 0;
    return Math.floor(n);
  }

  function clamp(n, lo, hi) {
    return Math.min(hi, Math.max(lo, n));
  }

  /** 2026년 귀속 근로소득공제 (소득세법 제47조). 한도 2,000만원. */
  function laborIncomeDeduction(salary) {
    var s = amount(salary);
    var d;
    if (s <= 5000000) d = s * 0.7;
    else if (s <= 15000000) d = 3500000 + (s - 5000000) * 0.4;
    else if (s <= 45000000) d = 7500000 + (s - 15000000) * 0.15;
    else if (s <= 100000000) d = 12000000 + (s - 45000000) * 0.05;
    else d = 14750000 + (s - 100000000) * 0.02;
    return Math.min(d, 20000000);
  }

  /**
   * 한계세율 '추정'. 과세표준을 총급여 − 근로소득공제 − 기본공제(본인 150만원)로
   * 어림합니다. 인적공제·연금보험료·다른 소득공제는 반영하지 않으므로 실제 구간과
   * 다를 수 있습니다(화면에 '추정'으로 표시).
   */
  function estimateMarginalRate(salary) {
    var s = amount(salary);
    var taxable = Math.max(0, s - laborIncomeDeduction(s) - 1500000);
    for (var i = 0; i < BRACKETS.length; i++) {
      if (taxable <= BRACKETS[i].upTo) return BRACKETS[i].rate;
    }
    return 0.45;
  }

  function isLowEarner(salary) {
    return amount(salary) <= RATES.cardLowEarnerLine;
  }

  /** 총급여·부양자녀 수에 따른 신용카드 소득공제 기본한도 */
  function cardBaseCap(salary, children) {
    var c = clamp(Math.floor(Number(children) || 0), 0, 2);
    if (isLowEarner(salary)) {
      return c === 0 ? RATES.cardCapLow : (c === 1 ? RATES.cardCapLowChild1 : RATES.cardCapLowChild2);
    }
    return c === 0 ? RATES.cardCapHigh : (c === 1 ? RATES.cardCapHighChild1 : RATES.cardCapHighChild2);
  }

  /**
   * 신용카드 등 사용금액 소득공제.
   * @param {{salary:number, credit:number, debit:number, market:number,
   *          transit:number, culture:number, children:number}} input
   */
  function cardDeduction(input) {
    var salary = amount(input.salary);
    var credit = amount(input.credit);
    var debit = amount(input.debit);
    var market = amount(input.market);
    var transit = amount(input.transit);
    var culture = amount(input.culture);
    var children = clamp(Math.floor(Number(input.children) || 0), 0, 2);

    var total = credit + debit + market + transit + culture;
    var threshold = Math.round(salary * RATES.minSpendRatio);
    var low = isLowEarner(salary);
    // 문화체육 사용분은 총급여 7천만원 이하일 때만 30% 그룹에 들어갑니다.
    var cultureSpecial = low ? culture : 0;
    var debitPool = debit + cultureSpecial;               // 30% 그룹
    var creditOnly = Math.max(0, total - market - transit - debitPool); // 15% 그룹(7천만원 초과자는 문화체육 포함)
    var gap = Math.max(0, threshold - total);
    var eligible = total > threshold && threshold > 0;

    var rawDeduction =
      market * RATES.cardMarket +
      transit * RATES.cardTransit +
      debitPool * RATES.cardDebit +
      creditOnly * RATES.cardCredit;

    // 최저사용금액(총급여 25%)만큼은 공제 대상에서 빼야 합니다(법 제2항 제6호).
    var excluded;
    if (threshold <= creditOnly) {
      excluded = threshold * RATES.cardCredit;
    } else if (threshold <= creditOnly + debitPool) {
      excluded = creditOnly * RATES.cardCredit + (threshold - creditOnly) * RATES.cardDebit;
    } else {
      excluded = creditOnly * RATES.cardCredit +
        debitPool * RATES.cardDebit +
        (threshold - creditOnly - debitPool) * RATES.cardMarket;
    }

    var afterThreshold = eligible ? Math.max(0, rawDeduction - excluded) : 0;
    var baseCap = cardBaseCap(salary, children);
    var addCap = low ? RATES.cardAddCapLow : RATES.cardAddCapHigh;
    var addSum = market * RATES.cardMarket + transit * RATES.cardTransit + cultureSpecial * RATES.cardCulture;
    var extra = 0;
    var capped = afterThreshold;
    if (afterThreshold > baseCap) {
      extra = Math.min(afterThreshold - baseCap, Math.min(addSum, addCap));
      capped = baseCap + extra;
    }

    return {
      kind: 'card',
      salary: salary,
      lowEarner: low,
      total: total,
      threshold: threshold,
      gap: gap,
      eligible: eligible,
      creditOnly: Math.round(creditOnly),
      debitPool: Math.round(debitPool),
      rawDeduction: Math.round(rawDeduction),
      excluded: Math.round(excluded),
      beforeCap: Math.round(afterThreshold),
      baseCap: baseCap,
      extra: Math.round(extra),
      amount: Math.round(capped),
      capReached: afterThreshold > baseCap
    };
  }

  /**
   * 의료비 세액공제.
   * 문턱(총급여 3%)은 15% 그룹(일반·안경·산후조리원)부터 채우고, 남은 문턱을
   * 난임시술비(30%)에서 뺍니다(같은 항 각 호 단서).
   * @param {{salary:number, self:number, family:number, glasses:number,
   *          glassesPeople:number, postpartum:number, infertility:number}} input
   */
  function medicalCredit(input) {
    var salary = amount(input.salary);
    var self = amount(input.self);                       // 본인·6세 이하·65세 이상·장애인 (한도 없음)
    var family = Math.min(amount(input.family), RATES.familyMedicalCap); // 그 밖의 부양가족 (700만원 한도)
    var glassesPeople = clamp(Math.floor(Number(input.glassesPeople) || 1), 1, 10);
    // 시력보정용 안경·콘택트렌즈는 사람 1명당 연 50만원
    var glasses = Math.min(amount(input.glasses), RATES.glassesCap * glassesPeople);
    var postpartum = Math.min(amount(input.postpartum), RATES.postpartumCap); // 출산 1회 200만원
    var infertility = amount(input.infertility);         // 난임시술비 (한도 없음, 30%)

    var group15 = self + family + glasses + postpartum;
    var base = group15 + infertility;
    var threshold = Math.round(salary * RATES.medicalThreshold);
    var gap = Math.max(0, threshold - base);
    var over = Math.max(0, base - threshold);

    var group15After = Math.max(0, group15 - threshold);
    var usedBy15 = Math.min(group15, threshold);
    var infertilityAfter = Math.max(0, infertility - Math.max(0, threshold - group15));

    var credit15 = group15After * RATES.medicalRate;
    var credit30 = infertilityAfter * RATES.infertilityRate;

    return {
      kind: 'medical',
      salary: salary,
      threshold: threshold,
      base: Math.round(base),
      gap: gap,
      over: Math.round(over),
      eligible: base > threshold && threshold > 0,
      glassesPeople: glassesPeople,
      group15: Math.round(group15),
      infertility: Math.round(infertility),
      group15After: Math.round(group15After),
      usedBy15: Math.round(usedBy15),
      infertilityAfter: Math.round(infertilityAfter),
      credit15: Math.round(credit15),
      credit30: Math.round(credit30),
      amount: Math.round(credit15 + credit30)
    };
  }

  /**
   * 두 계산을 함께 수행하고 추정 절세액을 냅니다.
   * 절세액 = (소득공제 + 세액공제) × 추정 한계세율 × 1.1(지방소득세 10%).
   */
  function calculate(input) {
    input = input || {};
    var card = cardDeduction(input);
    var medical = medicalCredit(input);
    var rate = estimateMarginalRate(card.salary);
    var cardSaving = Math.round(card.amount * rate * (1 + RATES.localIncomeTaxRate));
    var medicalSaving = Math.round(medical.amount * (1 + RATES.localIncomeTaxRate));

    return {
      card: card,
      medical: medical,
      rate: rate,
      cardSaving: cardSaving,
      medicalSaving: medicalSaving,
      saving: cardSaving + medicalSaving,
      rates: RATES
    };
  }

  function formatWon(n) {
    var v = Math.round(Number(n) || 0);
    if (!isFinite(v) || v < 0) v = 0;
    return v.toLocaleString('ko-KR');
  }

  var api = {
    RATES: RATES,
    BRACKETS: BRACKETS,
    laborIncomeDeduction: laborIncomeDeduction,
    estimateMarginalRate: estimateMarginalRate,
    cardBaseCap: cardBaseCap,
    cardDeduction: cardDeduction,
    medicalCredit: medicalCredit,
    calculate: calculate,
    formatWon: formatWon
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.YearEndTax = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
