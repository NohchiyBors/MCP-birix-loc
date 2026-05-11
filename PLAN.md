# План интеграции с порталом asco.bitrix24.kz

> **Цель:** MCP-сервер (Model Context Protocol), предоставляющий AI-ассистентам (Claude, GitHub Copilot и др.) инструменты для работы с порталом Bitrix24 компании ASCO.
>
> **Портал:** `https://asco.bitrix24.kz`
> **Авторизация:** OAuth 2.0 приложение

---

## Содержание

1. [Общая архитектура](#1-общая-архитектура)
2. [Фаза 1 — Подготовка и авторизация](#2-фаза-1--подготовка-и-авторизация)
3. [Фаза 2 — CRM](#3-фаза-2--crm)
4. [Фаза 3 — Задачи и проекты](#4-фаза-3--задачи-и-проекты)
5. [Фаза 4 — Чаты и мессенджер](#5-фаза-4--чаты-и-мессенджер)
6. [Фаза 5 — Каталог товаров](#6-фаза-5--каталог-товаров)
7. [Фаза 6 — Пользователи и структура компании](#7-фаза-6--пользователи-и-структура-компании)
8. [Фаза 7 — Бизнес-процессы и роботы](#8-фаза-7--бизнес-процессы-и-роботы)
9. [Технический стек](#9-технический-стек)
10. [Структура репозитория](#10-структура-репозитория)
11. [Нефункциональные требования](#11-нефункциональные-требования)
12. [Дорожная карта](#12-дорожная-карта)

---

## 1. Общая архитектура

```
┌───────────────────────┐        MCP (stdio / HTTP SSE)
│   AI-ассистент        │ ◄──────────────────────────────────┐
│ (Claude / Copilot)    │                                    │
└───────────────────────┘                                    │
                                                             │
                                               ┌────────────────────────┐
                                               │   MCP-сервер           │
                                               │   (Node.js / Python)   │
                                               │                        │
                                               │  ┌──────────────────┐  │
                                               │  │  Tool Registry   │  │
                                               │  │  (CRM, Tasks,    │  │
                                               │  │   Chat, Catalog,  │  │
                                               │  │   Users, BP)     │  │
                                               │  └──────────────────┘  │
                                               │  ┌──────────────────┐  │
                                               │  │  OAuth2 Client   │  │
                                               │  │  Token Store     │  │
                                               │  └──────────────────┘  │
                                               └────────────┬───────────┘
                                                            │ REST API
                                                            ▼
                                               ┌────────────────────────┐
                                               │  asco.bitrix24.kz      │
                                               │  REST API              │
                                               │  /rest/{method}        │
                                               └────────────────────────┘
```

---

## 2. Фаза 1 — Подготовка и авторизация ✅ ВЫПОЛНЕНО

### 2.1 Регистрация OAuth 2.0-приложения

1. Войти на портал `asco.bitrix24.kz` под учётной записью администратора.
2. Перейти: **Разработчикам → Приложения → Добавить приложение → Серверное приложение (OAuth 2.0)**.
3. Указать:
   - **Название:** `ASCO MCP Server`
   - **Redirect URI:** `http://localhost:3000/oauth/callback` (для разработки)
   - **Права (Scope):** см. таблицу ниже
4. Сохранить `client_id` и `client_secret`.

### 2.2 НеобходимыеScope

| Scope          | Зачем нужен                                      |
|----------------|--------------------------------------------------|
| `crm`          | Лиды, сделки, контакты, компании, реквизиты      |
| `task`         | Задачи, чеклисты, комментарии                    |
| `im`           | Чаты, сообщения, уведомления                     |
| `catalog`      | Товары, услуги, категории, цены                  |
| `user`         | Пользователи, профили                            |
| `department`   | Структура компании, отделы                       |
| `bizproc`      | Бизнес-процессы, роботы, автоматизация           |

### 2.3 Поток авторизации OAuth 2.0

```
1. MCP-сервер формирует ссылку авторизации:
   GET https://asco.bitrix24.kz/oauth/authorize/
       ?client_id=<CLIENT_ID>
       &response_type=code
       &redirect_uri=<REDIRECT_URI>
       &scope=crm,task,im,catalog,user,department,bizproc

2. Пользователь разрешает доступ → редирект на REDIRECT_URI с ?code=...

3. MCP-сервер обменивает code на токены:
   POST https://oauth.bitrix.info/oauth/token/
       grant_type=authorization_code
       &client_id=<CLIENT_ID>
       &client_secret=<CLIENT_SECRET>
       &code=<CODE>
       &redirect_uri=<REDIRECT_URI>

4. Сервер сохраняет access_token (1 час) и refresh_token.

5. Автоматическое обновление по refresh_token до истечения.
```

### 2.4 Хранилище токенов

- В режиме разработки: зашифрованный JSON-файл (`.tokens.json`).
- В production: секреты через переменные окружения / Secret Manager.
- Refresh-цикл: фоновый таймер обновляет токен за 5 минут до истечения.

---

## 3. Фаза 2 — CRM ✅ ВЫПОЛНЕНО

### MCP-инструменты (Tools)

| Tool                       | REST-метод                  | Описание                              |
|----------------------------|-----------------------------|---------------------------------------|
| `crm_lead_list`            | `crm.lead.list`             | Список лидов с фильтрацией            |
| `crm_lead_get`             | `crm.lead.get`              | Получить лид по ID                    |
| `crm_lead_create`          | `crm.lead.add`              | Создать новый лид                     |
| `crm_lead_update`          | `crm.lead.update`           | Обновить поля лида                    |
| `crm_deal_list`            | `crm.deal.list`             | Список сделок                         |
| `crm_deal_get`             | `crm.deal.get`              | Получить сделку по ID                 |
| `crm_deal_create`          | `crm.deal.add`              | Создать сделку                        |
| `crm_deal_update`          | `crm.deal.update`           | Обновить сделку                       |
| `crm_contact_list`         | `crm.contact.list`          | Список контактов                      |
| `crm_contact_get`          | `crm.contact.get`           | Получить контакт по ID                |
| `crm_contact_create`       | `crm.contact.add`           | Создать контакт                       |
| `crm_company_list`         | `crm.company.list`          | Список компаний                       |
| `crm_company_get`          | `crm.company.get`           | Получить компанию по ID               |
| `crm_activity_list`        | `crm.activity.list`         | Дела (звонки, письма, встречи)        |
| `crm_activity_create`      | `crm.activity.add`          | Создать дело                          |
| `crm_invoice_list`         | `crm.quote.list`            | Список счетов (КП)                    |
| `crm_invoice_get`          | `crm.quote.get`             | Получить счёт по ID                   |
| `crm_invoice_create`       | `crm.quote.add`             | Создать счёт                          |
| `crm_invoice_update`       | `crm.quote.update`          | Обновить счёт                         |
| `crm_stage_list`           | `crm.dealcategory.stages`   | Список стадий воронки                 |

> **Важно:** на портале `asco.bitrix24.kz` модуль `crm.quote` используется как «Счета» (не КП). Инструменты `crm_invoice_*` работают через методы `crm.quote.*`.

### Webhooks (входящие события)

| Событие                | Триггер                                  |
|------------------------|------------------------------------------|
| `CRM_LEAD_ADD`         | Создан новый лид                         |
| `CRM_LEAD_UPDATE`      | Обновлён лид                             |
| `CRM_DEAL_ADD`         | Создана новая сделка                     |
| `CRM_DEAL_UPDATE`      | Обновлена сделка / смена стадии          |

---

## 4. Фаза 3 — Задачи и проекты ✅ ВЫПОЛНЕНО

### MCP-инструменты (Tools)

| Tool                     | REST-метод                  | Описание                            |
|--------------------------|-----------------------------|-------------------------------------|
| `task_list`              | `tasks.task.list`           | Список задач с фильтрацией          |
| `task_get`               | `tasks.task.get`            | Получить задачу по ID               |
| `task_create`            | `tasks.task.add`            | Создать задачу                      |
| `task_update`            | `tasks.task.update`         | Обновить задачу                     |
| `task_complete`          | `tasks.task.complete`       | Завершить задачу                    |
| `task_comment_add`       | `tasks.task.chat.message.send` | Добавить комментарий к задаче    |
| `task_checklist_add`     | `task.checklistitem.add`    | Добавить пункт чеклиста             |
| `task_elapsed_add`       | `task.elapseditem.add`      | Внести затраченное время            |

> **Примечание:** Начиная с версии `tasks 25.700.0` комментарии хранятся в чате задачи. Для получения истории сообщений использовать `im.dialog.messages.get` с `chat_id` из `tasks.task.get`.

---

## 5. Фаза 4 — Чаты и мессенджер ✅ ВЫПОЛНЕНО

### MCP-инструменты (Tools)

| Tool                     | REST-метод                | Описание                          |
|--------------------------|---------------------------|-----------------------------------|
| `chat_list`              | `im.recent.list`          | Список последних диалогов         |
| `chat_message_send`      | `im.message.add`          | Отправить сообщение               |
| `chat_message_list`      | `im.dialog.messages.get`  | История сообщений диалога         |
| `chat_create`            | `im.chat.add`             | Создать групповой чат             |
| `chat_notify_send`       | `im.notify.personal.add`  | Личное уведомление пользователю   |

---

## 6. Фаза 5 — Каталог товаров ✅ ВЫПОЛНЕНО

### MCP-инструменты (Tools)

| Tool                      | REST-метод                      | Описание                       |
|---------------------------|---------------------------------|--------------------------------|
| `catalog_product_list`    | `catalog.product.list`          | Список товаров                 |
| `catalog_product_get`     | `catalog.product.get`           | Получить товар по ID           |
| `catalog_product_create`  | `catalog.product.add`           | Создать товар                  |
| `catalog_product_update`  | `catalog.product.update`        | Обновить товар                 |
| `catalog_section_list`    | `catalog.section.list`          | Категории каталога             |
| `catalog_price_list`      | `catalog.price.list`            | Цены товара                    |
| `catalog_price_set`       | `catalog.price.set`             | Установить цену                |

---

## 7. Фаза 6 — Пользователи и структура компании ✅ ВЫПОЛНЕНО

### MCP-инструменты (Tools)

| Tool                      | REST-метод              | Описание                              |
|---------------------------|-------------------------|---------------------------------------|
| `user_list`               | `user.get`              | Список пользователей / поиск          |
| `user_get`                | `user.get`              | Получить пользователя по ID           |
| `user_current`            | `profile`               | Текущий авторизованный пользователь   |
| `department_list`         | `department.get`        | Список отделов                        |
| `department_structure`    | `department.get`        | Дерево структуры компании             |

---

## 8. Фаза 7 — Бизнес-процессы и роботы ✅ ВЫПОЛНЕНО

### MCP-инструменты (Tools)

| Tool                       | REST-метод                          | Описание                             |
|----------------------------|-------------------------------------|--------------------------------------|
| `bp_workflow_list`         | `bizproc.workflow.instances`        | Список запущенных процессов          |
| `bp_workflow_start`        | `bizproc.workflow.start`            | Запустить бизнес-процесс             |
| `bp_workflow_terminate`    | `bizproc.workflow.terminate`        | Завершить процесс                    |
| `bp_task_list`             | `bizproc.task.list`                 | Задачи бизнес-процессов              |
| `bp_task_complete`         | `bizproc.task.complete`             | Выполнить задачу бизнес-процесса     |
| `bp_robot_list`            | `bizproc.robot.list`                | Список зарегистрированных роботов    |

---

## 9. Технический стек

| Компонент         | Выбор                                                  |
|-------------------|--------------------------------------------------------|
| Язык              | **TypeScript** (Node.js 20 LTS)                        |
| MCP SDK           | `@modelcontextprotocol/sdk`                            |
| HTTP-клиент       | `axios` с автоматическим retry (429, 5xx)              |
| Авторизация       | OAuth 2.0 (`simple-oauth2` или кастомный клиент)       |
| Конфигурация      | `.env` + `dotenv`                                      |
| Логирование       | `winston` (JSON-формат)                                |
| Тестирование      | `vitest` + `msw` (mock REST API)                       |
| Линтинг           | ESLint + Prettier                                      |
| Сборка            | `tsc` → `dist/`                                        |

### Ограничения REST API Bitrix24

- **Rate-limit:** 2 запроса/сек (в рамках OAuth-приложения ~50 запр./сек).
- **Batch-запросы:** метод `batch` позволяет объединить до 50 вызовов в один HTTP-запрос.
- **Пагинация:** `start` + `limit` (макс. 50); для полного обхода — цикл по `next`.

---

## 10. Структура репозитория

```
Bitrix24-MCP/
├── PLAN.md                    ← этот файл
├── README.md
├── .env.example
├── package.json
├── tsconfig.json
├── src/
│   ├── index.ts               ← точка входа MCP-сервера ✅
│   ├── logger.ts              ← логгер (winston, JSON) ✅
│   ├── auth/
│   │   ├── oauth.ts           ← OAuth 2.0 клиент ✅
│   │   └── token-store.ts     ← хранение и обновление токенов ✅
│   ├── client/
│   │   ├── bitrix.ts          ← HTTP-клиент (axios + retry) ✅
│   │   └── batch.ts           ← батч-запросы ✅
│   ├── tools/
│   │   ├── crm/               ← инструменты CRM ✅
│   │   │   ├── index.ts
│   │   │   ├── leads.ts       ← crm_lead_list/get/create/update
│   │   │   ├── deals.ts       ← crm_deal_list/get/create/update
│   │   │   ├── contacts.ts    ← crm_contact_list/get/create
│   │   │   ├── companies.ts   ← crm_company_list/get
│   │   │   ├── activities.ts  ← crm_activity_list/create
│   │   │   └── stages.ts      ← crm_stage_list
│   │   ├── tasks/             ← инструменты задач ✅
│   │   │   ├── index.ts
│   │   │   └── tasks.ts       ← task_list/get/create/update/complete/comment/checklist/elapsed
│   │   ├── chat/              ← инструменты чатов ✅
│   │   │   ├── index.ts
│   │   │   └── chat.ts        ← chat_list/get/create/message_send/message_list/notify_send
│   │   ├── catalog/           ← инструменты каталога ✅
│   │   │   ├── index.ts
│   │   │   └── catalog.ts     ← catalog_product_list/get/create/update, catalog_section_list, catalog_price_list/set
│   │   ├── users/             ← инструменты пользователей ✅
│   │   │   ├── index.ts
│   │   │   └── users.ts       ← user_list/get/current, department_list/structure
│   │   └── bizproc/           ← инструменты бизнес-процессов ✅
│   │       ├── index.ts
│   │       └── bizproc.ts     ← bp_workflow_list/start/terminate, bp_task_list/complete, bp_robot_list
│   └── types/
│       └── bitrix.d.ts        ← TypeScript-типы для API ✅
└── tests/
    ├── crm.test.ts
    ├── tasks.test.ts
    └── ...
```

---

## 11. Нефункциональные требования

| Требование          | Целевое значение                                     |
|---------------------|------------------------------------------------------|
| Задержка ответа     | < 2 с на один инструмент (без учёта сети)            |
| Доступность         | 99,5% в рабочее время                                |
| Безопасность        | Токены не логируются, secret — только в переменных окружения |
| Мониторинг          | Structured JSON-логи; алерт при ошибках 5xx > 5/мин  |
| Покрытие тестами    | ≥ 80% строк кода                                    |

---

## 12. Дорожная карта

```
27 февраля 2026 (фактически выполнено досрочно)
│
├── ✅ Фаза 1: OAuth 2.0, базовый HTTP-клиент, структура проекта
│       Файлы: src/auth/oauth.ts, src/auth/token-store.ts
│              src/client/bitrix.ts, src/client/batch.ts
│              src/logger.ts, src/index.ts (bitrix_server_info, bitrix_call)
│
├── ✅ Фаза 2: CRM — лиды, сделки, контакты, компании, дела, стадии
│       Файлы: src/tools/crm/{leads,deals,contacts,companies,activities,stages}.ts
│       Инструментов: 16
│
├── ✅ Фаза 3: Задачи и проекты
│       Файлы: src/tools/tasks/tasks.ts
│       Инструментов: 8 (list, get, create, update, complete,
│                        comment_add, checklist_add, elapsed_add)
│
├── ✅ Фаза 4: Чаты и мессенджер
│       Файлы: src/tools/chat/chat.ts
│       Инструментов: 6 (list, get, create, message_send,
│                        message_list, notify_send)
│
├── ✅ Фаза 5: Каталог товаров
│       Файлы: src/tools/catalog/catalog.ts
│       Инструментов: 7 (product_list/get/create/update, section_list, price_list/set)
│
├── ✅ Фаза 6: Пользователи и структура компании
│       Файлы: src/tools/users/users.ts
│       Инструментов: 5 (user_list/get/current, department_list/structure)
│
├── ✅ Фаза 7: Бизнес-процессы и роботы
│       Файлы: src/tools/bizproc/bizproc.ts
│       Инструментов: 6 (bp_workflow_list/start/terminate, bp_task_list/complete, bp_robot_list)
│
└── ✅ Финал: тестирование, документация, релиз v1.0
    Тесты:    tests/{crm,tasks,chat,catalog,users,bizproc}.test.ts — 47 тестов, все зелёные
    README:   обновлён, полный список 54 инструментов + инструкция подключения
    Транспорт: stdio (Claude Desktop, VS Code Copilot) + HTTP (Bearer auth, порт 3001)

    Всего инструментов: 54
    ├── Базовые:       2  (bitrix_server_info, bitrix_call)
    ├── CRM:          20  (leads×4, deals×4, contacts×3, companies×2, activities×2, invoices×4, stages×1)
    ├── Задачи:        8  (list/get/create/update/complete/comment/checklist/elapsed)
    ├── Чаты:          6  (list/get/create/message_send/message_list/notify_send)
    ├── Каталог:       7  (product×4, section×1, price×2)
    ├── Пользователи:  5  (user×3, department×2)
    └── Бизнес-проц:   6  (workflow×3, bp_task×2, robot×1)
```

---

*Дата составления: 27 февраля 2026 г.*  
*Последнее обновление: 7 марта 2026 г. — **все фазы завершены** (54 инструмента, 47 тестов, HTTP-транспорт)*
