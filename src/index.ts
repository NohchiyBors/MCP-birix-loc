/**
 * Точка входа MCP-сервера для Bitrix24.
 *
 * Auth-режимы:
 *   AUTH_MODE=oauth_local       — single-portal OAuth (default), интерактивный callback
 *   AUTH_MODE=webhook           — Bitrix24 webhook (для dev / single-portal без OAuth)
 *   AUTH_MODE=oauth_marketplace — multi-tenant OAuth, install-server принимает установки
 *
 * MCP-транспорты:
 *   MCP_TRANSPORT=stdio (default) — для VS Code Copilot, Claude Desktop
 *   MCP_TRANSPORT=http            — удалённое подключение
 *   MCP_TRANSPORT=both            — stdio + http одновременно
 *   MCP_TRANSPORT=none            — без MCP-транспорта (полезно когда нужен только install-server)
 *
 * Install-server (для AUTH_MODE=oauth_marketplace):
 *   GET  /          — iframe HTML «Сервер активен»
 *   GET  /healthz   — проверка живости
 *   POST /install   — обработчик установки приложения на портал
 *   POST /uninstall — обработчик удаления
 */

import 'dotenv/config';
import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { isInitializeRequest } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { initAuth, stopAuth } from './auth/oauth.js';
import { call } from './client/bitrix.js';
import { logger } from './logger.js';
import { registerCrmTools } from './tools/crm/index.js';
import { registerTasksModule } from './tools/tasks/index.js';
import { registerChatModule } from './tools/chat/index.js';
import { registerCatalogModule } from './tools/catalog/index.js';
import { registerUsersModule } from './tools/users/index.js';
import { registerBizprocModule } from './tools/bizproc/index.js';
import { registerDocsModule } from './tools/docs/index.js';
import { startInstallServer, type InstallServerHandle } from './server/install-server.js';

const DEFAULT_MAX_BODY_KB = 1024;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', '::1', 'localhost']);

