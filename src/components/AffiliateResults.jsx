import React, { useEffect, useMemo, useState } from 'react';
import { collection, doc, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { buildAffiliateSummaries } from '../utils/affiliateExport';
import './AffiliateTool.css';

const AFFILIATES_COLLECTION = 'c&pAffiliates';
const PAYOUTS_COLLECTION = 'c&pAffiliatePayouts';

const fmt = (value) =>
  Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const AffiliateResults = ({ wooCouponUsage, onSuccess, onError }) => {
  const [affiliates, setAffiliates] = useState([]);
  const [payoutHistory, setPayoutHistory] = useState([]);
  const [showHistory, setShowHistory] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({ name: '', paypalEmail: '', commissionRate: '', flatMonthlyFee: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const q = query(collection(db, AFFILIATES_COLLECTION), orderBy('name'));
    return onSnapshot(q, (snap) =>
      setAffiliates(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  useEffect(() => {
    const q = query(collection(db, PAYOUTS_COLLECTION), orderBy('createdAt', 'desc'));
    return onSnapshot(q, (snap) =>
      setPayoutHistory(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  const summaries = useMemo(
    () => buildAffiliateSummaries(wooCouponUsage, affiliates),
    [wooCouponUsage, affiliates]
  );

  const totalOwed = summaries.reduce((s, a) => s + a.commission, 0);
  const totalSales = summaries.reduce((s, a) => s + a.netSales, 0);
  const totalOrders = summaries.reduce((s, a) => s + a.orders, 0);

  const startEditing = (s) => {
    setEditingId(s.affiliate.id);
    setDraft({
      name: s.affiliate.name || '',
      paypalEmail: s.affiliate.paypalEmail || '',
      commissionRate: String(s.affiliate.commissionRate ?? ''),
      flatMonthlyFee: String(s.affiliate.flatMonthlyFee ?? ''),
    });
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraft({ name: '', paypalEmail: '', commissionRate: '', flatMonthlyFee: '' });
  };

  const saveEditing = async () => {
    const rate = Number(draft.commissionRate);
    if (!draft.name.trim()) {
      onError?.('Name is required.');
      return;
    }
    if (Number.isNaN(rate) || rate < 0 || rate > 100) {
      onError?.('Commission rate must be between 0 and 100.');
      return;
    }
    setSaving(true);
    try {
      await updateDoc(doc(db, AFFILIATES_COLLECTION, editingId), {
        name: draft.name.trim(),
        paypalEmail: draft.paypalEmail.trim(),
        commissionRate: rate,
        flatMonthlyFee: Math.max(0, Number(draft.flatMonthlyFee) || 0),
      });
      onSuccess?.('Affiliate saved.');
      cancelEditing();
    } catch {
      onError?.('Failed to save affiliate.');
    } finally {
      setSaving(false);
    }
  };

  if (!wooCouponUsage?.length) {
    return (
      <div className="at-empty">
        <p>No coupon usage for this period. Pull Woo data with a wider date range.</p>
        <p className="at-muted">{affiliates.length} affiliate{affiliates.length !== 1 ? 's' : ''} tracked</p>
      </div>
    );
  }

  return (
    <div className="at-coupons">
      <section className="at-card">
        <div className="at-card-head">
          <h3>Affiliates</h3>
          <p className="at-muted">
            {summaries.length} earning in range · {affiliates.length} tracked
          </p>
        </div>

        {summaries.length === 0 ? (
          <p className="at-muted">No tracked affiliate coupons were used in this range.</p>
        ) : (
          <div className="at-table-wrap">
            <table className="at-table">
              <thead>
                <tr>
                  <th>Affiliate</th>
                  <th>Coupon codes</th>
                  <th className="num">Orders</th>
                  <th className="num">Net sales</th>
                  <th className="num">Rate</th>
                  <th className="num">Payout</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => {
                  const isEditing = editingId === s.affiliate.id;
                  if (isEditing) {
                    return (
                      <tr key={s.affiliate.id} className="at-edit-row">
                        <td>
                          <input
                            className="at-input"
                            type="text"
                            aria-label="Affiliate name"
                            value={draft.name}
                            onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                          />
                        </td>
                        <td className="muted">{s.couponCodes.join(', ')}</td>
                        <td colSpan={2}>
                          <input
                            className="at-input"
                            type="email"
                            aria-label="Payout email"
                            placeholder="payout@example.com"
                            value={draft.paypalEmail}
                            onChange={(e) => setDraft((d) => ({ ...d, paypalEmail: e.target.value }))}
                          />
                        </td>
                        <td className="num">
                          <input
                            className="at-input at-input-narrow"
                            type="number"
                            min="0"
                            max="100"
                            step="0.1"
                            aria-label="Commission rate"
                            value={draft.commissionRate}
                            onChange={(e) => setDraft((d) => ({ ...d, commissionRate: e.target.value }))}
                          />
                          <input
                            className="at-input at-input-narrow"
                            type="number"
                            min="0"
                            step="1"
                            aria-label="Flat monthly fee"
                            placeholder="Flat $/mo"
                            value={draft.flatMonthlyFee}
                            onChange={(e) => setDraft((d) => ({ ...d, flatMonthlyFee: e.target.value }))}
                          />
                        </td>
                        <td className="num muted">${fmt(s.commission)}</td>
                        <td className="right">
                          <div className="at-edit-actions">
                            <button type="button" className="at-btn at-btn-primary at-btn-small" onClick={saveEditing} disabled={saving}>
                              {saving ? 'Saving…' : 'Save'}
                            </button>
                            <button type="button" className="at-btn at-btn-ghost at-btn-small" onClick={cancelEditing}>
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }
                  return (
                    <tr key={s.affiliate.id}>
                      <td className="strong">{s.affiliate.name}</td>
                      <td className="muted">{s.couponCodes.join(', ')}</td>
                      <td className="num">{s.orders}</td>
                      <td className="num">${fmt(s.netSales)}</td>
                      <td className="num">{s.affiliate.commissionRate}%</td>
                      <td className="num strong accent">
                        ${fmt(s.commission)}
                        {s.affiliate.flatMonthlyFee > 0 && <span className="at-muted at-flat-note">+ ${fmt(s.affiliate.flatMonthlyFee)}/mo flat</span>}
                      </td>
                      <td className="right">
                        <button type="button" className="at-btn at-btn-ghost at-btn-small" onClick={() => startEditing(s)}>
                          Edit
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="right">Total</td>
                  <td className="num">{totalOrders}</td>
                  <td className="num">${fmt(totalSales)}</td>
                  <td />
                  <td className="num accent">${fmt(totalOwed)}</td>
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {payoutHistory.length > 0 && (
        <section className="at-card">
          <button type="button" className="at-disclosure" onClick={() => setShowHistory((v) => !v)} aria-expanded={showHistory}>
            {showHistory ? '▾' : '▸'} Payout history ({payoutHistory.length})
          </button>
          {showHistory && (
            <ul className="at-list">
              {payoutHistory.map((p) => (
                <li key={p.id}>
                  <span className="strong">${fmt(p.totalAmount)}</span>
                  <span className="muted">
                    {' '}to {p.payments?.length ?? 0} affiliate{p.payments?.length === 1 ? '' : 's'} ·{' '}
                    {p.startDate === p.endDate ? p.startDate : `${p.startDate} – ${p.endDate}`} ·{' '}
                    {p.createdAt?.toDate?.().toLocaleDateString?.() ?? 'pending'} · {p.status}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
};

export default AffiliateResults;
