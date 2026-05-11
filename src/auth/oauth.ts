/**
 * OAuth 2.0-клиент для Bitrix24 — диспетчер.
 *
 * Все потребители (bitrix.ts, index.ts) импортируют из этого файла. Реальная
 * реализация выбирается переменной AUTH_MODE:
 *
 *   AUTH_MODE=oauth_local      (по умолчанию) — single-portal OAuth с локальным
 *                                                 callback-сервером (текущая логика).
 *                                                 Для разработки на одном портале.
 *   AUTH_MODE=webhook                          — Bitrix24 webhook (BITRIX24_WEBHOOK_URL).
 *                                                 Никакого OAuth — статичный URL с ключом.
 *   AUTH_MODE=oauth_marketplace                — multi-tenant OAuth для Marketplace-приложения.
 *                                                 Токены приходят на install-server.
 *                                                 Активный tenant — MCP_TENANT_MEMBER_ID.
 *
 * Безопасность oauth_local-режима:
 *   - CSRF-защита через одноразовый `state` (constant-time)
 *   - Path-confusion: строгое равенство pathname в callback
 *   - XSS: HTML-экранирование query-params в ответе
 *   - Cache-Control: no-store на всех ответах
 *   - Listen строго на 127.0.0.1
 */

import http from 'node:http';
import { URL } from 'node:url';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import axios from 'axios';
import type { BitrixTokenResponse, TokenData } from '../types/bitrix.js';
import { saveTokens, loadTokens } from './token-store.js';
import * as webhookImpl from './webhook.js';
import * as marketplaceImpl from './marketplace.js';
import { logger } from '../logger.js';

const OAUTH_HOST = 'https://oauth.bitrix.info';
const REFRESH_BUFFER_MS = 5 * 60 * 1000;
const OAUTH_HTTP_TIMEOUT_MS = 15_000;

export type AuthMode = 'oauth_local' | 'webhook' | 'oauth_marketplace';

function getAuthMode(): AuthMode {
  const raw = (process.env.AUTH_MODE ?? 'oauth_local').trim();
  if (raw === 'webhook' || raw === 'oauth_marketplace' || raw === 'oauth_local') return raw;
  throw new Error(
    `Неизвестный AUTH_MODE=${raw}. Разрешены: oauth_local | webhook | oauth_marketplace.`
  );
}

// ─── Состояние oauth_local ────────────────────────────────────────────────────

let _tokens: TokenData | null = null;
let _refreshTimer: NodeJS.Timeout | null = null;
let _refreshPromise: Promise<TokenData> | null = null;

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getConfig() {
  const portal = process.env.BITRIX24_PORTAL;
  const clientId = process.env.BITRIX24_CLIENT_ID;
  const clientSecret = process.env.BITRIX24_CLIENT_SECRET;
  const redirectUri = process.env.BITRIX24_REDIRECT_URI;
  const scope = process.env.BITRIX24_SCOPE ?? 'crm,task,im,catalog,user,department,bizproc';

  if (!portal || !clientId || !clientSecret || !redirectUri) {
    throw new Error(
      'AUTH_MODE=oauth_local требует BITRIX24_PORTAL, BITRIX24_CLIENT_ID, ' +
        'BITRIX24_CLIENT_SECRET, BITRIX24_REDIRECT_URI.'
    );
  }
  return { portal, clientId, clientSecret, redirectUri, scope };
}

