import { buildInsights, money, weekLabels } from './affiliateInsights';
import { flagsFor, flatStatus } from './affiliateReport';

// Monthly affiliate report in the Coffee & Peppers invoice design.
// Builds one self-contained HTML document with a fixed 8.5 x 11 in page per section.
// The browser's print dialog ("Save as PDF") turns it into the PDF, so text stays sharp and selectable.

const PAGE_W = 816; // 8.5in at 96dpi
const PAGE_H = 1056; // 11in at 96dpi
const FONT_HREF = 'https://fonts.googleapis.com/css2?family=Anton&family=Archivo:wght@500;700;800;900&family=IBM+Plex+Mono:wght@400;500;600&display=swap';
const LOGO_PATH = '/assets/invoice-logo.png';
const COMM_ROWS_PER_PAGE = 12;

const INK = '#1a1614';
const PAPER = '#f4efe6';
const RED = '#c4161c';
const AMBER = '#f0a020';
const MUTED = '#6e655c';
const RULE = '#e3dccf';
const GOOD = '#1f6b3a';
const WATCH_TXT = '#7a4d00';

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const pct = (n, digits = 1) => `${Number(n || 0).toFixed(digits)}%`;

const CSS = `
  @page { size: ${PAGE_W}px ${PAGE_H}px; margin: 0; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body { margin: 0; padding: 0; color: ${INK}; }
  /* On screen: pages centred on a grey backdrop. In print: plain pages, no backdrop. */
  body { font-family: 'IBM Plex Mono', monospace; font-size: 12px; background: #d9d3c7;
         display: flex; flex-direction: column; align-items: center; gap: 24px; padding: 24px 0; }
  @media print {
    html, body { background: ${PAPER}; }
    body { display: block; padding: 0; gap: 0; }
    .pg { box-shadow: none !important; }
  }
  .pg { flex: none; box-shadow: 0 16px 40px rgba(40, 25, 15, .18); }
  .pg { width: ${PAGE_W}px; height: ${PAGE_H}px; background: ${PAPER}; position: relative; overflow: hidden;
        padding: 46px 56px 96px; display: flex; flex-direction: column; text-align: left; page-break-after: always; break-after: page; }
  .pg:last-child { page-break-after: auto; break-after: auto; }
  .rule { position: relative; height: 3px; background: ${RED}; margin-bottom: 14px; }
  .rule:before, .rule:after { content: ''; position: absolute; top: -5px; width: 2px; height: 13px; background: ${INK}; }
  .rule:before { left: 0; } .rule:after { right: 0; }
  .caps { display: flex; justify-content: space-between; font-size: 11px; letter-spacing: .42em; font-weight: 500; }
  .lbl { font-size: 10px; letter-spacing: .38em; color: ${MUTED}; text-transform: uppercase; }
  .anton { font-family: 'Anton', sans-serif; font-weight: 400; }
  .archivo { font-family: 'Archivo', sans-serif; }
  .red { color: ${RED}; }
  .muted { color: ${MUTED}; }
  .num { text-align: right; font-variant-numeric: tabular-nums; }
  .foot { position: absolute; left: 56px; right: 56px; bottom: 40px; }
  .foot .bar { height: 3px; background: ${RED}; margin-bottom: 10px; }
  .foot .row { display: flex; justify-content: space-between; font-size: 10px; color: ${MUTED}; letter-spacing: .1em; }
  .box { border: 2px solid ${INK}; }
  .tbl-head { background: ${INK}; color: ${PAPER}; display: flex; align-items: center; font-size: 10.5px; letter-spacing: .08em; padding: 9px 14px; }
  .tbl-row { display: flex; align-items: baseline; font-size: 12px; padding: 8px 14px; border-bottom: 1px solid ${RULE}; }
  .tbl-row.total { border-top: 2px solid ${INK}; border-bottom: 2px solid ${INK}; font-weight: 600; }
  .pill { display: inline-block; font-size: 10.5px; font-weight: 600; letter-spacing: .08em; padding: 5px 10px; text-transform: uppercase; white-space: nowrap; }
  .pill.ok { background: ${GOOD}; color: ${PAPER}; }
  .pill.warn { background: ${AMBER}; color: ${INK}; }
  .pill.bad { background: ${RED}; color: ${PAPER}; }
  .card { border: 2px solid ${INK}; padding: 22px 24px; display: flex; flex-direction: column; gap: 14px; background: #fbf8f2; text-align: left; }
  .card.bad { border-left: 12px solid ${RED}; }
  .card.warn { border-left: 12px solid ${AMBER}; }
  .card.ok { border-left: 12px solid ${GOOD}; }
  .keys { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; border-top: 1px solid ${RULE}; padding-top: 12px; }
  .keys b { display: block; font-family: 'Anton', sans-serif; font-weight: 400; font-size: 24px; margin-top: 4px; }
  ul.plain { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; font-size: 12px; line-height: 1.5; }
  ul.plain li:before { content: '■  '; font-size: 8px; vertical-align: middle; }
  ul.flags { margin: 6px 0 0; padding-left: 18px; color: ${RED}; font-weight: 600; font-size: 12px; line-height: 1.55; }
`;

