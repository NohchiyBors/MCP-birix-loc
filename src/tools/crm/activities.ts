/**
 * CRM — Дела (Активности)
 * Инструменты: crm_activity_list, crm_activity_create
 *
 * Типы дел (TYPE_ID):
 *   1 = Звонок, 2 = Встреча, 4 = Email, 6 = Задача CRM
 *
 * Типы владельца (OWNER_TYPE_ID):
 *   1 = Лид, 2 = Сделка, 3 = Контакт, 4 = Компания
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmActivity } from '../../types/bitrix.js';

const ownerTypeLabel = 'Тип владельца: 1=Лид, 2=Сделка, 3=Контакт, 4=Компания';
const activityTypeLabel = 'Тип дела: 1=Звонок, 2=Встреча, 4=Email, 6=Задача';

export function registerActivityTools(server: McpServer): void {
  // ── crm_activity_list ────────────────────────────────────────────────────────
  server.tool(
    'crm_activity_list',
    'Получить список дел (звонки, встречи, письма) по владельцу или фильтру',
    {
      owner_type_id: z.number().int().min(1).max(4).optional().describe(ownerTypeLabel),
      owner_id: z.number().int().positive().optional().describe('ID владельца (лида, сделки и т.д.)'),
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Дополнительный фильтр. Пример: { "TYPE_ID": 1, "COMPLETED": "N" }'),
      select: z.array(z.string()).optional(),
      start: z.number().int().min(0).optional(),
    },
    async ({ owner_type_id, owner_id, filter, select, start }) => {
      const combinedFilter: Record<string, unknown> = {
        ...(owner_type_id !== undefined && { OWNER_TYPE_ID: owner_type_id }),
        ...(owner_id !== undefined && { OWNER_ID: owner_id }),
        ...filter,
      };
      const result = await list<CrmActivity>('crm.activity.list', {
        filter: Object.keys(combinedFilter).length ? combinedFilter : undefined,
        select,
        start,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_activity_create ──────────────────────────────────────────────────────
  server.tool(
    'crm_activity_create',
    'Создать дело (звонок, встречу, письмо) и привязать к CRM-сущности',
    {
      subject: z.string().describe('Тема дела'),
      type_id: z.number().int().min(1).describe(activityTypeLabel),
      owner_type_id: z.number().int().min(1).max(4).describe(ownerTypeLabel),
      owner_id: z.number().int().positive().describe('ID владельца'),
      description: z.string().optional().describe('Описание / текст письма'),
      responsible_id: z.number().int().optional().describe('Ответственный (ID пользователя)'),
      deadline: z.string().optional().describe('Срок дела (ISO 8601 datetime)'),
      start_time: z.string().optional().describe('Начало (ISO 8601 datetime)'),
      end_time: z.string().optional().describe('Конец (ISO 8601 datetime)'),
      communications: z
        .array(
          z.object({
            VALUE: z.string().describe('Телефон или email'),
            TYPE: z.string().describe('Тип: PHONE, EMAIL'),
            ENTITY_TYPE_ID: z.number().int().optional(),
            ENTITY_ID: z.number().int().optional(),
          })
        )
        .optional()
        .describe('Данные для связи (кому звонить / куда писать)'),
      extra_fields: z.record(z.string(), z.unknown()).optional(),
    },
    async ({
      subject,
      type_id,
      owner_type_id,
      owner_id,
      description,
      responsible_id,
      deadline,
      start_time,
      end_time,
      communications,
      extra_fields,
    }) => {
      const fields: Record<string, unknown> = {
        SUBJECT: subject,
        TYPE_ID: type_id,
        OWNER_TYPE_ID: owner_type_id,
        OWNER_ID: owner_id,
        ...(description && { DESCRIPTION: description }),
        ...(responsible_id && { RESPONSIBLE_ID: String(responsible_id) }),
        ...(deadline && { DEADLINE: deadline }),
        ...(start_time && { START_TIME: start_time }),
        ...(end_time && { END_TIME: end_time }),
        ...(communications && { COMMUNICATIONS: communications }),
        ...extra_fields,
      };
      const result = await call<{ ID: number }>('crm.activity.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: result.ID }, null, 2) }],
      };
    }
  );
}
