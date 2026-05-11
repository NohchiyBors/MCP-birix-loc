/**
 * Чаты и мессенджер (im)
 * Инструменты: chat_list, chat_message_send, chat_message_list,
 *              chat_create, chat_notify_send
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call } from '../../client/bitrix.js';
import type { BitrixRecentDialog, BitrixMessage, BitrixChat } from '../../types/bitrix.js';

export function registerChatTools(server: McpServer): void {
  // ── chat_list ─────────────────────────────────────────────────────────────────
  server.tool(
    'chat_list',
    'Получить список последних диалогов (чаты, личные, уведомления)',
    {
      skip_mutual: z
        .boolean()
        .default(false)
        .describe('Пропустить взаимные диалоги (true — только групповые чаты)'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(20)
        .describe('Количество диалогов (макс. 50)'),
      last_id: z
        .number()
        .int()
        .optional()
        .describe('Пагинация — ID последнего диалога из предыдущей страницы'),
    },
    async ({ skip_mutual, limit, last_id }) => {
      const resp = await call<{ items: BitrixRecentDialog[] }>('im.recent.list', {
        SKIP_MUTUAL: skip_mutual ? 'Y' : 'N',
        LIMIT: limit,
        ...(last_id && { LAST_ID: last_id }),
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(resp, null, 2) }],
      };
    }
  );

  // ── chat_message_send ─────────────────────────────────────────────────────────
  server.tool(
    'chat_message_send',
    'Отправить сообщение в чат или личный диалог',
    {
      dialog_id: z
        .string()
        .describe(
          'ID диалога. Для личного сообщения — "Uнн" (U42), для чата — "chatнн" (chat100)'
        ),
      message: z.string().describe('Текст сообщения'),
      system: z
        .boolean()
        .default(false)
        .describe('Системное сообщение — серый текст без уведомлений'),
      attach: z
        .array(z.record(z.string(), z.unknown()))
        .optional()
        .describe('Вложения в формате Bitrix24 attach-блоков'),
    },
    async ({ dialog_id, message, system, attach }) => {
      const params: Record<string, unknown> = {
        DIALOG_ID: dialog_id,
        MESSAGE: message,
        ...(system && { SYSTEM: 'Y' }),
        ...(attach?.length && { ATTACH: attach }),
      };
      const resp = await call<{ messageId: number }>('im.message.add', params);
      return {
        content: [
          { type: 'text', text: JSON.stringify({ success: true, messageId: resp.messageId }, null, 2) },
        ],
      };
    }
  );

  // ── chat_message_list ─────────────────────────────────────────────────────────
  server.tool(
    'chat_message_list',
    'Получить историю сообщений диалога (можно использовать для комментариев задачи через chat_id)',
    {
      dialog_id: z
        .string()
        .describe('ID диалога: "Uнн" или "chatнн"'),
      limit: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(20)
        .describe('Количество сообщений'),
      last_id: z
        .number()
        .int()
        .optional()
        .describe('ID сообщения — начинать историю с этого места'),
      first_id: z
        .number()
        .int()
        .optional()
        .describe('ID сообщения — получить сообщения после этого ID'),
    },
    async ({ dialog_id, limit, last_id, first_id }) => {
      const params: Record<string, unknown> = {
        DIALOG_ID: dialog_id,
        LIMIT: limit,
        ...(last_id && { LAST_ID: last_id }),
        ...(first_id && { FIRST_ID: first_id }),
      };
      const resp = await call<{ messages: BitrixMessage[] }>('im.dialog.messages.get', params);
      return {
        content: [{ type: 'text', text: JSON.stringify(resp, null, 2) }],
      };
    }
  );

  // ── chat_create ───────────────────────────────────────────────────────────────
  server.tool(
    'chat_create',
    'Создать групповой чат',
    {
      title: z.string().describe('Название чата'),
      description: z.string().optional().describe('Описание чата'),
      users: z
        .array(z.number().int())
        .min(1)
        .describe('Массив ID пользователей (участников)'),
      owner_id: z.number().int().optional().describe('ID владельца чата'),
      type: z
        .enum(['CHAT', 'OPEN'])
        .default('CHAT')
        .describe('Тип: CHAT (закрытый) или OPEN (открытый чат-канал)'),
      entity_type: z.string().optional().describe('Тип привязанной сущности (необязательно)'),
      entity_id: z.string().optional().describe('ID привязанной сущности (необязательно)'),
    },
    async ({ title, description, users, owner_id, type, entity_type, entity_id }) => {
      const params: Record<string, unknown> = {
        TYPE: type,
        TITLE: title,
        USERS: users,
        ...(description && { DESCRIPTION: description }),
        ...(owner_id && { OWNER_ID: owner_id }),
        ...(entity_type && { ENTITY_TYPE: entity_type }),
        ...(entity_id && { ENTITY_ID: entity_id }),
      };
      const resp = await call<{ chatId: number }>('im.chat.add', params);
      return {
        content: [
          { type: 'text', text: JSON.stringify({ success: true, chatId: resp.chatId }, null, 2) },
        ],
      };
    }
  );

  // ── chat_notify_send ──────────────────────────────────────────────────────────
  server.tool(
    'chat_notify_send',
    'Отправить личное системное уведомление пользователю от имени приложения',
    {
      user_id: z.number().int().positive().describe('ID пользователя-получателя'),
      message: z.string().describe('Текст уведомления'),
      tag: z
        .string()
        .optional()
        .describe('Тег уведомления — повторное уведомление с тем же тегом заменит предыдущее'),
      sub_tag: z.string().optional().describe('Под-тег для группировки уведомлений'),
    },
    async ({ user_id, message, tag, sub_tag }) => {
      await call<boolean>('im.notify.personal.add', {
        USER_ID: user_id,
        MESSAGE: message,
        ...(tag && { TAG: tag }),
        ...(sub_tag && { SUB_TAG: sub_tag }),
      });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true }, null, 2) }],
      };
    }
  );

  // ── chat_get ──────────────────────────────────────────────────────────────────
  server.tool(
    'chat_get',
    'Получить информацию о чате (название, участники, тип)',
    {
      chat_id: z.number().int().positive().describe('ID чата'),
    },
    async ({ chat_id }) => {
      const resp = await call<BitrixChat>('im.chat.get', { CHAT_ID: chat_id });
      return {
        content: [{ type: 'text', text: JSON.stringify(resp, null, 2) }],
      };
    }
  );
}