function toTokenData(raw: BitrixTokenResponse): TokenData {
  return { ...raw, expires_at: Date.now() + raw.expires_in * 1000 };
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

function scheduleRefresh(tokens: TokenData): void {
  if (_refreshTimer) clearTimeout(_refreshTimer);
  const delay = tokens.expires_at - Date.now() - REFRESH_BUFFER_MS;
  if (delay <= 0) {
    void localRefreshAccessToken();
    return;
  }
  _refreshTimer = setTimeout(() => void localRefreshAccessToken(), delay);
  if (typeof _refreshTimer.unref === 'function') _refreshTimer.unref();
  logger.info(`Refresh запланирован через ${Math.round(delay / 1000)} сек`);
}

// ─── oauth_local: внутренние реализации ──────────────────────────────────────

async function localInitAuth(): Promise<void> {
  const stored = await loadTokens();
  if (stored) {
    _tokens = stored;
    logger.info('Auth-режим: oauth_local, токены загружены');
    if (_tokens.expires_at - Date.now() < REFRESH_BUFFER_MS) {
      await localRefreshAccessToken();
    } else {
      scheduleRefresh(_tokens);
    }
  } else {
    logger.info('Auth-режим: oauth_local, токены не найдены — стартуем интерактивный OAuth-flow');
    await startOAuthFlow();
  }
}

function localStopAuth(): void {
  if (_refreshTimer) {
    clearTimeout(_refreshTimer);
    _refreshTimer = null;
  }
}

async function localGetAccessToken(): Promise<string> {
  if (!_tokens) throw new Error('OAuth не инициализирован. Вызовите initAuth().');
  if (_tokens.expires_at - Date.now() < 60_000) await localRefreshAccessToken();
  return _tokens.access_token;
}

function localGetClientEndpoint(): string {
  if (_tokens?.client_endpoint) return _tokens.client_endpoint;
  const { portal } = getConfig();
  return `${portal}/rest/`;
}

async function doLocalRefresh(): Promise<TokenData> {
  if (!_tokens) throw new Error('Нет токенов для обновления');
  const { clientId, clientSecret } = getConfig();

  logger.info('Обновляем access_token...');
  const resp = await axios.post<BitrixTokenResponse>(`${OAUTH_HOST}/oauth/token/`, null, {
    params: {
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: _tokens.refresh_token,
    },
    timeout: OAUTH_HTTP_TIMEOUT_MS,
  });

  const tokens = toTokenData(resp.data);
  _tokens = tokens;
  await saveTokens(tokens);
  scheduleRefresh(tokens);
  logger.info('Токены обновлены');
  return tokens;
}

async function localRefreshAccessToken(): Promise<TokenData> {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = doLocalRefresh().finally(() => {
    _refreshPromise = null;
  });
  return _refreshPromise;
}

/** Строит URL авторизации (oauth_local; для других режимов бессмысленно). */
export function buildAuthorizationUrl(state?: string): string {
  const { portal, clientId, redirectUri, scope } = getConfig();
  const url = new URL('/oauth/authorize/', portal);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', redirectUri);
  url.searchParams.set('scope', scope);
  if (state) url.searchParams.set('state', state);
  return url.toString();
}

/** Обмен code → токены (oauth_local + ручной install). */
export async function exchangeCode(code: string): Promise<TokenData> {
  const { clientId, clientSecret, redirectUri } = getConfig();
  const resp = await axios.post<BitrixTokenResponse>(`${OAUTH_HOST}/oauth/token/`, null, {
    params: {
      grant_type: 'authorization_code',
      client_id: clientId,
      client_secret: clientSecret,
      code,
      redirect_uri: redirectUri,
    },
    timeout: OAUTH_HTTP_TIMEOUT_MS,
  });
  const tokens = toTokenData(resp.data);
  _tokens = tokens;
  await saveTokens(tokens);
  scheduleRefresh(tokens);
  logger.info('Токены получены и сохранены', { user_id: tokens.user_id });
  return tokens;
}

async function startOAuthFlow(): Promise<void> {
  const callbackPort = parseInt(process.env.OAUTH_CALLBACK_PORT ?? '3000', 10);
  const expectedState = randomBytes(16).toString('hex');
  const authUrl = buildAuthorizationUrl(expectedState);

  const allowedPaths = new Set(['/oauth/callback', '/bitrix/handler']);
  const noStoreHeaders = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  } as const;

  return new Promise((resolve, reject) => {
    const server = http.createServer(async (req, res) => {
      try {
        const rawUrl = req.url ?? '/';
        if (rawUrl.length > 4096) {
          res.writeHead(414, noStoreHeaders);
          res.end('<h1>URI too long</h1>');
          return;
        }
        const reqUrl = new URL(rawUrl, `http://localhost:${callbackPort}`);
        if (!allowedPaths.has(reqUrl.pathname)) {
          res.writeHead(404, noStoreHeaders);
          res.end();
          return;
        }
        const code = reqUrl.searchParams.get('code');
        const state = reqUrl.searchParams.get('state');
        const error = reqUrl.searchParams.get('error');

        if (error) {
          res.writeHead(400, noStoreHeaders);
          res.end(`<h1>Ошибка авторизации: ${escapeHtml(error)}</h1>`);
          server.close();
          reject(new Error(`Ошибка OAuth: ${error}`));
          return;
        }
        if (!code) {
          res.writeHead(400, noStoreHeaders);
          res.end('<h1>Параметр code отсутствует</h1>');
          return;
        }
        if (!state || !safeEqual(state, expectedState)) {
          logger.warn('OAuth callback: невалидный state — возможная CSRF-атака');
          res.writeHead(400, noStoreHeaders);
          res.end('<h1>Невалидный state (CSRF-защита)</h1>');
          server.close();
          reject(new Error('OAuth: state mismatch'));
          return;
        }

        res.writeHead(200, noStoreHeaders);
        res.end(`<h1>Авторизация успешна!</h1><p>Можно закрыть вкладку.</p>`);
        server.close();
        await exchangeCode(code);
        resolve();
      } catch (err) {
        try {
          if (!res.headersSent) {
            res.writeHead(500, noStoreHeaders);
            res.end('<h1>Внутренняя ошибка</h1>');
          }
        } catch {
          /* ignore */
        }
        server.close();
        reject(err);
      }
    });

    server.listen(callbackPort, '127.0.0.1', () => {
      logger.info(`Callback-сервер запущен на 127.0.0.1:${callbackPort}`);
      logger.info(`Откройте в браузере для авторизации:\n\n  ${authUrl}\n`);
      import('open')
        .then(({ default: open }) => open(authUrl))
        .catch(() => {
          /* ручное открытие */
        });
    });

    server.on('error', reject);
  });
}

