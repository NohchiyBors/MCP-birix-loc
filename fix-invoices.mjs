// Корректировка уже мигрированных smart-счетов:
// — closedate = begindate + 10 дней (вместо auto +7 от Bitrix)
// — stageId с учётом новых стадий: A→DT31_2:1 (Без предоплаты), K→DT31_2:2 (Оплачен частично)
// Прочие маппинги без изменений. Обновляет ТОЛЬКО те поля, что реально изменились.
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const STATUS_MAP_NEW = {
  N: 'DT31_2:N',  // Черновик   → Новый
  S: 'DT31_2:S',  // Отправлено → Отправлен клиенту
  A: 'DT31_2:3',  // Потвержден → Потвержден ✨ (точное совпадение названия)
  K: 'DT31_2:2',  // Предоплата → Оплачен частично
  M: 'DT31_2:4',  // Возврат CP → Возврат ✨ (точное совпадение названия)
  P: 'DT31_2:P',  // Оплочен    → Оплачен
  D: 'DT31_2:D',  // Отклонен   → Не оплачен
};

const YEAR = parseInt(process.env.YEAR || '2026', 10);
const ENTITY_TYPE_ID = 31;
const THROTTLE_MS = 500;
const PAY_DAYS = 10;
const MAX_RETRIES = 5;

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); out.push(s); };
const flush = () => writeFileSync('fix-output.txt', out.join('\n'), 'utf8');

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
      if (attempt < MAX_RETRIES) {
        log(`  [retry] network error: ${e.code || e.message}, attempt ${attempt + 1}, ждём ${backoff}мс`);
        await sleep(backoff); backoff *= 2; continue;
      }
      throw e;
    }
  }
}

log('=== Fix smart-invoices: closedate +10d, stageId remap ===');
log(`PAY_DAYS=${PAY_DAYS}`);
log('Status map: ' + Object.entries(STATUS_MAP_NEW).map(([k,v]) => `${k}→${v}`).join(', '));
log('');

// ── 1. fetch old invoices for STATUS_ID lookup ───────────────────────────────
log(`[1/3] Fetching old crm.invoice (year ${YEAR}: ID, STATUS_ID, DATE_BILL)...`);
const oldByID = new Map();
for (let start = 0; start < 10000; start += 50) {
  const r = await call('crm.invoice.list', {
    filter: { '>=DATE_INSERT': `${YEAR}-01-01`, '<DATE_INSERT': `${YEAR + 1}-01-01` },
    select: ['ID', 'STATUS_ID', 'DATE_BILL'],
    start,
  });
  if (r.error) { log('FATAL old fetch:', r.error_description); flush(); process.exit(1); }
  const items = r.result || [];
  for (const it of items) oldByID.set(String(it.ID), { status: it.STATUS_ID, bill: it.DATE_BILL });
  if (items.length < 50) break;
}
log(`  Old invoices: ${oldByID.size}`);
log('');

// ── 2. fetch smart-invoices with xmlId starting "invoice-" ───────────────────
log('[2/3] Fetching smart-invoices (xmlId starts "invoice-")...');
const smarts = [];
for (let start = 0; start < 5000; start += 50) {
  const r = await call('crm.item.list', {
    entityTypeId: ENTITY_TYPE_ID,
    filter: { '%xmlId': 'invoice-' },
    select: ['id', 'xmlId', 'stageId', 'begindate', 'closedate'],
    start,
  });
  if (r.error) { log('FATAL smart fetch:', r.error_description); flush(); process.exit(1); }
  const items = r.result?.items || [];
  smarts.push(...items);
  if (items.length < 50) break;
}
log(`  Smart-invoices: ${smarts.length}`);
log('');

// ── 3. update each ───────────────────────────────────────────────────────────
log('[3/3] Updating...');
let updated = 0, noop = 0, fail = 0, missing = 0;
for (const s of smarts) {
  const m = String(s.xmlId).match(/^invoice-(\d+)$/);
  if (!m) { missing++; continue; }
  const oldID = m[1];
  const old = oldByID.get(oldID);
  if (!old) { missing++; log(`  ? skip ${s.id} (xmlId ${s.xmlId} - old not found)`); continue; }

  // computed values
  const wantStage = STATUS_MAP_NEW[old.status] || 'DT31_2:N';
  let wantClose = null;
  if (s.begindate) {
    const dt = new Date(s.begindate);
    dt.setDate(dt.getDate() + PAY_DAYS);
    wantClose = dt.toISOString();
  }

  // current values
  const curStage = s.stageId;
  const curClose = s.closedate ? new Date(s.closedate).toISOString() : null;

  const fields = {};
  if (curStage !== wantStage) fields.stageId = wantStage;
  if (wantClose && curClose !== wantClose) fields.closedate = wantClose;

  if (Object.keys(fields).length === 0) {
    noop++;
    continue;
  }

  try {
    const r = await call('crm.item.update', { entityTypeId: ENTITY_TYPE_ID, id: s.id, fields });
    if (r.error) {
      fail++;
      log(`  ✗ ${s.id} (old ${oldID}, status ${old.status}): ${r.error_description}`);
    } else {
      updated++;
      const changes = Object.keys(fields).map(k => `${k}=${fields[k]}`).join(' ');
      log(`  ✓ ${s.id} (old ${oldID}, ${old.status}): ${changes}`);
    }
  } catch (e) {
    fail++;
    log(`  ✗ ${s.id}: ${e.message}`);
  }
  await sleep(THROTTLE_MS);
  if ((updated + fail) % 25 === 0) flush();
}

log('');
log(`Done. Updated: ${updated}, no-op: ${noop}, failed: ${fail}, missing-pair: ${missing}`);
flush();
