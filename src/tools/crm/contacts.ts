/**
 * CRM — Контакты
 * Инструменты: crm_contact_list, crm_contact_get, crm_contact_create
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmContact } from '../../types/bitrix.js';

const multiFieldSchema = z.array(
  z.object({
    TYPE_ID: z.string().describe('Тип: PHONE или EMAIL'),
    VALUE: z.string(),
    VALUE_TYPE: z.string().default('WORK'),
  })
);

export function registerContactTools(server: McpServer): void {
  // ── crm_contact_list ─────────────────────────────────────────────────────────
  server.tool(
    'crm_contact_list',
    'Получить список контактов Bitrix24 с фильтрацией и пагинацией. ' +
    'Возвращает { items[], total, next? }. До 50 записей на страницу. Если есть поле "next" — передайте его в "start" для следующей страницы.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Фильтр. Примеры: { "COMPANY_ID": "5" }, { "%NAME": "Иван" }'),
      select: z.array(z.string()).optional().describe('Список возвращаемых полей'),
      order: z.record(z.string(), z.enum(['ASC', 'DESC'])).optional(),
      start: z.number().int().min(0).optional(),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<CrmContact>('crm.contact.list', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_contact_get ──────────────────────────────────────────────────────────
  server.tool(
    'crm_contact_get',
    'Получить контакт по его ID',
    {
      id: z.number().int().positive().describe('ID контакта'),
    },
    async ({ id }) => {
      const contact = await call<CrmContact>('crm.contact.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(contact, null, 2) }],
      };
    }
  );

  // ── crm_contact_create ───────────────────────────────────────────────────────
  server.tool(
    'crm_contact_create',
    'Создать новый контакт',
    {
      name: z.string().optional().describe('Имя'),
      last_name: z.string().optional().describe('Фамилия'),
      second_name: z.string().optional().describe('Отчество'),
      phone: multiFieldSchema.optional().describe('Телефоны'),
      email: multiFieldSchema.optional().describe('Email-адреса'),
      company_id: z.number().int().optional().describe('ID компании'),
      post: z.string().optional().describe('Должность'),
      assigned_by_id: z.number().int().optional().describe('ID ответственного'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля'),
    },
    async ({ name, last_name, second_name, phone, email, company_id, post, assigned_by_id, extra_fields }) => {
      const fields: Record<string, unknown> = {
        ...(name && { NAME: name }),
        ...(last_name && { LAST_NAME: last_name }),
        ...(second_name && { SECOND_NAME: second_name }),
        ...(phone && { PHONE: phone }),
        ...(email && { EMAIL: email }),
        ...(company_id && { COMPANY_ID: String(company_id) }),
        ...(post && { POST: post }),
        ...(assigned_by_id && { ASSIGNED_BY_ID: String(assigned_by_id) }),
        ...extra_fields,
      };
      const result = await call<{ ID: number }>('crm.contact.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: result.ID }, null, 2) }],
      };
    }
  );
}
