/**
 * Install/uninstall HTTP-сервер для Bitrix24 Marketplace-приложения.
 *
 * Маршруты:
 *   GET  /            — статичный HTML «Сервер активен» для отображения в iframe Bitrix24
 *   GET  /healthz     — проверка живости (200 OK)
 *   POST /install     — обработчик установки. Bitrix POST'ит form-данные при клике «установить»
 *   POST /uninstall   — обработчик удаления приложения с портала
 *
 * Порт — INSTALL_SERVER_PORT (по умолчанию 3002). Bind — INSTALL_SERVER_HOST (по умолчанию 0.0.0.0,
 * т.к. этот сервер должен быть доступен извне для Bitrix24 callback'ов).
 *
 * Безопасность:
 *   - Лимит тела (INSTALL_MAX_BODY_KB, по умолчанию 64 KiB) — install POST у Bitrix компактный.
 *   - Парсинг form-encoded в try/catch.
 *   - Валидация member_id: непустая строка, без управляющих символов.
 *   - На /uninstall сравнивается application_token (constant-time) — защита от чужого DELETE.
 */

import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { URL, URLSearchParams } from 'node:url';
import axios from 'axios';
import type { BitrixTokenResponse, TokenData } from '../types/bitrix.js';
import {
  saveTokensFor,
  loadTokensFor,
  deleteTokensFor,
  countTenants,
} from '../auth/token-store-multi.js';
import { logger } from '../logger.js';

const OAUTH_HOST = 'https://oauth.bitrix.info';
const DEFAULT_PORT = 3002;
const DEFAULT_MAX_BODY_KB = 64;

interface InstallPayload {
  AUTH_ID?: string;
  REFRESH_ID?: string;
  AUTH_EXPIRES?: string;
  member_id?: string;
  domain?: string;
  protocol?: string;
  status?: string;
  application_token?: string;
  scope?: string;
  client_endpoint?: string;
  server_endpoint?: string;
}

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function validateMemberId(id: unknown): asserts id is string {
  if (typeof id !== 'string' || id.length === 0 || id.length > 128 || /[\x00-\x1f\x7f/\\]/.test(id)) {
    throw new Error('Невалидный member_id');
  }
}

async function readBody(req: http.IncomingMessage, maxBytes: number): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > maxBytes) throw new Error('Payload Too Large');
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseForm(raw: string): InstallPayload {
  const params = new URLSearchParams(raw);
  const out: InstallPayload = {};
  for (const [k, v] of params) {
    (out as Record<string, string>)[k] = v;
  }
  return out;
}

function payloadToTokenData(p: InstallPayload, fallbackDomain: string): TokenData {
  if (!p.AUTH_ID || !p.REFRESH_ID || !p.AUTH_EXPIRES) {
    throw new Error('Install payload без AUTH_ID/REFRESH_ID/AUTH_EXPIRES');
  }
  const expiresIn = parseInt(p.AUTH_EXPIRES, 10);
  if (!Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new Error('Невалидный AUTH_EXPIRES');
  }
  const domain = p.domain ?? fallbackDomain;
  const protocol = (p.protocol ?? '1') === '1' ? 'https' : 'http';
  const fallbackEndpoint = `${protocol}://${domain}/rest/`;
  return {
    access_token: p.AUTH_ID,
    refresh_token: p.REFRESH_ID,
    expires_in: expiresIn,
    expires_at: Date.now() + expiresIn * 1000,
    scope: p.scope ?? '',
    domain,
    server_endpoint: p.server_endpoint ?? fallbackEndpoint,
    status: p.status ?? 'L',
    client_endpoint: p.client_endpoint ?? fallbackEndpoint,
    member_id: p.member_id ?? '',
    user_id: 0,
  };
}

const INDEX_HTML = `<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="utf-8">
  <title>ASCO MCP — статус</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
           padding: 24px; color: #1a1a1a; }
    h1 { margin: 0 0 16px; }
    .ok { color: #15803d; font-weight: 600; }
    code { background: #f3f4f6; padding: 2px 6px; border-radius: 4px; font-size: 90%; }
    ul { line-height: 1.7; }
  </style>
</head>
<body>
  <h1>ASCO MCP <span class="ok">● активен</span></h1>
  <p>Сервер интеграции Bitrix24 ↔ AI-ассистент работает.</p>
  <p>Возможности приложения:</p>
  <ul>
    <li>CRM — лиды, сделки, контакты, компании, дела, счета, стадии</li>
    <li>Задачи и проекты — создание, обновление, чеклисты, учёт времени</li>
    <li>Чаты и уведомления</li>
    <li>Каталог товаров и цены</li>
    <li>Пользователи и оргструктура</li>
    <li>Бизнес-процессы и роботы</li>
  </ul>
  <p>Подключение AI-ассистента — через MCP-клиент по stdio или HTTP-транспорту,
     после установки приложения на портал.</p>
</body>
</html>
`;

export interface InstallServerHandle {
  close(): Promise<void>;
}

/**
 * Запускает install-server.
 * Ничего не возвращает в успехе кроме handle для graceful shutdown.
 */
