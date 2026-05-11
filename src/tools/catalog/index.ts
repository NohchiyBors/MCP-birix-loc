/**
 * Каталог товаров — точка входа.
 *
 * Инструменты:
 *   catalog_product_list, catalog_product_get, catalog_product_create, catalog_product_update,
 *   catalog_section_list, catalog_price_list, catalog_price_set
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerCatalogTools } from './catalog.js';

export function registerCatalogModule(server: McpServer): void {
  registerCatalogTools(server);
}
