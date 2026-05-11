// Общие типы для Bitrix24 REST API

// ─── Ответы API ───────────────────────────────────────────────────────────────

export interface BitrixTime {
  start: number;
  finish: number;
  duration: number;
  processing: number;
  date_start: string;
  date_finish: string;
  operating_reset_at: number;
  operating: number;
}

export interface BitrixResponse<T> {
  result: T;
  time: BitrixTime;
  error?: string;
  error_description?: string;
}

export interface BitrixListResponse<T> {
  result: T[];
  total: number;
  next?: number;
  time: BitrixTime;
  error?: string;
  error_description?: string;
}

export interface BitrixError {
  error: string;
  error_description: string;
}

// ─── OAuth токены ─────────────────────────────────────────────────────────────

export interface BitrixTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
  domain: string;
  server_endpoint: string;
  status: string;
  client_endpoint: string;
  member_id: string;
  user_id: number;
}

export interface TokenData extends BitrixTokenResponse {
  /** Unix timestamp (мс) — момент истечения access_token */
  expires_at: number;
}

// ─── Batch ────────────────────────────────────────────────────────────────────

export interface BatchCommand {
  /** Уникальный ключ команды в рамках батча */
  key: string;
  /** Метод Bitrix24 REST API */
  method: string;
  /** Параметры метода */
  params?: Record<string, unknown>;
}

export interface BatchResult {
  result: Record<string, unknown>;
  result_error: Record<string, string>;
  result_total: Record<string, number>;
  result_next: Record<string, number>;
  result_time: Record<string, BitrixTime>;
  time: BitrixTime;
}

// ─── Пользователь ─────────────────────────────────────────────────────────────

export interface BitrixUser {
  ID: string;
  ACTIVE: boolean;
  EMAIL: string;
  NAME: string;
  LAST_NAME: string;
  SECOND_NAME?: string;
  PERSONAL_PHOTO?: string;
  WORK_POSITION?: string;
  UF_DEPARTMENT?: number[];
}

// ─── CRM — базовые поля ───────────────────────────────────────────────────────

export interface CrmEntityBase {
  ID?: string;
  TITLE: string;
  CREATED_BY_ID?: string;
  MODIFY_BY_ID?: string;
  DATE_CREATE?: string;
  DATE_MODIFY?: string;
  ASSIGNED_BY_ID?: string;
  [key: string]: unknown;
}

export interface CrmLead extends CrmEntityBase {
  STATUS_ID?: string;
  STATUS_SEMANTIC_ID?: string;
  COMPANY_TITLE?: string;
  NAME?: string;
  LAST_NAME?: string;
  PHONE?: CrmMultiField[];
  EMAIL?: CrmMultiField[];
  OPPORTUNITY?: string;
  CURRENCY_ID?: string;
}

export interface CrmDeal extends CrmEntityBase {
  STAGE_ID?: string;
  STAGE_SEMANTIC_ID?: string;
  CONTACT_ID?: string;
  COMPANY_ID?: string;
  OPPORTUNITY?: string;
  CURRENCY_ID?: string;
  CATEGORY_ID?: string;
  CLOSEDATE?: string;
}

/** Коммерческое предложение (crm.quote). Раньше ошибочно называлось CrmInvoice. */
export interface CrmQuote extends CrmEntityBase {
  STATUS_ID?: string;
  CURRENCY_ID?: string;
  OPPORTUNITY?: string;
  TAX_VALUE?: string;
  COMPANY_ID?: string;
  CONTACT_ID?: string;
  MYCOMPANY_ID?: string;
  DEAL_ID?: string;
  QUOTE_NUMBER?: string;
  BEGINDATE?: string;
  CLOSEDATE?: string;
  ACTUAL_DATE?: string;
  CONTENT?: string;
  TERMS?: string;
  OPENED?: 'Y' | 'N';
  CLOSED?: 'Y' | 'N';
}