// ─── Публичный API: диспетчер ────────────────────────────────────────────────

export async function initAuth(): Promise<void> {
  const mode = getAuthMode();
  if (mode === 'webhook') return webhookImpl.initAuth();
  if (mode === 'oauth_marketplace') return marketplaceImpl.initAuth();
  return localInitAuth();
}

export function stopAuth(): void {
  const mode = getAuthMode();
  if (mode === 'webhook') return webhookImpl.stopAuth();
  if (mode === 'oauth_marketplace') return marketplaceImpl.stopAuth();
  return localStopAuth();
}

export async function getAccessToken(): Promise<string> {
  const mode = getAuthMode();
  if (mode === 'webhook') return webhookImpl.getAccessToken();
  if (mode === 'oauth_marketplace') return marketplaceImpl.getAccessToken();
  return localGetAccessToken();
}

export function getClientEndpoint(): string {
  const mode = getAuthMode();
  if (mode === 'webhook') return webhookImpl.getClientEndpoint();
  if (mode === 'oauth_marketplace') return marketplaceImpl.getClientEndpoint();
  return localGetClientEndpoint();
}

export async function refreshAccessToken(): Promise<TokenData> {
  const mode = getAuthMode();
  if (mode === 'webhook') {
    return webhookImpl.refreshAccessToken() as Promise<TokenData>;
  }
  if (mode === 'oauth_marketplace') return marketplaceImpl.refreshAccessToken();
  return localRefreshAccessToken();
}

export function _resetForTests(): void {
  localStopAuth();
  _tokens = null;
  _refreshPromise = null;
  webhookImpl._resetForTests();
  marketplaceImpl._resetForTests();
}

// Re-export типа для consumer'ов, если им он нужен
export type { TokenData };