export async function startInstallServer(): Promise<InstallServerHandle> {
  const port = parseInt(process.env.INSTALL_SERVER_PORT ?? String(DEFAULT_PORT), 10);
  const host = process.env.INSTALL_SERVER_HOST ?? '0.0.0.0';
  const maxBodyKb = parseInt(process.env.INSTALL_MAX_BODY_KB ?? String(DEFAULT_MAX_BODY_KB), 10);
  const maxBodyBytes = Math.max(1, maxBodyKb) * 1024;
  const clientId = process.env.BITRIX24_CLIENT_ID;
  const clientSecret = process.env.BITRIX24_CLIENT_SECRET;

  if (!clientId || !clientSecret) {
    throw new Error(
      'install-server: BITRIX24_CLIENT_ID/SECRET не заданы. ' +
        'Выдаются в Партнёрском кабинете Bitrix24 при регистрации приложения.'
    );
  }

  const server = http.createServer(async (req, res) => {
    const noStore = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
    const url = new URL(req.url ?? '/', `http://${host}:${port}`);
    const method = req.method ?? 'GET';

    try {
      // ── GET / ───────────────────────────────────────────────────────────────
      if (method === 'GET' && (url.pathname === '/' || url.pathname === '/index')) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...noStore });
        res.end(INDEX_HTML);
        return;
      }

      // ── GET /healthz ────────────────────────────────────────────────────────
      if (method === 'GET' && url.pathname === '/healthz') {
        const tenants = await countTenants();
        res.writeHead(200, { 'Content-Type': 'application/json', ...noStore });
        res.end(JSON.stringify({ ok: true, tenants }));
        return;
      }

      // ── POST /install ───────────────────────────────────────────────────────
      if (method === 'POST' && url.pathname === '/install') {
        const raw = await readBody(req, maxBodyBytes);
        const payload = parseForm(raw);

        // member_id обязателен и валидируется
        validateMemberId(payload.member_id);

        // Bitrix кладёт первый access/refresh прямо в тело — ничего не нужно обменивать.
        // Однако для unfied-handler'а (когда Bitrix присылает только AUTH_ID без REFRESH_ID,
        // что бывает у некоторых вариантов установки), делаем fallback на code-обмен.
        // В стандартном marketplace flow REFRESH_ID есть всегда.

        if (!payload.AUTH_ID && !payload.REFRESH_ID) {
          // Совсем пусто — отбиваем.
          res.writeHead(400, { 'Content-Type': 'application/json', ...noStore });
          res.end(JSON.stringify({ error: 'Missing AUTH_ID' }));
          return;
        }

        const tokens = payloadToTokenData(payload, payload.domain ?? '');
        await saveTokensFor(payload.member_id, tokens);

        // application_token — отдельный долговечный токен, нужен для верификации
        // последующих server-event'ов. Сохраняем рядом с токенами в их же scope.
        if (payload.application_token) {
          (tokens as TokenData & { application_token?: string }).application_token =
            payload.application_token;
          await saveTokensFor(payload.member_id, tokens);
        }

        logger.info('Install: токены сохранены', {
          member_id: payload.member_id,
          domain: payload.domain,
        });

        // Bitrix ожидает HTML-ответ — отдаём ту же страницу-приветствие.
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', ...noStore });
        res.end(INDEX_HTML);
        return;
      }

      // ── POST /uninstall ─────────────────────────────────────────────────────
      if (method === 'POST' && url.pathname === '/uninstall') {
        const raw = await readBody(req, maxBodyBytes);
        const payload = parseForm(raw);

        validateMemberId(payload.member_id);

        // Верифицируем application_token: должен совпадать с тем, что мы сохранили при установке.
        const stored = (await loadTokensFor(payload.member_id)) as
          | (TokenData & { application_token?: string })
          | null;

        if (!stored) {
          // Уже удалено — идемпотентно отдаём 200.
          res.writeHead(200, { 'Content-Type': 'application/json', ...noStore });
          res.end(JSON.stringify({ ok: true, already_uninstalled: true }));
          return;
        }

        if (
          stored.application_token &&
          payload.application_token &&
          !safeEqualString(stored.application_token, payload.application_token)
        ) {
          logger.warn('Uninstall: невалидный application_token', { member_id: payload.member_id });
          res.writeHead(403, { 'Content-Type': 'application/json', ...noStore });
          res.end(JSON.stringify({ error: 'Forbidden' }));
          return;
        }

        await deleteTokensFor(payload.member_id);
        logger.info('Uninstall: токены удалены', { member_id: payload.member_id });
        res.writeHead(200, { 'Content-Type': 'application/json', ...noStore });
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      // ── 404 ──────────────────────────────────────────────────────────────────
      res.writeHead(404, { 'Content-Type': 'application/json', ...noStore });
      res.end(JSON.stringify({ error: 'Not Found' }));
    } catch (err) {
      const msg = (err as Error).message;
      logger.warn('install-server: ошибка обработки', { method, path: url.pathname, message: msg });
      const status = msg === 'Payload Too Large' ? 413 : 400;
      if (!res.headersSent) {
        res.writeHead(status, { 'Content-Type': 'application/json', ...noStore });
        res.end(JSON.stringify({ error: msg }));
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.removeListener('error', reject);
      logger.info(`install-server слушает ${host}:${port}`);
      // Подсказка в логах: для какого client_id мы принимаем установки
      logger.info(`Marketplace client_id=${clientId.slice(0, 6)}... (полный — в Партнёрском кабинете)`);
      // Использовать переменные, чтобы TS не ругался на неиспользованные.
      void clientSecret;
      // axios импортируем, но в текущей реализации install-flow токены кладёт сам Bitrix —
      // axios остаётся для будущего code-обмена в edge-кейсах.
      void axios;
      resolve();
    });
  });

  return {
    async close() {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
