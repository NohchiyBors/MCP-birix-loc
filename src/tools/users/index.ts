/**
 * Пользователи и структура компании — точка входа.
 *
 * Инструменты:
 *   user_list, user_get, user_current,
 *   department_list, department_structure
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerUsersTools } from './users.js';

export function registerUsersModule(server: McpServer): void {
  registerUsersTools(server);
}
