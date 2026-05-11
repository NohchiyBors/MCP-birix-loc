// Безопасно дописывает bitrix24 в claude_desktop_config.json:
// — читает существующий конфиг, делает .backup перед записью, добавляет/обновляет ключ mcpServers.bitrix24
// — не затирает другие mcpServers
// — пишет результат в install-output.txt (UTF-8)
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const CONFIG_DIR = join(process.env.APPDATA || '', 'Claude');
const CONFIG_PATH = join(CONFIG_DIR, 'claude_desktop_config.json');
const BACKUP_PATH = join(CONFIG_DIR, 'claude_desktop_config.backup.json');
const PROJECT_DIR = resolve(process.cwd());
const SERVER_PATH = join(PROJECT_DIR, 'dist', 'index.js');

const out = [];
const log = (...a) => { const s = a.map(x => typeof x === 'string' ? x : JSON.stringify(x, null, 2)).join(' '); console.log(s); out.push(s); };
const die = (msg) => { log('FATAL:', msg); writeFileSync('install-output.txt', out.join('\n'), 'utf8'); process.exit(1); };

log('=== install bitrix24 into Claude Desktop config ===');
log('config:', CONFIG_PATH);
log('server:', SERVER_PATH);
log('');

if (!existsSync(SERVER_PATH)) die(`dist/index.js не найден: ${SERVER_PATH}. Сначала npm run build.`);
if (!existsSync(CONFIG_DIR)) {
  log('Папка не существует, создаю:', CONFIG_DIR);
  mkdirSync(CONFIG_DIR, { recursive: true });
}

let config = { mcpServers: {} };
if (existsSync(CONFIG_PATH)) {
  try {
    config = JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
    log('Существующий конфиг прочитан. mcpServers:', Object.keys(config.mcpServers || {}));
  } catch (e) {
    die(`Не смог распарсить ${CONFIG_PATH}: ${e.message}. Не трогаю файл.`);
  }
  copyFileSync(CONFIG_PATH, BACKUP_PATH);
  log('Backup сохранён:', BACKUP_PATH);
} else {
  log('Конфиг не существует, создам новый.');
}

if (!config.mcpServers || typeof config.mcpServers !== 'object') config.mcpServers = {};

// Claude Desktop не поддерживает поле "cwd" в конфиге — оно просто отбрасывается.
// Поэтому вместо опоры на cwd прокидываем ВСЕ нужные env прямо через "env":
// читаем .env из проекта и собираем итоговый набор. TOKENS_FILE подменяем на
// абсолютный путь, чтобы от cwd не зависеть. MCP_TRANSPORT принудительно stdio.
const ENV_PATH = join(PROJECT_DIR, '.env');
if (!existsSync(ENV_PATH)) die(`.env не найден в ${PROJECT_DIR}. Сначала пройди OAuth (start-auth.bat).`);
const envLines = readFileSync(ENV_PATH, 'utf8').split(/\r?\n/);
const envFromFile = {};
for (const line of envLines) {
  if (!line || line.trimStart().startsWith('#')) continue;
  const i = line.indexOf('=');
  if (i < 0) continue;
  const k = line.slice(0, i).trim();
  const v = line.slice(i + 1).trim();
  if (k) envFromFile[k] = v;
}
log('Из .env прочитано переменных:', Object.keys(envFromFile).length);

const TOKENS_FILE_ABS = join(PROJECT_DIR, envFromFile.TOKENS_FILE || '.tokens.json');
log('TOKENS_FILE → абсолютный путь:', TOKENS_FILE_ABS);

const before = JSON.stringify(config.mcpServers.bitrix24 ?? null);
config.mcpServers.bitrix24 = {
  command: 'node',
  args: [SERVER_PATH],
  env: {
    // переопределения для stdio-клиента
    MCP_TRANSPORT: 'stdio',
    // абсолютный TOKENS_FILE - не зависит от рабочего каталога Claude Desktop
    TOKENS_FILE: TOKENS_FILE_ABS,
    // всё, что нужно auth/oauth.js (initAuth → getConfig)
    BITRIX24_PORTAL: envFromFile.BITRIX24_PORTAL || '',
    BITRIX24_CLIENT_ID: envFromFile.BITRIX24_CLIENT_ID || '',
    BITRIX24_CLIENT_SECRET: envFromFile.BITRIX24_CLIENT_SECRET || '',
    BITRIX24_REDIRECT_URI: envFromFile.BITRIX24_REDIRECT_URI || 'http://localhost:3000/oauth/callback',
    BITRIX24_SCOPE: envFromFile.BITRIX24_SCOPE || 'crm,task,im,catalog,user,department,bizproc',
    TOKENS_ENCRYPTION_KEY: envFromFile.TOKENS_ENCRYPTION_KEY || '',
    LOG_LEVEL: envFromFile.LOG_LEVEL || 'info',
    AUTH_MODE: envFromFile.AUTH_MODE || 'oauth_local',
  },
};
const after = JSON.stringify(config.mcpServers.bitrix24);

writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2), 'utf8');
log('');
log(before === 'null' ? 'Добавлен новый mcpServer bitrix24:' : (before === after ? 'bitrix24 уже был настроен идентично:' : 'Перезаписан mcpServer bitrix24:'));
log(JSON.parse(after));
log('');
log('Финальный список mcpServers:', Object.keys(config.mcpServers));
log('');
log('Готово. Перезапусти Claude Desktop (полностью закрой через трей и открой снова).');
log('После рестарта в чате должна появиться иконка инструментов с bitrix_*');

writeFileSync('install-output.txt', out.join('\n'), 'utf8');
