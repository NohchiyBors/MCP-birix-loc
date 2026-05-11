# stdio-proxy для MCP-клиентов

Этот документ описывает новый рекомендуемый способ подключения Bitrix24 MCP-сервера к
stdio-MCP-клиентам (Claude Desktop, Codex CLI, Cursor, VS Code Copilot и т.д.).

## Почему proxy + один backend, а не прямой stdio

`stdin`/`stdout` принадлежат одному родительскому процессу, поэтому каждый stdio-MCP-клиент
обязан запустить **свой** процесс сервера. Раньше это означало, что Claude Desktop, Codex и
Cursor одновременно крутили **три** копии Bitrix24-сервера — три набора OAuth-токенов, три
кеша, три рефреша одного refresh_token (с риском гонок и 401).

Теперь один backend (`node dist/index.js` с `MCP_TRANSPORT=http`) слушает на
`127.0.0.1:3001`, а каждый клиент запускает легкий `stdio-proxy.js`, который прозрачно
пробрасывает JSON-RPC между stdio и backend по HTTP. Сессии, SSE-стримы и реконнекты
обрабатывает MCP SDK.

```
Claude Desktop ─┐
Codex CLI ──────┼─► stdio-proxy.js (×N) ──HTTP──► backend (×1) ──► Bitrix24 REST
Cursor ─────────┘                                   :3001
```

Single-instance lock устроен через bind порта: если 3001 уже занят — backend выходит
с кодом 0 (already running), так что параллельные spawn-ы из разных proxy не плодят дубли.

## Сборка

```bash
npm install
npm run build
```

После сборки появится `dist/proxy/stdio-proxy.js` и `dist/index.js`.

## Запуск backend

Способы:

1. `npm run start:backend` — подставит `MCP_TRANSPORT=http` (берёт остальное из `.env`).
2. На Windows — `start-backend.bat` (двойной клик, без терминала).
3. Не запускать вручную — proxy сам поднимает backend через `ensureBackendUp()`,
   если он не отвечает на `/healthz`.

Backend читает `.env` через dotenv. Минимально нужно:

```
AUTH_MODE=oauth_local                 # или webhook / oauth_marketplace
BITRIX24_PORTAL=https://asco.bitrix24.kz
BITRIX24_CLIENT_ID=...
BITRIX24_CLIENT_SECRET=...
BITRIX24_REDIRECT_URI=http://localhost:3000/oauth/callback
MCP_TRANSPORT=http                    # перетирается ensureBackendUp при автостарте
MCP_HTTP_PORT=3001
MCP_HTTP_HOST=127.0.0.1
MCP_API_KEY=<длинный_рандом>          # обязателен, если backend выходит за loopback
```

Healthcheck:

```bash
curl http://127.0.0.1:3001/healthz
# -> {"ok":true,"transport":"http","sessions":0}
```

## Конфиги клиентов

Все конфиги ниже запускают **proxy**, а не backend напрямую. Backend поднимется
автоматически при первом подключении proxy (либо отдельно, см. выше).

### Claude Desktop (`%APPDATA%\Claude\claude_desktop_config.json`)

```json
{
  "mcpServers": {
    "bitrix24": {
      "command": "node",
      "args": ["D:\\Data\\OneDrive\\source\\MCP\\MCP-birix-loc\\dist\\proxy\\stdio-proxy.js"],
      "env": {
        "BITRIX_BACKEND_URL": "http://127.0.0.1:3001",
        "BITRIX_BACKEND_TOKEN": "<тот_же_MCP_API_KEY_что_в_.env>"
      }
    }
  }
}
```

### Codex CLI (`~/.codex/config.toml`)

```toml
[mcp_servers.bitrix24]
command = "node"
args = ["D:\\Data\\OneDrive\\source\\MCP\\MCP-birix-loc\\dist\\proxy\\stdio-proxy.js"]
env = { BITRIX_BACKEND_URL = "http://127.0.0.1:3001", BITRIX_BACKEND_TOKEN = "<MCP_API_KEY>" }
```

### Cursor (`~/.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "bitrix24": {
      "command": "node",
      "args": ["D:\\Data\\OneDrive\\source\\MCP\\MCP-birix-loc\\dist\\proxy\\stdio-proxy.js"],
      "env": {
        "BITRIX_BACKEND_URL": "http://127.0.0.1:3001",
        "BITRIX_BACKEND_TOKEN": "<MCP_API_KEY>"
      }
    }
  }
}
```

## Env переменные proxy

| Переменная                  | Default                  | Назначение                                          |
|-----------------------------|--------------------------|-----------------------------------------------------|
| `BITRIX_BACKEND_URL`        | `http://127.0.0.1:3001`  | Базовый URL backend-а                               |
| `BITRIX_BACKEND_TOKEN`      | —                        | Bearer-токен (значение `MCP_API_KEY` backend-а)     |
| `BITRIX_BACKEND_AUTOSTART`  | `1`                      | `0` — отключить автоподнятие, только пинговать      |
| `BITRIX_BACKEND_SCRIPT`     | соседний `dist/index.js` | Альтернативный путь к скрипту backend для autostart |

## Диагностика

- Логи backend: winston в stderr (или куда перенаправили).
- Логи proxy: префикс `[bitrix-proxy]` в stderr (stdout у proxy занят MCP JSON-RPC).
- `[bitrix-proxy] backend already up at ...` — proxy подключился к существующему backend.
- `[bitrix-proxy] backend at ... not responding, spawning detached` — proxy сам поднимает backend.
- `[backend-manager] backend did not respond at ... within 10000ms` — backend упал на старте.
  Запустите его вручную (`npm run start:backend`) и посмотрите его лог.

## Совместимость со старой схемой

Старый прямой запуск (`node dist/index.js` как stdio MCP-сервер) продолжает работать —
никаких breaking changes. Чтобы вернуться к нему, замените в конфиге клиента
`dist/proxy/stdio-proxy.js` на `dist/index.js` и уберите `BITRIX_BACKEND_*` env.
