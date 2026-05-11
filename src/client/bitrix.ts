/**
 * HTTP-клиент для Bitrix24 REST API.
 *
 * - Bearer Authorization подставляется автоматически (refresh запускается прозрачно).
 *   В webhook-режиме getAccessToken() возвращает пустую строку — Bearer не добавляется,
 *   ключ авторизации уже зашит в URL вебхука.
 * - Повторы на 401 (после refresh), 429 (с Retry-After), 5xx и сетевых ошибках.
 * - Базовый URL берётся из getClientEndpoint() — один из:
 *     oauth_local       — `${portal}/rest/`
 *     oauth_marketplace — `client_endpoint` из токенов tenant'а
 *     webhook           — `BITRIX24_WEBHOOK_URL` (уже включает /rest/<userId>/<key>/)
 */

import axios, { type AxiosInstance, type AxiosError } from 'axios';
import axiosRetry, { isNetworkError, isRetryableError } from 'axios-retry';
import { getAccessToken, getClientEndpoint, refreshAccessToken } from '../auth/oauth.js';
import type {
  BitrixResponse,
  BitrixListResponse,
  BitrixListParams,
} from '../types/bitrix.js';
import { logger } from '../logger.js';

// ─── Ошибка API ───────────────────────────────────────────────────────────────

export class BitrixApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly description: string
  ) {
    super(`[${code}] ${description}`);
    this.name = 'BitrixApiError';
  }
}

// ─── Создание экземпляра ──────────────────────────────────────────────────────

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const LIST_ALL_MAX_ITERATIONS = 200;

function createAxiosInstance(): AxiosInstance {
  const instance = axios.create({
    timeout: DEFAULT_REQUEST_TIMEOUT_MS,
    headers: { 'Content-Type': 'application/json' },
  });

  axiosRetry(instance, {
    retries: 3,
    retryDelay: (retryCount, error) => {
      const retryAfter = (error.response?.headers as Record<string, string>)?.['retry-after'];
      if (retryAfter) {
        const ms = parseInt(retryAfter, 10) * 1000;
        if (Number.isFinite(ms) && ms >= 0) {
          logger.warn(`Rate-limited. Ожидание ${ms} мс...`);
          return ms;
        }
      }
      const delay = axiosRetry.exponentialDelay(retryCount);
      logger.warn(`Retry ${retryCount}, задержка ${delay} мс`);
      return delay;
    },
    retryCondition: (error: AxiosError) => {
      const status = error.response?.status;
      return (
        isNetworkError(error) ||
        isRetryableError(error) ||
        status === 401 ||
        status === 429 ||
        (status !== undefined && status >= 500)
      );
    },
    onRetry: async (retryCount, error) => {
      const status = error.response?.status;
      if (status === 401) {
        try {
          await refreshAccessToken();
          logger.info('Принудительный refresh токена после 401');
        } catch (refreshErr) {
          logger.error('Ошибка refresh после 401', {
            message: (refreshErr as Error).message,
          });
        }
      }
      logger.warn(`Повтор запроса #${retryCount}`, {
        url: error.config?.url,
        status,
      });
    },
  });

  // Запрос: подставляем baseURL и (опционально) Bearer-токен
  instance.interceptors.request.use(async (config) => {
    config.baseURL = getClientEndpoint();
    const token = await getAccessToken();
    if (token) {
      // oauth_local / oauth_marketplace — добавляем Bearer
      config.headers.Authorization = `Bearer ${token}`;
    } else {
      // webhook — никаких заголовков; на всякий случай чистим, если был
      delete (config.headers as Record<string, unknown>).Authorization;
    }
    return config;
  });

  // Ответ: разворачиваем bitrix-ошибку в BitrixApiError
  instance.interceptors.response.use(
    (response) => {
      const data = response.data as { error?: string; error_description?: string };
      if (data?.error) {
        const err = new BitrixApiError(data.error, data.error_description ?? '');
        logger.error('Bitrix API error', { code: err.code, description: err.description });
        return Promise.reject(err);
      }
      return response;
    },
    (error: AxiosError) => {
      logger.error('HTTP ошибка', {
        status: error.response?.status,
        url: error.config?.url,
        message: error.message,
      });
      return Promise.reject(error);
    }
  );

  return instance;
}

export const http = createAxiosInstance();

// ─── Публичный API ────────────────────────────────────────────────────────────

export async function call<T>(
  method: string,
  params?: Record<string, unknown>
): Promise<T> {
  const resp = await http.post<BitrixResponse<T>>(method + '.json', params ?? {});
  return resp.data.result;
}

export async function list<T>(
  method: string,
  params?: BitrixListParams
): Promise<{ items: T[]; total: number; next?: number }> {
  const resp = await http.post<BitrixListResponse<T>>(method + '.json', params ?? {});
  return {
    items: resp.data.result,
    total: resp.data.total,
    next: resp.data.next,
  };
}

export async function listAll<T>(
  method: string,
  params?: Omit<BitrixListParams, 'start'>
): Promise<T[]> {
  const items: T[] = [];
  let start: number | undefined = 0;
  let iterations = 0;
  let lastStart = -1;

  while (start !== undefined) {
    if (++iterations > LIST_ALL_MAX_ITERATIONS) {
      throw new Error(
        `listAll: превышен лимит ${LIST_ALL_MAX_ITERATIONS} итераций для метода ${method}`
      );
    }
    if (start === lastStart) {
      throw new Error(
        `listAll: API вернул тот же next=${start} дважды для ${method}`
      );
    }
    lastStart = start;
    const page: { items: T[]; total: number; next?: number } = await list<T>(method, {
      ...params,
      start,
    });
    items.push(...page.items);
    start = page.next;
  }
  return items;
}
