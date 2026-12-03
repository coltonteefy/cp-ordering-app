// Monthly affiliate report: built from one saved snapshot per day.
// Pure functions only, so the browser and the scheduled Netlify function share the same math.
// Days are UTC dates, matching the Woo daily report.

export const DAILY_COLLECTION = 'c&pAffiliateDaily';
export const MONTHLY_COLLECTION = 'c&pAffiliateMonthly';

const round2 = (n) => Number((Number(n) || 0).toFixed(2));

export const monthKeyOf = (dateKey) => String(dateKey).slice(0, 7);

export const daysInMonth = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export const dateKeysInMonth = (monthKey) =>
  Array.from({ length: daysInMonth(monthKey) }, (_, i) => `${monthKey}-${String(i + 1).padStart(2, '0')}`);

export const prevMonthKey = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
};

export const nextMonthKey = (monthKey) => {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
};

export const utcTodayKey = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString().slice(0, 10);

export const utcYesterdayKey = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1)).toISOString().slice(0, 10);

// Days 1-7 -> week 0, 8-14 -> 1, 15-21 -> 2, 22-28 -> 3, 29-31 -> 4.
export const WEEK_COUNT = 5;
const weekIndex = (dateKey) => Math.min(Math.floor((Number(dateKey.slice(8, 10)) - 1) / 7), WEEK_COUNT - 1);

const emptyWeeks = () => Array.from({ length: WEEK_COUNT }, () => 0);

/**
 * Summarize one month. Only coupons linked to a tracked affiliate are counted; promo codes are ignored everywhere.
 * @param {string} monthKey  "YYYY-MM"
 * @param {Array<{date: string, couponUsage: Array}>} days  saved daily snapshots for that month
 * @param {Array} affiliates  tracked affiliate docs (name, paypalEmail, commissionRate, couponCodes)
 * Commission uses each affiliate's current rate applied to the month's net sales.
 */
export const summarizeMonth = (monthKey, days, affiliates) => {
  const byCode = new Map();
  affiliates.forEach((a) =>
    (a.couponCodes || []).forEach((code) => byCode.set(String(code).toLowerCase(), a))
  );

  const codeMap = new Map();
  const affMap = new Map();
  const weekly = emptyWeeks();

  // Affiliates on a flat monthly fee appear even with no coupon sales, so the fee is always compared.
  affiliates
    .filter((a) => Number(a.flatMonthlyFee) > 0)
    .forEach((a) => {
      affMap.set(a.id, {
        id: a.id,
        name: a.name || '',
        paypalEmail: a.paypalEmail || '',
        commissionRate: Number(a.commissionRate) || 0,
        flatMonthlyFee: Number(a.flatMonthlyFee) || 0,
        codes: [...(a.couponCodes || [])].map((c) => String(c).toLowerCase()),
        orders: 0,
        netSales: 0,
        grossSales: 0,
        weekly: emptyWeeks(),
      });
    });

  days.forEach((day) => {
    const wk = weekIndex(day.date);
    (day.couponUsage || []).forEach((coupon) => {
      const key = String(coupon.code || '').toLowerCase();
      const aff = key ? byCode.get(key) : null;
      if (!aff) return; // promo or unlinked code

      const ns = Number(coupon.netSales) || 0;
      const ord = Number(coupon.orderCount) || 0;
      weekly[wk] += ns;

      if (!codeMap.has(key)) {
        codeMap.set(key, { code: key, orders: 0, netSales: 0, affiliateId: aff.id, affiliateName: aff.name || '' });
      }
      const c = codeMap.get(key);
      c.orders += ord;
      c.netSales += ns;

      if (!affMap.has(aff.id)) {
        affMap.set(aff.id, {
          id: aff.id,
          name: aff.name || '',
          paypalEmail: aff.paypalEmail || '',
          commissionRate: Number(aff.commissionRate) || 0,
          flatMonthlyFee: Number(aff.flatMonthlyFee) || 0,
          codes: [],
          orders: 0,
          netSales: 0,
          grossSales: 0,
          weekly: emptyWeeks(),
        });
      }
      const a = affMap.get(aff.id);
      if (!a.codes.includes(key)) a.codes.push(key);
      a.orders += ord;
      a.netSales += ns;
      a.grossSales += Number(coupon.grossSales) || 0;
      a.weekly[wk] += ns;
    });
  });

  const affiliatesOut = Array.from(affMap.values())
    .map((a) => ({
      ...a,
      netSales: round2(a.netSales),
      grossSales: round2(a.grossSales),
      commission: round2(a.netSales * a.commissionRate / 100),
      weekly: a.weekly.map(round2),
    }))
    .filter((a) => a.orders > 0 || a.netSales > 0 || a.flatMonthlyFee > 0)
    .sort((a, b) => (b.commission + b.flatMonthlyFee) - (a.commission + a.flatMonthlyFee) || b.netSales - a.netSales);

  const codesOut = Array.from(codeMap.values())
    .map((c) => ({ ...c, netSales: round2(c.netSales) }))
    .sort((a, b) => b.netSales - a.netSales);

  return {
    month: monthKey,
    daysCollected: days.length,
    daysInMonth: daysInMonth(monthKey),
    totals: {
      netSales: round2(affiliatesOut.reduce((s, a) => s + a.netSales, 0)),
      orders: affiliatesOut.reduce((s, a) => s + a.orders, 0),
      commission: round2(affiliatesOut.reduce((s, a) => s + a.commission, 0)),
      flatFees: round2(affiliatesOut.reduce((s, a) => s + a.flatMonthlyFee, 0)),
      affiliatesEarning: affiliatesOut.filter((a) => a.orders > 0 || a.netSales > 0).length,
    },
    weekly: weekly.map(round2),
    affiliates: affiliatesOut,
    codes: codesOut,
  };
};

