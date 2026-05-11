/**
 * Общий логгер на базе winston.
 * Выводит JSON в stderr, чтобы не мешать MCP stdio-транспорту.
 */

import { createLogger, format, transports } from 'winston';
import { hostname } from 'node:os';

const level = process.env.LOG_LEVEL ?? 'info';
const HOST = hostname();

// Префиксуем message именем машины и кладём host в JSON.
// Удобно при сборе логов с нескольких машин в один файл (OneDrive, audit и т.п.).
const addHost = format((info) => {
  info.host = HOST;
  if (typeof info.message === 'string') {
    info.message = `[${HOST}] ${info.message}`;
  }
  return info;
})();

export const logger = createLogger({
  level,
  format: format.combine(
    addHost,
    format.timestamp(),
    format.errors({ stack: true }),
    format.json()
  ),
  // MCP stdio использует stdout, поэтому логи пишем в stderr
  transports: [
    new transports.Console({ stderrLevels: ['error', 'warn', 'info', 'debug'] }),
  ],
  defaultMeta: { service: `bitrix24-mcp@${HOST}` },
});
