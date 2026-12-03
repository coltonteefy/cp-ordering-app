import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { collection, doc, onSnapshot, orderBy, query, setDoc, where } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { loadWooCoupons } from '../utils/wooCoupons';
import {
  DAILY_COLLECTION,
  MONTHLY_COLLECTION,
  dateKeysInMonth,
  daysInMonth,
  monthKeyOf,
  nextMonthKey,
  pctChange,
  prevMonthKey,
  summarizeMonth,
  utcTodayKey,
  utcYesterdayKey,
  rateFlatAffiliate,
} from '../utils/affiliateReport';
import FlatRateCard from './FlatRateCard';
import AffiliateReportModal from './AffiliateReportModal';
import { LoadingBar } from './AffiliateLoading';
import { buildMonthlyReportHtml } from '../utils/affiliatePdf';
import { buildReportSheetRows, toTsv } from '../utils/affiliateExport';
import { weekLabels } from '../utils/affiliateInsights';
import './AffiliateTool.css';

const AFFILIATES_COLLECTION = 'c&pAffiliates';
const PAYOUTS_COLLECTION = 'c&pAffiliatePayouts';

const fmt = (value) =>
  Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });


const currentMonthKey = () => utcTodayKey().slice(0, 7);

const formatDelta = (pct) => {
  if (pct === null) return 'new';
  if (pct === 0) return '0%';
  return `${pct > 0 ? '+' : ''}${pct.toFixed(0)}%`;
};

const deltaClass = (pct) => {
  if (pct === null || pct === 0) return 'flat';
  return pct > 0 ? 'up' : 'down';
};

// Small bar row. Heights scale to the largest value in the row.
const Bars = ({ values, max, label, labels = [] }) => {
  const top = max || Math.max(...values, 0) || 1;
  return (
    <div className="at-bars" role="img" aria-label={label}>
      {values.map((v, i) => (
        <span
          key={i}
          className="at-bar"
          style={{ height: `${Math.max((v / top) * 100, v > 0 ? 6 : 2)}%` }}
          title={`${labels[i] || ''}: $${fmt(v)}`}
        />
      ))}
    </div>
  );
};

