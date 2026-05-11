/**
 * Webhook-режим (упрощённый dev-доступ к Bitrix24).
 *
 * Bitrix24 поддерживает «входящие webhook'и»: админ создаёт URL вида
 *   https://<portal>.bitrix24.kz/rest/<userId>/<key>/
 * с заранее выбранными scope (чекбоксами в админ-панели).
 *
 * Этот URL уже содержит ключ авторизации — никакой Bearer-заголовок не нужен.
 * Все REST-методы вызываются как `${WEBHOOK_URL}<method>.json`.
 *
 * Подходит для:
 *   - локальной разработки и тестирования на ASCO
 *   - быстрых интеграций «один портал, один пользователь»
 * Не подходит для:
 *   - распространения через Marketplace (там обязателен OAuth)
 *   - действий от имени нескольких юзеров
 */

import { logger } from '../logger.js';

let _webhookUrl: string | null = null;

function readEnv(): string {
  const raw = process.env.BITRIX24_WEBHOOK_URL;
  if (!raw) {
    throw new Error(
      'AUTH_MODE=webhook требует BITRIX24_WEBHOOK_URL в окружении. ' +
        'Создайте webhook на портале (Разработчикам → Другое → Входящий вебхук) ' +
        'и скопируйте URL.'
    );
  }
  return raw;
}

function validate(url: string): string {
  // Bitrix-webhook URL: https://<host>/rest/<userId>/<key>/
  const re = /^https?:\/\/[^/]+\/rest\/\d+\/[a-zA-Z0-9]+\/?$/;
  if (!re.test(url)) {
    throw new Error(
      `BITRIX24_WEBHOOK_URL не похож на Bitrix24 webhook. Ожидалось: https://<portal>/rest/<userId>/<key>/. Получено: ${url.replace(/\/[a-zA-Z0-9]+\/?$/, '/<key>/')}`
    );
  }
  // Гарантируем завершающий слэш — REST-метод склеивается напрямую
  return url.endsWith('/') ? url : `${url}/`;
}

// ─── Совместимый с oauth.ts API ──────────────────────────────────────────────

export async function initAuth(): Promise<void> {
  _webhookUrl = validate(readEnv());
  logger.info('Auth-режим: webhook', {
    portal: new URL(_webhookUrl).host,
  });
}

export function stopAuth(): void {
  _webhookUrl = null;
}

/** Webhook не использует Bearer — возвращаем пустую строку.
 *  bitrix.ts увидит её и не подставит заголовок Authorization. */
export async function getAccessToken(): Promise<string> {
  if (!_webhookUrl) throw new Error('Webhook auth не инициализирован. Вызовите initAuth().');
  return '';
}

export function getClientEndpoint(): string {
  if (!_webhookUrl) throw new Error('Webhook auth не инициализирован. Вызовите initAuth().');
  return _webhookUrl;
}

/** В webhook-режиме нет refresh — токен статичен. */
export async function refreshAccessToken(): Promise<never> {
  throw new Error('Webhook-режим не поддерживает refresh; ротация ключа делается админом портала.');
}

export function _resetForTests(): void {
  _webhookUrl = null;
}
