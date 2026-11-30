// Woo coupon list, shared by the Affiliates pages. The list is slow to build on the server, so it is
// fetched once per page load, shared between components, and kept in localStorage for a few hours.

const STORAGE_KEY = 'cp-woo-coupons';
const MAX_AGE_MS = 6 * 60 * 60 * 1000;

let memory = null; // list in memory for this page load
let inflight = null; // shared request while it runs

const readStored = () => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const { savedAt, list } = JSON.parse(raw);
    if (!Array.isArray(list) || Date.now() - savedAt > MAX_AGE_MS) return null;
    return list;
  } catch {
    return null;
  }
};

const writeStored = (list) => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ savedAt: Date.now(), list }));
  } catch {
    // Storage can be full or blocked; the in-memory copy still works.
  }
};

/** Resolves to the Woo coupon list. Uses memory, then localStorage, then the server. */
export const loadWooCoupons = () => {
  if (memory) return Promise.resolve(memory);
  const stored = readStored();
  if (stored) {
    memory = stored;
    return Promise.resolve(stored);
  }
  if (!inflight) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    inflight = fetch('/api/woo/coupons', { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : []))
      .then((list) => {
        memory = Array.isArray(list) ? list : [];
        if (memory.length) writeStored(memory);
        return memory;
      })
      .catch(() => [])
      .finally(() => {
        clearTimeout(timer);
        inflight = null;
      });
  }
  return inflight;
};

/** Map of lower-case coupon code to a short discount label such as "15%" or "$5.00". */
export const discountMapFrom = (list) => {
  const map = new Map();
  (list || []).forEach((c) => {
    if (!c?.code) return;
    const amount = Number(c.amount) || 0;
    map.set(c.code.toLowerCase(), c.discountType === 'percent' ? `${amount.toFixed(0)}%` : `$${amount.toFixed(2)}`);
  });
  return map;
};
