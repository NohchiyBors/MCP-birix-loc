/**
 * CRM — Стадии воронки
 * Инструменты: crm_stage_list
 *
 * Возвращает стадии для указанной воронки сделок (category_id).
 * category_id = 0 — воронка по умолчанию.
 * Семантика стадии (SEMANTICS): '' = в работе, 'P' = успешно, 'F' = неудача.
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call } from '../../client/bitrix.js';
import type { CrmStage } from '../../types/bitrix.js';

export function registerStageTools(server: McpServer): void {
  // ── crm_stage_list ───────────────────────────────────────────────────────────
  server.tool(
    'crm_stage_list',
    'Получить список стадий воронки сделок. Используйте STATUS_ID из ответа при создании или обновлении сделки.',
    {
      category_id: z
        .number()
        .int()
        .min(0)
        .default(0)
        .describe('ID воронки (категории сделок). 0 — воронка по умолчанию'),
    },
    async ({ category_id }) => {
      const stages = await call<CrmStage[]>('crm.dealcategory.stages', {
        id: category_id,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(stages, null, 2) }],
      };
    }
  );
}
