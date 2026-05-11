// Безопасно дописывает [mcp_servers.bitrix24] в %USERPROFILE%/.codex/config.toml.
// — создаёт файл, если его нет
// — делает backup перед правкой
// — не дублирует, если bitrix24 уже настроен
// — лог в install-codex-output.txt
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

const USERPROFILE = process.env.USERPROFILE || process.env.HOME || '';
const CFG_DIR = join(USERPROFILE, '.codex');
const CFG_PATH = join(CFG_DIR, 'config.toml');
const BACKUP_PATH = join(CFG_DIR, 'config.toml.backup');
const PROJECT_DIR = resolve(process.cwd());
const SERVER_PATH = join(PROJECT_DIR, 'dist', 'index.js');

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x, null, 2)).join(' '); console.log(s); out.push(s); };
const die = (msg) => { log('FATAL:', msg); writeFileSync('install-codex-output.txt', out.join('\n'), 'utf8'); process.exit(1); };

log('=== install bitrix24 into Codex CLI config ===');
log('config:', CFG_PATH);
log('server:', SERVER_PATH);
log('');

if (!existsSync(SERVER_PATH)) die(`dist/index.js не найден: ${SERVER_PATH}. Сначала npm run build.`);
if (!existsSync(CFG_DIR)) {
  log('Папка .codex не существует, создаю:', CFG_DIR);
  mkdirSync(CFG_DIR, { recursive: true });
}

let existing = '';
if (existsSync(CFG_PATH)) {
  existing = readFileSync(CFG_PATH, 'utf8');
  copyFileSync(CFG_PATH, BACKUP_PATH);
  log('Существующий config.toml прочитан, backup:', BACKUP_PATH);
} else {
  log('config.toml не существует, создам новый.');
}

if (/^\s*\[mcp_servers\.bitrix24\]\s*$/m.test(existing)) {
  log('');
  log('!!! [mcp_servers.bitrix24] уже есть в config.toml — НИЧЕГО не меняю.');
  log('Если нужно перенастроить — открой файл вручную и удали старый блок,');
  log('или удали backup и запусти install-codex.bat ещё раз.');
  writeFileSync('install-codex-output.txt', out.join('\n'), 'utf8');
  process.exit(0);
}

const argsArr = SERVER_PATH;
const cwd = PROJECT_DIR;

// TOML literal strings (одинарные кавычки) - бэкслэши не экранируются
const block = `
[mcp_servers.bitrix24]
command = "node"
args = ['${argsArr}']
cwd = '${cwd}'

[mcp_servers.bitrix24.env]
MCP_TRANSPORT = "stdio"
`;

const newContent = (existing.endsWith('\n') || existing === '' ? existing : existing + '\n') + block;
writeFileSync(CFG_PATH, newContent, 'utf8');

log('');
log('Добавлен блок:');
log(block.trimStart());

log('Готово. Закрой все окна Codex и запусти заново.');
log('Проверка: в новой сессии Codex /mcp list или меню MCP покажет bitrix24 с 54 инструментами.');

writeFileSync('install-codex-output.txt', out.join('\n'), 'utf8');