const header = (eyebrow, ref) => `
  <div class="rule"></div>
  <div class="caps"><span>${esc(eyebrow)}</span><span>${esc(ref)}</span></div>
`;

const footer = (label) => `
  <div class="foot">
    <div class="bar"></div>
    <div class="row"><span>${esc(label)} · Affiliate performance</span><span class="page-no"></span></div>
  </div>
`;

// ---- Pages ----

const summaryPage = (d, logo) => {
  const t = d.totals;
  const good = d.flatRows.filter((f) => flatStatus(f.r.rating).label === 'Good').length;
  const watch = d.flatRows.filter((f) => flatStatus(f.r.rating).label === 'Watch').length;
  const alerts = d.flatRows.filter((f) => flatStatus(f.r.rating).label === 'Alert').map((f) => f.a.name || f.a.codes[0]);
  const points = [
    `Total payout for ${esc(d.monthLabel)} is <span class="red">${money(t.payoutTotal)}</span>: ${money(t.commissionTotal)} in commission and ${money(t.flatTotal)} in flat monthly fees.`,
    `Affiliate codes brought in ${money(t.netSales)} from ${t.orders} orders across ${t.affiliatesEarning} affiliates.`,
    `Paid so far ${money(t.paidAmount)}; still to pay ${money(t.unpaidAmount)}.`,
  ];
  if (d.flatRows.length) points.push(`Flat-rate affiliates: ${good} Good, ${watch} Watch, ${alerts.length} Alert.`);
  if (alerts.length) points.push(`<span class="red">Flagged for Alert:</span> ${esc(alerts.join(', '))}. See the flat-rate pages for reasons.`);
  if (!d.monthComplete) points.push('The month is not over yet, so these figures are provisional.');

  const labels = weekLabels(d.daysInMonth || 31);
  const max = Math.max(...d.weekly, 1);
  const barMax = 56;
  const bars = d.weekly.map((v, i) => `
    <div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;">
      <div style="font-size:12px;font-weight:600;">${money(v)}</div>
      <div style="width:64%;height:${v > 0 ? Math.max((v / max) * barMax, 4) : 1}px;background:${v > 0 ? RED : RULE};"></div>
      <div class="lbl" style="font-size:8.5px;letter-spacing:.12em;text-align:center;">${esc(labels[i])}</div>
    </div>`).join('');

  const cells = [
    ['Commission', money(t.commissionTotal), `${d.commissionRows.length} on rates`],
    ['Flat monthly fees', money(t.flatTotal), `${d.flatRows.length} on a flat fee`],
    ['Affiliate net sales', money(t.netSales), `${t.orders} orders`],
    ['Affiliates earning', String(t.affiliatesEarning), 'with sales this month'],
    ['Paid so far', money(t.paidAmount), 'payout batches sent'],
    ['Still to pay', money(t.unpaidAmount), 'not yet sent'],
  ];

  return `
  <section class="pg">
    ${header('AFFILIATE PERFORMANCE', `PERIOD / ${d.monthLabel}`)}
    <div style="display:grid;grid-template-columns:minmax(0,1fr) 170px;column-gap:16px;align-items:center;margin-top:24px;">
      <div>
        <div class="anton" style="font-size:78px;line-height:.86;white-space:nowrap;">PERFORMANCE</div>
        <div style="height:1.5px;background:${INK};margin-top:18px;"></div>
      </div>
      <img src="${logo}" alt="Coffee and Peppers" style="width:170px;display:block;" />
    </div>

    <div style="display:grid;grid-template-columns:1fr 1fr;gap:24px;margin-top:26px;font-size:11.5px;line-height:1.55;">
      <div style="display:flex;flex-direction:column;gap:6px;">
        <span class="lbl">Period</span>
        <span><b style="font-weight:600;">${esc(d.monthLabel)}</b><br>${d.daysCollected} of ${d.eligibleDays} days collected<br>Generated ${esc(new Date().toLocaleDateString('en-US'))}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;align-items:flex-end;text-align:right;">
        <span class="lbl">Total payout</span>
        <span class="anton red" style="font-size:40px;line-height:1;">${money(t.payoutTotal)}</span>
        <span style="font-size:10.5px;color:${MUTED};">USD · ${esc(d.monthLabel)}</span>
      </div>
    </div>

    <div class="box" style="margin-top:24px;">
      <div class="tbl-head"><span>SUMMARY</span><span style="margin-left:auto;color:${AMBER};font-weight:600;">REF / ${esc(d.monthKey)}</span></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;">
        ${cells.map(([label, value, sub], i) => `
          <div style="padding:8px 16px;border-bottom:${i >= 4 ? 'none' : `1px solid ${RULE}`};border-right:${i % 2 === 0 ? `1px solid ${RULE}` : 'none'};">
            <div class="lbl" style="font-size:9.5px;">${esc(label)}</div>
            <div class="anton" style="font-size:22px;line-height:1.1;margin-top:2px;">${esc(value)}</div>
            <div style="font-size:10.5px;color:${MUTED};">${esc(sub)}</div>
          </div>`).join('')}
      </div>
    </div>

    <div style="margin-top:20px;">
      <div class="lbl" style="padding-bottom:6px;border-bottom:1px solid #b9b0a2;width:200px;">What stands out</div>
      <ul class="plain" style="margin-top:10px;list-style:none;">
        ${points.map((p, i) => `<li><span class="red" style="font-weight:600;">${String(i + 1).padStart(2, '0')}</span>&nbsp;&nbsp;${p}</li>`).join('')}
      </ul>
    </div>

    <div style="margin-top:20px;">
      <div class="lbl" style="padding-bottom:6px;border-bottom:1px solid #b9b0a2;width:200px;">Sales by week</div>
      <div style="display:flex;gap:14px;align-items:flex-end;height:96px;margin-top:10px;">${bars}</div>
    </div>

    ${footer(d.monthLabel)}
  </section>`;
};

