// Shared helpers for the Affiliates tool: per-affiliate totals for a pulled range, and the Sheets/CSV export.
// Only coupons linked to a tracked affiliate are included. Promo and unlinked codes are ignored.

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
    .sort((a, b) => b.commission - a.commission || b.netSales - a.netSales);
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
