/**
 * CRM — Счета СТАРОЙ ВЕРСИИ (crm.invoice)
 *
 * Это устаревший модуль выставления счетов в Bitrix24, но он всё ещё активно
 * используется на портале asco.bitrix24.kz (152 счёта в 2026 году на момент
 * написания). Поля — UPPER_SNAKE_CASE, общая сумма — поле PRICE, дата
 * выставления — DATE_BILL, дата создания — DATE_INSERT, валюта — CURRENCY.
 *
 * Для новой smart-версии счетов см. smart-invoices.ts.
 * Для коммерческих предложений см. quotes.ts.
 *
 * Инструменты: crm_invoice_list, crm_invoice_get, crm_invoice_create, crm_invoice_update
 */

import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { call, list } from '../../client/bitrix.js';
import type { CrmInvoice } from '../../types/bitrix.js';

export function registerInvoiceTools(server: McpServer): void {
  // ── crm_invoice_list ─────────────────────────────────────────────────────────
  server.tool(
    'crm_invoice_list',
    'Получить список счетов СТАРОЙ ВЕРСИИ (crm.invoice). ' +
    'Возвращает { items: CrmInvoice[], total: number, next?: number }. ' +
    'До 50 записей на страницу — пагинация через "next"→"start". ' +
    'Поля: PRICE (сумма), CURRENCY, DATE_INSERT, DATE_BILL, DATE_PAY_BEFORE, STATUS_ID, ' +
    'UF_DEAL_ID, UF_COMPANY_ID, UF_CONTACT_ID, ORDER_TOPIC (название), ACCOUNT_NUMBER. ' +
    'Это НЕ КП и НЕ smart-счета — для них используйте crm_quote_* / crm_smart_invoice_*.',
    {
      filter: z
        .record(z.string(), z.unknown())
        .optional()
        .describe(
          'Фильтр. Примеры: { "STATUS_ID": "P" }, { ">=DATE_INSERT": "2026-01-01", "<DATE_INSERT": "2026-02-01" }, { "UF_DEAL_ID": "21988" }'
        ),
      select: z
        .array(z.string())
        .optional()
        .describe(
          'Список полей. Пример: ["ID","ORDER_TOPIC","PRICE","CURRENCY","DATE_INSERT","DATE_BILL","STATUS_ID","UF_COMPANY_ID","UF_DEAL_ID"]'
        ),
      order: z
        .record(z.string(), z.enum(['ASC', 'DESC']))
        .optional()
        .describe('Сортировка. Пример: { "DATE_INSERT": "DESC" }'),
      start: z
        .number().int().min(0)
        .optional()
        .describe('Смещение для пагинации (0, 50, 100...). Берётся из поля "next" предыдущего ответа'),
    },
    async ({ filter, select, order, start }) => {
      const result = await list<CrmInvoice>('crm.invoice.list', { filter, select, order, start });
      return {
        content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  // ── crm_invoice_get ───────────────────────────────────────────────────────────
  server.tool(
    'crm_invoice_get',
    'Получить счёт старой версии (crm.invoice) по его ID со всеми полями',
    {
      id: z.number().int().positive().describe('ID счёта'),
    },
    async ({ id }) => {
      const invoice = await call<CrmInvoice>('crm.invoice.get', { id });
      return {
        content: [{ type: 'text', text: JSON.stringify(invoice, null, 2) }],
      };
    }
  );

  // ── crm_invoice_create ────────────────────────────────────────────────────────
  server.tool(
    'crm_invoice_create',
    'Создать новый счёт старой версии (crm.invoice)',
    {
      order_topic: z.string().describe('Название счёта (тема заказа)'),
      price: z.number().positive().describe('Итоговая сумма счёта'),
      currency: z.string().describe('Валюта (например: KZT, USD)'),
      person_type_id: z.number().int().describe('Тип плательщика (PERSON_TYPE_ID, обычно 1=физ.лицо, 2=юр.лицо)'),
      pay_system_id: z.number().int().optional().describe('ID платёжной системы'),
      status_id: z.string().optional().describe('Статус счёта (N=новый, P=оплачен, D=отклонён, ...)'),
      date_bill: z.string().optional().describe('Дата выставления (YYYY-MM-DD HH:MM:SS)'),
      date_pay_before: z.string().optional().describe('Срок оплаты (YYYY-MM-DD HH:MM:SS)'),
      uf_deal_id: z.number().int().optional().describe('ID связанной сделки'),
      uf_company_id: z.number().int().optional().describe('ID компании'),
      uf_contact_id: z.number().int().optional().describe('ID контакта'),
      uf_mycompany_id: z.number().int().optional().describe('ID моей компании (реквизиты исполнителя)'),
      responsible_id: z.number().int().optional().describe('ID ответственного'),
      comments: z.string().optional().describe('Комментарии к счёту'),
      user_description: z.string().optional().describe('Описание для пользователя (видно на печатной форме)'),
      extra_fields: z.record(z.string(), z.unknown()).optional().describe('Дополнительные поля'),
    },
    async ({ order_topic, price, currency, person_type_id, pay_system_id, status_id, date_bill, date_pay_before, uf_deal_id, uf_company_id, uf_contact_id, uf_mycompany_id, responsible_id, comments, user_description, extra_fields }) => {
      const fields: Record<string, unknown> = {
        ORDER_TOPIC: order_topic,
        PRICE: price,
        CURRENCY: currency,
        PERSON_TYPE_ID: person_type_id,
        ...(pay_system_id !== undefined && { PAY_SYSTEM_ID: pay_system_id }),
        ...(status_id && { STATUS_ID: status_id }),
        ...(date_bill && { DATE_BILL: date_bill }),
        ...(date_pay_before && { DATE_PAY_BEFORE: date_pay_before }),
        ...(uf_deal_id && { UF_DEAL_ID: String(uf_deal_id) }),
        ...(uf_company_id && { UF_COMPANY_ID: String(uf_company_id) }),
        ...(uf_contact_id && { UF_CONTACT_ID: String(uf_contact_id) }),
        ...(uf_mycompany_id && { UF_MYCOMPANY_ID: String(uf_mycompany_id) }),
        ...(responsible_id && { RESPONSIBLE_ID: String(responsible_id) }),
        ...(comments && { COMMENTS: comments }),
        ...(user_description && { USER_DESCRIPTION: user_description }),
        ...extra_fields,
      };
      const result = await call<number>('crm.invoice.add', { fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id: result }, null, 2) }],
      };
    }
  );

  // ── crm_invoice_update ────────────────────────────────────────────────────────
  server.tool(
    'crm_invoice_update',
    'Обновить поля существующего счёта старой версии (crm.invoice)',
    {
      id: z.number().int().positive().describe('ID счёта'),
      fields: z
        .record(z.string(), z.unknown())
        .describe(
          'Поля для обновления. Пример: { "STATUS_ID": "P", "DATE_PAYED": "2026-04-30 12:00:00" }'
        ),
    },
    async ({ id, fields }) => {
      await call<boolean>('crm.invoice.update', { id, fields });
      return {
        content: [{ type: 'text', text: JSON.stringify({ success: true, id }, null, 2) }],
      };
    }
  );
}
