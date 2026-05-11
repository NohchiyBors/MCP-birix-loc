# Bitrix24 MCP — локальная сборка

Готовая к запуску сборка MCP-сервера для портала **asco.bitrix24.kz**.

## Что внутри

| | |
|---|---|
| `dist/` | Скомпилированный JavaScript (TypeScript уже собран) |
| `src/` | Исходники (на случай редактирования) |
| `node_modules/` | Установленные production-зависимости |
| `.env` | Рабочие OAuth-ключи (`client_id`, `client_secret`, и др.) |
| `package.json` | Манифест |
| `README.md`, `PLAN.md` | Документация и план интеграции |

## Запуск

```powershell
cd D:\Data\OneDrive\source\MCP\MCP-birix-loc
node dist/index.js
```

При первом запуске сервер откроет URL для авторизации (OAuth 2.0). После авторизации в браузере будет создан файл `.tokens.json` с access/refresh токенами — дальше всё автоматом.

## Подключение к Claude Desktop

Добавить в `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "bitrix24": {
      "command": "node",
      "args": ["D:\\Data\\OneDrive\\source\\MCP\\MCP-birix-loc\\dist\\index.js"],
      "env": { "MCP_TRANSPORT": "stdio" }
    }
  }
}
```

## Транспорты (`.env` → `MCP_TRANSPORT`)

- `stdio` — для Claude Desktop / VS Code Copilot
- `http` — порт 3001, защищён `MCP_API_KEY`
- `both` — оба сразу (текущая настройка)

## 54 инструмента

CRM (20), Задачи (8), Чаты (6), Каталог (7), Пользователи (5), Бизнес-процессы (6), Базовые (2). Полный список — в `README.md`.
