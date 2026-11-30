import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { flagsFor, flatStatus } from '../utils/affiliateReport';
import { buildInsights, money, weekLabels } from '../utils/affiliateInsights';
import './AffiliateTool.css';

// Full sales report for one affiliate, opened from the flat-rate card.
// Everything is written as plain sentences. Insights are generated from the numbers shown.

const AffiliateReportModal = ({ a, r, prev, history, codes, rating, paid, monthLabel, prevLabel, goodWeek, daysInMonth, onClose }) => {
  const weekNames = weekLabels(daysInMonth);
  const status = flatStatus(rating);
  const flags = flagsFor(r.parts);
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const fee = Number(a.flatMonthlyFee) || 0;
  const rate = Number(a.commissionRate) || 0;
  const commission = a.commission || 0;
  const totalPaid = fee + commission;
  const avgOrder = a.orders > 0 ? a.netSales / a.orders : 0;
  const insights = buildInsights({ a, prev, history, codes, goodWeek, daysInMonth });
  const pctVsPrev = prev && prev.netSales > 0 ? ((a.netSales - prev.netSales) / prev.netSales) * 100 : null;
  const primary = a.codes[0];
  const sortedHistory = [...history].sort((x, y) => String(y.month).localeCompare(String(x.month)));

  // Portal to <body> so the full-screen overlay isn't clipped by the page layout.
  return createPortal(
    <div className="at-modal-backdrop" onClick={onClose}>
      <div className="at-modal" role="dialog" aria-modal="true" aria-label={`Sales report for ${a.name}`} onClick={(e) => e.stopPropagation()}>
        <header className="at-modal-head">
          <div>
            <p className="at-eyebrow">Sales report · {monthLabel}</p>
            <h2>{a.name || primary}</h2>
            <p className="at-muted">Codes: {a.codes.join(', ') || '—'}</p>
          </div>
          <button type="button" className="at-btn at-btn-ghost" onClick={onClose} aria-label="Close report">Close</button>
        </header>

        <section className={`at-modal-banner tone-${status.tone}`}>
          <div>
            <strong className="at-banner-label">{status.label}</strong>
            <span className="at-banner-score">Score {r.score} out of 100</span>
          </div>
          {flags.length === 0 ? (
            <p>Nothing flagged. Sales cover the fee and the trend is healthy.</p>
          ) : (
            <>
              <p>Flagged because:</p>
              <ul className="at-flag-list">
                {flags.map((f) => <li key={f}>{f}</li>)}
              </ul>
            </>
          )}
        </section>

        <section className="at-modal-section">
          <p className="at-modal-summary">
            {a.name || primary} brought in <strong>{money(a.netSales)}</strong> from <strong>{a.orders}</strong> orders this month.
            {fee > 0 && <> They are paid a flat fee of <strong>{money(fee)}</strong>{rate > 0 && <> plus <strong>{rate}%</strong> commission</>}.</>}
            {' '}Rating: <strong>{rating}</strong>.
          </p>
        </section>

        <section className="at-modal-section">
          <h3>Money in and out</h3>
          <ul className="at-plain-list">
            <li className={fee > 0 ? (a.netSales >= fee ? 'row-good' : 'row-bad') : ''}><span>Sales this month</span><strong>{money(a.netSales)}</strong></li>
            <li><span>Orders</span><strong>{a.orders}</strong></li>
            <li><span>Average order</span><strong>{a.orders ? money(avgOrder) : '—'}</strong></li>
            {fee > 0 && <li><span>Flat monthly fee</span><strong>{money(fee)}</strong></li>}
            {rate > 0 && <li><span>Commission at {rate}%</span><strong>{money(commission)}</strong></li>}
            <li><span>Total paid this month</span><strong>{money(totalPaid)}</strong></li>
            {a.netSales > 0 && <li><span>Paid per $1 of sales</span><strong>${(totalPaid / a.netSales).toFixed(2)}</strong></li>}
            {fee > 0 && a.orders > 0 && <li><span>Fee per order</span><strong>{money(fee / a.orders)}</strong></li>}
            <li><span>Payout</span><strong>{paid ? `Paid ${paid}` : 'Not paid yet'}</strong></li>
          </ul>
        </section>

        <section className="at-modal-section">
          <h3>Insights</h3>
          <ul className="at-insights">
            {insights.map((i, idx) => (
              <li key={idx} className={`at-insight ${i.tone}`}>{i.text}</li>
            ))}
          </ul>
        </section>

        <section className="at-modal-section">
          <h3>Compared with last month</h3>
          <ul className="at-plain-list">
            <li><span>{monthLabel}</span><strong>{money(a.netSales)} · {a.orders} orders</strong></li>
            <li>
              <span>{prevLabel}</span>
              <strong>{prev ? `${money(prev.netSales)} · ${prev.orders} orders` : 'No report saved or no sales'}</strong>
            </li>
            <li className={pctVsPrev === null ? '' : pctVsPrev < 0 ? 'row-bad' : 'row-good'}><span>Change in sales</span><strong>{pctVsPrev === null ? '—' : `${pctVsPrev > 0 ? '+' : ''}${pctVsPrev.toFixed(0)}%`}</strong></li>
          </ul>
        </section>

        <section className="at-modal-section">
          <h3>Sales by week</h3>
          <ul className="at-plain-list">
            {(a.weekly || []).map((v, i) => (
              <li key={i} className={v >= goodWeek ? 'row-good' : v > 0 ? 'row-muted' : 'row-bad'}>
                <span>{weekNames[i]}</span>
                <strong>
                  {money(v)}
                  {v >= goodWeek && <span className="at-status ok at-inline-tag">good week</span>}
                </strong>
              </li>
            ))}
          </ul>
          <p className="at-muted">A good week is {money(goodWeek)} or more in sales (one fifth of the fee).</p>
        </section>

        <section className="at-modal-section">
          <h3>Codes</h3>
          <ul className="at-plain-list">
            {codes.map((c) => (
              <li key={c.code}>
                <span className="at-code-name">{c.code}</span>
                <strong>{money(c.netSales)} · {c.orders} orders</strong>
              </li>
            ))}
          </ul>
        </section>

        <section className="at-modal-section">
          <h3>Saved months</h3>
          {sortedHistory.length === 0 ? (
            <p className="at-muted">No saved months yet.</p>
          ) : (
            <ul className="at-plain-list">
              {sortedHistory.map((h) => (
                <li key={h.month} className={h.netSales >= fee ? 'row-good' : 'row-bad'}>
                  <span>{h.month}</span>
                  <strong>
                    {money(h.netSales)}{h.orders !== undefined ? ` · ${h.orders} orders` : ''}
                    {h.netSales >= fee ? <span className="at-status ok at-inline-tag">covered fee</span> : <span className="at-status warn at-inline-tag">below fee</span>}
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>,
    document.body
  );
};

export default AffiliateReportModal;
