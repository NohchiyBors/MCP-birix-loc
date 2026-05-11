/**
 * CRM — Коммерческие предложения (crm.quote)
 *
 * До коммита #X эта сущность ошибочно называлась «Счета», потому что на портале
 * asco.bitrix24.kz crm.quote использовался как фактический документ «Счёт».
 * Это вводило в заблуждение: в Bitrix24 crm.quote — это именно
 * «Коммерческие предложения» (КП), а реальные счета живут в:
 *   - crm.invoice (старая версия — см. invoices.ts)
 *   - crm.item с entityTypeId=31 (smart-процесс — см. smart-invoices.ts)
 *
 * Инструменты: crm_quote_list, crm_quote_get, crm_quote_create, crm_quote_update
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmQuote } from '../../types/bitrix.js';

export function registerQuoteTools(server: McpServer): void {
  // ── crm_quote_list ─────────────────────────────────────────────────────────
  server.tool(
    'crm_quote_list',
    'Получить список коммерческих предложений (crm.quote) с фильтрацией, сортировкой и пагинацией. ' +
    'Возвращает { items: CrmQuote[], total: number, next?: number }. ' +
    'Одна страница — до 50 записей. Если в ответе есть поле "next" — передайте его значение в параметр "start" для получения следующей страницы. ' +
    'Повторяйте до тех пор, пока "next" не исчезнет из ответа. ' +
    'ВНИМАНИЕ: это КП, а не счета. Для счетов используйте crm_invoice_* (старая версия) или crm_smart_invoice_* (новая).',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр. Примеры: { "STATUS_ID": "SENT" }, { ">=DATE_CREATE": "2026-01-01", "<DATE_CREATE": "2026-02-01" }, { "DEAL_ID": "21988" }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe(
          'Список полей. Пример: ["ID","TITLE","STATUS_ID","OPPORTUNITY","CURRENCY_ID","DATE_CREATE","COMPANY_ID","DEAL_ID"]'
        ),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "DATE_CREATE": "DESC" }'),
      start: z
        .number().int().min(0)
        .optional()
        .describe('Смещение для пагинации (0, 50, 100...). Берётся из поля "next" предыдущего ответа'),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<CrmQuote>('crm.quote.list', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_quote_get ───────────────────────────────────────────────────────────
  server.tool(
    'crm_quote_get',
    'Получить коммерческое предложение (crm.quote) по его ID со всеми полями',
    {
      id: z.number().int().positive().describe('ID коммерческого предложения'),
    },
    async ({ id }) => {
      const quote = await call<CrmQuote>('crm.quote.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(quote, null, 2) }],
      };
    }
  );

  // ── crm_quote_create ────────────────────────────────────────────────────────
  server.tool(
    'crm_quote_create',
    'Создать новое коммерческое предложение (crm.quote)',
    {
      title: z.string().describe('Название КП'),
      deal_id: z.number().int().optional().describe('ID связанной сделки'),
      company_id: z.number().int().optional().describe('ID компании'),
      contact_id: z.number().int().optional().describe('ID контакта'),
      opportunity: z.number().optional().describe('Сумма КП'),
      currency_id: z.string().optional().describe('Валюта (например: KZT, USD)'),
      status_id: z.string().optional().describe('Статус КП (например: DRAFT, SENT, ACCEPTED)'),
      begindate: z.string().optional().describe('Дата начала (YYYY-MM-DD)'),
      closedate: z.string().optional().describe('Дата окончания (YYYY-MM-DD)'),
      assigned_by_id: z.number().int().optional().describe('ID ответственного'),
      content: z.string().optional().describe('Содержимое / условия КП'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля'),
    },
    async ({ title, deal_id, company_id, contact_id, opportunity, currency_id, status_id, begindate, closedate, assigned_by_id, content, extra_fields }) => {
      const fields: Record<string, unknown> = {
        TITLE: title,
        ...(deal_id && { DEAL_ID: String(deal_id) }),
        ...(company_id && { COMPANY_ID: String(company_id) }),
        ...(contact_id && { CONTACT_ID: String(contact_id) }),
        ...(opportunity !== undefined && { OPPORTUNITY: String(opportunity) }),
        ...(currency_id && { CURRENCY_ID: currency_id }),
        ...(status_id && { STATUS_ID: status_id }),
        ...(begindate && { BEGINDATE: begindate }),
        ...(closedate && { CLOSEDATE: closedate }),
        ...(assigned_by_id && { ASSIGNED_BY_ID: String(assigned_by_id) }),
        ...(content && { CONTENT: content }),
        ...extra_fields,
      };
      const result = await call<{ ID: number }>('crm.quote.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: result.ID }, null, 2) }],
      };
    }
  );

  // ── crm_quote_update ────────────────────────────────────────────────────────
  server.tool(
    'crm_quote_update',
    'Обновить поля существующего коммерческого предложения (crm.quote)',
    {
      id: z.number().int().positive().describe('ID коммерческого предложения'),
      fields: z
        .record(z.string(), z.unknown())
        .describe(
          'Поля для обновления. Пример: { "STATUS_ID": "ACCEPTED", "OPPORTUNITY": "150000" }'
        ),
    },
    async ({ id, fields }) => {
      await call<boolean>('crm.quote.update', { id, fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id }, null, 2) }],
      };
    }
  );
}
