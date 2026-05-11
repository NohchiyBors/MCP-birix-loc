/**
 * Пользователи и структура компании
 * Инструменты: user_list, user_get, user_current, department_list, department_structure
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { BitrixUser, BitrixDepartment } from '../../types/bitrix.js';

export function registerUsersTools(server: McpServer): void {
  // ── user_list ─────────────────────────────────────────────────────────────────
  server.tool(
    'user_list',
    'Получить список пользователей портала с поиском и фильтрацией',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр. Примеры: { "ACTIVE": true }, { "%NAME": "Иван" }, { "UF_DEPARTMENT": 5 }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe(
          'Поля для выборки. Пример: ["ID","NAME","LAST_NAME","EMAIL","WORK_POSITION","UF_DEPARTMENT"]'
        ),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "LAST_NAME": "ASC" }'),
      start: z.number().int().min(0).optional(),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<BitrixUser>('user.get', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── user_get ──────────────────────────────────────────────────────────────────
  server.tool(
    'user_get',
    'Получить пользователя по его ID',
    {
      id: z.number().int().positive().describe('ID пользователя'),
    },
    async ({ id }) => {
      const result = await list<BitrixUser>('user.get', {
        filter: { ID: id },
      });
      const user = result.items[0] ?? null;
      return {
        content: [{ type: 'text', text: JSON.stringify(user, null, 2) }],
      };
    }
  );

  // ── user_current ──────────────────────────────────────────────────────────────
  server.tool(
    'user_current',
    'Получить профиль текущего авторизованного пользователя',
    {},
    async () => {
      const profile = await call<Record<string, unknown>>('profile');
      return {
        content: [{ type: 'text', text: JSON.stringify(profile, null, 2) }],
      };
    }
  );

  // ── department_list ───────────────────────────────────────────────────────────
  server.tool(
    'department_list',
    'Получить список отделов компании',
    {
      id: z
        .array(z.number().int())
        .optional()
        .describe('Фильтр по ID отделов (массив)'),
      parent: z
        .number()
        .int()
        .optional()
        .describe('ID родительского отдела (0 или не указывать — корневые отделы)'),
      name: z.string().optional().describe('Фильтр по названию отдела (поиск)'),
      sort: z
        .object({
          by: z.enum(['ID', 'NAME', 'SORT']).default('SORT'),
          order: z.enum(['ASC', 'DESC']).default('ASC'),
        })
        .optional()
        .describe('Сортировка'),
      start: z.number().int().min(0).optional(),
    },
    async ({ id, parent, name, sort, start }) => {
      const params: Record<string, unknown> = {
        ...(id?.length && { ID: id }),
        ...(parent !== undefined && { PARENT: parent }),
        ...(name && { NAME: name }),
        ...(sort && { sort: { [sort.by]: sort.order } }),
        ...(start !== undefined && { start }),
      };
      const result = await call<BitrixDepartment[]>('department.get', params);
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── department_structure ──────────────────────────────────────────────────────
  server.tool(
    'department_structure',
    'Получить дерево структуры компании — рекурсивно начиная с указанного отдела (или корня)',
    {
      root_id: z
        .number()
        .int()
        .optional()
        .describe('ID корневого отдела. Не указывать — с самого верхнего уровня.'),
    },
    async ({ root_id }) => {
      // Получаем все отделы за один запрос и строим дерево на клиенте
      const params: Record<string, unknown> = {};
      if (root_id !== undefined) params['PARENT'] = root_id;

      const depts = await call<BitrixDepartment[]>('department.get', params);

      // Строим дерево на основе PARENT
      function buildTree(items: BitrixDepartment[], parentId: string | null): unknown[] {
        return items
          .filter((d) => {
            const p = d.PARENT ?? null;
            return p === parentId || (parentId === null && !p);
          })
          .map((d) => ({
            ...d,
            children: buildTree(items, d.ID),
          }));
      }

      const tree = buildTree(
        Array.isArray(depts) ? depts : [],
        root_id !== undefined ? String(root_id) : null
      );

      return {
        content: [{ type: 'text', text: JSON.stringify(tree, null, 2) }],
      };
    }
  );
}
