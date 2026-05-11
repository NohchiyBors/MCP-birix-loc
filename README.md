# Bitrix24 MCP Server

MCP-сервер для интеграции AI-ассистентов (Claude Desktop, GitHub Copilot и др.) с Bitrix24.

Реализованы 50+ инструментов: CRM, задачи, чаты, каталог товаров, пользователи, бизнес-процессы. Дополнительно подключён каталог **Bitrix documentation MCP tools**.

Поддерживает три режима подключения к Bitrix24 — от локальной разработки до публикации в Marketplace.

---

## Три режима подключения

| `AUTH_MODE` | Когда применять | Что нужно настроить |
|---|---|---|
| `webhook` (самый быстрый) | Dev/тест на одном портале, действия от одного юзера | `BITRIX24_WEBHOOK_URL` |
| `oauth_local` (по умолчанию) | Один портал, OAuth-приложение, действия от приложения | `BITRIX24_PORTAL`, `BITRIX24_CLIENT_*`, `BITRIX24_REDIRECT_URI` |
| `oauth_marketplace` | Distribution через Bitrix24 Marketplace, multi-tenant | + публичный HTTPS, `INSTALL_SERVER_*`, `MCP_TENANT_MEMBER_ID` для обслуживания конкретного портала |

---

## Быстрый старт: webhook (30 секунд)

**Шаг 1 — на портале:**
1. `Разработчикам → Другое → Входящий вебхук → Создать`
2. Выбрать чекбоксами scope: `crm`, `task`, `im`, `catalog`, `user`, `department`, `bizproc`
3. Скопировать URL вида `https://asco.bitrix24.kz/rest/<userId>/<key>/`

**Шаг 2 — у нас:**
```bash
cp .env.example .env
# В .env:
#   AUTH_MODE=webhook
#   BITRIX24_WEBHOOK_URL=https://asco.bitrix24.kz/rest/1/abc123.../

npm install
npm run build
npm start
```

Готово. Все 50 tools работают через webhook. Минусы: действия идут от того юзера, чьим webhook'ом пользуемся; refresh не нужен (ключ статичный).

---

## Сценарий: oauth_local (single-portal OAuth)

**На портале:**
1. `Разработчикам → Другое → Локальное приложение → Серверное приложение (OAuth 2.0)`
2. Redirect URI: `http://localhost:3000/oauth/callback`
3. Scope: `crm,task,im,catalog,user,department,bizproc`
4. Скопировать `client_id` и `client_secret`.

**В .env:**
```env
AUTH_MODE=oauth_local
BITRIX24_PORTAL=https://asco.bitrix24.kz
BITRIX24_CLIENT_ID=...
BITRIX24_CLIENT_SECRET=...
BITRIX24_REDIRECT_URI=http://localhost:3000/oauth/callback
TOKENS_ENCRYPTION_KEY=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
```

`npm start` — при первом запуске откроется браузер для авторизации, токены зашифруются AES-256-GCM в `.tokens.json`.

---

## Сценарий: oauth_marketplace (Marketplace distribution)

См. [BITRIX24_APP_MANIFEST.md](BITRIX24_APP_MANIFEST.md) — там полный чек-лист подачи в Marketplace и заявленные scope.

Высокоуровневая архитектура:

```
                                         install / uninstall callbacks
   Bitrix24 Marketplace ─────────────────────┐
                                              ▼
   ┌───────────────────────────────────────────────────────────┐
   │          Наш VPS  (mcp.asco.kz)                           │
   │  ┌─────────────────────┐    ┌──────────────────────────┐  │
   │  │  install-server     │───▶│ token-store-multi        │  │
   │  │  GET  /             │    │ ${TOKENS_DIR}/<sha>.enc  │  │
   │  │  POST /install      │    │ AES-256-GCM, mode 0600   │  │
   │  │  POST /uninstall    │    └──────────────────────────┘  │
   │  │  GET  /healthz      │                                  │
   │  └─────────────────────┘                                  │
   │                                                           │
   │  ┌─────────────────────────────────────────────────────┐  │
   │  │  MCP-серверы (один процесс на tenant)               │  │
   │  │  MCP_TENANT_MEMBER_ID=<member_id> npm start         │  │
   │  │  → 50+ tools для конкретного портала                │  │
   │  └─────────────────────────────────────────────────────┘  │
   └───────────────────────────────────────────────────────────┘
```

