/**
 * Задачи и проекты
 * Инструменты: task_list, task_get, task_create, task_update,
 *              task_complete, task_comment_add, task_checklist_add, task_elapsed_add
 *
 * Статусы задачи:
 *   1 = Ждёт, 2 = В работе, 3 = Ожидание, 4 = Отложена, 5 = Завершена, 7 = Отменена
 *
 * Приоритеты: 0 = низкий, 1 = средний, 2 = высокий
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { BitrixTask, BitrixChecklistItem, BitrixTaskElapsed } from '../../types/bitrix.js';

// tasks.task.list оборачивает результат в { tasks: [...] }
interface TaskListResult {
  tasks: BitrixTask[];
}

export function registerTaskTools(server: McpServer): void {
  // ── task_list ─────────────────────────────────────────────────────────────────
  server.tool(
    'task_list',
    'Получить список задач с фильтрацией, сортировкой и пагинацией. ' +
    'Возвращает { items[], total, next? }. До 50 записей на страницу. Если есть поле "next" — передайте его в "start" для следующей страницы.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр. Примеры: { "RESPONSIBLE_ID": 5, "STATUS": 2 }, { "GROUP_ID": 10, "!STATUS": 5 }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe('Поля для выборки. Пример: ["ID","TITLE","STATUS","DEADLINE"]'),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "DEADLINE": "ASC" }'),
      start: z.number().int().min(0).optional().describe('Смещение для пагинации. Берётся из поля "next" предыдущего ответа (0, 50, 100...).'),
    },
    async ({ filter, select, order, start }) => {
      const resp = await list<TaskListResult>('tasks.task.list', { filter, select, order, start });
      // Распаковываем вложенный массив tasks
      const tasks = resp.items.flatMap((r) => r.tasks ?? []);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ tasks, total: resp.total, next: resp.next }, null, 2),
          },
        ],
      };
    }
  );

  // ── task_get ──────────────────────────────────────────────────────────────────
  server.tool(
    'task_get',
    'Получить задачу по ID (с чеклистом, затраченным временем и др.)',
    {
      id: z.number().int().positive().describe('ID задачи'),
      select: z
        .array(z.string())
        .optional()
        .describe(
          'Дополнительные поля. Пример: ["CHECKLIST","ELAPSED_TIME","UF_CRM_TASK"]'
        ),
    },
    async ({ id, select }) => {
      const resp = await call<{ task: BitrixTask }>('tasks.task.get', { taskId: id, select });
      return {
        content: [{ type: 'text', text: JSON.stringify(resp.task, null, 2) }],
      };
    }
  );

  // ── task_create ───────────────────────────────────────────────────────────────
  server.tool(
    'task_create',
    'Создать новую задачу',
    {
      title: z.string().describe('Название задачи'),
      description: z.string().optional().describe('Описание (поддерживает BB-код)'),
      responsible_id: z.number().int().positive().describe('ID ответственного'),
      deadline: z
        .string()
        .optional()
        .describe('Дедлайн (ISO 8601: YYYY-MM-DDTHH:mm:ss±ZZ:ZZ)'),
      start_date_plan: z.string().optional().describe('Плановая дата начала (ISO 8601)'),
      priority: z
        .number()
        .int()
        .min(0)
        .max(2)
        .optional()
        .describe('Приоритет: 0=низкий, 1=средний, 2=высокий'),
      group_id: z.number().int().optional().describe('ID рабочей группы (проекта)'),
      parent_id: z.number().int().optional().describe('ID родительской задачи'),
      time_estimate: z
        .number()
        .int()
        .optional()
        .describe('Оценка времени в секундах'),
      auditors: z
        .array(z.number().int())
        .optional()
        .describe('Наблюдатели — массив ID пользователей'),
      accomplices: z
        .array(z.number().int())
        .optional()
        .describe('Соисполнители — массив ID пользователей'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля'),
    },
    async ({
      title,
      description,
      responsible_id,
      deadline,
      start_date_plan,
      priority,
      group_id,
      parent_id,
      time_estimate,
      auditors,
      accomplices,
      extra_fields,
    }) => {
      const fields: Record<string, unknown> = {
        TITLE: title,
        RESPONSIBLE_ID: responsible_id,
        ...(description && { DESCRIPTION: description }),
        ...(deadline && { DEADLINE: deadline }),
        ...(start_date_plan && { START_DATE_PLAN: start_date_plan }),
        ...(priority !== undefined && { PRIORITY: priority }),
        ...(group_id && { GROUP_ID: group_id }),
        ...(parent_id && { PARENT_ID: parent_id }),
        ...(time_estimate && { TIME_ESTIMATE: time_estimate }),
        ...(auditors?.length && { AUDITORS: auditors }),
        ...(accomplices?.length && { ACCOMPLICES: accomplices }),
        ...extra_fields,
      };
      const resp = await call<{ task: BitrixTask }>('tasks.task.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: resp.task.id }, null, 2) }],
      };
    }
  );

  // ── task_update ───────────────────────────────────────────────────────────────
  server.tool(
    'task_update',
    'Обновить поля существующей задачи',
    {
      id: z.number().int().positive().describe('ID задачи'),
      fields: z
        .record(z.string(), z.unknown())
        .describe(
          'Поля для обновления. Пример: { "DEADLINE": "2026-03-01T18:00:00+06:00", "PRIORITY": 2 }'
        ),
    },
    async ({ id, fields }) => {
      await call<{ task: BitrixTask }>('tasks.task.update', { taskId: id, fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id }, null, 2) }],
      };
    }
  );

  // ── task_complete ─────────────────────────────────────────────────────────────
  server.tool(
    'task_complete',
    'Завершить задачу (перевести в статус «Завершена»)',
    {
      id: z.number().int().positive().describe('ID задачи'),
    },
    async ({ id }) => {
      await call<boolean>('tasks.task.complete', { taskId: id });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id }, null, 2) }],
      };
    }
  );

  // ── task_comment_add ──────────────────────────────────────────────────────────
  server.tool(
    'task_comment_add',
    'Добавить комментарий к задаче (начиная с tasks 25.700.0 — через чат задачи)',
    {
      task_id: z.number().int().positive().describe('ID задачи'),
      message: z.string().describe('Текст комментария'),
    },
    async ({ task_id, message }) => {
      const resp = await call<{ messageId: number }>('tasks.task.chat.message.send', {
        TASK_ID: task_id,
        MESSAGE: message,
      });
      return {
        content: [
          { type: 'text', text: JSON.stringify({ success: true, messageId: resp.messageId }, null, 2) },
        ],
      };
    }
  );

  // ── task_checklist_add ────────────────────────────────────────────────────────
  server.tool(
    'task_checklist_add',
    'Добавить пункт чеклиста к задаче',
    {
      task_id: z.number().int().positive().describe('ID задачи'),
      title: z.string().describe('Текст пункта чеклиста'),
      is_complete: z
        .boolean()
        .default(false)
        .describe('Пункт уже выполнен? (по умолчанию: false)'),
      sort_index: z.number().int().optional().describe('Порядок сортировки'),
    },
    async ({ task_id, title, is_complete, sort_index }) => {
      const fields: Partial<BitrixChecklistItem> = {
        title,
        isComplete: is_complete,
        ...(sort_index !== undefined && { sortIndex: sort_index }),
      };
      const resp = await call<{ id: string }>('task.checklistitem.add', {
        TASKID: task_id,
        FIELDS: fields,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: resp.id }, null, 2) }],
      };
    }
  );

  // ── task_elapsed_add ──────────────────────────────────────────────────────────
  server.tool(
    'task_elapsed_add',
    'Внести затраченное время на задачу',
    {
      task_id: z.number().int().positive().describe('ID задачи'),
      user_id: z.number().int().positive().describe('ID пользователя'),
      minutes: z.number().int().positive().describe('Затраченное время в минутах'),
      comment: z.string().optional().describe('Комментарий к записи'),
    },
    async ({ task_id, user_id, minutes, comment }) => {
      const fields: Partial<BitrixTaskElapsed> = {
        TASK_ID: String(task_id),
        USER_ID: String(user_id),
        MINUTES: minutes,
        ...(comment && { COMMENT_TEXT: comment }),
      };
      const resp = await call<{ id: string }>('task.elapseditem.add', {
        TASKID: task_id,
        FIELDS: fields,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: resp.id }, null, 2) }],
      };
    }
  );
}
