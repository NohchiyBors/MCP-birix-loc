/**
 * Каталог товаров
 * Инструменты: catalog_product_list, catalog_product_get, catalog_product_create,
 *              catalog_product_update, catalog_section_list,
 *              catalog_price_list, catalog_price_set
 *
 * Примечание: iblockId — ID информационного блока каталога.
 * Получить список каталогов: catalog.catalog.list
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CatalogProduct, CatalogSection, CatalogPrice } from '../../types/bitrix.js';

export function registerCatalogTools(server: McpServer): void {
  // ── catalog_product_list ──────────────────────────────────────────────────────
  server.tool(
    'catalog_product_list',
    'Получить список товаров каталога с фильтрацией и пагинацией. ' +
    'Возвращает { items[], total, next? }. До 50 записей на страницу. Если есть поле "next" — передайте его в "start" для следующей страницы.',
    {
      iblock_id: z
        .number()
        .int()
        .positive()
        .describe('ID информационного блока каталога (обязательный)'),
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Фильтр. Примеры: { "ACTIVE": "Y" }, { "IBLOCK_SECTION_ID": 5 }'),
      select: z
        .array(z.string())
        .optional()
        .describe('Поля. Пример: ["id","name","active","iblockSectionId"]'),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "sort": "ASC" }'),
      start: z.number().int().min(0).optional().describe('Смещение для пагинации. Берётся из поля "next" предыдущего ответа (0, 50, 100...).'),
    },
    async ({ iblock_id, filter, select, order, start }) => {
      const result = await list<CatalogProduct>('catalog.product.list', {
        filter: { ...(filter ?? {}), iblockId: iblock_id },
        select,
        order,
        start,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── catalog_product_get ───────────────────────────────────────────────────────
  server.tool(
    'catalog_product_get',
    'Получить товар по ID',
    {
      id: z.number().int().positive().describe('ID товара'),
    },
    async ({ id }) => {
      const resp = await call<{ product: CatalogProduct }>('catalog.product.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(resp.product, null, 2) }],
      };
    }
  );

  // ── catalog_product_create ────────────────────────────────────────────────────
  server.tool(
    'catalog_product_create',
    'Создать новый товар в каталоге',
    {
      iblock_id: z.number().int().positive().describe('ID информационного блока каталога'),
      name: z.string().describe('Название товара'),
      active: z.enum(['Y', 'N']).default('Y').describe('Активность товара'),
      code: z.string().optional().describe('Символьный код товара (URL-slug)'),
      section_id: z.number().int().optional().describe('ID раздела (категории)'),
      sort: z.number().int().default(500).describe('Порядок сортировки'),
      preview_text: z.string().optional().describe('Краткое описание'),
      detail_text: z.string().optional().describe('Подробное описание'),
      xml_id: z.string().optional().describe('Внешний код товара'),
      weight: z.number().optional().describe('Вес (в граммах)'),
      width: z.number().optional().describe('Ширина (в мм)'),
      height: z.number().optional().describe('Высота (в мм)'),
      length: z.number().optional().describe('Длина (в мм)'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля'),
    },
    async ({ iblock_id, name, active, code, section_id, sort, preview_text, detail_text, xml_id, weight, width, height, length, extra_fields }) => {
      const fields: Record<string, unknown> = {
        iblockId: iblock_id,
        name,
        active,
        sort,
        ...(code && { code }),
        ...(section_id && { iblockSectionId: section_id }),
        ...(preview_text && { previewText: preview_text }),
        ...(detail_text && { detailText: detail_text }),
        ...(xml_id && { xmlId: xml_id }),
        ...(weight !== undefined && { weight }),
        ...(width !== undefined && { width }),
        ...(height !== undefined && { height }),
        ...(length !== undefined && { length }),
        ...extra_fields,
      };
      const resp = await call<{ product: CatalogProduct }>('catalog.product.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: resp.product.id }, null, 2) }],
      };
    }
  );

  // ── catalog_product_update ────────────────────────────────────────────────────
  server.tool(
    'catalog_product_update',
    'Обновить поля товара',
    {
      id: z.number().int().positive().describe('ID товара'),
      fields: z
        .record(z.string(), z.unknown())
        .describe('Поля для обновления. Пример: { "name": "Новое название", "active": "Y" }'),
    },
    async ({ id, fields }) => {
      await call<{ product: CatalogProduct }>('catalog.product.update', { id, fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id }, null, 2) }],
      };
    }
  );

  // ── catalog_section_list ──────────────────────────────────────────────────────
  server.tool(
    'catalog_section_list',
    'Получить список разделов (категорий) каталога',
    {
      iblock_id: z.number().int().positive().describe('ID информационного блока'),
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Фильтр. Пример: { "ACTIVE": "Y", "iblockSectionId": 0 } (0 = корневые разделы)'),
      select: z.array(z.string()).optional(),
      order: z.record(z.string(), z.enum(['ASC', 'DESC'])).optional(),
      start: z.number().int().min(0).optional(),
    },
    async ({ iblock_id, filter, select, order, start }) => {
      const result = await list<CatalogSection>('catalog.section.list', {
        filter: { ...(filter ?? {}), iblockId: iblock_id },
        select,
        order,
        start,
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── catalog_price_list ────────────────────────────────────────────────────────
  server.tool(
    'catalog_price_list',
    'Получить цены товара по его ID',
    {
      product_id: z.number().int().positive().describe('ID товара'),
      catalog_group_id: z
        .number()
        .int()
        .optional()
        .describe('ID типа цены (прайс-листа). Не указывать — получить все типы цен.'),
    },
    async ({ product_id, catalog_group_id }) => {
      const result = await list<CatalogPrice>('catalog.price.list', {
        filter: {
          productId: product_id,
          ...(catalog_group_id && { catalogGroupId: catalog_group_id }),
        },
      });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── catalog_price_set ─────────────────────────────────────────────────────────
  server.tool(
    'catalog_price_set',
    'Установить или обновить цену товара',
    {
      product_id: z.number().int().positive().describe('ID товара'),
      catalog_group_id: z.number().int().positive().describe('ID типа цены (прайс-листа)'),
      price: z.number().nonnegative().describe('Цена'),
      currency: z.string().describe('Валюта (например: KZT, USD, RUB)'),
      quantity_from: z.number().int().optional().describe('Минимальное количество для этой цены'),
      quantity_to: z.number().int().optional().describe('Максимальное количество для этой цены'),
    },
    async ({ product_id, catalog_group_id, price, currency, quantity_from, quantity_to }) => {
      const fields: Record<string, unknown> = {
        productId: product_id,
        catalogGroupId: catalog_group_id,
        price,
        currency,
        ...(quantity_from !== undefined && { quantityFrom: quantity_from }),
        ...(quantity_to !== undefined && { quantityTo: quantity_to }),
      };
      const resp = await call<{ price: CatalogPrice }>('catalog.price.set', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: resp.price.id }, null, 2) }],
      };
    }
  );
}