**Минимальный `.env` для install-сервера:**
```env
AUTH_MODE=oauth_marketplace
BITRIX24_CLIENT_ID=<из Партнёрского кабинета>
BITRIX24_CLIENT_SECRET=<оттуда же>
TOKENS_DIR=/var/lib/bitrix24-mcp/tokens
TOKENS_ENCRYPTION_KEY=<64 hex>

MCP_TRANSPORT=none           # только install-server, без MCP-транспорта
INSTALL_SERVER_HOST=0.0.0.0  # слушаем извне
INSTALL_SERVER_PORT=3002     # за nginx/Caddy → HTTPS на 443
```

**Для обслуживания конкретного портала** (после установки) запускается отдельный процесс MCP с `MCP_TENANT_MEMBER_ID=<member_id>` и нужным транспортом (`stdio` или `http`).

---

## Безопасность

- **OAuth callback (oauth_local).** Одноразовый `state` (16 байт энтропии), проверка `crypto.timingSafeEqual`, строгое равенство pathname, HTML-escape `?error=`, `Cache-Control: no-store`, listen 127.0.0.1.
- **Token store.** AES-256-GCM. Ключ 32 байта (`TOKENS_ENCRYPTION_KEY`). mode 0600, atomic write через `.tmp + rename`. Multi-tenant вариант — sha256(member_id) как имя файла.
- **MCP HTTP transport.** Constant-time Bearer compare. Default loopback. Запрет non-loopback без `MCP_API_KEY`. Body limit `MCP_HTTP_MAX_BODY_KB`. JSON-parse → JSON-RPC `Parse error -32700`.
- **Install server.** Body limit `INSTALL_MAX_BODY_KB` (64 KiB). Валидация member_id (без управляющих символов и `/`). Constant-time проверка `application_token` на `/uninstall`.
- **Параллельный refresh** — дедупликация в один in-flight promise.
- **Graceful shutdown** — SIGINT/SIGTERM закрывают MCP-сессии и install-server, останавливают refresh-таймер.

---

## Доступные инструменты

(одинаковые во всех трёх режимах — отличается только authorization layer)

### Базовые

| Инструмент | Описание |
|---|---|
| `bitrix_server_info` | Информация о портале и текущем пользователе |
| `bitrix_call` | Вызов произвольного метода REST API |

### Документация Bitrix24

| Инструмент | Описание |
|---|---|
| `bitrix_docs_tool_list` | Каталог подключённых Bitrix documentation MCP tools |
| `bitrix_docs_tool_details` | Точное описание documentation tool по имени |

### CRM (продажи)

| Инструмент | REST-метод | Что это |
|---|---|---|
| `crm_lead_{list,get,create,update}` | `crm.lead.*` | Лиды |
| `crm_deal_{list,get,create,update}` | `crm.deal.*` | Сделки |
| `crm_contact_{list,get,create}` | `crm.contact.*` | Контакты |
| `crm_company_{list,get}` | `crm.company.*` | Компании |
| `crm_activity_{list,create}` | `crm.activity.*` | Дела (звонки, встречи, письма) |
| `crm_stage_list` | `crm.dealcategory.stages` | Стадии воронки сделок |
| `crm_quote_{list,get,create,update}` | `crm.quote.*` | **Коммерческие предложения** (КП) |
| `crm_invoice_{list,get,create,update}` | `crm.invoice.*` | **Счета — старая версия** (поля UPPER_SNAKE: `PRICE`, `CURRENCY`, `DATE_INSERT`, `DATE_BILL`, `STATUS_ID`, `UF_DEAL_ID`, `UF_COMPANY_ID`, `ORDER_TOPIC`) |
| `crm_smart_invoice_{list,get,create}` | `crm.item.*` (`entityTypeId=31`) | **Счета — новая smart-версия** (поля camelCase: `opportunity`, `currencyId`, `stageId`, `dealId`, `companyId`, `accountNumber`, `beginDate`, `closeDate`) |

**Не путать:** `crm.quote` ≠ счета. Это «Коммерческие предложения» — отдельная сущность, которая часто предшествует выставлению счёта. Раньше в этом проекте `crm_invoice_*` ошибочно дёргал `crm.quote.*` — теперь разнесено по разным семействам инструментов.

### Задачи