const commissionPages = (d) => {
  const rows = d.commissionRows;
  if (rows.length === 0) return [];
  const chunks = [];
  for (let i = 0; i < rows.length; i += COMM_ROWS_PER_PAGE) chunks.push(rows.slice(i, i + COMM_ROWS_PER_PAGE));
  const totalOrders = rows.reduce((s, r) => s + r.orders, 0);
  const totalSales = rows.reduce((s, r) => s + r.netSales, 0);

  return chunks.map((chunk, idx) => {
    const isLast = idx === chunks.length - 1;
    const body = chunk.map((r) => `
      <div class="tbl-row">
        <span style="flex:1;min-width:0;"><b style="font-weight:600;">${esc(r.a.name || r.a.codes[0])}</b> <span class="muted" style="font-size:10.5px;">${esc(r.a.codes.join(', '))}</span></span>
        <span class="num" style="width:110px;">${esc(r.discount || '—')} / ${pct(r.a.commissionRate, 0)}</span>
        <span class="num" style="width:56px;">${r.orders}</span>
        <span class="num" style="width:96px;">${money(r.netSales)}</span>
        <span class="num red" style="width:96px;font-weight:600;">${money(r.a.commission)}</span>
        <span class="num" style="width:60px;">${pct(r.share)}</span>
        <span style="width:70px;padding-left:12px;font-weight:600;color:${r.paid ? GOOD : WATCH_TXT};">${r.paid ? 'PAID' : 'UNPAID'}</span>
      </div>`).join('');
    const total = isLast ? `
      <div class="tbl-row total">
        <span style="flex:1;">TOTAL COMMISSION</span>
        <span style="width:110px;"></span>
        <span class="num" style="width:56px;">${totalOrders}</span>
        <span class="num" style="width:96px;">${money(totalSales)}</span>
        <span class="num red" style="width:96px;">${money(d.totals.commissionTotal)}</span>
        <span style="width:60px;"></span><span style="width:70px;"></span>
      </div>` : '';
    return `
    <section class="pg">
      ${header('COFFEE & PEPPERS · COMMISSION PAYOUTS', d.monthLabel)}
      <div class="anton" style="font-size:72px;line-height:.9;margin-top:22px;">COMMISSION</div>
      <div style="font-size:12px;letter-spacing:.14em;color:${RED};font-weight:600;margin-top:10px;">PAID ON SALES · CURRENT RATE</div>
      <div style="height:1.5px;background:${INK};margin-top:16px;"></div>
      <div class="box" style="margin-top:18px;">
        <div class="tbl-head">
          <span style="flex:1;">AFFILIATE / CODE</span>
          <span class="num" style="width:110px;">DISC / COMM</span>
          <span class="num" style="width:56px;">ORDERS</span>
          <span class="num" style="width:96px;">NET SALES</span>
          <span class="num" style="width:96px;">COMMISSION</span>
          <span class="num" style="width:60px;">SHARE</span>
          <span style="width:70px;padding-left:12px;">PAYOUT</span>
        </div>
        ${body}${total}
      </div>
      ${footer(d.monthLabel)}
    </section>`;
  });
};

