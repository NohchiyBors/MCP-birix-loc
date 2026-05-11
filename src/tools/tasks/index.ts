/**
 * Задачи — точка входа.
 *
 * Инструменты:
 *   task_list, task_get, task_create, task_update, task_complete,
 *   task_comment_add, task_checklist_add, task_elapsed_add
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTaskTools } from './tasks.js';

export function registerTasksModule(server: McpServer): void {
  registerTaskTools(server);
}
