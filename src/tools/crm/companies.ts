/**
 * CRM — Компании
 * Инструменты: crm_company_list, crm_company_get
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmCompany } from '../../types/bitrix.js';

export function registerCompanyTools(server: McpServer): void {
  // ── crm_company_list ─────────────────────────────────────────────────────────
  server.tool(
    'crm_company_list',
    'Получить список компаний Bitrix24 с фильтрацией и пагинацией. ' +
    'Возвращает { items[], total, next? }. До 50 записей на страницу. Если есть поле "next" — передайте его в "start" для следующей страницы.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Фильтр. Примеры: { "INDUSTRY": "IT" }, { "%TITLE": "ASCO" }'),
      select: z.array(z.string()).optional().describe('Список полей. Пример: ["ID","TITLE","PHONE"]'),
      order: z.record(z.string(), z.enum(['ASC', 'DESC'])).optional(),
      start: z.number().int().min(0).optional(),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<CrmCompany>('crm.company.list', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_company_get ──────────────────────────────────────────────────────────
  server.tool(
    'crm_company_get',
    'Получить компанию по её ID',
    {
      id: z.number().int().positive().describe('ID компании'),
    },
    async ({ id }) => {
      const company = await call<CrmCompany>('crm.company.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(company, null, 2) }],
      };
    }
  );
}
