/**
 * Multi-tenant OAuth-режим для Bitrix24 Marketplace-приложений.
 *
 * Отличия от oauth_local:
 *   - Нет интерактивного локального callback-сервера. Установка идёт через
 *     install-server.ts (POST /install от Bitrix24 при клике «установить»).
 *   - Токены хранятся per-tenant в TOKENS_DIR (token-store-multi.ts), ключ — `member_id`.
 *   - Активный tenant пишется в env `MCP_TENANT_MEMBER_ID` — один процесс обслуживает один портал.
 *     (Для маршрутизации множества порталов в одном процессе нужна доработка bitrix.ts/MCP-транспорта.)
 *
 * Refresh-таймер ставится автоматически после load.
 */

import axios from 'axios';
import type { BitrixTokenResponse, TokenData } from '../types/bitrix.js';
import { saveTokensFor, loadTokensFor } from './token-store-multi.js';
import { logger } from '../logger.js';

const OAUTH_HOST = 'https://oauth.bitrix.info';
const REFRESH_BUFFER_MS = 5 * 60 * 1000;
const OAUTH_HTTP_TIMEOUT_MS = 15_000;

let _memberId: string | null = null;
let _tokens: TokenData | null = null;
let _refreshTimer: NodeJS.Timeout | null = null;
let _refreshPromise: Promise<TokenData> | null = null;

function getConfig() {
  const clientId = process.env.BITRIX24_CLIENT_ID;
  const clientSecret = process.env.BITRIX24_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error(
      'AUTH_MODE=oauth_marketplace требует BITRIX24_CLIENT_ID и BITRIX24_CLIENT_SECRET ' +
        '(выдаются в Партнёрском кабинете Bitrix24 при регистрации приложения).'
    );
  }
  return { clientId, clientSecret };
}

function getMemberId(): string {
  const id = process.env.MCP_TENANT_MEMBER_ID;
  if (!id) {
    throw new Error(
      'AUTH_MODE=oauth_marketplace требует MCP_TENANT_MEMBER_ID ' +
        '(идентификатор установленного портала, выдаётся install-handler\'ом).'
    );
  }
  return id;
}

function scheduleRefresh(tokens: TokenData): void {
  if (_refreshTimer) clearTimeout(_refreshTimer);
  const delay = tokens.expires_at - Date.now() - REFRESH_BUFFER_MS;
  if (delay <= 0) {
    void refreshAccessToken();
    return;
  }
  _refreshTimer = setTimeout(() => void refreshAccessToken(), delay);
  if (typeof _refreshTimer.unref === 'function') _refreshTimer.unref();
  logger.info(`Refresh запланирован через ${Math.round(delay / 1000)} сек`, { member_id: _memberId });
}

async function doRefresh(): Promise<TokenData> {
  if (!_tokens || !_memberId) throw new Error('Нет токенов для обновления');
  const { clientId, clientSecret } = getConfig();

  logger.info('Обновляем access_token', { member_id: _memberId });
  const resp = await axios.post<BitrixTokenResponse>(`${OAUTH_HOST}/oauth/token/`, null, {
    params: {
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: _tokens.refresh_token,
    },
    timeout: OAUTH_HTTP_TIMEOUT_MS,
  });

  const tokens: TokenData = { ...resp.data, expires_at: Date.now() + resp.data.expires_in * 1000 };
  _tokens = tokens;
  await saveTokensFor(_memberId, tokens);
  scheduleRefresh(tokens);
  logger.info('Токены обновлены', { member_id: _memberId });
  return tokens;
}

// ─── Совместимый с oauth.ts API ──────────────────────────────────────────────

export async function initAuth(): Promise<void> {
  _memberId = getMemberId();
  const stored = await loadTokensFor(_memberId);
  if (!stored) {
    throw new Error(
      `Токены для tenant member_id=${_memberId} не найдены в TOKENS_DIR. ` +
        'Сначала установите приложение на портал через Marketplace/Local-app install URL.'
    );
  }
  _tokens = stored;
  logger.info('Auth-режим: oauth_marketplace, токены загружены', { member_id: _memberId });

  if (_tokens.expires_at - Date.now() < REFRESH_BUFFER_MS) {
    await refreshAccessToken();
  } else {
    scheduleRefresh(_tokens);
  }
}

export function stopAuth(): void {
  if (_refreshTimer) {
    clearTimeout(_refreshTimer);
    _refreshTimer = null;
  }
}

export async function refreshAccessToken(): Promise<TokenData> {
  if (_refreshPromise) return _refreshPromise;
  _refreshPromise = doRefresh().finally(() => {
    _refreshPromise = null;
  });
  return _refreshPromise;
}

export async function getAccessToken(): Promise<string> {
  if (!_tokens) throw new Error('Marketplace OAuth не инициализирован. Вызовите initAuth().');
  if (_tokens.expires_at - Date.now() < 60_000) {
    await refreshAccessToken();
  }
  return _tokens.access_token;
}

export function getClientEndpoint(): string {
  if (_tokens?.client_endpoint) return _tokens.client_endpoint;
  throw new Error('Marketplace OAuth: нет client_endpoint в токенах.');
}

export function _resetForTests(): void {
  stopAuth();
  _memberId = null;
  _tokens = null;
  _refreshPromise = null;
}
