/**
 * CRM — Лиды
 * Инструменты: crm_lead_list, crm_lead_get, crm_lead_create, crm_lead_update
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmLead } from '../../types/bitrix.js';

// ─── Переиспользуемые схемы полей лида ───────────────────────────────────────

const multiFieldSchema = z.array(
  z.object({
    TYPE_ID: z.string().describe('Тип поля: PHONE, EMAIL'),
    VALUE: z.string(),
    VALUE_TYPE: z.string().default('WORK').describe('Вид: WORK, HOME, MOBILE и т.д.'),
  })
);

export function registerLeadTools(server: McpServer): void {
  // ── crm_lead_list ────────────────────────────────────────────────────────────
  server.tool(
    'crm_lead_list',
    'Получить список лидов Bitrix24 с фильтрацией, сортировкой и пагинацией. ' +
    'Возвращает { items[], total, next? }. До 50 записей на страницу. Если есть поле "next" — передайте его в "start" для следующей страницы.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр по полям лида. Примеры: { "STATUS_ID": "NEW" }, { ">OPPORTUNITY": "10000" }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe('Список возвращаемых полей. По умолчанию — все основные поля.'),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "DATE_CREATE": "DESC" }'),
      start: z.number().int().min(0).optional().describe('Смещение для пагинации. Берётся из поля "next" предыдущего ответа (0, 50, 100...).'),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<CrmLead>('crm.lead.list', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_lead_get ─────────────────────────────────────────────────────────────
  server.tool(
    'crm_lead_get',
    'Получить лид по его ID',
    {
      id: z.number().int().positive().describe('ID лида'),
    },
    async ({ id }) => {
      const lead = await call<CrmLead>('crm.lead.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(lead, null, 2) }],
      };
    }
  );

  // ── crm_lead_create ──────────────────────────────────────────────────────────
  server.tool(
    'crm_lead_create',
    'Создать новый лид',
    {
      title: z.string().describe('Название лида'),
      name: z.string().optional().describe('Имя контактного лица'),
      last_name: z.string().optional().describe('Фамилия контактного лица'),
      phone: multiFieldSchema.optional().describe('Телефоны'),
      email: multiFieldSchema.optional().describe('Email-адреса'),
      status_id: z.string().optional().describe('Статус лида (например: NEW, IN_PROCESS, CONVERTED)'),
      opportunity: z.number().optional().describe('Сумма лида'),
      currency_id: z.string().optional().describe('Валюта (например: KZT, USD)'),
      assigned_by_id: z.number().int().optional().describe('ID ответственного пользователя'),
      company_title: z.string().optional().describe('Название компании'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля лида'),
    },
    async ({ title, name, last_name, phone, email, status_id, opportunity, currency_id, assigned_by_id, company_title, extra_fields }) => {
      const fields: Record<string, unknown> = {
        TITLE: title,
        ...(name && { NAME: name }),
        ...(last_name && { LAST_NAME: last_name }),
        ...(phone && { PHONE: phone }),
        ...(email && { EMAIL: email }),
        ...(status_id && { STATUS_ID: status_id }),
        ...(opportunity !== undefined && { OPPORTUNITY: String(opportunity) }),
        ...(currency_id && { CURRENCY_ID: currency_id }),
        ...(assigned_by_id && { ASSIGNED_BY_ID: String(assigned_by_id) }),
        ...(company_title && { COMPANY_TITLE: company_title }),
        ...extra_fields,
      };
      const result = await call<{ ID: number }>('crm.lead.add', { fields });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ success: true, id: result.ID }, null, 2),
          },
        ],
      };
    }
  );

  // ── crm_lead_update ──────────────────────────────────────────────────────────
  server.tool(
    'crm_lead_update',
    'Обновить поля существующего лида',
    {
      id: z.number().int().positive().describe('ID лида'),
      fields: z.record(z.string(), z.unknown()).describe('Поля для обновления. Пример: { "STATUS_ID": "IN_PROCESS", "OPPORTUNITY": "50000" }'),
    },
    async ({ id, fields }) => {
      await call<boolean>('crm.lead.update', { id, fields });
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ success: true, id }, null, 2),
          },
        ],
      };
    }
  );
}