const AffiliateMonthly = ({ onSuccess, onError }) => {
  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const prevKey = prevMonthKey(monthKey);
  const dim = daysInMonth(monthKey);
  const weekNames = weekLabels(dim);
  const monthDays = dateKeysInMonth(monthKey);
  const monthStart = monthDays[0];
  const monthEnd = monthDays.at(-1);
  const prevStart = dateKeysInMonth(prevKey)[0];

  const [dailyDocs, setDailyDocs] = useState([]);
  const [affiliates, setAffiliates] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [savedReport, setSavedReport] = useState(null);
  const [savedReports, setSavedReports] = useState([]);
  const [fillProgress, setFillProgress] = useState(null);
  const [saving, setSaving] = useState(false);
  const [catalog, setCatalog] = useState([]);
  const [openReportId, setOpenReportId] = useState(null);
  const [previewHtml, setPreviewHtml] = useState(null);
  const previewRef = useRef(null);
  const [liveToday, setLiveToday] = useState(null);
  const [dailyLoaded, setDailyLoaded] = useState(false);
  const [pullingLive, setPullingLive] = useState(false);

  // Woo coupon list: source of each code's customer discount.
  const [catalogReady, setCatalogReady] = useState(false);
  useEffect(() => {
    let alive = true;
    loadWooCoupons().then((list) => {
      if (!alive) return;
      setCatalog(list);
      setCatalogReady(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  const discountByCode = useMemo(() => {
    const map = new Map();
    catalog.forEach((c) => {
      if (!c?.code) return;
      const amount = Number(c.amount) || 0;
      map.set(c.code.toLowerCase(), c.discountType === 'percent' ? `${amount.toFixed(0)}%` : `$${amount.toFixed(2)}`);
    });
    return map;
  }, [catalog]);

  const discountFor = (codes) => {
    if (!catalogReady) return '…';
    for (const code of codes) {
      const d = discountByCode.get(code.toLowerCase());
      if (d) return d;
    }
    return '—';
  };

  // Two months of daily snapshots, so month-over-month comparison is available.
  useEffect(() => {
    const q = query(
      collection(db, DAILY_COLLECTION),
      where('date', '>=', prevStart),
      where('date', '<=', monthEnd),
    );
    return onSnapshot(
      q,
      (snap) => {
        setDailyDocs(snap.docs.map((d) => d.data()));
        setDailyLoaded(true);
      },
      () => onError?.('Failed to load daily snapshots.')
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [monthKey]);

  useEffect(() => {
    const q = query(collection(db, AFFILIATES_COLLECTION), orderBy('name'));
    return onSnapshot(q, (snap) => setAffiliates(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
  }, []);

  useEffect(() => {
    const q = query(collection(db, PAYOUTS_COLLECTION), orderBy('createdAt', 'desc'));
    return onSnapshot(q, (snap) => setPayouts(snap.docs.map((d) => ({ id: d.id, ...d.data() }))));
  }, []);

  useEffect(() => {
    return onSnapshot(collection(db, MONTHLY_COLLECTION), (snap) =>
      setSavedReports(snap.docs.map((d) => ({ id: d.id, ...d.data() })))
    );
  }, []);

  useEffect(() => {
    return onSnapshot(doc(db, MONTHLY_COLLECTION, monthKey), (snap) =>
      setSavedReport(snap.exists() ? snap.data() : null)
    );
  }, [monthKey]);

  const allDays = liveToday ? [...dailyDocs, liveToday] : dailyDocs;
  const daysFor = (key) => allDays.filter((d) => monthKeyOf(d.date) === key);

  const current = useMemo(
    () => summarizeMonth(monthKey, daysFor(monthKey), affiliates),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dailyDocs, liveToday, affiliates, monthKey]
  );
  const previous = useMemo(
    () => summarizeMonth(prevKey, daysFor(prevKey), affiliates),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dailyDocs, liveToday, affiliates, prevKey]
  );
  const hasPrev = previous.daysCollected > 0;

  // Days that should have data: every day in the month up to yesterday (UTC).
  const lastEligibleKey = liveToday ? utcTodayKey() : utcYesterdayKey();
  const eligibleDays = monthDays.filter((k) => k <= lastEligibleKey);
  const haveDays = new Set(daysFor(monthKey).map((d) => d.date));
  const missingDays = eligibleDays.filter((k) => !haveDays.has(k));

  // Who was paid for this month: a payout batch that covers the whole month and includes the affiliate.
  const paidAffiliateIds = useMemo(() => {
    const ids = new Map();
    payouts.forEach((p) => {
      if (!p.startDate || !p.endDate) return;
      if (p.startDate < monthStart || p.endDate > monthEnd) return;
      (p.payments || []).forEach((pay) => {
        if (!ids.has(pay.affiliateId)) ids.set(pay.affiliateId, p.createdAt?.toDate?.().toLocaleDateString?.() || 'sent');
      });
    });
    return ids;
  }, [payouts, monthStart, monthEnd]);

  // Saved monthly reports per affiliate, for history on the flat-fee cards (excluding the month being viewed).
  const savedHistory = useMemo(() => {
    const map = new Map();
    savedReports
      .filter((r) => r.id !== monthKey)
      .forEach((r) =>
        (r.affiliates || []).forEach((a) => {
          if (!map.has(a.id)) map.set(a.id, []);
          map.get(a.id).push({
            month: r.month || r.id,
            netSales: Number(a.netSales) || 0,
            orders: Number(a.orders) || 0,
            commission: Number(a.commission) || 0,
          });
        })
      );
    return map;
  }, [savedReports, monthKey]);

  // ----- Payout totals -----
  // Highest sales first, down to the lowest.
  const commissionRows = current.affiliates
    .filter((a) => !(a.flatMonthlyFee > 0) || a.commission > 0)
    .sort((x, y) => y.netSales - x.netSales);
  const flatRows = current.affiliates.filter((a) => a.flatMonthlyFee > 0);
  const commissionTotal = commissionRows.reduce((s, a) => s + a.commission, 0);
  const flatTotal = flatRows.reduce((s, a) => s + a.flatMonthlyFee, 0);
  const payoutTotal = commissionTotal + flatTotal;
  const amountFor = (a) => a.commission + (a.flatMonthlyFee || 0);
  const paidAmount = current.affiliates
    .filter((a) => paidAffiliateIds.has(a.id))
    .reduce((s, a) => s + amountFor(a), 0);
  const unpaidAmount = payoutTotal - paidAmount;
  const commissionSales = commissionRows.reduce((s, a) => s + a.netSales, 0);
  const commissionOrders = commissionRows.reduce((s, a) => s + a.orders, 0);

  // ----- Flat-rate scoring, weakest first -----
  const weeksElapsed = new Set(
    eligibleDays.map((k) => Math.min(Math.floor((Number(k.slice(8, 10)) - 1) / 7), 4))
  ).size;
  const monthComplete = eligibleDays.length === monthDays.length;
  const ratedFlat = flatRows
    .map((a) => {
      const prevA = previous.affiliates.find((p) => p.id === a.id);
      const hist = savedHistory.get(a.id) || [];
      const r = rateFlatAffiliate({
        netSales: a.netSales,
        flatMonthlyFee: a.flatMonthlyFee,
        weekly: a.weekly,
        weeksElapsed,
        hasPrev,
        prevNetSales: prevA?.netSales || 0,
        historyCovered: hist.filter((h) => h.netSales >= a.flatMonthlyFee).length,
        historyTotal: hist.length,
      });
      return { a, r };
    })
    .sort((x, y) => x.r.score - y.r.score);
  const ratingCount = (name) => ratedFlat.filter((x) => x.r.rating === name).length;

  const pullDays = async (keys, source) => {
    if (keys.length === 0 || fillProgress) return;
    let done = 0;
    setFillProgress({ done, total: keys.length });
    try {
      for (const dateKey of keys) {
        const res = await fetch(`/api/woo/daily-report?startDate=${dateKey}&endDate=${dateKey}`);
        if (!res.ok) throw new Error(`Woo pull failed for ${dateKey} (${res.status})`);
        const report = await res.json();
        await setDoc(doc(db, DAILY_COLLECTION, dateKey), {
          date: dateKey,
          couponUsage: Array.isArray(report?.couponUsage) ? report.couponUsage : [],
          orderCount: Number(report?.orderCount) || 0,
          pulledAt: new Date().toISOString(),
          source,
        });
        done += 1;
        setFillProgress({ done, total: keys.length });
      }
      onSuccess?.(`Filled ${done} day${done === 1 ? '' : 's'}.`);
    } catch (err) {
      onError?.(`Stopped after ${done} of ${keys.length} days. ${err?.message || ''}`.trim());
    } finally {
      setFillProgress(null);
    }
  };

  const fillMissingDays = () => pullDays(missingDays, 'manual');

  // Re-pull every day up to yesterday, overwriting what is saved. Completed orders only, per the server setting.
  const repullMonth = () => {
    if (!window.confirm(`Re-pull all ${eligibleDays.length} days of ${monthLabel} from Woo? Saved days will be overwritten.`)) return;
    pullDays(eligibleDays, 'repull');
  };

  // Live pull for today (UTC day). Kept on the page only; nothing is saved.
  const pullToday = async () => {
    const today = utcTodayKey();
    if (!today.startsWith(monthKey)) {
      onError?.('Today is not in the month you are viewing.');
      return;
    }
    setPullingLive(true);
    try {
      const res = await fetch(`/api/woo/daily-report?startDate=${today}&endDate=${today}`);
      if (!res.ok) throw new Error(`Woo pull failed (${res.status})`);
      const report = await res.json();
      setLiveToday({
        date: today,
        couponUsage: Array.isArray(report?.couponUsage) ? report.couponUsage : [],
        orderCount: Number(report?.orderCount) || 0,
        pulledAt: new Date().toISOString(),
        source: 'live',
      });
      onSuccess?.('Pulled today live.');
    } catch (err) {
      onError?.(err?.message || 'Live pull failed.');
    } finally {
      setPullingLive(false);
    }
  };

  const saveReport = async () => {
    if (current.daysCollected === 0) {
      onError?.('No daily data for this month yet.');
      return;
    }
    setSaving(true);
    try {
      await setDoc(doc(db, MONTHLY_COLLECTION, monthKey), {
        ...current,
        savedAt: new Date().toISOString(),
        savedBy: 'manual',
      });
      onSuccess?.(`Saved the ${monthKey} report.`);
    } catch {
      onError?.('Failed to save the monthly report.');
    } finally {
      setSaving(false);
    }
  };

  const changedSinceSave = savedReport && Math.abs((savedReport.totals?.netSales || 0) - current.totals.netSales) > 0.005;
  const weekMax = Math.max(...current.weekly, 0) || 1;
  const topCodes = current.codes.slice(0, 10);
  const topCodeMax = topCodes[0]?.netSales || 0;

  const monthLabel = new Date(`${monthKey}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const nextKey = nextMonthKey(monthKey);
  const canGoNext = nextKey <= utcTodayKey().slice(0, 7);

  const openRow = openReportId ? ratedFlat.find((x) => x.a.id === openReportId) : null;

  // Full report HTML, built from the current month.
  const reportPayload = () => {
    const shareOf = (a) => (current.totals.netSales > 0 ? (a.netSales / current.totals.netSales) * 100 : 0);
    return {
      monthLabel,
      monthComplete,
      monthKey,
      daysCollected: current.daysCollected,
      eligibleDays: eligibleDays.length,
      daysInMonth: dim,
      weekly: current.weekly,
      totals: {
        payoutTotal,
        commissionTotal,
        flatTotal,
        paidAmount,
        unpaidAmount,
        netSales: current.totals.netSales,
        orders: current.totals.orders,
        affiliatesEarning: current.totals.affiliatesEarning,
      },
      commissionRows: commissionRows.map((a) => ({
        a,
        discount: discountFor(a.codes),
        paid: paidAffiliateIds.get(a.id) || null,
        share: shareOf(a),
        orders: a.orders,
        netSales: a.netSales,
      })),
      flatRows: ratedFlat.map(({ a, r }) => ({
        a,
        r,
        discount: discountFor(a.codes),
        prev: previous.affiliates.find((p) => p.id === a.id) || null,
        history: savedHistory.get(a.id) || [],
        codes: current.codes.filter((c) => c.affiliateId === a.id),
        paid: paidAffiliateIds.get(a.id) || null,
        share: shareOf(a),
        goodWeek: a.flatMonthlyFee / 5,
      })),
      topCodes: current.codes.slice(0, 10).map((c) => ({ ...c, discount: discountByCode.get(c.code.toLowerCase()) || '—' })),
    };
  };

  const buildReportHtml = () => buildMonthlyReportHtml(reportPayload(), window.location.origin);

  const copyReportForSheets = async () => {
    try {
      await navigator.clipboard.writeText(toTsv(buildReportSheetRows(reportPayload())));
      onSuccess?.('Report copied. Paste into Google Sheets.');
    } catch {
      onError?.('Could not copy the report to the clipboard.');
    }
  };

  const prevLabelText = new Date(`${prevKey}-01T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div className="at-page">
      {/* Toolbar */}
      <section className="at-toolbar">
        <div className="at-range-controls">
          <button type="button" className="at-btn" onClick={() => setMonthKey(prevKey)} aria-label="Previous month">‹</button>
          <label className="at-field">
            <span>Month</span>
            <input type="month" value={monthKey} onChange={(e) => e.target.value && setMonthKey(e.target.value)} />
          </label>
          <button type="button" className="at-btn" onClick={() => setMonthKey(nextKey)} disabled={!canGoNext} aria-label="Next month">›</button>
          <div className="at-month-title">
            <strong>{monthLabel}</strong>
            {savedReport ? (
              <span className={`at-status ${changedSinceSave ? 'warn' : 'ok'}`}>
                {changedSinceSave ? 'Saved, but data has changed since' : `Saved ${new Date(savedReport.savedAt).toLocaleDateString()}`}
              </span>
            ) : (
              <span className="at-status">Not saved yet</span>
            )}
          </div>
        </div>
        <div className="at-export">
          <button type="button" className="at-btn" onClick={repullMonth} disabled={Boolean(fillProgress) || eligibleDays.length === 0}>
            Re-pull month
          </button>
          <button
            type="button"
            className="at-btn"
            onClick={fillMissingDays}
            disabled={missingDays.length === 0 || Boolean(fillProgress)}
          >
            {fillProgress
              ? `Filling ${fillProgress.done}/${fillProgress.total}…`
              : `Fill ${missingDays.length} missing day${missingDays.length === 1 ? '' : 's'}`}
          </button>
          <button type="button" className="at-btn" onClick={pullToday} disabled={pullingLive}>
            {pullingLive ? 'Pulling…' : liveToday ? 'Refresh today' : 'Pull today (live)'}
          </button>
          <button type="button" className="at-btn" onClick={copyReportForSheets} disabled={current.daysCollected === 0}>
            Copy for Sheets
          </button>
          <button type="button" className="at-btn" onClick={() => setPreviewHtml(buildReportHtml())} disabled={current.daysCollected === 0}>
            Preview PDF
          </button>
          <button type="button" className="at-btn at-btn-primary" onClick={saveReport} disabled={saving || current.daysCollected === 0}>
            {saving ? 'Saving…' : 'Save month report'}
          </button>
        </div>
        <p className="at-muted at-full">
          {current.daysCollected} of {eligibleDays.length} days collected
          {missingDays.length > 0 && ` · missing ${missingDays.slice(0, 6).map((d) => d.slice(8)).join(', ')}${missingDays.length > 6 ? '…' : ''}`}.
          Daily snapshots are saved automatically each morning for the previous day.
          {liveToday && <span> Today is live as of {new Date(liveToday.pulledAt).toLocaleTimeString('en-US')} and is not saved.</span>}
        </p>
      </section>

      {(!dailyLoaded || fillProgress || pullingLive || !catalogReady) && (
        <section className="at-card">
          {!dailyLoaded && <LoadingBar label="Loading saved days from the database…" />}
          {fillProgress && (
            <LoadingBar
              label={`Filling missing days from Woo: ${fillProgress.done} of ${fillProgress.total}`}
              progress={fillProgress.total ? fillProgress.done / fillProgress.total : 0}
            />
          )}
          {pullingLive && <LoadingBar label="Pulling today's orders from Woo…" />}
          {!catalogReady && <LoadingBar label="Loading coupon discounts…" />}
        </section>
      )}

      {/* Total payout */}
      <section className="at-card at-payout-total">
        <div className="at-card-head">
          <div>
            <p className="at-eyebrow">Total payout · {monthLabel}</p>
            <p className="at-payout-amount">${fmt(payoutTotal)}</p>
          </div>
          <div className="at-payout-paid">
            <span>Paid <strong>${fmt(paidAmount)}</strong></span>
            <span>Unpaid <strong>${fmt(unpaidAmount)}</strong></span>
          </div>
        </div>
        <div className="at-payout-lines">
          <div>
            <span className="at-kpi-label">Commission</span>
            <span className="at-payout-line-value">${fmt(commissionTotal)}</span>
            <span className="at-muted">{commissionRows.length} affiliate{commissionRows.length === 1 ? '' : 's'} on rates</span>
          </div>
          <div>
            <span className="at-kpi-label">Flat monthly fees</span>
            <span className="at-payout-line-value">${fmt(flatTotal)}</span>
            <span className="at-muted">{flatRows.length} affiliate{flatRows.length === 1 ? '' : 's'} on a flat fee</span>
          </div>
          <div>
            <span className="at-kpi-label">Affiliate net sales</span>
            <span className="at-payout-line-value">${fmt(current.totals.netSales)}</span>
            <span className="at-muted">
              {current.totals.orders} orders
              {hasPrev && ` · ${formatDelta(pctChange(current.totals.netSales, previous.totals.netSales))} vs last month`}
            </span>
          </div>
        </div>
      </section>

      {/* Weekly */}
      <section className="at-card">
        <div className="at-card-head">
          <div>
            <h3>Weekly net sales</h3>
            <p className="at-muted">Affiliate codes combined</p>
          </div>
        </div>
        <div className="at-week-chart">
          {current.weekly.map((v, i) => (
            <div key={i} className="at-week">
              <Bars values={[v]} max={weekMax} label={weekNames[i]} labels={[weekNames[i]]} />
              <span className="at-week-value">${fmt(v)}</span>
              <span className="at-muted">{weekNames[i]}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Commission payouts */}
      <section className="at-card">
        <div className="at-card-head">
          <div>
            <h3>Commission payouts</h3>
            <p className="at-muted">Paid on sales at each affiliate's current rate.</p>
          </div>
        </div>
        {commissionRows.length === 0 ? (
          <p className="at-muted">No commission affiliates had sales this month.</p>
        ) : (
          <div className="at-table-wrap">
            <table className="at-table">
              <thead>
                <tr>
                  <th>Affiliate / code</th>
                  <th className="num">Discount / Commission</th>
                  <th className="num">Orders</th>
                  <th className="num">Gross sales</th>
                  <th className="num">Net sales</th>
                  <th className="num">Commission</th>
                  <th className="num">Sales share</th>
                  <th className="num">vs last month</th>
                  <th>Weekly</th>
                  <th>Payout</th>
                </tr>
              </thead>
              <tbody>
                {commissionRows.map((a) => {
                  const prevA = previous.affiliates.find((p) => p.id === a.id);
                  const pct = hasPrev ? pctChange(a.netSales, prevA?.netSales || 0) : null;
                  const paid = paidAffiliateIds.get(a.id);
                  const share = current.totals.netSales > 0 ? (a.netSales / current.totals.netSales) * 100 : 0;
                  const [primary, ...others] = a.codes;
                  const secondary = [a.name && a.name !== primary ? a.name : null, ...others].filter(Boolean);
                  return (
                    <tr key={a.id}>
                      <td>
                        <div className="at-code-stack">
                          <span className="strong">{primary}</span>
                          {secondary.length > 0 && <span className="muted at-code-sub">{secondary.join(' · ')}</span>}
                        </div>
                      </td>
                      <td className="num">{`${discountFor(a.codes)} / ${a.commissionRate}%`}</td>
                      <td className="num">{a.orders}</td>
                      <td className="num">{a.grossSales != null ? `$${fmt(a.grossSales)}` : '—'}</td>
                      <td className="num">${fmt(a.netSales)}</td>
                      <td className="num strong accent">${fmt(a.commission)}</td>
                      <td className="num">
                        <div className="at-share">
                          <span>{share.toFixed(2)}%</span>
                          <span className="at-share-bar"><span style={{ width: `${Math.min(share, 100)}%` }} /></span>
                        </div>
                      </td>
                      <td className={`num at-delta-cell ${deltaClass(pct)}`}>{hasPrev ? formatDelta(pct) : '—'}</td>
                      <td><Bars values={a.weekly} max={Math.max(...a.weekly, 0) || 1} label={`${a.name} weekly net sales`} labels={weekNames} /></td>
                      <td>{paid ? <span className="at-status ok">Paid {paid}</span> : <span className="at-status">Unpaid</span>}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={2} className="right">Total commission</td>
                  <td className="num">{commissionOrders}</td>
                  <td className="num">${fmt(commissionRows.reduce((s, a) => s + (a.grossSales || 0), 0))}</td>
                  <td className="num">${fmt(commissionSales)}</td>
                  <td className="num accent">${fmt(commissionTotal)}</td>
                  <td colSpan={4} />
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>

      {/* Flat-rate affiliates */}
      <section className="at-card">
        <div className="at-card-head">
          <div>
            <h3>Flat-rate affiliates</h3>
            <p className="at-muted">
              Paid a fixed monthly fee, not commission. Sales are what their codes brought in this month.
            </p>
          </div>
          <p className="at-muted">${fmt(flatTotal)} total / month</p>
        </div>
        {ratedFlat.length > 0 && (
          <p className="at-muted">
            How to read the ratings: each affiliate gets a score out of 100. Good is 75 or more, Watch is 50 to 74,
            and Alert is under 50. Right now: {ratingCount('Keep')} Good, {ratingCount('Watch')} Watch,
            {' '}{ratingCount('Review')} Alert. Lowest scores are listed first.
            {!monthComplete && ' The month is not over yet, so these can still change.'}
          </p>
        )}
        {flatRows.length === 0 ? (
          <p className="at-muted">No affiliates are on a flat fee. Set one with Edit on the Pull range view.</p>
        ) : (
          <div className="at-flat-grid">
            {ratedFlat.map(({ a, r }) => (
              <FlatRateCard
                key={a.id}
                a={a}
                r={r}
                onOpenReport={() => setOpenReportId(a.id)}
              />
            ))}
          </div>
        )}
      </section>

      {previewHtml && createPortal(
        <div className="at-modal-backdrop" onClick={() => setPreviewHtml(null)}>
          <div className="at-preview" role="dialog" aria-modal="true" aria-label="PDF preview" onClick={(e) => e.stopPropagation()}>
            <header className="at-preview-head">
              <strong>PDF preview · {monthLabel}</strong>
              <div className="at-preview-actions">
                <button type="button" className="at-btn at-btn-primary" onClick={() => previewRef.current?.contentWindow?.print()}>Download PDF</button>
                <button type="button" className="at-btn at-btn-ghost" onClick={() => setPreviewHtml(null)}>Close</button>
              </div>
            </header>
            <iframe ref={previewRef} title="Report preview" srcDoc={previewHtml} className="at-preview-frame" />
          </div>
        </div>,
        document.body
      )}

      {openRow && (
        <AffiliateReportModal
          a={openRow.a}
          r={openRow.r}
          prev={previous.affiliates.find((p) => p.id === openRow.a.id) || null}
          history={savedHistory.get(openRow.a.id) || []}
          codes={current.codes.filter((c) => c.affiliateId === openRow.a.id)}
          rating={openRow.r.rating}
          paid={paidAffiliateIds.get(openRow.a.id)}
          monthLabel={monthLabel}
          prevLabel={prevLabelText}
          goodWeek={openRow.a.flatMonthlyFee / 5}
          daysInMonth={dim}
          onClose={() => setOpenReportId(null)}
        />
      )}

      {/* Top codes */}
      <section className="at-card">
        <div className="at-card-head">
          <div>
            <h3>Top coupon codes</h3>
            <p className="at-muted">Affiliate codes by net sales</p>
          </div>
        </div>
        {topCodes.length === 0 ? (
          <p className="at-muted">No affiliate coupon usage this month.</p>
        ) : (
          <ul className="at-list at-code-list">
            {topCodes.map((c) => (
              <li key={c.code}>
                <span className="at-code-name">{c.code}</span>
                <span className="at-badge at-badge-aff">{c.affiliateName}</span>
                <span className="at-code-bar"><span style={{ width: `${(c.netSales / topCodeMax) * 100}%` }} /></span>
                <span className="at-muted">{c.orders} order{c.orders === 1 ? '' : 's'}</span>
                <span className="strong">${fmt(c.netSales)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};

export default AffiliateMonthly;
