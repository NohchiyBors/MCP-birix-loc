/**
 * Чаты и мессенджер — точка входа.
 *
 * Инструменты:
 *   chat_list, chat_get, chat_create,
 *   chat_message_send, chat_message_list,
 *   chat_notify_send
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerChatTools } from './chat.js';

export function registerChatModule(server: McpServer): void {
  registerChatTools(server);
}
