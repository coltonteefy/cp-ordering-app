import { jsPDF } from 'jspdf';
import { buildInsights, money, weekLabels } from './affiliateInsights';
import { flagsFor, flatStatus } from './affiliateReport';

// Designed monthly performance report, drawn with jsPDF. A4 portrait, millimetres.

const M = 14; // side margin
const W = 182; // content width
const BOTTOM = 280; // last usable y before the footer

const C = {
  ink: [43, 26, 15],
  muted: [107, 114, 128],
  accent: [181, 101, 29],
  accentBg: [251, 238, 221],
  line: [230, 225, 218],
  wash: [250, 247, 243],
  white: [255, 255, 255],
  cream: [233, 213, 184],
  ok: [21, 96, 58],
  okBg: [227, 244, 234],
  warn: [122, 77, 0],
  warnBg: [255, 244, 214],
  bad: [156, 28, 18],
  badBg: [253, 227, 224],
};

const TONE = {
  ok: { ink: C.ok, bg: C.okBg },
  warn: { ink: C.warn, bg: C.warnBg },
  bad: { ink: C.bad, bg: C.badBg },
  info: { ink: C.ink, bg: C.wash },
};

/**
 * Build the report.
 * d = {
 *   monthLabel, monthComplete, weekly[5], totals{payoutTotal, commissionTotal, flatTotal, paidAmount, unpaidAmount, netSales, orders, affiliatesEarning},
 *   commissionRows[{a, paid, share}], flatRows[{a, r, prev, history, codes, paid, share, goodWeek}], topCodes[{code, affiliateName, orders, netSales}],
 * }
 */