/** Счёт СТАРОЙ ВЕРСИИ (crm.invoice). Поля UPPER_SNAKE_CASE. */
export interface CrmInvoice {
  ID?: string;
  ACCOUNT_NUMBER?: string;
  ORDER_TOPIC?: string;       // название счёта
  STATUS_ID?: string;         // N=новый, P=оплачен, D=отклонён и т.д.
  PERSON_TYPE_ID?: string;    // 1=физ.лицо, 2=юр.лицо
  PAY_SYSTEM_ID?: string;
  RESPONSIBLE_ID?: string;
  USER_ID?: string;
  CURRENCY?: string;          // валюта
  PRICE?: string;             // итоговая сумма
  TAX_VALUE?: string;
  DATE_BILL?: string;         // дата выставления
  DATE_INSERT?: string;       // дата создания
  DATE_UPDATE?: string;
  DATE_PAY_BEFORE?: string;   // срок оплаты
  DATE_PAYED?: string;        // дата оплаты
  DATE_MARKED?: string;
  REASON_MARKED?: string;
  PAY_VOUCHER_DATE?: string;
  PAY_VOUCHER_NUM?: string;
  EMP_PAYED_ID?: string;
  EMP_STATUS_ID?: string;
  COMMENTS?: string;
  USER_DESCRIPTION?: string;
  XML_ID?: string;
  UF_DEAL_ID?: string;
  UF_COMPANY_ID?: string;
  UF_CONTACT_ID?: string;
  UF_MYCOMPANY_ID?: string;
  [key: string]: unknown;
}

/** Smart-счёт (crm.item, entityTypeId=31). Поля camelCase. */
export interface CrmSmartInvoice {
  id?: number;
  entityTypeId?: number;
  accountNumber?: string;
  title?: string;
  opportunity?: number;
  currencyId?: string;
  stageId?: string;
  beginDate?: string;
  closeDate?: string;
  companyId?: number;
  contactId?: number;
  dealId?: number;
  mycompanyId?: number;
  assignedById?: number;
  createdBy?: number;
  updatedBy?: number;
  createdTime?: string;
  updatedTime?: string;
  comments?: string;
  [key: string]: unknown;
}

export interface CrmContact extends CrmEntityBase {
  NAME?: string;
  LAST_NAME?: string;
  SECOND_NAME?: string;
  PHONE?: CrmMultiField[];
  EMAIL?: CrmMultiField[];
  COMPANY_ID?: string;
  POST?: string;
}

export interface CrmCompany extends CrmEntityBase {
  COMPANY_TYPE?: string;
  INDUSTRY?: string;
  PHONE?: CrmMultiField[];
  EMAIL?: CrmMultiField[];
  WEB?: CrmMultiField[];
}

export interface CrmMultiField {
  ID?: string;
  VALUE_TYPE: string;
  VALUE: string;
  TYPE_ID: string;
}

export interface CrmActivity {
  ID?: string;
  OWNER_TYPE_ID?: string;    // Тип владельца (1=Лид, 2=Сделка, 3=Контакт, 4=Компания)
  OWNER_ID?: string;         // ID владельца
  TYPE_ID?: string;          // Тип дела (1=Звонок, 2=Встреча, 4=Email, 6=Задача)
  SUBJECT?: string;          // Тема
  DESCRIPTION?: string;      // Описание
  RESPONSIBLE_ID?: string;   // Ответственный
  COMPLETED?: 'Y' | 'N';     // Завершено?
  DEADLINE?: string;         // Дедлайн (ISO 8601)
  START_TIME?: string;
  END_TIME?: string;
  COMMUNICATIONS?: CrmActivityCommunication[];
  [key: string]: unknown;
}

export interface CrmActivityCommunication {
  VALUE: string;
  TYPE: string;
  ENTITY_TYPE_ID?: number;
  ENTITY_ID?: number;
}

export interface CrmStage {
  STATUS_ID: string;
  NAME: string;
  SORT?: number;
  COLOR?: string;
  SEMANTICS?: string;  // '' | 'P' (success) | 'F' (fail)
  CATEGORY_ID?: string;
}

// ─── Задачи ───────────────────────────────────────────────────────────────────

/** Статусы задачи: 1=Ждёт, 2=В работе, 3=Ожидание, 4=Отложена, 5=Завершена, 7=Отменена */
export type BitrixTaskStatus = '1' | '2' | '3' | '4' | '5' | '7';

export interface BitrixTask {
  id: string;
  title: string;
  description?: string;
  status: BitrixTaskStatus;
  priority?: string;         // 0=низкий, 1=средний, 2=высокий
  responsible?: BitrixUser;
  creator?: BitrixUser;
  deadline?: string;
  dateCreate?: string;
  dateModify?: string;
  groupId?: string;
  parentId?: string;
  isMine?: boolean;
  isCompleted?: boolean;
  timeEstimate?: number;    // Оценка времени в секундах
  timeSpentInLogs?: number; // Затраченное время в секундах
  checklist?: BitrixChecklistItem[];
  [key: string]: unknown;
}

