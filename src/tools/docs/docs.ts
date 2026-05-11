import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { getBitrixDocsTool, listBitrixDocsTools } from './catalog.js';

export function registerDocsTools(server: McpServer): void {
  server.tool(
    'bitrix_docs_tool_list',
    'Показать каталог Bitrix24 documentation MCP tools, подключённых в этот проект.',
    {
      query: z
        .string()
        .optional()
        .describe('Необязательный поиск по имени инструмента, описанию или полям'),
    },
    async ({ query }) => {
      const tools = listBitrixDocsTools(query);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                count: tools.length,
                tools,
                usage: [
                  'Сначала используйте bitrix-search для поиска по документации.',
                  'Потом вызывайте details-инструмент с точным name/title из результата поиска.',
                ],
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    'bitrix_docs_tool_details',
    'Получить точное описание конкретного Bitrix24 documentation MCP tool по имени.',
    {
      name: z.string().describe('Точное имя инструмента, например bitrix-method-details'),
    },
    async ({ name }) => {
      const tool = getBitrixDocsTool(name);
      if (!tool) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify(
                {
                  error: 'Tool not found',
                  name,
                  hint: 'Сначала вызовите bitrix_docs_tool_list, чтобы увидеть доступные инструменты.',
                },
                null,
                2
              ),
            },
          ],
        };
      }

      return {
        content: [{ type: 'text', text: JSON.stringify(tool, null, 2) }],
      };
    }
  );
}
