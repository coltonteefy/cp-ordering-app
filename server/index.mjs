import express from 'express';
import multer from 'multer';
import { extractText } from 'unpdf';
import dotenv from 'dotenv';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3031;
app.use(express.json());

const ALLOWED_ORIGINS = String(process.env.ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const isOriginAllowed = (origin) => {
  if (!origin) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  if (origin === 'https://freedomdiagnosticstesting.com') return true;
  if (origin === 'https://koveralabs.com') return true;
  return ALLOWED_ORIGINS.includes(origin);
};

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (isOriginAllowed(origin)) {
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
  } else {
    res.status(403).json({ error: `Origin not allowed: ${origin}` });
    return;
  }

  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Store files in memory as Buffer
const upload = multer({ storage: multer.memoryStorage() });

const COA_BASE_URL = 'https://coas.freedomdiagnosticstesting.com';
const WOO_BASE_URL = String(process.env.WOO_BASE_URL || '').replace(/\/$/, '');
const WOO_CONSUMER_KEY = process.env.WOO_CONSUMER_KEY || '';
const WOO_CONSUMER_SECRET = process.env.WOO_CONSUMER_SECRET || '';
const WOO_ORDER_STATUSES_RAW = String(process.env.WOO_ORDER_STATUSES || 'processing,completed,on-hold').trim();
const WOO_ORDER_STATUSES = WOO_ORDER_STATUSES_RAW
  .split(',')
  .map((value) => value.trim())
  .filter(Boolean);
const WOO_FETCH_CONCURRENCY = Math.max(1, Number.parseInt(process.env.WOO_FETCH_CONCURRENCY || '4', 10) || 4);
const WOO_REQUEST_TIMEOUT_MS = Math.max(5000, Number.parseInt(process.env.WOO_REQUEST_TIMEOUT_MS || '30000', 10) || 30000);

const PAYPAL_CLIENT_ID = process.env.PAYPAL_CLIENT_ID || '';
const PAYPAL_CLIENT_SECRET = process.env.PAYPAL_CLIENT_SECRET || '';
const PAYPAL_MODE = (process.env.PAYPAL_MODE || 'sandbox').toLowerCase();
const PAYPAL_BASE_URL = PAYPAL_MODE === 'live'
  ? 'https://api-m.paypal.com'
  : 'https://api-m.sandbox.paypal.com';

const SEARCH_CODE_RE = /Coff\d+/i;
const LOT_RE = /C(?:&P|P)[A-Z0-9]{6,}/;
// New format: "Product: GHK-CU 50mg   Purity: 99%"
const PRODUCT_RE = /Product:\s*(.{1,60}?)(?=\s{2,}|\r?\n|\s*(?:Purity|Identity|Appearance|Net\s+(?:Peptide\s+)?Content|Lot)\b|$)/i;
// Old format: product appears right after the two dates (received + reported), before N/A or CP lot code
const OLD_FORMAT_PRODUCT_RE = /\d{1,2}\/\d{1,2}\/\d{4}\s+\d{1,2}\/\d{1,2}\/\d{4}\s+(.{2,50}?)(?=\s+(?:N\/A\b|C(?:&?P)[A-Z0-9]{4,})|\s*\r?\n|$)/i;
const MASS_RE = /(\d+(?:\.\d+)?)\s*(mg|mcg|ug|g|iu)\b/i;

const formatMass = (amountRaw, unitRaw) => {
  const amount = Number.parseFloat(String(amountRaw || '').trim());
  if (!Number.isFinite(amount)) return null;
  const unit = String(unitRaw || '').trim().toLowerCase();
  const normalizedUnit = unit === 'ug' ? 'mcg' : unit;
  return `${Number(amount.toFixed(4)).toString()}${normalizedUnit}`;
};

const extractLabeledMass = (value) => {
  const text = String(value || '').trim();
  if (!text) return null;
  const match = text.match(MASS_RE);
  if (!match) return null;
  return formatMass(match[1], match[2]);
};

const parseMoney = (value) => {
  const parsed = Number.parseFloat(value ?? '0');
  return Number.isFinite(parsed) ? parsed : 0;
};

const inferCategoryFromName = (name) => (/\bkit\b/i.test(String(name || '')) ? 'Kits' : 'Singles');

const getPaidOrderCount = (orderStatusCounts) => {
  const processingCount = Number(orderStatusCounts?.processing) || 0;
  const completedCount = Number(orderStatusCounts?.completed) || 0;
  return processingCount + completedCount;
};

const getDateKey = (value = new Date()) => {
  const parsed = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(parsed.getTime())) return new Date().toISOString().slice(0, 10);
  return parsed.toISOString().slice(0, 10);
};

