/**
 * Batch-клиент для Bitrix24 REST API.
 *
 * Метод `batch` объединяет до 50 вызовов в один HTTP-запрос,
 * что позволяет значительно снизить количество round-trip'ов.
 *
 * Документация: https://apidocs.bitrix24.com/api-reference/common/batch.html
 */

import { call } from './bitrix.js';
import type { BatchCommand, BatchResult } from '../types/bitrix.js';
import { logger } from '../logger.js';

const MAX_BATCH_SIZE = 50;

/**
 * Выполняет batch-запрос к Bitrix24.
 *
 * @param commands  Массив команд (ключ, метод, параметры)
 * @param halt      Останавливать ли выполнение при ошибке в одной из команд (по умолчанию: нет)
 * @returns         Объект `BatchResult` с результатами по ключам
 *
 * @example
 * const result = await batch([
 *   { key: 'contacts', method: 'crm.contact.list', params: { filter: { COMPANY_ID: 42 } } },
 *   { key: 'deals',    method: 'crm.deal.list',    params: { filter: { COMPANY_ID: 42 } } },
 * ]);
 * console.log(result.result.contacts); // массив контактов
 * console.log(result.result.deals);    // массив сделок
 */
export async function batch(
  commands: BatchCommand[],
  halt = false
): Promise<BatchResult> {
  if (commands.length === 0) throw new Error('batch: список команд пуст');
  if (commands.length > MAX_BATCH_SIZE) {
    throw new Error(
      `batch: максимум ${MAX_BATCH_SIZE} команд за раз, передано ${commands.length}`
    );
  }

  // Bitrix24 ожидает структуру:
  // { halt: 0|1, cmd: { key1: "method1?param=val", key2: "method2?param=val" } }
  const cmd: Record<string, string> = {};
  for (const { key, method, params } of commands) {
    if (params && Object.keys(params).length > 0) {
      const qs = buildQueryString(params);
      cmd[key] = `${method}?${qs}`;
    } else {
      cmd[key] = method;
    }
  }

  logger.debug('Batch-запрос', { count: commands.length, halt });

  return call<BatchResult>('batch', {
    halt: halt ? 1 : 0,
    cmd,
  });
}

/**
 * Разбивает большой массив команд на батчи по MAX_BATCH_SIZE
 * и выполняет их последовательно.
 */
export async function batchAll(
  commands: BatchCommand[],
  halt = false
): Promise<BatchResult> {
  const combined: BatchResult = {
    result: {},
    result_error: {},
    result_total: {},
    result_next: {},
    result_time: {},
    time: { start: 0, finish: 0, duration: 0, processing: 0, date_start: '', date_finish: '', operating_reset_at: 0, operating: 0 },
  };

  for (let i = 0; i < commands.length; i += MAX_BATCH_SIZE) {
    const chunk = commands.slice(i, i + MAX_BATCH_SIZE);
    const result = await batch(chunk, halt);
    Object.assign(combined.result, result.result);
    Object.assign(combined.result_error, result.result_error);
    Object.assign(combined.result_total, result.result_total);
    Object.assign(combined.result_next, result.result_next);
    Object.assign(combined.result_time, result.result_time);
  }

  return combined;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildQueryString(params: Record<string, unknown>, prefix = ''): string {
  const parts: string[] = [];

  for (const [key, value] of Object.entries(params)) {
    const fullKey = prefix ? `${prefix}[${key}]` : key;

    if (value === null || value === undefined) continue;

    if (Array.isArray(value)) {
      value.forEach((item, idx) => {
        if (typeof item === 'object' && item !== null) {
          parts.push(buildQueryString(item as Record<string, unknown>, `${fullKey}[${idx}]`));
        } else {
          parts.push(`${encodeURIComponent(`${fullKey}[${idx}]`)}=${encodeURIComponent(String(item))}`);
        }
      });
    } else if (typeof value === 'object') {
      parts.push(buildQueryString(value as Record<string, unknown>, fullKey));
    } else {
      parts.push(`${encodeURIComponent(fullKey)}=${encodeURIComponent(String(value))}`);
    }
  }

  return parts.join('&');
}
