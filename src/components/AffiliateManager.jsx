import React, { useEffect, useMemo, useState } from 'react';
import { addDoc, collection, doc, onSnapshot, orderBy, query, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db } from '../firebaseConfig';
import { loadWooCoupons } from '../utils/wooCoupons';
import './AffiliateTool.css';

const AFFILIATES_COLLECTION = 'c&pAffiliates';

const EMPTY_DRAFT = { name: '', paypalEmail: '', commissionRate: '', flatMonthlyFee: '', codes: '' };

const parseCodes = (text) =>
  Array.from(new Set(
    String(text || '')
      .split(',')
      .map((c) => c.trim().toLowerCase())
      .filter(Boolean)
  ));

const AffiliateManager = ({ onSuccess, onError }) => {
  const [affiliates, setAffiliates] = useState([]);
  const [search, setSearch] = useState('');
  const [editingId, setEditingId] = useState(null); // 'new' for a new affiliate
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [saving, setSaving] = useState(false);
  const [catalog, setCatalog] = useState([]);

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

  // Customer discount for the first code that has one in Woo.
  const discountFor = (codes) => {
    if (!catalogReady) return '…';
    for (const code of codes) {
      const d = discountByCode.get(String(code).toLowerCase());
      if (d) return d;
    }
    return '—';
  };

  useEffect(() => {
    const q = query(collection(db, AFFILIATES_COLLECTION), orderBy('name'));
    return onSnapshot(
      q,
      (snap) => setAffiliates(snap.docs.map((d) => ({ id: d.id, ...d.data() }))),
      () => onError?.('Failed to load affiliates.')
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return affiliates;
    return affiliates.filter((a) =>
      (a.name || '').toLowerCase().includes(term) ||
      (a.couponCodes || []).some((c) => c.toLowerCase().includes(term))
    );
  }, [affiliates, search]);

  const startEditing = (a) => {
    setEditingId(a.id);
    setDraft({
      name: a.name || '',
      paypalEmail: a.paypalEmail || '',
      commissionRate: String(a.commissionRate ?? ''),
      flatMonthlyFee: String(a.flatMonthlyFee ?? ''),
      codes: (a.couponCodes || []).join(', '),
    });
  };

  const startNew = () => {
    setEditingId('new');
    setDraft(EMPTY_DRAFT);
  };

  const cancel = () => {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
  };

  // Returns an error message, or null when the draft is valid.
  const validate = (codes) => {
    if (!draft.name.trim()) return 'Name is required.';
    const rate = Number(draft.commissionRate);
    if (Number.isNaN(rate) || rate < 0 || rate > 100) return 'Commission rate must be between 0 and 100.';
    if (codes.length === 0) return 'Add at least one coupon code.';
    const owner = new Map();
    affiliates.forEach((a) => (a.couponCodes || []).forEach((c) => owner.set(c.toLowerCase(), a)));
    for (const code of codes) {
      const other = owner.get(code);
      if (other && other.id !== editingId) return `Code "${code}" already belongs to ${other.name || 'another affiliate'}.`;
    }
    return null;
  };

  const save = async () => {
    const codes = parseCodes(draft.codes);
    const problem = validate(codes);
    if (problem) {
      onError?.(problem);
      return;
    }
    const payload = {
      name: draft.name.trim(),
      paypalEmail: draft.paypalEmail.trim(),
      commissionRate: Number(draft.commissionRate) || 0,
      flatMonthlyFee: Math.max(0, Number(draft.flatMonthlyFee) || 0),
      couponCodes: codes,
    };
    setSaving(true);
    try {
      if (editingId === 'new') {
        await addDoc(collection(db, AFFILIATES_COLLECTION), {
          ...payload,
          email: '',
          active: true,
          createdAt: serverTimestamp(),
        });
        onSuccess?.(`Added ${payload.name}.`);
      } else {
        await updateDoc(doc(db, AFFILIATES_COLLECTION, editingId), payload);
        onSuccess?.(`Saved ${payload.name}.`);
      }
      cancel();
    } catch {
      onError?.('Failed to save the affiliate.');
    } finally {
      setSaving(false);
    }
  };

  const editRow = (
    <tr className="at-edit-row">
      <td>
        <input className="at-input" type="text" aria-label="Affiliate name" placeholder="Name"
          value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} />
      </td>
      <td>
        <input className="at-input" type="text" aria-label="Coupon codes" placeholder="code1, code2"
          value={draft.codes} onChange={(e) => setDraft((d) => ({ ...d, codes: e.target.value }))} />
      </td>
      <td>
        <input className="at-input" type="email" aria-label="Payout email" placeholder="payout@example.com"
          value={draft.paypalEmail} onChange={(e) => setDraft((d) => ({ ...d, paypalEmail: e.target.value }))} />
      </td>
      <td className="num muted">{discountFor(parseCodes(draft.codes))}</td>
      <td className="num">
        <input className="at-input at-input-narrow" type="number" min="0" max="100" step="0.1" aria-label="Commission rate"
          value={draft.commissionRate} onChange={(e) => setDraft((d) => ({ ...d, commissionRate: e.target.value }))} />
      </td>
      <td className="num">
        <input className="at-input at-input-narrow" type="number" min="0" step="1" aria-label="Flat monthly fee" placeholder="0"
          value={draft.flatMonthlyFee} onChange={(e) => setDraft((d) => ({ ...d, flatMonthlyFee: e.target.value }))} />
      </td>
      <td className="right">
        <div className="at-edit-actions">
          <button type="button" className="at-btn at-btn-primary at-btn-small" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="at-btn at-btn-ghost at-btn-small" onClick={cancel}>Cancel</button>
        </div>
      </td>
    </tr>
  );

  return (
    <div className="at-page">
      <section className="at-card">
        <div className="at-card-head">
          <div>
            <h3>Manage affiliates</h3>
            <p className="at-muted">
              {affiliates.length} tracked · edits save straight to the affiliate record. No Woo pull needed.
            </p>
          </div>
          <div className="at-filters">
            <input
              className="at-search"
              type="search"
              placeholder="Search name or code"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <button type="button" className="at-btn at-btn-primary" onClick={startNew} disabled={editingId !== null}>
              Add affiliate
            </button>
          </div>
        </div>

        <div className="at-table-wrap">
          <table className="at-table">
            <thead>
              <tr>
                <th>Affiliate</th>
                <th>Coupon codes</th>
                <th>Payout email</th>
                <th className="num">Customer discount</th>
                <th className="num">Commission</th>
                <th className="num">Flat fee / mo</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {editingId === 'new' && editRow}
              {visible.map((a) =>
                editingId === a.id ? (
                  <React.Fragment key={a.id}>{editRow}</React.Fragment>
                ) : (
                  <tr key={a.id}>
                    <td className="strong">{a.name || '—'}</td>
                    <td className="muted">{(a.couponCodes || []).join(', ') || '—'}</td>
                    <td className="muted">{a.paypalEmail || '—'}</td>
                    <td className="num">{discountFor(a.couponCodes || [])}</td>
                    <td className="num">{a.commissionRate ?? 0}%</td>
                    <td className="num">{a.flatMonthlyFee > 0 ? `$${Number(a.flatMonthlyFee).toLocaleString('en-US')}` : '—'}</td>
                    <td className="right">
                      <button type="button" className="at-btn at-btn-ghost at-btn-small" onClick={() => startEditing(a)} disabled={editingId !== null}>
                        Edit
                      </button>
                    </td>
                  </tr>
                )
              )}
              {visible.length === 0 && editingId !== 'new' && (
                <tr>
                  <td colSpan={7} className="at-muted center">No affiliates match.</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default AffiliateManager;
