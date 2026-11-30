import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, onSnapshot, orderBy, query, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import AffiliateResults from './AffiliateResults';
import { LoadingBar } from './AffiliateLoading';
import AffiliateMonthly from './AffiliateMonthly';
import AffiliateManager from './AffiliateManager';
import { parseAffiliateRoster } from '../data/affiliateRoster';
import { buildAffiliateExportRows, buildAffiliateSummaries, toCsv, toTsv } from '../utils/affiliateExport';
import './AffiliateTool.css';

const AFFILIATES_COLLECTION = 'c&pAffiliates';
const PULL_TIMEOUT_MS = 180000;

const fmt = (value) =>
  Number(value || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Local-date YYYY-MM-DD (toISOString would shift to UTC and can show yesterday in the evening).
const localDateStr = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

const monthStartStr = () => {
  const now = new Date();
  return localDateStr(new Date(now.getFullYear(), now.getMonth(), 1));
};

const readErrorMessage = async (response) => {
  const text = await response.text().catch(() => '');
  try {
    return JSON.parse(text)?.error || text;
  } catch {
    return text;
  }
};

const AffiliateTool = ({ onSuccess, onError }) => {
  const [startDate, setStartDate] = useState(monthStartStr);
  const [endDate, setEndDate] = useState(() => localDateStr(new Date()));
  const [isPulling, setIsPulling] = useState(false);
  const [pullError, setPullError] = useState('');
  const [wooPullInfo, setWooPullInfo] = useState(null);
  const [wooCouponUsage, setWooCouponUsage] = useState([]);
  const [view, setView] = useState('range');

  const [affiliates, setAffiliates] = useState([]);
  const [importing, setImporting] = useState(false);

  const roster = useMemo(() => parseAffiliateRoster(), []);

  useEffect(() => {
    const q = query(collection(db, AFFILIATES_COLLECTION), orderBy('name'));
    return onSnapshot(
      q,
      (snap) => setAffiliates(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => onError?.('Failed to load affiliates.')
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pullReport = async () => {
    if (!startDate || !endDate) return;
    setIsPulling(true);
    setPullError('');
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), PULL_TIMEOUT_MS);
    try {
      const params = new URLSearchParams({ startDate, endDate });
      const reportRes = await fetch(`/api/woo/daily-report?${params.toString()}`, { signal: controller.signal });
      if (!reportRes.ok) {
        const details = await readErrorMessage(reportRes);
        throw new Error(details || `Woo sync failed (${reportRes.status})`);
      }
      const report = await reportRes.json();

      setWooCouponUsage(Array.isArray(report?.couponUsage) ? report.couponUsage : []);
      setWooPullInfo({
        startDate,
        endDate,
        orderCount: Number(report?.orderCount) || 0,
        pulledAt: new Date().toISOString(),
      });
    } catch (err) {
      setPullError(
        err?.name === 'AbortError'
          ? 'Request timed out. Try a shorter date range.'
          : `Unable to pull Woo data. ${err?.message || ''}`.trim()
      );
    } finally {
      window.clearTimeout(timeoutId);
      setIsPulling(false);
    }
  };

  const summaries = useMemo(
    () => buildAffiliateSummaries(wooCouponUsage, affiliates),
    [wooCouponUsage, affiliates]
  );

  const kpis = useMemo(() => ({
    owed: summaries.reduce((s, a) => s + a.commission, 0),
    netSales: summaries.reduce((s, a) => s + a.netSales, 0),
    earning: summaries.length,
  }), [summaries]);

  // Compare the roster against affiliates already in Firestore (by coupon code).
  const rosterPlan = useMemo(() => {
    const tracked = new Set();
    affiliates.forEach((a) => (a.couponCodes || []).forEach((c) => tracked.add(c.toLowerCase())));

    const seenInRoster = new Set();
    return roster.map((row) => {
      const alreadyTracked = row.codes.some((c) => tracked.has(c));
      const duplicateInRoster = !alreadyTracked && row.codes.some((c) => seenInRoster.has(c));
      let status = 'new';
      if (alreadyTracked) status = 'tracked';
      else if (duplicateInRoster) status = 'duplicate';
      else row.codes.forEach((c) => seenInRoster.add(c));
      return { ...row, status, displayName: row.name || row.codes[0], nameMissing: !row.name };
    });
  }, [roster, affiliates]);

  const newRows = rosterPlan.filter((r) => r.status === 'new');
  const trackedCount = rosterPlan.filter((r) => r.status === 'tracked').length;
  const duplicateCount = rosterPlan.filter((r) => r.status === 'duplicate').length;

  const importRoster = async () => {
    if (newRows.length === 0) return;
    setImporting(true);
    try {
      await Promise.all(
        newRows.map((row) =>
          addDoc(collection(db, AFFILIATES_COLLECTION), {
            name: row.displayName,
            email: '',
            paypalEmail: '',
            couponCodes: row.codes,
            commissionRate: row.commissionRate,
            active: true,
            createdAt: serverTimestamp(),
          })
        )
      );
      onSuccess?.(`Added ${newRows.length} affiliate${newRows.length === 1 ? '' : 's'}.`);
    } catch {
      onError?.('Some affiliates failed to import. Check the list before trying again.');
    } finally {
      setImporting(false);
    }
  };

  // Export is built from the range that was pulled, not the date inputs (which may have changed since).
  const exportRows = useMemo(
    () => buildAffiliateExportRows({
      summaries,
      startDate: wooPullInfo?.startDate,
      endDate: wooPullInfo?.endDate,
    }),
    [summaries, wooPullInfo]
  );
  const hasExport = exportRows.length > 1;
  const exportName = wooPullInfo
    ? `affiliates_${wooPullInfo.startDate}_to_${wooPullInfo.endDate}.csv`
    : 'affiliates.csv';

  const copyForSheets = async () => {
    if (!hasExport) return;
    try {
      await navigator.clipboard.writeText(toTsv(exportRows));
      onSuccess?.(`Copied ${exportRows.length - 1} affiliate row${exportRows.length - 1 === 1 ? '' : 's'}. Paste into Google Sheets.`);
    } catch {
      onError?.('Could not copy to clipboard.');
    }
  };

  const downloadCsv = () => {
    if (!hasExport) return;
    const blob = new Blob([toCsv(exportRows)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = exportName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const rangeLabel = wooPullInfo
    ? wooPullInfo.startDate === wooPullInfo.endDate
      ? wooPullInfo.startDate
      : `${wooPullInfo.startDate} → ${wooPullInfo.endDate}`
    : null;

  return (
    <div className="at-page">
      <header className="at-header">
        <div>
          <p className="at-eyebrow">Tools</p>
          <h2>Affiliates</h2>
        </div>
        <div className="at-header-right">
          {view === 'range' && rangeLabel && <div className="at-range-pill">Showing {rangeLabel}</div>}
          <div className="at-segmented" role="group" aria-label="View">
            <button type="button" className={view === 'range' ? 'active' : ''} onClick={() => setView('range')}>Pull range</button>
            <button type="button" className={view === 'monthly' ? 'active' : ''} onClick={() => setView('monthly')}>Monthly report</button>
            <button type="button" className={view === 'manage' ? 'active' : ''} onClick={() => setView('manage')}>Manage affiliates</button>
          </div>
        </div>
      </header>

      {view === 'monthly' ? (
        <AffiliateMonthly onSuccess={onSuccess} onError={onError} />
      ) : view === 'manage' ? (
        <AffiliateManager onSuccess={onSuccess} onError={onError} />
      ) : (
      <>
      <section className="at-toolbar">
        <div className="at-range-controls">
          <label className="at-field">
            <span>From</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="at-field">
            <span>To</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
          <button type="button" className="at-btn at-btn-primary" onClick={pullReport} disabled={isPulling}>
            {isPulling ? 'Pulling… this can take a few minutes' : 'Pull Woo data'}
          </button>
        </div>
        <div className="at-export">
          <button type="button" className="at-btn" onClick={copyForSheets} disabled={!hasExport}>
            Copy for Sheets
          </button>
          <button type="button" className="at-btn" onClick={downloadCsv} disabled={!hasExport}>
            Download CSV
          </button>
        </div>
        {isPulling && (
          <LoadingBar label={`Pulling Woo orders for ${startDate} to ${endDate}. Large ranges can take a few minutes.`} />
        )}
        {pullError && <p className="at-error">{pullError}</p>}
      </section>

      <div className="at-kpis">
        <div className="at-kpi accent">
          <span className="at-kpi-label">Cash owed</span>
          <span className="at-kpi-value">${fmt(kpis.owed)}</span>
        </div>
        <div className="at-kpi">
          <span className="at-kpi-label">Affiliate net sales</span>
          <span className="at-kpi-value">${fmt(kpis.netSales)}</span>
        </div>
        <div className="at-kpi">
          <span className="at-kpi-label">Affiliates earning</span>
          <span className="at-kpi-value">{kpis.earning}</span>
        </div>
      </div>

      <AffiliateResults
        wooCouponUsage={wooCouponUsage}
        onSuccess={onSuccess}
        onError={onError}
      />

      <section className="at-card">
        <div className="at-card-head">
          <div>
            <h3>Add affiliates to tracking</h3>
            <p className="at-muted">
              {newRows.length} to add · {trackedCount} already tracked
              {duplicateCount > 0 ? ` · ${duplicateCount} duplicate code${duplicateCount === 1 ? '' : 's'} in roster` : ''}
            </p>
          </div>
          <button
            type="button"
            className="at-btn at-btn-primary"
            onClick={importRoster}
            disabled={importing || newRows.length === 0}
          >
            {importing
              ? 'Adding…'
              : `Add ${newRows.length} affiliate${newRows.length === 1 ? '' : 's'}`}
          </button>
        </div>
        {newRows.length > 0 && (
          <ul className="at-list at-list-compact">
            {newRows.map((row) => (
              <li key={row.codes.join('|')}>
                <span className="strong">{row.displayName}</span>
                {row.nameMissing && <span className="at-badge at-badge-warn">name to confirm</span>}
                <span className="muted"> · {row.codes.join(', ')} · {row.commissionRate}%</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </>
      )}
    </div>
  );
};

export default AffiliateTool;