const flatPage = (row, d) => {
  const { a, r, prev, history, codes, paid, goodWeek, discount } = row;
  const status = flatStatus(r.rating);
  const fee = a.flatMonthlyFee;
  const sales = a.netSales;
  const flags = flagsFor(r.parts);
  const insights = buildInsights({ a, prev, history, codes, goodWeek, daysInMonth: d.daysInMonth || 31 });
  const headline = sales >= fee
    ? `Brought in ${money(sales)} in sales, about ${(sales / fee).toFixed(1)} times its ${money(fee)} fee.`
    : `Brought in ${money(sales)} in sales. That is ${money(fee - sales)} short of its ${money(fee)} fee.`;
  const toneColor = { ok: GOOD, warn: WATCH_TXT, bad: RED, info: INK };

  return `
  <section class="pg">
    ${header('COFFEE & PEPPERS · FLAT-RATE AFFILIATES', d.monthLabel)}
    <div class="anton" style="font-size:72px;line-height:.9;margin-top:22px;">FLAT-RATE</div>
    <div style="font-size:12px;letter-spacing:.14em;color:${RED};font-weight:600;margin-top:10px;">FIXED FEE · SALES CHECK · REASONS</div>
    <div style="height:1.5px;background:${INK};margin-top:16px;"></div>

    <div class="card ${status.tone}" style="margin-top:20px;">
      <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
        <div>
          <div class="archivo" style="font-weight:900;font-size:26px;line-height:1.1;">${esc(a.name || a.codes[0])}</div>
          <div class="muted" style="font-size:11.5px;margin-top:4px;">${esc(a.codes.join(' · ') || '—')}</div>
        </div>
        <span class="pill ${status.tone}">${esc(status.label)} · ${r.score}/100</span>
      </div>
      <div class="archivo" style="font-weight:700;font-size:16px;line-height:1.4;">${esc(headline)}</div>
      <div class="keys">
        <div><span class="lbl" style="font-size:8.5px;">Fee</span><b>${money(fee)}</b></div>
        <div><span class="lbl" style="font-size:8.5px;">Sales</span><b>${money(sales)}</b></div>
        <div><span class="lbl" style="font-size:8.5px;">Orders</span><b>${a.orders}</b></div>
        <div><span class="lbl" style="font-size:8.5px;">Discount</span><b>${esc(discount || '—')}</b></div>
        <div><span class="lbl" style="font-size:8.5px;">Commission</span><b>${a.commissionRate > 0 ? money(a.commission) : '—'}</b></div>
      </div>
      ${flags.length ? `
        <div>
          <div class="lbl" style="font-size:9.5px;color:${RED};">Flagged because</div>
          <ul class="flags">${flags.map((f) => `<li>${esc(f)}</li>`).join('')}</ul>
        </div>` : ''}
      <div>
        <div class="lbl" style="font-size:9.5px;">What the numbers say</div>
        <ul class="plain" style="margin-top:8px;">
          ${insights.map((i) => `<li style="color:${toneColor[i.tone] || INK};">${esc(i.text)}</li>`).join('')}
        </ul>
      </div>
      <div class="muted" style="font-size:11px;">Payout: ${paid ? `paid ${esc(paid)}` : 'not paid yet'}</div>
    </div>
    ${footer(d.monthLabel)}
  </section>`;
};