// ---- Flat-fee scoring: 0-100 across four measures ----
export const FLAT_WEIGHTS = { coverage: 40, consistency: 20, trend: 20, track: 20 };

/**
 * Score a flat-fee affiliate for the month.
 * - coverage:    net sales vs the fee. Full marks at 3x the fee.
 * - consistency: elapsed weeks where sales reached a fifth of the fee (weeksElapsed is the number of weeks with data so far).
 * - trend:       change vs last month. Flat is middle; +50% is full, -50% is zero. Neutral with no prior month.
 * - track:       share of saved past months where sales covered the fee. Neutral with no history.
 * Rating: 75+ Keep, 50-74 Watch, below 50 Review.
 */
export const rateFlatAffiliate = ({
  netSales,
  flatMonthlyFee,
  weekly = [],
  weeksElapsed = 0,
  hasPrev = false,
  prevNetSales = 0,
  historyCovered = 0,
  historyTotal = 0,
}) => {
  const fee = Number(flatMonthlyFee) || 0;
  const ns = Number(netSales) || 0;
  const ratio = fee > 0 ? ns / fee : 0;

  const coverage = Math.min(ratio / 3, 1) * FLAT_WEIGHTS.coverage;

  const target = fee / 5;
  const weeksAtTarget = weekly.slice(0, Math.max(weeksElapsed, 0)).filter((v) => target > 0 && v >= target).length;
  const consistency = weeksElapsed > 0 ? (weeksAtTarget / weeksElapsed) * FLAT_WEIGHTS.consistency : 0;

  let trend;
  if (!hasPrev) {
    trend = FLAT_WEIGHTS.trend / 2;
  } else if (prevNetSales <= 0) {
    trend = ns > 0 ? FLAT_WEIGHTS.trend : 0;
  } else {
    const pct = ((ns - prevNetSales) / prevNetSales) * 100;
    trend = Math.min(Math.max((pct + 50) / 100, 0), 1) * FLAT_WEIGHTS.trend;
  }

  const track = historyTotal > 0
    ? (historyCovered / historyTotal) * FLAT_WEIGHTS.track
    : FLAT_WEIGHTS.track / 2;

  const parts = {
    coverage: round2(coverage),
    consistency: round2(consistency),
    trend: round2(trend),
    track: round2(track),
  };
  const score = Math.round(parts.coverage + parts.consistency + parts.trend + parts.track);
  const rating = score >= 75 ? 'Keep' : score >= 50 ? 'Watch' : 'Review';

  // The measure furthest below its own maximum.
  const weakest = Object.keys(FLAT_WEIGHTS).reduce((worst, key) =>
    parts[key] / FLAT_WEIGHTS[key] < parts[worst] / FLAT_WEIGHTS[worst] ? key : worst
  );

  return { score, rating, parts, weakest, ratio: round2(ratio) };
};

// Plain status label and colour tone for a flat-fee affiliate's rating.
export const flatStatus = (rating) => {
  if (rating === 'Keep') return { label: 'Good', tone: 'ok' };
  if (rating === 'Watch') return { label: 'Watch', tone: 'warn' };
  return { label: 'Alert', tone: 'bad' };
};

// Plain reasons an affiliate is flagged: any measure below half of its maximum.
export const flagsFor = (parts) => {
  const text = {
    coverage: 'Sales did not cover the monthly fee',
    consistency: 'Sales were not steady from week to week',
    trend: 'Sales did not grow from last month',
    track: 'The fee was not covered in past months',
  };
  return Object.keys(FLAT_WEIGHTS)
    .filter((key) => parts[key] / FLAT_WEIGHTS[key] < 0.5)
    .map((key) => text[key]);
};

// Percent change, or null when there's nothing to compare against.
export const pctChange = (current, previous) => {
  const cur = Number(current) || 0;
  const prev = Number(previous) || 0;
  if (prev === 0) return cur === 0 ? 0 : null;
  return ((cur - prev) / prev) * 100;
};
