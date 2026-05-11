import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerDocsTools } from './docs.js';

export function registerDocsModule(server: McpServer): void {
  registerDocsTools(server);
}
