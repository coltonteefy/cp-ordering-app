// Shared helpers for the Affiliates tool: per-affiliate totals for a pulled range, and the Sheets/CSV export.
// Only coupons linked to a tracked affiliate are included. Promo and unlinked codes are ignored.

import { buildInsights, weekLabels } from './affiliateInsights';
import { flagsFor, flatStatus, pctChange } from './affiliateReport';

const round2 = (n) => Number((Number(n) || 0).toFixed(2));

// One entry per tracked affiliate with coupon activity in the pulled range, highest commission first.
export const buildAffiliateSummaries = (couponUsage = [], affiliates = []) => {
  const byCode = new Map();
  affiliates.forEach((a) =>
    (a.couponCodes || []).forEach((code) => byCode.set(String(code).toLowerCase(), a))
  );

  const byId = new Map();
  (couponUsage || []).forEach((coupon) => {
    const affiliate = byCode.get(String(coupon.code || '').toLowerCase());
    if (!affiliate) return;

    if (!byId.has(affiliate.id)) {
      byId.set(affiliate.id, {
        affiliate,
        couponCodes: [],
        orders: 0,
        netSales: 0,
        commission: 0,
      });
    }
    const entry = byId.get(affiliate.id);
    const netSales = Number(coupon.netSales) || 0;
    const rate = Number(affiliate.commissionRate) || 0;
    entry.couponCodes.push(coupon.code);
    entry.orders += Number(coupon.orderCount) || 0;
    entry.netSales += netSales;
    entry.commission += netSales * rate / 100;
  });

  return Array.from(byId.values())
    .map((e) => ({
      ...e,
      netSales: round2(e.netSales),
      commission: round2(e.commission),
    }))
    .filter((e) => e.orders > 0 || e.netSales > 0)
    .sort((a, b) => b.netSales - a.netSales);
};

export const EXPORT_HEADERS = [
  'Period Start',
  'Period End',
  'Affiliate',
  'Coupon Codes',
  'Payout Email',
  'Commission Rate (%)',
  'Orders',
  'Net Sales',
  'Commission',
];

// Affiliates only, one row per affiliate, for the pulled range.
export const buildAffiliateExportRows = ({ summaries, startDate, endDate }) => [
  EXPORT_HEADERS,
  ...summaries.map((s) => [
    startDate || '',
    endDate || '',
    s.affiliate.name || '',
    s.couponCodes.join('; '),
    s.affiliate.paypalEmail || '',
    Number(s.affiliate.commissionRate) || 0,
    s.orders,
    s.netSales.toFixed(2),
    s.commission.toFixed(2),
  ]),
];

const csvCell = (value) => {
  const str = String(value ?? '');
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
};

// Comma-separated text for a .csv file.
export const toCsv = (rows) => rows.map((row) => row.map(csvCell).join(',')).join('\r\n');

// Tab-separated text: Google Sheets splits this into cells when pasted, unlike plain CSV text.
export const toTsv = (rows) =>
  rows
    .map((row) => row.map((v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t'))
    .join('\n');

// Whole report as rows for Google Sheets: each block has its own label row and header row.
// Numbers stay numeric so the sheet can sum and sort them.
export const buildReportSheetRows = (d) => {
  const rows = [];
  const blank = () => rows.push([]);
  const t = d.totals;
  const num = (n, digits = 2) => Number((Number(n) || 0).toFixed(digits));
  const weekNames = weekLabels(d.daysInMonth || 31);

  rows.push([`Affiliate performance - ${d.monthLabel}`]);
  rows.push(['Generated', new Date().toLocaleDateString('en-US')]);
  rows.push(['Days collected', `${d.daysCollected} of ${d.eligibleDays}`]);
  blank();

  rows.push(['SUMMARY', 'Value', 'Note']);
  rows.push(['Total payout', num(t.payoutTotal), '']);
  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  rows.push(['Commission', num(t.commissionTotal), `${plural(d.commissionRows.length, 'affiliate')} on rates`]);
  rows.push(['Flat monthly fees', num(t.flatTotal), `${plural(d.flatRows.length, 'affiliate')} on a flat fee`]);
  rows.push(['Affiliate net sales', num(t.netSales), `${t.orders} orders`]);
  rows.push(['Affiliates earning', t.affiliatesEarning, '']);
  rows.push(['Paid so far', num(t.paidAmount), '']);
  rows.push(['Still to pay', num(t.unpaidAmount), '']);
  blank();

  rows.push(['SALES BY WEEK', 'Net sales']);
  weekNames.forEach((label, i) => rows.push([label, num(d.weekly[i])]));
  blank();

  rows.push(['COMMISSION PAYOUTS']);
  rows.push(['Affiliate', 'Codes', 'Discount', 'Commission rate (%)', 'Orders', 'Net sales', 'Commission', 'Share (%)', 'Payout']);
  d.commissionRows.forEach((r) => rows.push([
    r.a.name || r.a.codes[0],
    r.a.codes.join(', '),
    r.discount || '',
    num(r.a.commissionRate),
    r.orders,
    num(r.netSales),
    num(r.a.commission),
    num(r.share, 1),
    r.paid ? `Paid ${r.paid}` : 'Unpaid',
  ]));
  rows.push(['Total commission', '', '', '', d.commissionRows.reduce((s, r) => s + r.orders, 0),
    num(d.commissionRows.reduce((s, r) => s + r.netSales, 0)), num(t.commissionTotal), '', '']);
  blank();

  rows.push(['FLAT-RATE AFFILIATES']);
  rows.push(['Affiliate', 'Codes', 'Discount', 'Monthly fee', 'Sales', 'Orders', 'Average order', 'Fee per order',
    'Share (%)', 'Commission', 'Total paid', 'Change vs last month (%)', 'Rating', 'Score (of 100)', 'Flagged because', 'What the numbers say', 'Payout']);
  d.flatRows.forEach((row) => {
    const { a, r, prev, history, codes, paid, goodWeek, discount, share } = row;
    const fee = a.flatMonthlyFee;
    const insights = buildInsights({ a, prev, history, codes, goodWeek, daysInMonth: d.daysInMonth || 31 });
    const change = prev && prev.netSales > 0 ? num(pctChange(a.netSales, prev.netSales), 1) : '';
    rows.push([
      a.name || a.codes[0],
      a.codes.join(', '),
      discount || '',
      num(fee),
      num(a.netSales),
      a.orders,
      a.orders ? num(a.netSales / a.orders) : '',
      a.orders ? num(fee / a.orders) : '',
      num(share, 1),
      num(a.commission),
      num(fee + a.commission),
      change,
      flatStatus(r.rating).label,
      r.score,
      flagsFor(r.parts).join('; '),
      insights.map((i) => i.text).join(' | '),
      paid ? `Paid ${paid}` : 'Unpaid',
    ]);
  });
  blank();

  rows.push(['TOP CODES']);
  rows.push(['Code', 'Affiliate', 'Discount', 'Orders', 'Net sales']);
  d.topCodes.forEach((c) => rows.push([c.code, c.affiliateName || '', c.discount || '', c.orders, num(c.netSales)]));

  return rows;
};
