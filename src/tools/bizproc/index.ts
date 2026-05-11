/**
 * Бизнес-процессы и роботы — точка входа.
 *
 * Инструменты:
 *   bp_workflow_list, bp_workflow_start, bp_workflow_terminate,
 *   bp_task_list, bp_task_complete, bp_robot_list
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerBizprocTools } from './bizproc.js';

export function registerBizprocModule(server: McpServer): void {
  registerBizprocTools(server);
}