export const buildMonthlyPdf = (d) => {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = 0;

  const color = (c) => doc.setTextColor(c[0], c[1], c[2]);
  const fillC = (c) => doc.setFillColor(c[0], c[1], c[2]);
  const drawC = (c) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (size, bold = false, c = C.ink) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    color(c);
  };
  const write = (str, x, yy, size = 10, opts = {}) => {
    font(size, opts.bold, opts.color || C.ink);
    doc.text(String(str), x, yy, opts.align ? { align: opts.align } : undefined);
  };
  const wrap = (str, width, size = 10, bold = false) => {
    font(size, bold);
    return doc.splitTextToSize(String(str), width);
  };
  const fit = (str, maxW, size = 8, bold = false) => {
    font(size, bold);
    const full = String(str);
    if (doc.getTextWidth(full) <= maxW) return full;
    let s = full;
    while (s.length > 1 && doc.getTextWidth(`${s}...`) > maxW) s = s.slice(0, -1);
    return `${s}...`;
  };
  const newPage = () => {
    doc.addPage();
    y = M + 4;
  };
  const ensure = (h) => {
    if (y + h > BOTTOM) newPage();
  };
  const section = (title, need = 30) => {
    ensure(18 + need);
    write(title, M, y, 14, { bold: true });
    y += 2.5;
    drawC(C.accent);
    doc.setLineWidth(0.6);
    doc.line(M, y, M + W, y);
    y += 6;
  };
  const pill = (xRight, yy, label, tone) => {
    font(8, true, TONE[tone].ink);
    const w = doc.getTextWidth(label) + 5;
    fillC(TONE[tone].bg);
    doc.roundedRect(xRight - w, yy - 3.6, w, 5.2, 2.6, 2.6, 'F');
    write(label, xRight - w + 2.5, yy, 8, { bold: true, color: TONE[tone].ink });
  };

  // ----- Table helper -----
  const table = (cols, rows, total) => {
    const rowH = 7;
    const header = () => {
      fillC(C.ink);
      doc.rect(M, y, W, rowH, 'F');
      let x = M;
      cols.forEach((c) => {
        const tx = c.align === 'right' ? x + c.w - 2 : x + 2;
        write(c.label, tx, y + 4.8, 8, { bold: true, color: C.white, align: c.align === 'right' ? 'right' : undefined });
        x += c.w;
      });
      y += rowH;
    };
    ensure(rowH * 2);
    header();
    rows.forEach((row, idx) => {
      if (y + rowH > BOTTOM) {
        newPage();
        header();
      }
      if (idx % 2 === 0) {
        fillC(C.wash);
        doc.rect(M, y, W, rowH, 'F');
      }
      let x = M;
      row.forEach((cell, i) => {
        const c = cols[i];
        const obj = typeof cell === 'object' && cell !== null ? cell : { text: cell };
        const text = fit(obj.text ?? '', c.w - 4, 8, obj.bold);
        const tx = c.align === 'right' ? x + c.w - 2 : x + 2;
        write(text, tx, y + 4.8, 8, { bold: !!obj.bold, color: obj.color || C.ink, align: c.align === 'right' ? 'right' : undefined });
        x += c.w;
      });
      drawC(C.line);
      doc.setLineWidth(0.2);
      doc.line(M, y + rowH, M + W, y + rowH);
      y += rowH;
    });
    if (total) {
      if (y + rowH > BOTTOM) newPage();
      fillC(C.accentBg);
      doc.rect(M, y, W, rowH, 'F');
      let x = M;
      total.forEach((cell, i) => {
        const c = cols[i];
        const obj = typeof cell === 'object' && cell !== null ? cell : { text: cell };
        const tx = c.align === 'right' ? x + c.w - 2 : x + 2;
        write(fit(obj.text ?? '', c.w - 4, 8, true), tx, y + 4.8, 8, { bold: true, color: obj.color || C.ink, align: c.align === 'right' ? 'right' : undefined });
        x += c.w;
      });
      y += rowH;
    }
    y += 5;
  };

  // ----- Page 1: header band, key numbers, summary, weeks -----
  fillC(C.ink);
  doc.rect(0, 0, 210, 56, 'F');
  write('COFFEE & PEPPERS', M, 15, 9, { bold: true, color: C.cream });
  write('Affiliate performance', M, 29, 24, { bold: true, color: C.white });
  write(d.monthLabel, M, 40, 12, { color: C.cream });
  write(`Generated ${new Date().toLocaleDateString('en-US')}`, M + W, 15, 8, { color: C.cream, align: 'right' });
  y = 66;

  const t = d.totals;
  const kpis = [
    { label: 'Total payout', value: money(t.payoutTotal), sub: `Paid ${money(t.paidAmount)} · Unpaid ${money(t.unpaidAmount)}`, hot: true },
    { label: 'Commission', value: money(t.commissionTotal), sub: `${d.commissionRows.length} affiliate${d.commissionRows.length === 1 ? '' : 's'} on rates` },
    { label: 'Flat fees', value: money(t.flatTotal), sub: `${d.flatRows.length} affiliate${d.flatRows.length === 1 ? '' : 's'} on a flat fee` },
    { label: 'Affiliate sales', value: money(t.netSales), sub: `${t.orders} orders` },
  ];
  const gap = 4;
  const bw = (W - gap * 3) / 4;
  const bh = 30;
  kpis.forEach((k, i) => {
    const x = M + i * (bw + gap);
    fillC(k.hot ? C.accentBg : C.wash);
    drawC(k.hot ? [239, 211, 173] : C.line);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, bw, bh, 3, 3, 'FD');
    write(k.label.toUpperCase(), x + 3, y + 6, 6.5, { bold: true, color: C.muted });
    write(k.value, x + 3, y + 15.5, 13, { bold: true });
    wrap(k.sub, bw - 6, 7).slice(0, 2).forEach((line, li) => write(line, x + 3, y + 21 + li * 3.4, 7, { color: C.muted }));
  });
  y += bh + 10;

  // Plain summary
  section('Summary');
  const flatRated = d.flatRows;
  const good = flatRated.filter((f) => flatStatus(f.r.rating).label === 'Good').length;
  const watch = flatRated.filter((f) => flatStatus(f.r.rating).label === 'Watch').length;
  const alerts = flatRated.filter((f) => flatStatus(f.r.rating).label === 'Alert').map((f) => f.a.name || f.a.codes[0]);
  const sentences = [
    `Total payout for ${d.monthLabel} is ${money(t.payoutTotal)}: ${money(t.commissionTotal)} in commission and ${money(t.flatTotal)} in flat monthly fees.`,
    `Affiliate codes brought in ${money(t.netSales)} from ${t.orders} orders across ${t.affiliatesEarning} affiliates.`,
    `Payouts so far: ${money(t.paidAmount)} paid, ${money(t.unpaidAmount)} still to pay.`,
  ];
  if (flatRated.length > 0) {
    sentences.push(`Flat-rate affiliates: ${good} Good, ${watch} Watch, ${alerts.length} Alert.`);
  }
  if (alerts.length > 0) {
    sentences.push(`Flagged for Alert: ${alerts.join(', ')}. See their sections below for the reasons.`);
  }
  if (!d.monthComplete) {
    sentences.push('The month is not over yet, so these figures are provisional.');
  }
  sentences.forEach((s) => {
    const ls = wrap(s, W, 10);
    ensure(ls.length * 5 + 2);
    ls.forEach((l) => {
      write(l, M, y, 10);
      y += 5;
    });
    y += 2;
  });
  y += 4;

  // Weekly chart
  section('Sales by week');
  const chartH = 34;
  ensure(chartH + 16);
  const max = Math.max(...d.weekly, 1);
  const weekNames = weekLabels(d.daysInMonth || 31);
  const colW = W / 5;
  const base = y + chartH;
  d.weekly.forEach((v, i) => {
    const cx = M + i * colW + colW / 2;
    const h = (v / max) * chartH;
    if (v > 0) {
      fillC(C.accent);
      doc.rect(cx - colW * 0.3, base - h, colW * 0.6, h, 'F');
    }
    write(money(v), cx, base - h - 1.8, 8, { bold: true, align: 'center' });
    write(weekNames[i], cx, base + 5, 7, { color: C.muted, align: 'center' });
  });
  y = base + 12;

  // ----- Commission payouts -----
  section('Commission payouts');
  if (d.commissionRows.length === 0) {
    write('No commission payouts this month.', M, y, 10, { color: C.muted });
    y += 10;
  } else {
    const cols = [
      { label: 'Affiliate / code', w: 52 },
      { label: 'Discount / Comm.', w: 26, align: 'right' },
      { label: 'Orders', w: 16, align: 'right' },
      { label: 'Net sales', w: 28, align: 'right' },
      { label: 'Commission', w: 26, align: 'right' },
      { label: 'Share', w: 16, align: 'right' },
      { label: 'Payout', w: 18 },
    ];
    const rows = d.commissionRows.map(({ a, discount, paid, share, orders, netSales }) => [
      `${a.name || a.codes[0]} (${a.codes.join(', ')})`,
      `${discount || '—'} / ${a.commissionRate}%`,
      String(orders),
      money(netSales),
      { text: money(a.commission), bold: true, color: C.accent },
      `${share.toFixed(1)}%`,
      paid ? { text: 'Paid', bold: true, color: C.ok } : { text: 'Unpaid', color: C.warn },
    ]);
    const totalOrders = d.commissionRows.reduce((s, r) => s + r.orders, 0);
    const totalSales = d.commissionRows.reduce((s, r) => s + r.netSales, 0);
    table(cols, rows, ['Total commission', '', String(totalOrders), money(totalSales), money(t.commissionTotal), '', '']);
  }

  // ----- Flat-rate affiliates -----
  section('Flat-rate affiliates', 60);
  if (d.flatRows.length === 0) {
    write('No affiliates are on a flat fee.', M, y, 10, { color: C.muted });
    y += 10;
  }
  d.flatRows.forEach((row) => {
    const { a, r, prev, history, codes, paid, goodWeek, discount } = row;
    const status = flatStatus(r.rating);
    const fee = a.flatMonthlyFee;
    const sales = a.netSales;
    const flags = flagsFor(r.parts);
    const insights = buildInsights({ a, prev, history, codes, goodWeek, daysInMonth: d.daysInMonth || 31 });
    const headline = sales >= fee
      ? `Brought in ${money(sales)} in sales, about ${(sales / fee).toFixed(1)} times its ${money(fee)} fee.`
      : `Brought in ${money(sales)} in sales. That is ${money(fee - sales)} short of its ${money(fee)} fee.`;

    ensure(60);
    const startY = y;
    const page = doc.getNumberOfPages();

    write(a.name || a.codes[0], M + 4, y + 6, 12, { bold: true });
    write(a.codes.join(', ') || '—', M + 4, y + 11, 8, { color: C.muted });
    pill(M + W - 4, y + 6, `${status.label} · ${r.score}/100`, status.tone);
    y += 17;

    wrap(headline, W - 8, 10, true).forEach((l) => {
      ensure(6);
      write(l, M + 4, y, 10, { bold: true });
      y += 5;
    });
    y += 2;

    // Key numbers
    ensure(14);
    const keys = [
      ['Monthly fee', money(fee)],
      ['Sales', money(sales)],
      ['Orders', String(a.orders)],
      ['Discount', discount || '—'],
      ['Commission', a.commissionRate > 0 ? money(a.commission) : '—'],
    ];
    const kw = (W - 8) / 5;
    keys.forEach(([label, value], i) => {
      write(label.toUpperCase(), M + 4 + i * kw, y, 6.5, { bold: true, color: C.muted });
      write(value, M + 4 + i * kw, y + 5.5, 11, { bold: true });
    });
    y += 12;

    // Flags
    if (flags.length > 0) {
      ensure(8 + flags.length * 5);
      write('Flagged because', M + 4, y, 8.5, { bold: true, color: C.bad });
      y += 5;
      flags.forEach((f) => {
        write(`•  ${f}`, M + 6, y, 8.5, { color: C.bad });
        y += 4.8;
      });
      y += 1.5;
    }

    // Insights
    ensure(8);
    write('What the numbers say', M + 4, y, 8.5, { bold: true });
    y += 5;
    insights.forEach((ins) => {
      const tone = TONE[ins.tone] || TONE.info;
      const ls = wrap(ins.text, W - 14, 8.5);
      ensure(ls.length * 4.4 + 1.5);
      write('•', M + 5, y, 8.5, { color: tone.ink, bold: true });
      ls.forEach((l) => {
        write(l, M + 9, y, 8.5, { color: tone.ink });
        y += 4.4;
      });
      y += 1.2;
    });

    // Payout line
    ensure(8);
    y += 1;
    write(`Payout: ${paid ? `paid ${paid}` : 'not paid yet'}`, M + 4, y, 8.5, { color: C.muted });
    y += 6;

    // Card frame and status edge (only when the card stays on one page)
    if (doc.getNumberOfPages() === page) {
      const h = y - startY;
      drawC(C.line);
      doc.setLineWidth(0.3);
      doc.roundedRect(M, startY - 2, W, h + 2, 3, 3, 'S');
      fillC(TONE[status.tone].ink);
      doc.rect(M, startY - 2, 1.4, h + 2, 'F');
    }
    y += 6;
  });

  // ----- Top codes -----
  section('Top affiliate codes');
  if (d.topCodes.length === 0) {
    write('No affiliate coupon usage this month.', M, y, 10, { color: C.muted });
    y += 10;
  } else {
    table(
      [
        { label: 'Code', w: 34 },
        { label: 'Affiliate', w: 62 },
        { label: 'Discount', w: 24, align: 'right' },
        { label: 'Orders', w: 26, align: 'right' },
        { label: 'Net sales', w: 36, align: 'right' },
      ],
      d.topCodes.map((c) => [c.code, c.affiliateName || '', c.discount || '—', String(c.orders), money(c.netSales)])
    );
  }

  // Footer on every page
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i += 1) {
    doc.setPage(i);
    write(`Coffee & Peppers · Affiliate performance · ${d.monthLabel}`, M, 290, 7.5, { color: C.muted });
    write(`Page ${i} of ${pages}`, M + W, 290, 7.5, { color: C.muted, align: 'right' });
  }

  return doc;
};
