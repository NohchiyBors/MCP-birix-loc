// Перенос PRODUCT_ROWS из старых crm.invoice в smart-invoices.
// — для каждого smart-счёта (xmlId='invoice-N')
// — забирает оригинал crm.invoice.get(N), читает PRODUCT_ROWS
// — если в smart-счёте позиций уже есть — пропускает (идемпотентность)
// — иначе кладёт через crm.item.productrow.set
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ENTITY_TYPE_ID = 31;
const OWNER_TYPE = 'SI'; // Smart Invoice
const THROTTLE_MS = 500;
const MAX_RETRIES = 5;

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); out.push(s); };
const flush = () => writeFileSync('migrate-products-output.txt', out.join('\n'), 'utf8');

// ── tokens ───────────────────────────────────────────────────────────────────
const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter(l => l && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0,i).trim(), l.slice(i+1).trim()]; })
    .filter(([k]) => k)
);
const key = Buffer.from(env.TOKENS_ENCRYPTION_KEY, 'hex');
const TOKENS_PATH = env.TOKENS_FILE || '.tokens.json';

function loadTokens() {
  const enc = readFileSync(TOKENS_PATH, 'utf8').trim();
  const buf = Buffer.from(enc, 'base64');
  const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(d.update(buf.subarray(28), undefined, 'utf8') + d.final('utf8'));
}
function saveTokens(tk) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([c.update(JSON.stringify(tk, null, 2), 'utf8'), c.final()]);
  const tag = c.getAuthTag();
  writeFileSync(TOKENS_PATH, Buffer.concat([iv, tag, enc]).toString('base64'), 'utf8');
}

let t = loadTokens();
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function refreshTokensIfNeeded() {
  if (t.expires_at - Date.now() > 60_000) return;
  log('  [refresh] access_token истекает, обновляю...');
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: env.BITRIX24_CLIENT_ID,
    client_secret: env.BITRIX24_CLIENT_SECRET,
    refresh_token: t.refresh_token,
  });
  const r = await fetch(`https://oauth.bitrix.info/oauth/token/?${params}`, { method: 'POST' });
  const j = await r.json();
  if (!j.access_token) { log('  [refresh] FATAL:', JSON.stringify(j)); throw new Error('Token refresh failed'); }
  t = { ...j, expires_at: Date.now() + j.expires_in * 1000 };
  saveTokens(t);
  log('  [refresh] OK, новый токен сохранён.');
}

async function call(method, params = {}) {
  await refreshTokensIfNeeded();
  let backoff = 1000;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const url = new URL(method, t.client_endpoint);
      url.searchParams.set('auth', t.access_token);
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params),
      });
      const json = await r.json();
      if (json.error_description === 'Too many requests' || json.error === 'OPERATION_TIME_LIMIT' || json.error === 'QUERY_LIMIT_EXCEEDED') {
        if (attempt < MAX_RETRIES) {
          log(`  [retry] rate-limit, attempt ${attempt + 1}, ждём ${backoff}мс`);
          await sleep(backoff); backoff *= 2; continue;
        }
      }
      return json;
    } catch (e) {
      // network error (TLS/socket closed / fetch failed) — retry
      if (attempt < MAX_RETRIES) {
        log(`  [retry] network error: ${e.code || e.message}, attempt ${attempt + 1}, ждём ${backoff}мс`);
        await sleep(backoff); backoff *= 2; continue;
      }
      throw e;
    }
  }
}

log('=== Migrate PRODUCT_ROWS: crm.invoice → smart-invoice ===');
log('');

// ── 1. fetch smart-invoices ──────────────────────────────────────────────────
log('[1/3] Fetching smart-invoices (xmlId starts "invoice-")...');
const smarts = [];
for (let start = 0; start < 5000; start += 50) {
  const r = await call('crm.item.list', {
    entityTypeId: ENTITY_TYPE_ID,
    filter: { '%xmlId': 'invoice-' },
    select: ['id', 'xmlId'],
    start,
  });
  if (r.error) { log('FATAL:', r.error_description); flush(); process.exit(1); }
  const items = r.result?.items || [];
  smarts.push(...items);
  if (items.length < 50) break;
}
log(`  Smart-invoices found: ${smarts.length}`);
log('');

