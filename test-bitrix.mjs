// Probe-скрипт: расшифровывает .tokens.json, дёргает REST asco.bitrix24.kz,
// пишет результат в test-bitrix-output.txt (UTF-8). Не требует http-транспорта MCP.
import { readFileSync, writeFileSync } from 'node:fs';
import { createDecipheriv } from 'node:crypto';

const env = Object.fromEntries(
  readFileSync('.env', 'utf8').split(/\r?\n/)
    .filter(l => l && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
    .filter(([k]) => k)
);

const key = Buffer.from(env.TOKENS_ENCRYPTION_KEY, 'hex');
const enc = readFileSync(env.TOKENS_FILE || '.tokens.json', 'utf8').trim();
const buf = Buffer.from(enc, 'base64');
const d = createDecipheriv('aes-256-gcm', key, buf.subarray(0, 12));
d.setAuthTag(buf.subarray(12, 28));
const t = JSON.parse(d.update(buf.subarray(28), undefined, 'utf8') + d.final('utf8'));

async function call(method, params = {}) {
  const url = new URL(method, t.client_endpoint);
  url.searchParams.set('auth', t.access_token);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  const r = await fetch(url, { method: 'POST' });
  const json = await r.json();
  return { status: r.status, ...json };
}

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x, null, 2)).join(' '); console.log(s); out.push(s); };

log('=== Bitrix24 REST probe ===');
log('endpoint:', t.client_endpoint);
log('user_id:', t.user_id, 'member_id:', t.member_id);
log('expires_at:', new Date(t.expires_at).toISOString(), '(' + Math.round((t.expires_at - Date.now()) / 1000) + ' sec left)');
log('');

const probes = [
  ['profile', {}],
  ['app.info', {}],
  ['user.current', {}],
  ['department.get', {}],
  ['scope', {}],
  ['crm.lead.list', { 'select[0]': 'ID', 'select[1]': 'TITLE', start: 0 }],
  ['crm.deal.list', { 'select[0]': 'ID', 'select[1]': 'TITLE', start: 0 }],
  ['crm.contact.list', { 'select[0]': 'ID', 'select[1]': 'NAME', start: 0 }],
  ['crm.company.list', { 'select[0]': 'ID', 'select[1]': 'TITLE', start: 0 }],
  ['tasks.task.list', { 'select[0]': 'ID', 'select[1]': 'TITLE' }],
  ['catalog.section.list', {}],
  ['im.recent.list', {}],
  ['bizproc.workflow.template.list', {}],
];

for (const [m, p] of probes) {
  try {
    const r = await call(m, p);
    if (r.error) {
      log('[FAIL]', m, '→', r.error, r.error_description ?? '');
    } else {
      let summary;
      if (Array.isArray(r.result)) summary = `array(${r.result.length}) first=${JSON.stringify(r.result[0] ?? null).slice(0, 120)}`;
      else if (r.result && typeof r.result === 'object' && 'items' in r.result) summary = `items(${r.result.items?.length ?? 0})`;
      else summary = JSON.stringify(r.result).slice(0, 200);
      log('[OK]  ', m, '→', summary, r.total != null ? `total=${r.total}` : '');
    }
  } catch (e) {
    log('[ERR] ', m, '→', e.message);
  }
}

writeFileSync('test-bitrix-output.txt', out.join('\n'), 'utf8');
log('');
log('--- saved to test-bitrix-output.txt ---');
