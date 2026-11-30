// Plain-English insights for a flat-fee affiliate. Shared by the sales report window and the PDF.

export const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;
export const pctOf = (part, whole) => (whole > 0 ? (part / whole) * 100 : null);
// Week buckets for a month: 1-7, 8-14, 15-21, 22-28, then the rest of the month (29-30, 29-31, or none).
export const weekLabels = (daysInMonth = 31) =>
  Array.from({ length: 5 }, (_, i) => {
    const start = i * 7 + 1;
    if (start > daysInMonth) return 'No days';
    const end = Math.min((i + 1) * 7, daysInMonth);
    return `Days ${start}–${end}`;
  });

export const buildInsights = ({ a, prev, history, codes, goodWeek, daysInMonth = 31 }) => {
  const out = [];
  const fee = Number(a.flatMonthlyFee) || 0;
  const rate = Number(a.commissionRate) || 0;
  const sales = a.netSales;
  const commission = a.commission || 0;
  const avgOrder = a.orders > 0 ? sales / a.orders : 0;

  // Flat fee: does the sales volume justify it?
  if (fee > 0) {
    if (sales >= fee) {
      out.push({ tone: 'ok', text: `Sales covered the ${money(fee)} fee ${(sales / fee).toFixed(1)} times over, so the fee paid for itself this month.` });
    } else {
      const short = fee - sales;
      const more = avgOrder > 0 ? Math.ceil(short / avgOrder) : null;
      out.push({
        tone: 'bad',
        text: more
          ? `Sales were ${money(short)} short of the fee. At their average order of ${money(avgOrder)}, they'd need about ${more} more orders to break even.`
          : `Sales were ${money(short)} short of the fee, and they had no orders to base an average on.`,
      });
    }
  }

  // Commission on top of the flat fee: total cost and the break-even point.
  if (fee > 0 && rate > 0) {
    const total = fee + commission;
    const costPerDollar = sales > 0 ? total / sales : null;
    out.push({
      tone: 'info',
      text: `They also earn ${rate}% commission, which came to ${money(commission)}. Total paid this month is ${money(total)}${costPerDollar !== null ? `, or $${costPerDollar.toFixed(2)} for every $1 of sales` : ''}.`,
    });
    const breakEven = fee / (rate / 100);
    out.push({
      tone: sales >= breakEven ? 'ok' : 'warn',
      text: `At ${rate}% commission, the flat fee only costs less than commission when sales are above ${money(breakEven)}. Their sales were ${sales >= breakEven ? 'above' : 'below'} that line.`,
    });
  }

  // Month over month.
  if (prev) {
    if (prev.netSales > 0) {
      const pct = ((sales - prev.netSales) / prev.netSales) * 100;
      const dir = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
      out.push({
        tone: dir === 'up' ? 'ok' : dir === 'down' ? 'warn' : 'info',
        text: dir === 'flat'
          ? `Sales were flat compared with last month at ${money(sales)}.`
          : `Sales went ${dir} ${Math.abs(pct).toFixed(0)}% from last month (${money(prev.netSales)} to ${money(sales)}).`,
      });
    } else {
      out.push({ tone: 'info', text: 'No sales last month, so there is nothing to compare against yet.' });
    }
  } else {
    out.push({ tone: 'info', text: 'No report for last month, so there is nothing to compare against yet.' });
  }

  // Weeks.
  const weeks = a.weekly || [];
  const peakIdx = weeks.reduce((best, v, i) => (v > weeks[best] ? i : best), 0);
  const goodCount = weeks.filter((v) => v >= goodWeek).length;
  if (weeks[peakIdx] > 0) {
    const activeWeeks = weeks.filter((v) => v > 0).length;
    out.push({
      tone: 'info',
      text: `Their best week was ${weekLabels(daysInMonth)[peakIdx]}, at ${money(weeks[peakIdx])}. ${goodCount} of ${activeWeeks} active week${activeWeeks === 1 ? '' : 's'} reached the ${money(goodWeek)} good-week mark.`,
    });
  }

  // Codes.
  if (codes.length > 1) {
    const top = codes[0];
    const share = pctOf(top.netSales, sales);
    out.push({
      tone: 'info',
      text: `Sales come from ${codes.length} codes. ${top.code} brought in the most, ${money(top.netSales)}${share !== null ? ` (${share.toFixed(0)}% of their sales)` : ''}.`,
    });
  }

  // Saved history.
  if (history.length > 0) {
    const avg = history.reduce((s, h) => s + h.netSales, 0) / history.length;
    const diff = avg > 0 ? ((sales - avg) / avg) * 100 : null;
    out.push({
      tone: diff !== null && diff < 0 ? 'warn' : 'ok',
      text: `Across ${history.length} saved month${history.length === 1 ? '' : 's'} they averaged ${money(avg)} in sales${diff !== null ? `. This month is ${Math.abs(diff).toFixed(0)}% ${diff >= 0 ? 'above' : 'below'} that average` : ''}.`,
    });
  } else {
    out.push({ tone: 'info', text: 'No saved months yet. Save monthly reports to build a history for this affiliate.' });
  }

  return out;
};