// ── 2. process each ──────────────────────────────────────────────────────────
log('[2/3] Migrating product rows...');
let okCount = 0, skipCount = 0, emptyCount = 0, failCount = 0;
let totalRows = 0;

for (const s of smarts) {
  const m = String(s.xmlId).match(/^invoice-(\d+)$/);
  if (!m) { skipCount++; continue; }
  const oldID = m[1];

  // 2a. check if smart already has rows (Bitrix требует '=ownerType' и '=ownerId' с префиксом '=' внутри filter)
  const existing = await call('crm.item.productrow.list', {
    filter: { '=ownerType': OWNER_TYPE, '=ownerId': s.id },
    select: ['id'],
  });
  if (existing.error) {
    failCount++;
    log(`  ✗ ${s.id} (old ${oldID}): list failed: ${existing.error_description}`);
    await sleep(THROTTLE_MS);
    continue;
  }
  const haveRows = (existing.result?.productRows || []).length;
  if (haveRows > 0) {
    skipCount++;
    log(`  ↷ ${s.id} (old ${oldID}): уже ${haveRows} позиций — пропуск`);
    await sleep(THROTTLE_MS);
    continue;
  }

  // 2b. fetch old invoice with rows
  const oldR = await call('crm.invoice.get', { id: parseInt(oldID) });
  if (oldR.error) {
    failCount++;
    log(`  ✗ ${s.id} (old ${oldID}): old fetch failed: ${oldR.error_description}`);
    await sleep(THROTTLE_MS);
    continue;
  }
  const rows = oldR.result?.PRODUCT_ROWS || [];
  if (rows.length === 0) {
    emptyCount++;
    log(`  · ${s.id} (old ${oldID}): у оригинала нет PRODUCT_ROWS`);
    await sleep(THROTTLE_MS);
    continue;
  }

  // 2c. map rows
  const productRows = rows.map(r => ({
    ownerType: OWNER_TYPE,
    ownerId: s.id,
    productId: parseInt(r.PRODUCT_ID) || 0,
    productName: r.PRODUCT_NAME || '',
    price: parseFloat(r.PRICE) || 0,
    quantity: parseFloat(r.QUANTITY) || 1,
    discountTypeId: 1, // 1 = monetary
    discountRate: 0,
    discountSum: parseFloat(r.DISCOUNT_PRICE) || 0,
    taxRate: parseFloat(r.VAT_RATE) ? parseFloat(r.VAT_RATE) * 100 : 0,
    taxIncluded: r.VAT_INCLUDED || 'N',
    measureCode: parseInt(r.MEASURE_CODE) || 796,
    measureName: r.MEASURE_NAME || 'шт',
    xmlId: r.PRODUCT_XML_ID || '',
    customized: r.CUSTOMIZED || 'N',
  }));

  // 2d. set rows on smart-invoice
  const setR = await call('crm.item.productrow.set', {
    ownerType: OWNER_TYPE,
    ownerId: s.id,
    productRows,
  });
  if (setR.error) {
    failCount++;
    log(`  ✗ ${s.id} (old ${oldID}): set failed: ${setR.error_description}`);
  } else {
    okCount++;
    totalRows += productRows.length;
    log(`  ✓ ${s.id} (old ${oldID}): добавлено ${productRows.length} позиций`);
  }
  await sleep(THROTTLE_MS);
  if ((okCount + failCount) % 20 === 0) flush();
}

log('');
log(`[3/3] Done.`);
log(`  Migrated: ${okCount} smart-invoices, ${totalRows} rows total`);
log(`  Skipped (already had rows): ${skipCount}`);
log(`  Empty (no rows in original): ${emptyCount}`);
log(`  Failed: ${failCount}`);
flush();