const topCodesPage = (d) => `
  <section class="pg">
    ${header('COFFEE & PEPPERS · TOP CODES', d.monthLabel)}
    <div class="anton" style="font-size:72px;line-height:.9;margin-top:22px;">TOP CODES</div>
    <div style="font-size:12px;letter-spacing:.14em;color:${RED};font-weight:600;margin-top:10px;">AFFILIATE CODES BY NET SALES</div>
    <div style="height:1.5px;background:${INK};margin-top:16px;"></div>
    <div class="box" style="margin-top:18px;">
      <div class="tbl-head">
        <span style="width:180px;">CODE</span><span style="flex:1;">AFFILIATE</span>
        <span class="num" style="width:110px;">DISCOUNT</span><span class="num" style="width:70px;">ORDERS</span><span class="num" style="width:110px;">NET SALES</span>
      </div>
      ${d.topCodes.length === 0
        ? '<div class="tbl-row"><span class="muted">No affiliate coupon usage this month.</span></div>'
        : d.topCodes.map((c) => `
        <div class="tbl-row">
          <span style="width:180px;font-weight:600;">${esc(c.code)}</span>
          <span style="flex:1;">${esc(c.affiliateName || '')}</span>
          <span class="num" style="width:110px;">${esc(c.discount || '—')}</span>
          <span class="num" style="width:70px;">${c.orders}</span>
          <span class="num" style="width:110px;">${money(c.netSales)}</span>
        </div>`).join('')}
    </div>
    ${footer(d.monthLabel)}
  </section>`;

/**
 * Full report as one HTML document. Open it in a window and print to PDF.
 * d = { monthLabel, monthKey, monthComplete, daysInMonth, eligibleDays, daysCollected, weekly[5],
 *       totals{payoutTotal, commissionTotal, flatTotal, paidAmount, unpaidAmount, netSales, orders, affiliatesEarning},
 *       commissionRows[{a, discount, paid, share, orders, netSales}],
 *       flatRows[{a, r, prev, history, codes, paid, goodWeek, discount}],
 *       topCodes[{code, affiliateName, discount, orders, netSales}] }
 */
export const buildMonthlyReportHtml = (d, origin = '') => {
  const data = { ...d, eligibleDays: d.eligibleDays ?? d.daysInMonth };
  const logo = `${origin}${LOGO_PATH}`;
  const pages = [
    summaryPage(data, logo),
    ...commissionPages(data),
    ...data.flatRows.map((row) => flatPage(row, data)),
    topCodesPage(data),
  ];
  const total = pages.length;
  const numbered = pages.map((html, i) => html.replace('<span class="page-no"></span>', `<span>PAGE ${i + 1} / ${total}</span>`));
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>affiliate-performance-${esc(d.monthKey)}</title>
<link rel="stylesheet" href="${FONT_HREF}">
<style>${CSS}</style>
</head>
<body>
${numbered.join('\n')}
</body>
</html>`;
};
