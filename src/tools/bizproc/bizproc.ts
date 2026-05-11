/**
 * Бизнес-процессы и роботы
 * Инструменты: bp_workflow_list, bp_workflow_start, bp_workflow_terminate,
 *              bp_task_list, bp_task_complete, bp_robot_list
 *
 * Статусы процесса (STATE):
 *   running | suspended | completed | terminated | faulted
 *
 * Статусы задачи BP (STATUS):
 *   0=ожидает, 1=выполняется, 2=завершена, 3=ошибка
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call } from '../../client/bitrix.js';
import type { BizprocWorkflow, BizprocTask, BizprocRobot } from '../../types/bitrix.js';

export function registerBizprocTools(server: McpServer): void {
  // ── bp_workflow_list ──────────────────────────────────────────────────────────
  server.tool(
    'bp_workflow_list',
    'Получить список экземпляров запущенных бизнес-процессов',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр. Примеры: { "STATE": "running" }, { "STARTED_BY": 5, "TEMPLATE_ID": 10 }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe('Поля. Пример: ["ID","TEMPLATE_ID","STATE","STARTED","DOCUMENT_ID"]'),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "STARTED": "DESC" }'),
      start: z.number().int().min(0).optional(),
    },
    async ({ filter, select, order, start }) => {
      const resp = await call<{ workflows: BizprocWorkflow[]; size: number }>(
        'bizproc.workflow.instances',
        { filter, select, order, start }
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(resp, null, 2) }],
      };
    }
  );

  // ── bp_workflow_start ─────────────────────────────────────────────────────────
  server.tool(
    'bp_workflow_start',
    'Запустить бизнес-процесс для документа',
    {
      template_id: z.number().int().positive().describe('ID шаблона бизнес-процесса'),
      document_id: z
        .array(z.string())
        .length(3)
        .describe(
          'Идентификатор документа: массив из 3 элементов [MODULE_ID, ENTITY, ID]. ' +
          'Пример для лида: ["crm", "CCrmDocumentLead", "LEAD_1"]'
        ),
      parameters: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Параметры запуска бизнес-процесса'),
    },
    async ({ template_id, document_id, parameters }) => {
      const resp = await call<{ id: string }>('bizproc.workflow.start', {
        TEMPLATE_ID: template_id,
        DOCUMENT_ID: document_id,
        ...(parameters && { PARAMETERS: parameters }),
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, workflowId: resp.id }, null, 2) }],
      };
    }
  );

  // ── bp_workflow_terminate ─────────────────────────────────────────────────────
  server.tool(
    'bp_workflow_terminate',
    'Принудительно завершить (остановить) запущенный бизнес-процесс',
    {
      workflow_id: z.string().describe('ID запущенного экземпляра бизнес-процесса'),
      status: z
        .string()
        .optional()
        .describe('Статус завершения (произвольная строка для лога)'),
    },
    async ({ workflow_id, status }) => {
      await call<boolean>('bizproc.workflow.terminate', {
        ID: workflow_id,
        ...(status && { STATUS: status }),
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, workflowId: workflow_id }, null, 2) }],
      };
    }
  );

  // ── bp_task_list ──────────────────────────────────────────────────────────────
  server.tool(
    'bp_task_list',
    'Получить список задач бизнес-процессов, назначенных пользователям',
    {
      user_id: z
        .number()
        .int()
        .optional()
        .describe('ID пользователя. Не указывать — задачи текущего пользователя.'),
      workflow_id: z
        .string()
        .optional()
        .describe('Фильтр по ID бизнес-процесса'),
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Дополнительный фильтр. Пример: { "STATUS": 0 } (0 = ожидает выполнения)'),
    },
    async ({ user_id, workflow_id, filter }) => {
      const params: Record<string, unknown> = {
        ...(user_id && { USER_ID: user_id }),
        ...(workflow_id && { WORKFLOW_ID: workflow_id }),
        ...(filter && { FILTER: filter }),
      };
      const resp = await call<{ tasks: BizprocTask[]; size: number }>(
        'bizproc.task.list',
        params
      );
      return {
        content: [{ type: 'text', text: JSON.stringify(resp, null, 2) }],
      };
    }
  );

  // ── bp_task_complete ──────────────────────────────────────────────────────────
  server.tool(
    'bp_task_complete',
    'Выполнить (подтвердить) задачу бизнес-процесса',
    {
      task_id: z.number().int().positive().describe('ID задачи бизнес-процесса'),
      user_id: z.number().int().positive().describe('ID пользователя, выполняющего задачу'),
      status: z
        .string()
        .describe(
          'Статус выполнения — ключ кнопки из задачи. ' +
          'Обычно: "Yes" (принять), "No" (отклонить). ' +
          'Точные значения зависят от шаблона бизнес-процесса.'
        ),
      comment: z.string().optional().describe('Комментарий к решению (необязательный)'),
      fields: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Дополнительные поля задачи'),
    },
    async ({ task_id, user_id, status, comment, fields }) => {
      await call<boolean>('bizproc.task.complete', {
        TASK_ID: task_id,
        USER_ID: user_id,
        STATUS: status,
        ...(comment && { COMMENT: comment }),
        ...(fields && { FIELDS: fields }),
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, taskId: task_id }, null, 2) }],
      };
    }
  );

  // ── bp_robot_list ─────────────────────────────────────────────────────────────
  server.tool(
    'bp_robot_list',
    'Получить список зарегистрированных роботов бизнес-процессов',
    {},
    async () => {
      const resp = await call<BizprocRobot[]>('bizproc.robot.list');
      return {
        content: [{ type: 'text', text: JSON.stringify(resp, null, 2) }],
      };
    }
  );
}