| Инструмент | REST-метод |
|---|---|
| `task_{list,get,create,update,complete}` | `tasks.task.*` |
| `task_comment_add` | `tasks.task.chat.message.send` |
| `task_checklist_add` | `task.checklistitem.add` |
| `task_elapsed_add` | `task.elapseditem.add` |

### Чаты и мессенджер

| Инструмент | REST-метод |
|---|---|
| `chat_{list,get,create}` | `im.recent.list`, `im.chat.*` |
| `chat_message_{send,list}` | `im.message.add`, `im.dialog.messages.get` |
| `chat_notify_send` | `im.notify.personal.add` |

### Каталог

| Инструмент | REST-метод |
|---|---|
| `catalog_product_{list,get,create,update}` | `catalog.product.*` |
| `catalog_section_list` | `catalog.section.list` |
| `catalog_price_{list,set}` | `catalog.price.*` |

### Пользователи и оргструктура

| Инструмент | REST-метод |
|---|---|
| `user_{list,get,current}` | `user.get`, `profile` |
| `department_{list,structure}` | `department.get` |

### Бизнес-процессы

| Инструмент | REST-метод |
|---|---|
| `bp_workflow_{list,start,terminate}` | `bizproc.workflow.*` |
| `bp_task_{list,complete}` | `bizproc.task.*` |
| `bp_robot_list` | `bizproc.robot.list` |

---

## Подключение к AI-ассистенту

**Claude Desktop** (`~/.config/claude/claude_desktop_config.json` или `%APPDATA%\Claude\claude_desktop_config.json`):
```json
{
  "mcpServers": {
    "bitrix24": {
      "command": "node",
      "args": ["/path/to/Bitrix24-MCP/dist/index.js"]
    }
  }
}
```

**VS Code / GitHub Copilot** (`.vscode/mcp.json`):
```json
{
  "servers": {
    "bitrix24": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/dist/index.js"]
    }
  }
}
```

---

## Разработка

```bash
npm run typecheck      # tsc --noEmit
npm test               # vitest run (68 тестов)
npm run test:coverage  # покрытие в text + lcov
npm run lint           # eslint src
npm run format         # prettier --write
npm run verify         # typecheck + lint + test одной командой
```

Тесты используют MSW для перехвата HTTP-запросов и моков OAuth — реальные токены не нужны.

---

## Структура проекта

```
src/
├── index.ts                    — точка входа: stdio + HTTP transports + install-server
├── logger.ts                   — winston-логгер (JSON в stderr)
├── auth/
│   ├── oauth.ts                — диспетчер по AUTH_MODE
│   ├── webhook.ts              — webhook-режим
│   ├── marketplace.ts          — multi-tenant OAuth
│   ├── token-store.ts          — single-tenant AES-256-GCM (oauth_local)
│   └── token-store-multi.ts    — per-member_id AES-256-GCM (marketplace)
├── client/
│   ├── bitrix.ts               — HTTP-клиент (axios + retry на 401/429/5xx)
│   └── batch.ts                — batch-запросы (до 50 вызовов в одном)
├── server/
│   └── install-server.ts       — install/uninstall handlers + iframe HTML
├── tools/
│   ├── crm/                    — лиды, сделки, контакты, компании, активности, счета, стадии
│   ├── tasks/                  — задачи, чеклисты, комментарии, время
│   ├── chat/                   — чаты, сообщения, уведомления
│   ├── catalog/                — товары, разделы, цены
│   ├── users/                  — пользователи, отделы
│   ├── bizproc/                — БП, задачи БП, роботы
│   └── docs/                   — каталог Bitrix documentation MCP tools
└── types/
    └── bitrix.d.ts             — TypeScript-типы для REST API

tests/                          — 9 файлов, 68 тестов (msw + моки oauth)
```

---

## Деплой как systemd-сервис

Шаблон unit-файла — [`bitrix24-mcp.service`](bitrix24-mcp.service). Включает sandbox-стек: `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome=read-only`, `MemoryDenyWriteExecute`, syscall-фильтр.

```bash
sudo cp bitrix24-mcp.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now bitrix24-mcp
journalctl -u bitrix24-mcp -f
```

---

## Дорожная карта

См. [PLAN.md](PLAN.md) и [BITRIX24_APP_MANIFEST.md](BITRIX24_APP_MANIFEST.md).