function safeEqualString(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// ─── Фабрика MCP-сервера ──────────────────────────────────────────────────────

function createMcpServer(): McpServer {
  const server = new McpServer({ name: 'bitrix24-mcp', version: '0.2.0' });

  registerCrmTools(server);
  registerTasksModule(server);
  registerChatModule(server);
  registerCatalogModule(server);
  registerUsersModule(server);
  registerBizprocModule(server);
  registerDocsModule(server);

  server.tool(
    'bitrix_server_info',
    'Получить информацию о портале Bitrix24 и текущем авторизованном пользователе',
    {},
    async () => {
      const profile = await call<Record<string, unknown>>('profile');
      const portal = process.env.BITRIX24_PORTAL ?? 'не задан';
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(
              {
                portal,
                user: {
                  id: profile['ID'],
                  name: `${profile['NAME'] ?? ''} ${profile['LAST_NAME'] ?? ''}`.trim(),
                  email: profile['EMAIL'],
                  isAdmin: profile['IS_ADMIN'],
                },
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
    'bitrix_call',
    'Вызвать произвольный метод Bitrix24 REST API',
    {
      method: z.string().describe('Имя метода, например: crm.deal.list'),
      params: z
        .record(z.string(), z.unknown())
        .optional()
        .describe('Параметры запроса в виде JSON-объекта'),
    },
    async ({ method, params }) => {
      const result = await call<unknown>(method, params as Record<string, unknown> | undefined);
      return { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] };
    }
  );

  return server;
}

// ─── HTTP-транспорт MCP ──────────────────────────────────────────────────────

interface HttpServerHandle {
  close(): Promise<void>;
}

async function startHttpServer(): Promise<HttpServerHandle> {
  const port = parseInt(process.env.MCP_HTTP_PORT ?? '3001', 10);
  const host = process.env.MCP_HTTP_HOST ?? '127.0.0.1';
  const apiKey = process.env.MCP_API_KEY;
  const maxBodyKb = parseInt(process.env.MCP_HTTP_MAX_BODY_KB ?? String(DEFAULT_MAX_BODY_KB), 10);
  const maxBodyBytes = Math.max(1, maxBodyKb) * 1024;

  if (!apiKey && !LOOPBACK_HOSTS.has(host)) {
    throw new Error(
      `MCP HTTP-транспорт отказался стартовать: host=${host} (не loopback) без MCP_API_KEY.`
    );
  }
  if (!apiKey) {
    logger.warn('MCP_API_KEY не задан — доверяем loopback-биндингу как единственной защите');
  }

  const sessions = new Map<string, StreamableHTTPServerTransport>();

  const httpServer = http.createServer(async (req, res) => {
    // /healthz — без auth, нужен для proxy/backend-manager и внешних healthchecks.
    if (req.method === 'GET' && (req.url === '/healthz' || req.url?.startsWith('/healthz?'))) {
      res.writeHead(200, {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify({ ok: true, transport: 'http', sessions: sessions.size }));
      return;
    }

    if (apiKey) {
      const auth = req.headers['authorization'] ?? '';
      const expected = `Bearer ${apiKey}`;
      if (typeof auth !== 'string' || !safeEqualString(auth, expected)) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unauthorized' }));
        logger.warn('HTTP: отклонён запрос без валидного токена', { ip: req.socket.remoteAddress });
        return;
      }
    }

    let body: unknown;
    try {
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const chunk of req) {
        const buf = chunk as Buffer;
        total += buf.length;
        if (total > maxBodyBytes) {
          res.writeHead(413, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Payload Too Large' }));
          req.destroy();
          return;
        }
        chunks.push(buf);
      }
      const raw = chunks.length ? Buffer.concat(chunks).toString('utf8') : '';
      body = raw ? JSON.parse(raw) : undefined;
    } catch (err) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          jsonrpc: '2.0',
          error: { code: -32700, message: 'Parse error' },
          id: null,
        })
      );
      logger.warn('HTTP: некорректный JSON', { message: (err as Error).message });
      return;
    }

    const sessionId = req.headers['mcp-session-id'] as string | undefined;
    try {
      let transport: StreamableHTTPServerTransport;
      if (sessionId && sessions.has(sessionId)) {
        transport = sessions.get(sessionId)!;
      } else if (!sessionId && body && isInitializeRequest(body)) {
        transport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (sid) => {
            sessions.set(sid, transport);
            logger.info(`HTTP: новая сессия ${sid}`);
          },
        });
        transport.onclose = () => {
          const sid = transport.sessionId;
          if (sid) {
            sessions.delete(sid);
            logger.info(`HTTP: сессия закрыта ${sid}`);
          }
        };
        const mcpServer = createMcpServer();
        await mcpServer.connect(transport);
      } else {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32000, message: 'Bad Request' },
            id: null,
          })
        );
        return;
      }
      await transport.handleRequest(req, res, body);
    } catch (err) {
      logger.error('HTTP: ошибка обработки запроса', { message: (err as Error).message });
      if (!res.headersSent) {
        res.writeHead(500);
        res.end();
      }
    }
  });

  await new Promise<void>((resolve, reject) => {
    const onListenError = (err: NodeJS.ErrnoException) => {
      if (err.code === 'EADDRINUSE') {
        // Single-instance lock через bind порта: если порт занят — на нём уже работает
        // другой backend (или сторонний процесс). Выходим штатно с кодом 0, чтобы proxy
        // и пользователь могли отличить «уже запущен» от реальной ошибки старта.
        logger.info(
          `MCP HTTP-порт ${host}:${port} уже занят — backend уже запущен другим процессом, выходим штатно.`
        );
        process.exit(0);
      }
      reject(err);
    };
    httpServer.once('error', onListenError);
    httpServer.listen(port, host, () => {
      httpServer.removeListener('error', onListenError);
      logger.info(
        `MCP-сервер запущен (HTTP, host: ${host}, порт: ${port}, ` +
          `auth: ${apiKey ? 'Bearer' : 'none (loopback only)'})`
      );
      resolve();
    });
  });

  return {
    async close() {
      for (const [sid, transport] of sessions) {
        try {
          await transport.close?.();
          logger.info(`HTTP: закрыта сессия ${sid}`);
        } catch {
          /* ignore */
        }
      }
      sessions.clear();
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}

async function startStdio(): Promise<void> {
  const server = createMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  logger.info('MCP-сервер запущен (stdio)');
}

// ─── Graceful shutdown ────────────────────────────────────────────────────────

interface ShutdownTargets {
  httpHandle: HttpServerHandle | null;
  installHandle: InstallServerHandle | null;
}

function installShutdownHandlers(targets: ShutdownTargets): void {
  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info(`Получен ${signal} — завершаем работу...`);
    try {
      stopAuth();
      if (targets.httpHandle) await targets.httpHandle.close();
      if (targets.installHandle) await targets.installHandle.close();
    } catch (err) {
      logger.error('Ошибка при graceful shutdown', { message: (err as Error).message });
    } finally {
      setTimeout(() => process.exit(0), 100).unref();
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

// ─── main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  logger.info('Запуск Bitrix24 MCP-сервера v0.2.0');

  const authMode = process.env.AUTH_MODE ?? 'oauth_local';
  const transportMode = process.env.MCP_TRANSPORT ?? 'stdio';

  // Install-server поднимаем ДО initAuth — он не требует, чтобы tenant был выбран,
  // и принимает установки даже когда у нас ещё нет ни одного активного member_id.
  let installHandle: InstallServerHandle | null = null;
  if (authMode === 'oauth_marketplace') {
    try {
      installHandle = await startInstallServer();
    } catch (err) {
      logger.error('Не удалось запустить install-server', { message: (err as Error).message });
      process.exit(1);
    }
  }

  // initAuth для marketplace требует MCP_TENANT_MEMBER_ID. Если он не задан и у нас
  // только install-server (transport=none) — это нормально, ждём установок.
  const needsAuth = transportMode !== 'none';
  if (needsAuth) {
    try {
      await initAuth();
    } catch (err) {
      // Особый случай: marketplace без выбранного tenant'а — даём подсказку и продолжаем
      // в режиме «только install-server».
      if (authMode === 'oauth_marketplace' && !process.env.MCP_TENANT_MEMBER_ID) {
        logger.warn(
          'MCP_TENANT_MEMBER_ID не задан — стартуем только install-server. ' +
            'Чтобы обслуживать MCP-запросы для конкретного портала, задайте MCP_TENANT_MEMBER_ID.'
        );
      } else {
        logger.error('Не удалось выполнить авторизацию', {
          message: (err as Error).message,
        });
        if (installHandle) await installHandle.close();
        process.exit(1);
      }
    }
  }

  let httpHandle: HttpServerHandle | null = null;

  if (transportMode === 'http') {
    httpHandle = await startHttpServer();
  } else if (transportMode === 'both') {
    httpHandle = await startHttpServer();
    await startStdio();
  } else if (transportMode === 'none') {
    if (!installHandle) {
      logger.warn('MCP_TRANSPORT=none и AUTH_MODE != oauth_marketplace — нечего делать.');
      process.exit(0);
    }
  } else {
    await startStdio();
  }

  installShutdownHandlers({ httpHandle, installHandle });
}

main().catch((err) => {
  logger.error('Критическая ошибка', { message: (err as Error).message });
  process.exit(1);
});