const buildWooUrl = (path, params = {}) => {
  if (!WOO_BASE_URL || !WOO_CONSUMER_KEY || !WOO_CONSUMER_SECRET) {
    throw new Error('WooCommerce credentials missing. Set WOO_BASE_URL, WOO_CONSUMER_KEY, and WOO_CONSUMER_SECRET on the server.');
  }

  const url = new URL(`/wp-json/wc/v3/${path}`, WOO_BASE_URL);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });
  url.searchParams.set('consumer_key', WOO_CONSUMER_KEY);
  url.searchParams.set('consumer_secret', WOO_CONSUMER_SECRET);
  return url.toString();
};

const buildWooAnalyticsUrl = (path, params = {}) => {
  if (!WOO_BASE_URL || !WOO_CONSUMER_KEY || !WOO_CONSUMER_SECRET) {
    throw new Error('WooCommerce credentials missing. Set WOO_BASE_URL, WOO_CONSUMER_KEY, and WOO_CONSUMER_SECRET on the server.');
  }

  const url = new URL(`/wp-json/wc-analytics/${path}`, WOO_BASE_URL);
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  });
  url.searchParams.set('consumer_key', WOO_CONSUMER_KEY);
  url.searchParams.set('consumer_secret', WOO_CONSUMER_SECRET);
  return url.toString();
};

