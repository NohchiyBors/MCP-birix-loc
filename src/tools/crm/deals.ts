/**
 * CRM — Сделки
 * Инструменты: crm_deal_list, crm_deal_get, crm_deal_create, crm_deal_update
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmDeal } from '../../types/bitrix.js';

export function registerDealTools(server: McpServer): void {
  // ── crm_deal_list ────────────────────────────────────────────────────────────
  server.tool(
    'crm_deal_list',
    'Получить список сделок Bitrix24 с фильтрацией, сортировкой и пагинацией. ' +
    'Возвращает { items: CrmDeal[], total: number, next?: number }. ' +
    'Одна страница — до 50 записей. Если в ответе есть поле "next" — передайте его значение в параметр "start" для получения следующей страницы. ' +
    'Повторяйте до тех пор, пока "next" не исчезнет из ответа.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр по полям сделки. Примеры: { "STAGE_ID": "WON" }, { ">=DATE_CREATE": "2026-02-27", "<DATE_CREATE": "2026-02-28" }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe('Список полей. Пример: ["ID","TITLE","STAGE_ID","OPPORTUNITY","DATE_CREATE"]'),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "DATE_CREATE": "ASC" }'),
      start: z.number().int().min(0).optional().describe('Смещение для пагинации (0, 50, 100...). Берётся из поля "next" предыдущего ответа'),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<CrmDeal>('crm.deal.list', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_deal_get ─────────────────────────────────────────────────────────────
  server.tool(
    'crm_deal_get',
    'Получить сделку по её ID',
    {
      id: z.number().int().positive().describe('ID сделки'),
    },
    async ({ id }) => {
      const deal = await call<CrmDeal>('crm.deal.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(deal, null, 2) }],
      };
    }
  );

  // ── crm_deal_create ──────────────────────────────────────────────────────────
  server.tool(
    'crm_deal_create',
    'Создать новую сделку',
    {
      title: z.string().describe('Название сделки'),
      stage_id: z.string().optional().describe('ID стадии (например: NEW, WON, LOSE). Список стадий — crm_stage_list'),
      contact_id: z.number().int().optional().describe('ID контакта'),
      company_id: z.number().int().optional().describe('ID компании'),
      opportunity: z.number().optional().describe('Сумма сделки'),
      currency_id: z.string().optional().describe('Валюта (например: KZT, USD)'),
      category_id: z.number().int().optional().describe('ID воронки (категории сделок). 0 — воронка по умолчанию'),
      closedate: z.string().optional().describe('Планируемая дата закрытия (YYYY-MM-DD)'),
      assigned_by_id: z.number().int().optional().describe('ID ответственного'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля'),
    },
    async ({ title, stage_id, contact_id, company_id, opportunity, currency_id, category_id, closedate, assigned_by_id, extra_fields }) => {
      const fields: Record<string, unknown> = {
        TITLE: title,
        ...(stage_id && { STAGE_ID: stage_id }),
        ...(contact_id && { CONTACT_ID: String(contact_id) }),
        ...(company_id && { COMPANY_ID: String(company_id) }),
        ...(opportunity !== undefined && { OPPORTUNITY: String(opportunity) }),
        ...(currency_id && { CURRENCY_ID: currency_id }),
        ...(category_id !== undefined && { CATEGORY_ID: String(category_id) }),
        ...(closedate && { CLOSEDATE: closedate }),
        ...(assigned_by_id && { ASSIGNED_BY_ID: String(assigned_by_id) }),
        ...extra_fields,
      };
      const result = await call<{ ID: number }>('crm.deal.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: result.ID }, null, 2) }],
      };
    }
  );

  // ── crm_deal_update ──────────────────────────────────────────────────────────
  server.tool(
    'crm_deal_update',
    'Обновить поля существующей сделки',
    {
      id: z.number().int().positive().describe('ID сделки'),
      fields: z
        .record(z.string(), z.unknown())
        .describe('Поля для обновления. Пример: { "STAGE_ID": "WON", "OPPORTUNITY": "100000" }'),
    },
    async ({ id, fields }) => {
      await call<boolean>('crm.deal.update', { id, fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id }, null, 2) }],
      };
    }
  );
}
