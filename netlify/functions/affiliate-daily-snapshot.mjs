// Scheduled: saves yesterday's affiliate coupon usage (UTC day) as a daily snapshot.
// On the 1st of the month it also saves a finished monthly report for the month that just ended.
// Runs daily at 09:00 UTC, after the previous UTC day is complete.
import { initializeApp as initAdminApp, cert, getApps as getAdminApps } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore, FieldPath } from 'firebase-admin/firestore';
import {
  DAILY_COLLECTION,
  MONTHLY_COLLECTION,
  prevMonthKey,
  summarizeMonth,
  utcTodayKey,
  utcYesterdayKey,
  dateKeysInMonth,
} from '../../src/utils/affiliateReport.js';

export const config = {
  schedule: '0 9 * * *',
};

const AFFILIATES_COLLECTION = 'c&pAffiliates';

function getAdminDb() {
  if (!getAdminApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '';
    if (!raw) throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON env var not set.');
    initAdminApp({ credential: cert(JSON.parse(raw)) });
  }
  return getAdminFirestore();
}

async function saveDailySnapshot(db, dateKey, baseUrl) {
  const url = `${baseUrl}/api/woo/daily-report?startDate=${dateKey}&endDate=${dateKey}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(25000) });
  if (!res.ok) throw new Error(`daily-report ${dateKey} failed (${res.status})`);
  const report = await res.json();

  await db.collection(DAILY_COLLECTION).doc(dateKey).set({
    date: dateKey,
    couponUsage: Array.isArray(report?.couponUsage) ? report.couponUsage : [],
    orderCount: Number(report?.orderCount) || 0,
    pulledAt: new Date().toISOString(),
    source: 'scheduled',
  });
}

async function saveMonthlyReport(db, monthKey) {
  const keys = dateKeysInMonth(monthKey);
  const [dailySnap, affiliateSnap] = await Promise.all([
    db.collection(DAILY_COLLECTION)
      .where(FieldPath.documentId(), '>=', keys[0])
      .where(FieldPath.documentId(), '<=', keys[keys.length - 1])
      .get(),
    db.collection(AFFILIATES_COLLECTION).get(),
  ]);

  const days = dailySnap.docs.map((d) => d.data());
  const affiliates = affiliateSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const summary = summarizeMonth(monthKey, days, affiliates);

  await db.collection(MONTHLY_COLLECTION).doc(monthKey).set({
    ...summary,
    savedAt: new Date().toISOString(),
    savedBy: 'scheduled',
  });
  return summary;
}

export const handler = async () => {
  const baseUrl = process.env.URL;
  if (!baseUrl) throw new Error('URL env var not set; cannot reach the daily-report endpoint.');

  const db = getAdminDb();
  const now = new Date();
  const yesterday = utcYesterdayKey(now);

  await saveDailySnapshot(db, yesterday, baseUrl);

  let finalized = null;
  if (utcTodayKey(now).endsWith('-01')) {
    const monthKey = prevMonthKey(utcTodayKey(now).slice(0, 7));
    const summary = await saveMonthlyReport(db, monthKey);
    finalized = { month: monthKey, daysCollected: summary.daysCollected };
  }

  const body = { saved: yesterday, finalized };
  console.log('affiliate-daily-snapshot', JSON.stringify(body));
  return { statusCode: 200, body: JSON.stringify(body) };
};