const fetchWooAnalyticsSummaryForRange = async (startDateKey, endDateKey) => {
  try {
    const after = `${startDateKey}T00:00:00`;
    const before = `${endDateKey}T23:59:59`;
    const params = {
      after,
      before,
      interval: 'day',
    };

    if (WOO_ORDER_STATUSES.length && !WOO_ORDER_STATUSES.includes('any')) {
      params.status_is = WOO_ORDER_STATUSES.join(',');
    }

    const url = buildWooAnalyticsUrl('reports/orders/stats', params);
    const response = await fetch(url, {
      signal: AbortSignal.timeout(WOO_REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      return null;
    }

    const payload = await response.json();
    const totals = payload?.totals || {};

    const netSales = parseMoney(
      totals.net_revenue
      ?? totals.net_sales
      ?? totals.total_sales
      ?? totals.sales
    );

    const orderCount = Number.parseInt(
      totals.orders_count
      ?? totals.total_orders
      ?? totals.orders,
      10
    );

    return {
      orderCount: Number.isFinite(orderCount) ? orderCount : null,
      netSales: Number.isFinite(netSales) ? netSales : null,
      totals,
    };
  } catch {
    return null;
  }
};

const fetchWooOrdersPage = async (params, page, attempt = 0) => {
  const url = buildWooUrl('orders', {
    ...params,
    page,
  });

  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(WOO_REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Woo API request failed (${response.status}): ${body || 'No response body'}`);
    }

    const rows = await response.json();
    if (!Array.isArray(rows)) {
      throw new Error('Woo API returned unexpected payload for orders endpoint.');
    }

    const totalPages = Number.parseInt(response.headers.get('x-wp-totalpages') || '1', 10) || 1;
    return { rows, totalPages };
  } catch (error) {
    if (attempt < 1) {
      return fetchWooOrdersPage(params, page, attempt + 1);
    }
    throw error;
  }
};

const fetchWooOrdersForRange = async (startDateKey, endDateKey) => {
  const after = `${startDateKey}T00:00:00`;
  const before = `${endDateKey}T23:59:59`;
  const collected = [];
  const requestParams = {
    after,
    before,
    per_page: 100,
    orderby: 'date',
    order: 'asc',
  };

  if (WOO_ORDER_STATUSES.length && !WOO_ORDER_STATUSES.includes('any')) {
    requestParams.status = WOO_ORDER_STATUSES.join(',');
  }

  const firstPage = await fetchWooOrdersPage(requestParams, 1);
  collected.push(...firstPage.rows);

  const allRemainingPages = [];
  for (let page = 2; page <= firstPage.totalPages; page += 1) {
    allRemainingPages.push(page);
  }

  for (let i = 0; i < allRemainingPages.length; i += WOO_FETCH_CONCURRENCY) {
    const batch = allRemainingPages.slice(i, i + WOO_FETCH_CONCURRENCY);
    const results = await Promise.all(batch.map((page) => fetchWooOrdersPage(requestParams, page)));
    results.forEach((result) => {
      collected.push(...result.rows);
    });
  }

  return collected;
};

const normalizeDateRange = (startInput, endInput) => {
  const startDate = getDateKey(startInput || new Date());
  const endDate = getDateKey(endInput || startDate);

  if (startDate <= endDate) {
    return { startDate, endDate };
  }

  return { startDate: endDate, endDate: startDate };
};

const buildDailyWooReport = (orders, startDateKey, endDateKey, analyticsSummary = null) => {
  const productMap = new Map();
  const couponMap = new Map();
  const orderStatusCounts = new Map();

  orders.forEach((order) => {
    const orderId = order?.id;
    const status = String(order?.status || 'unknown').trim() || 'unknown';
    const lineItems = Array.isArray(order?.line_items) ? order.line_items : [];
    const couponLines = Array.isArray(order?.coupon_lines) ? order.coupon_lines : [];

    orderStatusCounts.set(status, (orderStatusCounts.get(status) || 0) + 1);

    lineItems.forEach((item) => {
      const productName = String(item?.name || '').trim();
      if (!productName) return;

      const quantity = Number.parseInt(item?.quantity, 10) || 0;
      if (quantity <= 0) return;

      const lineTotal = parseMoney(item?.total);
      const key = `${item?.product_id || productName.toLowerCase()}::${productName.toLowerCase()}`;

      if (!productMap.has(key)) {
        productMap.set(key, {
          'Product title': productName,
          Category: inferCategoryFromName(productName),
          'Items sold': 0,
          Orders: 0,
          'Net sales': 0,
          SKU: String(item?.sku || '').trim(),
          _orderIds: new Set(),
        });
      }

      const product = productMap.get(key);
      product['Items sold'] += quantity;
      product['Net sales'] += lineTotal;
      if (orderId !== undefined && orderId !== null) {
        product._orderIds.add(orderId);
      }
    });

    couponLines.forEach((coupon) => {
      const code = String(coupon?.code || '').trim();
      if (!code) return;
      const key = code.toLowerCase();

      if (!couponMap.has(key)) {
        couponMap.set(key, {
          code,
          orderCount: 0,
          totalDiscount: 0,
          _orderIds: new Set(),
          _orderTotals: new Map(),
        });
      }

      const item = couponMap.get(key);
      if (orderId !== undefined && orderId !== null) {
        item._orderIds.add(orderId);
        if (!item._orderTotals.has(orderId)) {
          const orderLineItems = Array.isArray(order?.line_items) ? order.line_items : [];
          // Net = order final amount after all discounts (commission base), minus shipping and tax.
          // Gross = line subtotals before discounts.
          item._orderTotals.set(orderId, {
            net: parseMoney(order?.total) - parseMoney(order?.shipping_total) - parseMoney(order?.total_tax)
              + (Array.isArray(order?.refunds) ? order.refunds.reduce((s, r) => s + parseMoney(r?.total), 0) : 0),
            gross: orderLineItems.reduce((s, li) => s + parseMoney(li?.subtotal), 0),
          });
        }
      }
      item.totalDiscount += parseMoney(coupon?.discount) + parseMoney(coupon?.discount_tax);
    });
  });

  const rows = Array.from(productMap.values()).map((product) => ({
    'Product title': product['Product title'],
    Category: product.Category,
    'Items sold': product['Items sold'],
    Orders: product._orderIds.size,
    'Net sales': Number(product['Net sales'].toFixed(2)),
    SKU: product.SKU,
  }));

  const couponUsage = Array.from(couponMap.values())
    .map((coupon) => {
      const orderEntries = Array.from(coupon._orderTotals.values());
      const netSales = orderEntries.reduce((s, v) => s + v.net, 0);
      const grossSales = orderEntries.reduce((s, v) => s + v.gross, 0);
      return {
        code: coupon.code,
        orderCount: coupon._orderIds.size,
        totalDiscount: Number(coupon.totalDiscount.toFixed(2)),
        netSales: Number(netSales.toFixed(2)),
        grossSales: Number(grossSales.toFixed(2)),
      };
    })
    .sort((a, b) => b.totalDiscount - a.totalDiscount);

  const lineItemNetSales = rows.reduce((sum, row) => sum + parseMoney(row['Net sales']), 0);
  const fallbackGrossSales = orders.reduce((sum, order) => {
    const lineItems = Array.isArray(order?.line_items) ? order.line_items : [];
    const orderGross = lineItems.reduce((lineSum, item) => lineSum + parseMoney(item?.subtotal), 0);
    return sum + orderGross;
  }, 0);
  const fallbackTotalSales = orders.reduce((sum, order) => sum + parseMoney(order?.total), 0);
  const normalizedAnalyticsTotals = {
    gross_sales: Number((parseMoney(analyticsSummary?.totals?.gross_sales) || fallbackGrossSales).toFixed(2)),
    total_sales: Number((parseMoney(analyticsSummary?.totals?.total_sales) || fallbackTotalSales).toFixed(2)),
    net_revenue: Number((parseMoney(analyticsSummary?.totals?.net_revenue) || lineItemNetSales).toFixed(2)),
  };
  const dashboardNetSales = analyticsSummary?.netSales ?? lineItemNetSales;
  const dashboardOrderCount = analyticsSummary?.orderCount ?? orders.length;
  const paidOrderCount = getPaidOrderCount(Object.fromEntries(orderStatusCounts.entries()));

  return {
    date: startDateKey === endDateKey ? startDateKey : `${startDateKey} to ${endDateKey}`,
    startDate: startDateKey,
    endDate: endDateKey,
    orderCount: dashboardOrderCount,
    paidOrderCount,
    pulledStatuses: WOO_ORDER_STATUSES.length ? WOO_ORDER_STATUSES : ['any'],
    orderStatusCounts: Object.fromEntries(orderStatusCounts.entries()),
    totalNetSales: Number(dashboardNetSales.toFixed(2)),
    lineItemNetSales: Number(lineItemNetSales.toFixed(2)),
    metricsSource: analyticsSummary ? 'wc-analytics' : 'orders-v3',
    analyticsTotals: normalizedAnalyticsTotals,
    rows: rows.sort((a, b) => parseMoney(b['Net sales']) - parseMoney(a['Net sales'])),
    couponUsage,
  };
};

function parseFields(text, filename) {
  const searchCodeMatch = text.match(SEARCH_CODE_RE);

  // Lot: CP-style code covers new format; old format has "N/A" which we leave null
  const lot = (text.match(LOT_RE) || [])[0] || null;

  // Detect old format by "Product Lot" header (no colon between them)
  let product = null;
  if (/\bProduct\s+Lot\b/i.test(text)) {
    // Old format: value line is "{product} N/A" or "{product} {CP-lot}"
    const m = text.match(OLD_FORMAT_PRODUCT_RE);
    if (m) product = m[1].trim();
  } else {
    const m = text.match(PRODUCT_RE);
    if (m) {
      const candidate = m[1].trim().replace(/\s+/g, ' ');
      // Discard if we captured a field label instead of a value (unpdf column-order extraction)
      if (candidate && !candidate.endsWith(':')) product = candidate;
    }
    // Fallback: new PDF format (Freedom Diagnostics) extracts all labels first then all values.
    // Product always appears between the lot code and the purity percentage in the text.
    if (!product && lot) {
      const lotEscaped = lot.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const m2 = text.match(new RegExp(lotEscaped + '\\s+([\\s\\S]{2,60}?)\\s*\\d{2,3}\\.\\d+%', 'i'));
      if (m2) product = m2[1].trim().replace(/\s+/g, ' ');
    }
  }

  const coaLink = `${COA_BASE_URL}/${encodeURIComponent(filename)}`;

  const mass = extractLabeledMass(product);

  return {
    searchCode: searchCodeMatch ? searchCodeMatch[0] : null,
    lot: lot || null,
    product: product || null,
    mass: mass || null,
    coaLink,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/woo/daily-report', async (req, res) => {
  try {
    const queryDate = req.query?.date || '';
    const queryStartDate = req.query?.startDate || queryDate;
    const queryEndDate = req.query?.endDate || queryDate;
    const { startDate, endDate } = normalizeDateRange(queryStartDate, queryEndDate);
    const [orders, analyticsSummary] = await Promise.all([
      fetchWooOrdersForRange(startDate, endDate),
      fetchWooAnalyticsSummaryForRange(startDate, endDate),
    ]);
    const report = buildDailyWooReport(orders, startDate, endDate, analyticsSummary);
    res.json(report);
  } catch (error) {
    res.status(500).json({
      error: error?.message || 'Failed to fetch Woo daily report.',
    });
  }
});

const COUPON_CACHE_MS = 6 * 60 * 60 * 1000;
let couponCache = null;

app.get('/api/woo/coupons', async (req, res) => {
  if (couponCache && Date.now() - couponCache.at < COUPON_CACHE_MS) {
    return res.json(couponCache.data);
  }
  try {
    const collected = [];
    let page = 1;
    let totalPages = 1;

    do {
      const url = buildWooUrl('coupons', { per_page: 100, page });
      const response = await fetch(url, { signal: AbortSignal.timeout(WOO_REQUEST_TIMEOUT_MS) });
      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({ error: `Woo coupons API failed (${response.status}): ${body}` });
      }
      const rows = await response.json();
      if (!Array.isArray(rows)) break;
      collected.push(...rows);
      totalPages = Number.parseInt(response.headers.get('x-wp-totalpages') || '1', 10) || 1;
      page += 1;
    } while (page <= totalPages);

    const mapped = collected.map((c) => {
      const meta = Array.isArray(c.meta_data) ? c.meta_data : [];
      const getMeta = (key) => meta.find((m) => m.key === key)?.value ?? null;
      const affiliateUserId = getMeta('wcu_select_coupon_user');
      const commissionRate = getMeta('wcu_text_coupon_commission')
        || String(getMeta('wcu_commission_message') || '').replace('%', '').trim() || null;
      return {
        id: c.id,
        code: String(c.code || '').toLowerCase().trim(),
        description: c.description || '',
        discountType: c.discount_type || '',
        amount: c.amount || '0',
        emailRestrictions: Array.isArray(c.email_restrictions) ? c.email_restrictions : [],
        affiliateUserId: affiliateUserId ? String(affiliateUserId) : null,
        commissionRate: commissionRate ? String(commissionRate) : null,
      };
    });
    couponCache = { at: Date.now(), data: mapped };
    res.json(mapped);
  } catch (error) {
    res.status(500).json({ error: error?.message || 'Failed to fetch coupons.' });
  }
});

app.get('/api/woo/affiliate-users', async (_req, res) => {
  try {
    const collected = [];
    let page = 1;
    let totalPages = 1;

    do {
      const url = buildWooUrl('customers', { per_page: 100, page, role: 'coupon_affiliate' });
      const response = await fetch(url, { signal: AbortSignal.timeout(WOO_REQUEST_TIMEOUT_MS) });
      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({ error: `Woo customers API failed (${response.status}): ${body}` });
      }
      const rows = await response.json();
      if (!Array.isArray(rows)) break;
      collected.push(...rows);
      totalPages = Number.parseInt(response.headers.get('x-wp-totalpages') || '1', 10) || 1;
      page += 1;
    } while (page <= totalPages);

    res.json(collected.map((u) => ({
      id: String(u.id),
      username: u.username || '',
      firstName: u.first_name || '',
      lastName: u.last_name || '',
      email: u.email || '',
      displayName: u.display_name || `${u.first_name || ''} ${u.last_name || ''}`.trim() || u.username || '',
    })));
  } catch (error) {
    res.status(500).json({ error: error?.message || 'Failed to fetch affiliate users.' });
  }
});

app.get('/api/woo/products', async (_req, res) => {
  try {
    const allProducts = [];
    let page = 1;
    const perPage = 100;
    while (true) {
      const url = buildWooUrl('products', {
        per_page: perPage,
        page,
        status: 'publish',
        _fields: 'id,name,regular_price,sale_price,categories,permalink,images',
      });
      const response = await fetch(url, { signal: AbortSignal.timeout(WOO_REQUEST_TIMEOUT_MS) });
      if (!response.ok) {
        const body = await response.text();
        return res.status(response.status).json({ error: `WooCommerce products error: ${body}` });
      }
      const batch = await response.json();
      if (!Array.isArray(batch) || batch.length === 0) break;
      if (page === 1) {
        console.log('\n========== FULL WOOCOMMERCE API RESPONSE (PAGE 1) ==========');
        console.log('Total products in batch:', batch.length);
        console.log('Full batch data:', JSON.stringify(batch, null, 2));
        console.log('========== END WOOCOMMERCE DATA ==========\n');
      }
      for (const p of batch) {
        const imageUrl = p.images?.[0]?.src || '';
        allProducts.push({
          id: p.id,
          name: p.name,
          regularPrice: p.regular_price || '',
          salePrice: p.sale_price || '',
          categories: (p.categories || []).map((c) => c.name),
          permalink: p.permalink || '',
          imageUrl: imageUrl,
        });
        // Debug: log products with and without images
        if (!imageUrl && allProducts.length <= 5) {
          console.log(`Product "${p.name}" - has images field:`, !!p.images, 'images array:', p.images);
        }
      }
      const total = parseInt(response.headers.get('x-wp-totalpages') || '1', 10) || 1;
      if (page >= total) break;
      page++;
    }
    res.json({ products: allProducts });
  } catch (error) {
    res.status(500).json({ error: error?.message || 'Failed to fetch products.' });
  }
});

app.post('/api/parse-pdf', upload.array('files'), async (req, res) => {
  if (!req.files || req.files.length === 0) {
    return res.status(400).json({ error: 'No files uploaded.' });
  }

  const results = await Promise.all(
    req.files.map(async (file) => {
      try {
        const fileBytes = new Uint8Array(
          file.buffer.buffer,
          file.buffer.byteOffset,
          file.buffer.byteLength
        );
        const pdf = await extractText(fileBytes, { mergePages: true });
        const text = Array.isArray(pdf.text) ? pdf.text.join('\n') : pdf.text ?? '';
        const fields = parseFields(text, file.originalname);
        return { filename: file.originalname, ...fields, error: null };
      } catch (err) {
        return {
          filename: file.originalname,
          searchCode: null,
          lot: null,
          product: null,
          coaLink: `${COA_BASE_URL}/${encodeURIComponent(file.originalname)}`,
          error: err.message || 'Failed to parse PDF.',
        };
      }
    })
  );

  res.json({ results });
});

// Temporary in-memory store for bulk import results (keyed by token)
const pendingImports = new Map();
let savedCoaSet = new Set();
const normalizeCoaCode = (value) => String(value || '').trim().toLowerCase();

// Called by the COA Lookup page whenever its Firestore saved list changes
app.post('/api/coa-saved-codes', (req, res) => {
  const { codes } = req.body || {};
  savedCoaSet = new Set(
    (Array.isArray(codes) ? codes : [])
      .map(normalizeCoaCode)
      .filter(Boolean)
  );
  res.json({ ok: true, count: savedCoaSet.size });
});

app.get('/api/coa-saved-codes', (_req, res) => {
  res.json({ ok: true, count: savedCoaSet.size, codes: Array.from(savedCoaSet) });
});

// Kovera Labs import — data comes pre-parsed from the DOM, no PDF fetching needed
app.post('/api/bulk-import-kovera', (req, res) => {
  const { rows } = req.body || {};
  if (!Array.isArray(rows) || rows.length === 0) {
    return res.status(400).json({ error: 'Provide a non-empty array of rows.' });
  }
  const filtered = rows.filter((r) => {
    const code = normalizeCoaCode(r.searchCode);
    return code && !savedCoaSet.has(code);
  });
  if (filtered.length === 0) {
    return res.json({ token: null, total: 0, skipped: rows.length });
  }
  const results = filtered.map(r => ({
    filename: r.searchCode,
    searchCode: r.searchCode,
    lot: r.lot || null,
    product: r.product || null,
    coaLink: r.coaLink || null,
    error: null,
  }));
  const token = Math.random().toString(36).slice(2);
  pendingImports.set(token, results);
  setTimeout(() => pendingImports.delete(token), 5 * 60 * 1000);
  res.json({ token, total: results.length, skipped: rows.length - filtered.length });
});

const fetchCoaMetadataForCodes = async (codes) => {
  const CONCURRENCY = 5;
  const results = [];
  for (let i = 0; i < codes.length; i += CONCURRENCY) {
    const batch = codes.slice(i, i + CONCURRENCY);
    const batchResults = await Promise.all(batch.map(async (rawCode) => {
      const code = String(rawCode || '').trim();
      const filename = `${code}.pdf`;
      const pdfUrl = `${COA_BASE_URL}/${encodeURIComponent(filename)}`;
      try {
        const pdfRes = await fetch(pdfUrl, { signal: AbortSignal.timeout(15000) });
        if (!pdfRes.ok) throw new Error(`HTTP ${pdfRes.status}`);
        const buf = await pdfRes.arrayBuffer();
        const fileBytes = new Uint8Array(buf);
        const pdf = await extractText(fileBytes, { mergePages: true });
        const text = Array.isArray(pdf.text) ? pdf.text.join('\n') : pdf.text ?? '';
        const fields = parseFields(text, filename);
        return { filename, ...fields, error: null };
      } catch (err) {
        return { filename, searchCode: code, lot: null, product: null, coaLink: pdfUrl, error: err.message };
      }
    }));
    results.push(...batchResults);
  }
  return results;
};

app.post('/api/bulk-import-coas', async (req, res) => {
  const { codes: rawCodes } = req.body || {};
  if (!Array.isArray(rawCodes) || rawCodes.length === 0) {
    return res.status(400).json({ error: 'Provide a non-empty array of COA codes.' });
  }
  const codes = rawCodes.filter((c) => {
    const code = normalizeCoaCode(c);
    return code && !savedCoaSet.has(code);
  });
  if (codes.length === 0) {
    return res.json({ token: null, total: 0, skipped: rawCodes.length });
  }

  const results = await fetchCoaMetadataForCodes(codes);

  const token = Math.random().toString(36).slice(2);
  pendingImports.set(token, results);
  setTimeout(() => pendingImports.delete(token), 5 * 60 * 1000); // expire after 5 min

  res.json({ token, total: results.length });
});

app.post('/api/refresh-coa-metadata', async (req, res) => {
  const { codes: rawCodes } = req.body || {};
  if (!Array.isArray(rawCodes) || rawCodes.length === 0) {
    return res.status(400).json({ error: 'Provide a non-empty array of COA codes.' });
  }

  const codes = rawCodes
    .map((code) => String(code || '').trim())
    .filter(Boolean);

  if (codes.length === 0) {
    return res.status(400).json({ error: 'No valid COA codes provided.' });
  }

  const results = await fetchCoaMetadataForCodes(codes);
  res.json({ total: results.length, results });
});

app.get('/api/bulk-import-results/:token', (req, res) => {
  const results = pendingImports.get(req.params.token);
  if (!results) return res.status(404).json({ error: 'Import token not found or expired.' });
  pendingImports.delete(req.params.token);
  res.json({ results });
});

// Pending token relay — queue tokens so multi-chunk imports are not dropped.
const pendingTokenQueue = [];
app.post('/api/import-ready', (req, res) => {
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (!token) {
    return res.status(400).json({ error: 'A non-empty token is required.' });
  }
  pendingTokenQueue.push(token);
  res.json({ ok: true, queued: pendingTokenQueue.length });
});
app.get('/api/import-ready', (req, res) => {
  const token = pendingTokenQueue.shift() ?? null;
  res.json({ token, queued: pendingTokenQueue.length });
});

const getPayPalAccessToken = async () => {
  if (!PAYPAL_CLIENT_ID || !PAYPAL_CLIENT_SECRET) {
    throw new Error('PayPal credentials missing. Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET in .env.');
  }
  const credentials = Buffer.from(`${PAYPAL_CLIENT_ID}:${PAYPAL_CLIENT_SECRET}`).toString('base64');
  const response = await fetch(`${PAYPAL_BASE_URL}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${credentials}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`PayPal auth failed (${response.status}): ${body}`);
  }
  const data = await response.json();
  return data.access_token;
};

app.post('/api/paypal/payout', async (req, res) => {
  try {
    const { payments, startDate, endDate } = req.body || {};
    if (!Array.isArray(payments) || payments.length === 0) {
      return res.status(400).json({ error: 'No payments provided.' });
    }

    const invalidRecipient = payments.find((p) => !p.paypalEmail || !p.amount || Number(p.amount) <= 0);
    if (invalidRecipient) {
      return res.status(400).json({ error: `Invalid payment entry for ${invalidRecipient.name || 'unknown'}: paypalEmail and a positive amount are required.` });
    }

    const accessToken = await getPayPalAccessToken();
    const batchId = `aff-${Date.now()}`;
    const period = startDate === endDate ? startDate : `${startDate} to ${endDate}`;

    const payload = {
      sender_batch_header: {
        sender_batch_id: batchId,
        email_subject: 'Your affiliate commission has arrived',
        email_message: `Your affiliate commission for ${period} has been sent. Thank you!`,
      },
      items: payments.map((p, i) => ({
        recipient_type: 'EMAIL',
        amount: { value: Number(p.amount).toFixed(2), currency: 'USD' },
        receiver: p.paypalEmail,
        note: `Commission for ${period}${p.couponCodes?.length ? ` — codes: ${p.couponCodes.join(', ')}` : ''}`,
        sender_item_id: `${batchId}-${i}`,
      })),
    };

    const response = await fetch(`${PAYPAL_BASE_URL}/v1/payments/payouts`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30000),
    });

    const data = await response.json();
    if (!response.ok) {
      return res.status(response.status).json({
        error: data?.message || 'PayPal payout request failed.',
        details: data,
      });
    }

    res.json({
      success: true,
      batchId: data.batch_header?.payout_batch_id || batchId,
      status: data.batch_header?.batch_status || 'PENDING',
    });
  } catch (error) {
    res.status(500).json({ error: error?.message || 'Payout failed.' });
  }
});

