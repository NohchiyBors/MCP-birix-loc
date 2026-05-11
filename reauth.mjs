// Запускает OAuth-flow (браузер + callback на 3000), сохраняет .tokens.json и выходит.
// Не поднимает MCP-транспорт. Использует ту же логику, что dist/auth/oauth.js.
import { readFileSync, existsSync, copyFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { resolve } from 'node:path';

// Загрузка .env вручную (без зависимости от dotenv)
for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  if (!line || line.trimStart().startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i < 0) continue;
  const k = line.slice(0, i).trim();
  const v = line.slice(i + 1).trim();
  if (k && process.env[k] === undefined) process.env[k] = v;
}

const { initAuth, stopAuth, getAccessToken } = await import('./dist/auth/oauth.js');

console.log('OAuth flow starts. Browser will open. Подтверди разрешения в окне Bitrix24.');
await initAuth();
const tk = await getAccessToken();
console.log('OK. Token prefix:', tk.slice(0, 12), '... suffix:', tk.slice(-6));
stopAuth();

// После успешного OAuth: дублируем токен в shared .tokens.json,
// чтобы Cowork/Claude Desktop MCP-конфиг с TOKENS_FILE=.tokens.json сразу подхватил
// новый токен без ручного копирования.
// Источник = тот файл, куда oauth.ts реально записал
// (TOKENS_FILE из env, иначе .tokens-<hostname>.json по дефолту token-store).
const sourceTokenFile = resolve(process.env.TOKENS_FILE || `.tokens-${hostname()}.json`);
const sharedTokenFile = resolve('.tokens.json');
if (sourceTokenFile !== sharedTokenFile) {
  if (existsSync(sourceTokenFile)) {
    copyFileSync(sourceTokenFile, sharedTokenFile);
    console.log(`Mirror: ${sourceTokenFile}  ->  ${sharedTokenFile}`);
  } else {
    console.warn(`WARN: source token file not found: ${sourceTokenFile} — shared .tokens.json не обновлён`);
  }
} else {
  console.log('No mirror needed (TOKENS_FILE already points at .tokens.json)');
}

process.exit(0);
