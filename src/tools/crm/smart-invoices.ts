/**
 * CRM — Smart-счета (crm.item с entityTypeId=31)
 *
 * Современная замена устаревшего crm.invoice. Использует общий smart-process
 * API: crm.item.list / crm.item.get / crm.item.add с обязательным параметром
 * entityTypeId=31. Поля — camelCase: id, opportunity, currencyId, stageId,
 * companyId, contactId, dealId, accountNumber, beginDate, closeDate, и т.д.
 *
 * На портале asco.bitrix24.kz пока почти не используется (2 записи против 152
 * в crm.invoice), но именно за этим API будущее в Bitrix24.
 *
 * Инструменты: crm_smart_invoice_list, crm_smart_invoice_get, crm_smart_invoice_create
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call } from '../../client/bitrix.js';
import type { CrmSmartInvoice } from '../../types/bitrix.js';

const SMART_INVOICE_ENTITY_TYPE_ID = 31;

export function registerSmartInvoiceTools(server: McpServer): void {
  // ── crm_smart_invoice_list ──────────────────────────────────────────────────
  server.tool(
    'crm_smart_invoice_list',
    'Получить список smart-счетов (crm.item с entityTypeId=31). ' +
    'Возвращает массив items. Поддерживает пагинацию через "start". ' +
    'Поля camelCase: id, opportunity (сумма), currencyId, stageId, accountNumber, ' +
    'beginDate, closeDate, companyId, contactId, dealId, assignedById, createdTime. ' +
    'Это НЕ старая версия счетов (crm.invoice) и НЕ КП (crm.quote) — для них есть отдельные tools.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр. Примеры: { ">=createdTime": "2026-01-01T00:00:00" }, { "stageId": "DT31_1:N" }, { "dealId": 21988 }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe(
          'Список полей. Пример: ["id","accountNumber","opportunity","currencyId","stageId","createdTime","companyId","dealId"]'
        ),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC', 'asc', 'desc']))
        .optional()
        .describe('Сортировка. Пример: { "createdTime": "DESC" }'),
      start: z
        .number().int().min(0)
        .optional()
        .describe('Смещение для пагинации (0, 50, 100...)'),
    },
    async ({ filter, select, order, start }) => {
      const params: Record<string, unknown> = { entityTypeId: SMART_INVOICE_ENTITY_TYPE_ID };
      if (filter) params.filter = filter;
      if (select) params.select = select;
      if (order) params.order = order;
      if (start !== undefined) params.start = start;
      const result = await call<{ items: CrmSmartInvoice[] }>('crm.item.list', params);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_smart_invoice_get ───────────────────────────────────────────────────
  server.tool(
    'crm_smart_invoice_get',
    'Получить smart-счёт (crm.item с entityTypeId=31) по его ID со всеми полями',
    {
      id: z.number().int().positive().describe('ID smart-счёта'),
    },
    async ({ id }) => {
      const result = await call<{ item: CrmSmartInvoice }>('crm.item.get', {
        entityTypeId: SMART_INVOICE_ENTITY_TYPE_ID,
        id,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_smart_invoice_create ────────────────────────────────────────────────
  server.tool(
    'crm_smart_invoice_create',
    'Создать новый smart-счёт (crm.item с entityTypeId=31)',
    {
      title: z.string().optional().describe('Заголовок (необязательно)'),
      opportunity: z.number().optional().describe('Сумма счёта'),
      currency_id: z.string().optional().describe('Валюта (например: KZT, USD)'),
      stage_id: z.string().optional().describe('Стадия (например: DT31_1:N)'),
      account_number: z.string().optional().describe('Номер счёта'),
      begin_date: z.string().optional().describe('Дата выставления (ISO 8601: YYYY-MM-DDTHH:mm:ss±ZZ:ZZ)'),
      close_date: z.string().optional().describe('Срок оплаты (ISO 8601)'),
      company_id: z.number().int().optional().describe('ID компании'),
      contact_id: z.number().int().optional().describe('ID контакта'),
      deal_id: z.number().int().optional().describe('ID сделки'),
      assigned_by_id: z.number().int().optional().describe('ID ответственного'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля (camelCase)'),
    },
    async ({ title, opportunity, currency_id, stage_id, account_number, begin_date, close_date, company_id, contact_id, deal_id, assigned_by_id, extra_fields }) => {
      const fields: Record<string, unknown> = {
        ...(title !== undefined && { title }),
        ...(opportunity !== undefined && { opportunity }),
        ...(currency_id && { currencyId: currency_id }),
        ...(stage_id && { stageId: stage_id }),
        ...(account_number && { accountNumber: account_number }),
        ...(begin_date && { beginDate: begin_date }),
        ...(close_date && { closeDate: close_date }),
        ...(company_id && { companyId: company_id }),
        ...(contact_id && { contactId: contact_id }),
        ...(deal_id && { dealId: deal_id }),
        ...(assigned_by_id && { assignedById: assigned_by_id }),
        ...extra_fields,
      };
      const result = await call<{ item: CrmSmartInvoice }>('crm.item.add', {
        entityTypeId: SMART_INVOICE_ENTITY_TYPE_ID,
        fields,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: result.item?.id, item: result.item }, null, 2) }],
      };
    }
  );
}