const SEVENTEEN_TRACK_API_KEY = process.env.SEVENTEEN_TRACK_API_KEY || '';

// Map carrier names → 17track carrier codes (outbound)
const CARRIER_CODES = {
  FedEx: 100003,
  UPS: 100002,
  USPS: 21051,
  DHL: 100016,
};

// Map 17track carrier codes → our carrier names (inbound)
const CARRIER_CODE_NAMES = {
  100003: 'FedEx',
  100002: 'UPS',
  21051:  'USPS',
  100016: 'DHL',
};

app.post('/api/17track/sync', async (req, res) => {
  try {
    if (!SEVENTEEN_TRACK_API_KEY) {
      return res.status(500).json({ error: '17track API key not configured.' });
    }
    const { trackingItems } = req.body || {};
    if (!Array.isArray(trackingItems) || trackingItems.length === 0) {
      return res.status(400).json({ error: 'No tracking numbers provided.' });
    }

    // Use locally-detected carrier as a hint so 17track can register ambiguous formats
    // (e.g. FedEx 87... numbers that fail without a hint). The response carrier field
    // is still used for correction — the hint only aids registration, not detection.
    const registerPayload = trackingItems.map(({ number, carrier }) => {
      const entry = { number };
      const code = CARRIER_CODES[carrier];
      if (code) entry.carrier = code;
      return entry;
    });

    // Register numbers — 17track queues a fetch from the carrier
    const regRes = await fetch('https://api.17track.net/track/v2.2/register', {
      method: 'POST',
      headers: { '17token': SEVENTEEN_TRACK_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(registerPayload),
      signal: AbortSignal.timeout(15000),
    });
    const regData = await regRes.json();
    console.log('[17track] register response:', JSON.stringify(regData?.data || regData, null, 2));

    // Brief wait so 17track can fetch fresh data for newly-registered numbers
    await new Promise((r) => setTimeout(r, 3000));

    // Query tracking info
    const infoRes = await fetch('https://api.17track.net/track/v2.2/gettrackinfo', {
      method: 'POST',
      headers: { '17token': SEVENTEEN_TRACK_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify(registerPayload),
      signal: AbortSignal.timeout(15000),
    });

    if (!infoRes.ok) {
      const text = await infoRes.text();
      return res.status(infoRes.status).json({ error: `17track API error: ${text}` });
    }

    const data = await infoRes.json();
    console.log('[17track] gettrackinfo response:', JSON.stringify(data?.data, null, 2));
    const accepted = data?.data?.accepted || [];
    const rejected = (data?.data?.rejected || []).map((r) => ({
      number: r.number,
      reason: r.error?.message || 'No data available',
    }));

    const isAscii = (s) => /^[\x00-\x7F]*$/.test(s);

    const results = accepted.map((item) => {
      const latestStatus = item.track_info?.latest_status?.status || '';
      const subStatus = item.track_info?.latest_status?.sub_status || '';
      const isDelivered = latestStatus === 'Delivered';
      const latestEvent = item.track_info?.latest_event;
      const rawDesc = latestEvent?.description || '';
      const KNOWN_STATUSES = new Set(['Delivered','InTransit','OutForDelivery','InfoReceived','FailedAttempt','Exception','Expired','NotFound']);
      const latestDesc = KNOWN_STATUSES.has(latestStatus) ? latestStatus : (rawDesc && isAscii(rawDesc) ? rawDesc : latestStatus);
      const detectedCarrier = CARRIER_CODE_NAMES[item.carrier] || null;

      const addr = item.track_info?.shipping_info?.recipient_address;
      const destination = addr
        ? [addr.city, addr.state, addr.country].filter(Boolean).join(', ')
        : null;

      const rawLocation = latestEvent?.location || '';
      const currentLocation = rawLocation && isAscii(rawLocation) ? rawLocation : null;

      const lastUpdated = latestEvent?.time_iso || null;
      const deliveryDate = isDelivered ? (lastUpdated || null) : null;

      const timeMetrics = item.track_info?.time_metrics;
      const estFrom = timeMetrics?.estimated_delivery_date?.from || null;
      const estTo = timeMetrics?.estimated_delivery_date?.to || null;
      const estimatedDelivery = !isDelivered ? (estTo || estFrom || null) : null;

      return {
        number: item.number,
        isDelivered,
        status: latestStatus,
        subStatus,
        latestDesc,
        detectedCarrier,
        destination,
        currentLocation,
        lastUpdated,
        deliveryDate,
        estimatedDelivery,
      };
    });

    res.json({ results, rejected });
  } catch (error) {
    res.status(500).json({ error: error?.message || '17track sync failed.' });
  }
});

app.listen(PORT, () => {
  console.log(`API server running at http://localhost:${PORT}`);
  console.log(`Allowed browser origins: ${ALLOWED_ORIGINS.join(', ') || '(none)'}`);
});