export interface BitrixChecklistItem {
  id?: string;
  title: string;
  isComplete?: boolean;
  sortIndex?: number;
}

export interface BitrixTaskElapsed {
  ID?: string;
  TASK_ID: string;
  USER_ID: string;
  MINUTES: number;
  COMMENT_TEXT?: string;
  CREATED_DATE?: string;
}

// ─── Чаты ─────────────────────────────────────────────────────────────────────

export interface BitrixChat {
  id: string;
  type: string;        // 'chat' | 'open' | 'channel' | 'notify' | 'sonetGroup'
  name?: string;
  description?: string;
  ownerId?: number;
  counter?: number;    // Счётчик непрочитанных
  [key: string]: unknown;
}

export interface BitrixMessage {
  id: string;
  chatId: string;
  authorId: string;
  text: string;
  date: string;
  [key: string]: unknown;
}

export interface BitrixRecentDialog {
  id: string;
  type: string;
  title: string;
  counter: number;
  lastMessage?: BitrixMessage;
  [key: string]: unknown;
}

// ─── Фильтр / сортировка ─────────────────────────────────────────────────────

export interface BitrixListParams {
  filter?: Record<string, unknown>;
  select?: string[];
  order?: Record<string, 'ASC' | 'DESC'>;
  start?: number;
  limit?: number;
}

// ─── Каталог товаров ──────────────────────────────────────────────────────────

export interface CatalogProduct {
  id?: number;
  iblockId?: number;
  name?: string;
  active?: 'Y' | 'N';
  available?: 'Y' | 'N';
  code?: string;          // символьный код
  xmlId?: string;
  sort?: number;
  description?: string;
  detailText?: string;
  previewText?: string;
  iblockSectionId?: number;
  measure?: number;
  weight?: number;
  width?: number;
  height?: number;
  length?: number;
  [key: string]: unknown;
}

export interface CatalogSection {
  id?: number;
  iblockId?: number;
  iblockSectionId?: number;
  name?: string;
  active?: 'Y' | 'N';
  sort?: number;
  code?: string;
  depth?: number;
  [key: string]: unknown;
}

export interface CatalogPrice {
  id?: number;
  productId?: number;
  catalogGroupId?: number;  // ID типа цены
  price?: number;
  currency?: string;
  quantityFrom?: number;
  quantityTo?: number;
  [key: string]: unknown;
}

export interface CatalogPriceType {
  id?: number;
  name?: string;
  code?: string;
  base?: 'Y' | 'N';
  sort?: number;
  xml_id?: string;
  [key: string]: unknown;
}

// ─── Пользователи / отделы ────────────────────────────────────────────────────

export interface BitrixDepartment {
  ID: string;
  NAME: string;
  SORT?: number;
  PARENT?: string;
  UF_HEAD?: string;      // ID руководителя
  [key: string]: unknown;
}

// ─── Бизнес-процессы ─────────────────────────────────────────────────────────

export interface BizprocWorkflow {
  ID: string;
  MODIFIED: string;
  OWNED_UNTIL?: string;
  MODULE_ID: string;
  ENTITY: string;
  DOCUMENT_ID: string;
  STARTED: string;
  STARTED_BY: string;
  TEMPLATE_ID: string;
  STATE: string;         // running | suspended | completed | terminated | faulted
  [key: string]: unknown;
}

export interface BizprocTask {
  ID: string;
  WORKFLOW_ID: string;
  DOCUMENT_NAME: string;
  DESCRIPTION?: string;
  NAME: string;
  MODIFIED: string;
  OVERDUE_DATE?: string;
  STATUS: string;        // 0=waiting, 1=running, 2=completed, 3=faulted
  USERS: BizprocTaskUser[];
  [key: string]: unknown;
}

export interface BizprocTaskUser {
  ID: string;
  USER_ID: string;
  NAME: string;
  STATUS: string;
  ORIGINAL_STATUS: string;
}

export interface BizprocRobot {
  CODE: string;
  NAME: string;
  HANDLER: string;
  AUTH_USER_ID?: number;
  USE_SUBSCRIPTION?: 'Y' | 'N';
  [key: string]: unknown;
}
