# Подключение Bitrix24 MCP к Codex CLI

Codex (OpenAI) подключает MCP-серверы через TOML-файл `%USERPROFILE%\.codex\config.toml` (Windows) или `~/.codex/config.toml` (macOS/Linux). Формат отличается от Claude Desktop'овского JSON.

## Быстрый путь (один двойной клик)

```
D:\Data\OneDrive\source\MCP\MCP-birix-loc\install-codex.bat
```

Что делает скрипт:

1. Создаёт `%USERPROFILE%\.codex\config.toml`, если его нет.
2. Делает backup существующего файла в `config.toml.backup` (только если файл уже был).
3. Проверяет, нет ли уже секции `[mcp_servers.bitrix24]` — если есть, пишет в лог «уже настроен» и ничего не трогает.
4. Иначе дописывает блок в конец файла.
5. Кладёт лог в `install-codex-output.txt` рядом с проектом.

После установки — закрой все окна, где запущен `codex`, и стартуй заново. В новой сессии `/mcp list` (или просто меню MCP-серверов) покажет `bitrix24` с 54 инструментами.

## Ручной путь

Открой `%USERPROFILE%\.codex\config.toml` в любом редакторе (Notepad++/VS Code/блокнот). Если файла нет — создай. Допиши в конец:

```toml
[mcp_servers.bitrix24]
command = "node"
args = ['D:\Data\OneDrive\source\MCP\MCP-birix-loc\dist\index.js']
cwd = 'D:\Data\OneDrive\source\MCP\MCP-birix-loc'

[mcp_servers.bitrix24.env]
MCP_TRANSPORT = "stdio"
```

Что важно:

- Пути обёрнуты в одинарные кавычки (TOML literal string) — обратные слэши не нужно экранировать.
- `cwd` критичен — без него `node` стартует не в папке проекта, `dotenv` не находит `.env`, авторизация падает (на Claude Desktop это уже наступали — починили тем же `cwd`).
- `MCP_TRANSPORT = "stdio"` переопределяет `both` из `.env` (Codex общается по stdio, HTTP-транспорт ему не нужен).

Сохрани файл и перезапусти `codex`.

## Проверка

После рестарта Codex в чате должны быть доступны команды вида:

- `bitrix_server_info` — диагностика (ответит данными портала и юзером Рустам Латыпов).
- `crm_deal_list`, `crm_lead_list`, `crm_contact_list`, `crm_company_list` — списки CRM с пагинацией.
- `task_*`, `chat_*`, `catalog_*`, `user_*`, `department_*`, `bp_*` — соответственно задачи, чаты, каталог, пользователи, оргструктура, бизнес-процессы.
- `bitrix_call` — escape-hatch для любого REST-метода Bitrix24, который не покрыт отдельным tool'ом.

Полный список — в [README.md](README.md).

## Если что-то пошло не так

| Симптом | Причина | Решение |
|---|---|---|
| `Server disconnected` сразу после старта | `cwd` не подхватился (Codex старой версии не понимает поле) | См. ниже — fallback с явными env-переменными |
| `unauthorized_client` / `invalid_client` при первом вызове tool'а | Refresh-токен в `.tokens.json` протух (>28 дней простоя) | Запусти `start-auth.bat` — заново пройдёшь OAuth |
| `insufficient_scope` на `tasks.*` / `im.*` / `catalog.*` / etc. | На портале в локальном приложении не отмечены чекбоксы scope | Админка → Разработчикам → Локальные приложения → отметить недостающие → удалить `.tokens.json` → `start-auth.bat` |

### Fallback: явные env-переменные вместо `cwd`

Если конкретная версия Codex не поддерживает `cwd`, можно прокинуть всё через `env`. Заменить блок на:

```toml
[mcp_servers.bitrix24]
command = "node"
args = ['D:\Data\OneDrive\source\MCP\MCP-birix-loc\dist\index.js']

[mcp_servers.bitrix24.env]
MCP_TRANSPORT = "stdio"
TOKENS_FILE = 'D:\Data\OneDrive\source\MCP\MCP-birix-loc\.tokens.json'
TOKENS_ENCRYPTION_KEY = "<вставить из .env>"
BITRIX24_PORTAL = "https://asco.bitrix24.kz"
BITRIX24_CLIENT_ID = "<вставить из .env>"
BITRIX24_CLIENT_SECRET = "<вставить из .env>"
BITRIX24_REDIRECT_URI = "http://localhost:3000/oauth/callback"
BITRIX24_SCOPE = "crm,task,im,catalog,user,department,bizproc"
```

После замены сохранить и перезапустить Codex. Так MCP не зависит от рабочего каталога вообще.
