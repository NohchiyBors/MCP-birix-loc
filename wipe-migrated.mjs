// Удаляет все smart-счета (entityTypeId=31) с xmlId='invoice-*'.
// Те, что не наши (без префикса invoice-) — не трогает. Старые crm.invoice не трогаются.
// Token-refresh + retry на rate-limit/network errors.
import { readFileSync, writeFileSync } from 'node:fs';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ENTITY_TYPE_ID = 31;
const THROTTLE_MS = 300;
const MAX_RETRIES = 5;

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); console.log(s); out.push(s); };
const flush = () => writeFileSync('wipe-output.txt', out.join('\n'), 'utf8');

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter(l => l && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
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
  log('  [refresh] обновляю access_token...');
  const params = new URLSearchParams({
    grant_type: 'refresh_token',
    client_id: env.BITRIX24_CLIENT_ID,
    client_secret: env.BITRIX24_CLIENT_SECRET,
    refresh_token: t.refresh_token,
  });
  const r = await fetch(`https://oauth.bitrix.info/oauth/token/?${params}`, { method: 'POST' });
  const j = await r.json();
  if (!j.access_token) throw new Error('refresh failed');
  t = { ...j, expires_at: Date.now() + j.expires_in * 1000 };
  saveTokens(t);
  log('  [refresh] ok');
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
        if (attempt < MAX_RETRIES) { await sleep(backoff); backoff *= 2; continue; }
      }
      return json;
    } catch (e) {
      if (attempt < MAX_RETRIES) {
        log(`  [retry] ${e.code || e.message}, backoff ${backoff}ms`);
        await sleep(backoff); backoff *= 2; continue;
      }
      throw e;
    }
  }
}

log('=== Wipe migrated smart-invoices (xmlId="invoice-*") ===');
log('');

// Fetch ALL migrated smart-invoices
log('[1/2] Fetching list of migrated smart-invoices...');
const targets = [];
for (let start = 0; start < 50000; start += 50) {
  const r = await call('crm.item.list', {
    entityTypeId: ENTITY_TYPE_ID,
    filter: { '%xmlId': 'invoice-' },
    select: ['id', 'xmlId'],
    start,
  });
  if (r.error) { log('FATAL fetch:', r.error_description); flush(); process.exit(1); }
  const items = r.result?.items || [];
  // strict filter: xmlId starts with "invoice-"
  for (const it of items) if (String(it.xmlId).startsWith('invoice-')) targets.push(it);
  if (items.length < 50) break;
}
log(`  Targets: ${targets.length}`);
log('');

if (targets.length === 0) { log('Nothing to delete.'); flush(); process.exit(0); }

// Delete each
log('[2/2] Deleting...');
let ok = 0, fail = 0;
for (const it of targets) {
  const r = await call('crm.item.delete', { entityTypeId: ENTITY_TYPE_ID, id: it.id });
  if (r.error) {
    fail++;
    log(`  ✗ ${it.id} (${it.xmlId}): ${r.error_description}`);
  } else {
    ok++;
    if (ok % 25 === 0) { log(`  ✓ ${ok}/${targets.length} deleted (${it.id})`); flush(); }
  }
  await sleep(THROTTLE_MS);
}

log('');
log(`Done. Deleted: ${ok}, Failed: ${fail}, Total targets: ${targets.length}`);
flush();
