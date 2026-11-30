import React from 'react';
import { flatStatus } from '../utils/affiliateReport';
import './AffiliateTool.css';

// Summary card for one flat-fee affiliate. The full detail lives in the sales report window.

const money = (n) => `$${Math.round(Number(n) || 0).toLocaleString('en-US')}`;

const VERDICT = {
  Keep: 'Good. Sales are well above the fee.',
  Watch: 'Mixed. Covers the fee, but not by much, or sales have slipped.',
  Review: 'Alert. Sales are below the fee this month.',
};

const FlatRateCard = ({ a, r, onOpenReport }) => {
  const fee = a.flatMonthlyFee;
  const sales = a.netSales;
  const commission = a.commission || 0;
  const [primary] = a.codes;
  const status = flatStatus(r.rating);

  const headline = sales >= fee
    ? `Brought in ${money(sales)} in sales, about ${(sales / fee).toFixed(1)} times its ${money(fee)} fee.`
    : `Brought in ${money(sales)} in sales. That is ${money(fee - sales)} short of its ${money(fee)} fee.`;

  return (
    <article className={`at-flat-card tone-${status.tone}`}>
      <header className="at-flat-head">
        <div className="at-code-stack">
          <span className="strong">{a.name || primary}</span>
          <span className="muted at-code-sub">{a.codes.join(' · ') || '—'}</span>
        </div>
        <span className={`at-status ${status.tone}`}>{status.label} · {r.score}/100</span>
      </header>

      <p className="at-plain-headline">{headline}</p>
      <p className="at-muted">{VERDICT[r.rating]}</p>

      <div className="at-flat-keys">
        <div><span>Fee</span><strong>{money(fee)}</strong></div>
        <div><span>Sales</span><strong>{money(sales)}</strong></div>
        <div><span>Orders</span><strong>{a.orders}</strong></div>
        {(a.commissionRate || 0) > 0 && <div><span>Commission</span><strong>{money(commission)}</strong></div>}
      </div>

      <button type="button" className="at-btn at-btn-primary at-report-btn" onClick={onOpenReport}>
        See sales report
      </button>
    </article>
  );
};

export default FlatRateCard;
