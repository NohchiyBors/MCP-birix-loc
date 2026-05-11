/**
 * CRM — точка входа.
 * Регистрирует все CRM-инструменты на MCP-сервере.
 *
 * Инструменты:
 *   Лиды:           crm_lead_list, crm_lead_get, crm_lead_create, crm_lead_update
 *   Сделки:         crm_deal_list, crm_deal_get, crm_deal_create, crm_deal_update
 *   Контакты:       crm_contact_list, crm_contact_get, crm_contact_create
 *   Компании:       crm_company_list, crm_company_get
 *   Дела:           crm_activity_list, crm_activity_create
 *   Стадии:         crm_stage_list
 *   КП:             crm_quote_list, crm_quote_get, crm_quote_create, crm_quote_update
 *   Счета (старые): crm_invoice_list, crm_invoice_get, crm_invoice_create, crm_invoice_update
 *   Счета (smart):  crm_smart_invoice_list, crm_smart_invoice_get, crm_smart_invoice_create
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerLeadTools } from './leads.js';
import { registerDealTools } from './deals.js';
import { registerContactTools } from './contacts.js';
import { registerCompanyTools } from './companies.js';
import { registerActivityTools } from './activities.js';
import { registerStageTools } from './stages.js';
import { registerQuoteTools } from './quotes.js';
import { registerInvoiceTools } from './invoices.js';
import { registerSmartInvoiceTools } from './smart-invoices.js';

export function registerCrmTools(server: McpServer): void {
  registerLeadTools(server);
  registerDealTools(server);
  registerContactTools(server);
  registerCompanyTools(server);
  registerActivityTools(server);
  registerStageTools(server);
  registerQuoteTools(server);
  registerInvoiceTools(server);
  registerSmartInvoiceTools(server);
}
