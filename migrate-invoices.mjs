// Миграция всех счетов 2026 из crm.invoice в crm.item entityTypeId=31.
// — расшифровывает .tokens.json
// — забирает все счета, забирает уже мигрированные (по xmlId=invoice-*) → дедуп
// — sequential add с throttle 200мс на запрос
// — пишет migration-output.txt с таблицей и ошибками
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const STATUS_MAP = {
  N: 'DT31_2:N',
  S: 'DT31_2:S',
  A: 'DT31_2:S',
  K: 'DT31_2:S',
  M: 'DT31_2:D',
  P: 'DT31_2:P',
  D: 'DT31_2:D',
};

const STATUS_NAME = {
  N: 'Черновик', S: 'Отправлен', A: 'Подтверждён', K: 'Предоплата',
  M: 'Возврат', P: 'Оплачен', D: 'Отклонён',
};

const YEAR = parseInt(process.env.YEAR || '2026', 10);
const YEAR_FILTER = { '>=DATE_INSERT': `${YEAR}-01-01`, '<DATE_INSERT': `${YEAR + 1}-01-01` };
const ENTITY_TYPE_ID = 31;
const CATEGORY_ID = 2;
const THROTTLE_MS = 500;
const MAX_RETRIES = 5;

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); out.push(s); };
const flush = () => writeFileSync('migration-output.txt', out.join('\n'), 'utf8');

// ── 1. tokens ────────────────────────────────────────────────────────────────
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
  if (!j.access_token) {
    log('  [refresh] FATAL:', JSON.stringify(j));
    throw new Error('Token refresh failed');
  }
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
      if (attempt < MAX_RETRIES) {
        log(`  [retry] network error: ${e.code || e.message}, attempt ${attempt + 1}, ждём ${backoff}мс`);
        await sleep(backoff); backoff *= 2; continue;
      }
      throw e;
    }
  }
}

log('=== Migrate crm.invoice → crm.item (entityTypeId=31) ===');
log(`Period: ${YEAR}-01-01 .. ${YEAR + 1}-01-01`);
log('Endpoint:', t.client_endpoint);
log('');

// ── 2. fetch all old invoices (paginated) ────────────────────────────────────
log('[1/4] Fetching old invoices (crm.invoice)...');
const oldInvoices = [];
const SELECT_OLD = ['ID','ORDER_TOPIC','PRICE','CURRENCY','STATUS_ID','DATE_BILL','DATE_INSERT','DATE_PAY_BEFORE','RESPONSIBLE_ID','UF_COMPANY_ID','UF_CONTACT_ID','UF_MYCOMPANY_ID','UF_DEAL_ID','UF_QUOTE_ID','ACCOUNT_NUMBER','COMMENTS','XML_ID'];
for (let start = 0; start < 10000; start += 50) {
  // ASC по DATE_INSERT — чтобы старейший счёт получил smart ID младше всех
  // (важно для мобильного UI Bitrix, где сортировка только по ID).
  const r = await call('crm.invoice.list', { filter: YEAR_FILTER, select: SELECT_OLD, order: { DATE_INSERT: 'ASC' }, start });
  if (r.error) { log('FATAL fetch:', r.error_description); flush(); process.exit(1); }
  const items = r.result || [];
  oldInvoices.push(...items);
  if (items.length < 50) break;
}
log(`  Found ${oldInvoices.length} old invoices`);
log('');

// ── 3. fetch existing migrated (smart-invoice, xmlId LIKE invoice-%) ─────────
log('[2/4] Checking already-migrated (xmlId starts with "invoice-")...');
const migrated = new Set();
for (let start = 0; start < 5000; start += 50) {
  const r = await call('crm.item.list', {
    entityTypeId: ENTITY_TYPE_ID,
    filter: { '%xmlId': 'invoice-' },
    select: ['id', 'xmlId'],
    start,
  });
  if (r.error) { log('FATAL fetch smart:', r.error_description); flush(); process.exit(1); }
  const items = r.result?.items || [];
  for (const it of items) {
    const m = String(it.xmlId || '').match(/^invoice-(\d+)$/);
    if (m) migrated.add(m[1]);
  }
  if (items.length < 50) break;
}
log(`  Already migrated: ${migrated.size}`);
log('');

// ── 4. migrate the rest ──────────────────────────────────────────────────────
const todo = oldInvoices.filter(inv => !migrated.has(String(inv.ID)));
log(`[3/4] To migrate: ${todo.length}`);
log('');

const results = [];
let done = 0, fail = 0;
for (const inv of todo) {
  const fields = {
    title: inv.ORDER_TOPIC || `Счёт #${inv.ID}`,
    opportunity: parseFloat(inv.PRICE || '0'),
    currencyId: inv.CURRENCY || 'KZT',
    stageId: STATUS_MAP[inv.STATUS_ID] || 'DT31_2:N',
    categoryId: CATEGORY_ID,
    accountNumber: 'MIG-' + inv.ID,
    xmlId: 'invoice-' + inv.ID,
  };
  if (inv.DATE_BILL) fields.begindate = inv.DATE_BILL;
  if (inv.RESPONSIBLE_ID) fields.assignedById = parseInt(inv.RESPONSIBLE_ID);
  if (inv.UF_COMPANY_ID && inv.UF_COMPANY_ID !== '0') fields.companyId = parseInt(inv.UF_COMPANY_ID);
  if (inv.UF_CONTACT_ID && inv.UF_CONTACT_ID !== '0') fields.contactId = parseInt(inv.UF_CONTACT_ID);
  if (inv.UF_MYCOMPANY_ID && inv.UF_MYCOMPANY_ID !== '0') fields.mycompanyId = parseInt(inv.UF_MYCOMPANY_ID);
  if (inv.UF_DEAL_ID && inv.UF_DEAL_ID !== '0') fields.parentId2 = parseInt(inv.UF_DEAL_ID);
  if (inv.UF_QUOTE_ID && inv.UF_QUOTE_ID !== '0') fields.parentId7 = parseInt(inv.UF_QUOTE_ID);

  const trail = `Мигрировано из crm.invoice ID ${inv.ID}. Оригинал создан ${inv.DATE_INSERT}, статус ${inv.STATUS_ID} (${STATUS_NAME[inv.STATUS_ID] || '?'}). XML_ID оригинала: ${inv.XML_ID}.`;
  fields.comments = inv.COMMENTS ? `${inv.COMMENTS}\n\n---\n${trail}` : trail;

  try {
    const r = await call('crm.item.add', { entityTypeId: ENTITY_TYPE_ID, fields });
    if (r.error) {
      fail++;
      results.push({ old: inv.ID, error: r.error_description });
      log(`  ✗ ${inv.ID} ← ${r.error_description}`);
    } else {
      done++;
      results.push({ old: inv.ID, new: r.result?.item?.id, sum: fields.opportunity, status: inv.STATUS_ID });
      log(`  ✓ ${inv.ID} → ${r.result?.item?.id} (${fields.opportunity} ${fields.currencyId}, ${inv.STATUS_ID}→${fields.stageId})`);
    }
  } catch (e) {
    fail++;
    results.push({ old: inv.ID, error: e.message });
    log(`  ✗ ${inv.ID} ← ${e.message}`);
  }
  await sleep(THROTTLE_MS);
  if ((done + fail) % 20 === 0) flush(); // periodic save
}

log('');
log(`[4/4] Done: ${done} ok, ${fail} failed, ${migrated.size} skipped (already there)`);
log('');
log('Total in 2026: ' + oldInvoices.length + ' old invoices, ' + (migrated.size + done) + ' migrated to smart');
flush();
