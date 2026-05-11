/**
 * stdio-proxy — лёгкий прозрачный мост stdio <-> HTTP для MCP-клиентов.
 *
 * Зачем нужен:
 *   stdio MCP-сервер можно подключить только к одному клиенту одновременно
 *   (stdin/stdout — это файловые дескрипторы родительского процесса).
 *   Поэтому каждый клиент (Claude Desktop, Codex, Cursor, ...) запускает
 *   свой собственный proxy-процесс, а уже proxy-ы все ходят в один общий
 *   HTTP-backend. Это убирает дубли тяжёлых процессов и даёт единое место
 *   для токенов / кеша / логов.
 *
 * Как это устроено:
 *   - Proxy открывает stdio-транспорт MCP SDK (общается с клиентом построчным
 *     JSON-RPC через stdin/stdout).
 *   - Proxy открывает StreamableHTTPClientTransport к backend-у по URL из env.
 *   - Все JSON-RPC сообщения прозрачно пробрасываются между этими двумя
 *     транспортами без знания семантики tools — sessions, SSE, реконнекты
 *     обрабатывает сам StreamableHTTPClientTransport.
 *   - Перед стартом дёргаем ensureBackendUp(): если backend не отвечает на
 *     /healthz — поднимаем его detached-ом из этого же репо.
 *
 * Env переменные:
 *   BITRIX_BACKEND_URL       — базовый URL backend-а (default http://127.0.0.1:3001)
 *   BITRIX_BACKEND_TOKEN     — Bearer-токен для backend (если backend поднят с MCP_API_KEY)
 *   BITRIX_BACKEND_AUTOSTART=0 — отключить автоподнятие backend, только пинговать
 *   BITRIX_BACKEND_SCRIPT    — путь к backend-скрипту (default — соседний dist/index.js)
 *
 * stdout этого процесса принадлежит MCP JSON-RPC — НИЧЕГО туда писать вручную нельзя,
 * только через stdioTransport.send(). Все диагностические сообщения — в stderr.
 */

import path from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { JSONRPCMessage } from '@modelcontextprotocol/sdk/types.js';
import { ensureBackendUp } from './backend-manager.js';

const DEFAULT_BACKEND_URL = 'http://127.0.0.1:3001';

function log(msg: string): void {
  process.stderr.write(`[bitrix-proxy] ${msg}\n`);
}

function resolveBackendScript(): string {
  // Приоритет 1: явный override через env (полезно при тестах и нестандартных layout-ах).
  const fromEnv = process.env.BITRIX_BACKEND_SCRIPT;
  if (fromEnv) return path.resolve(fromEnv);

  // Приоритет 2: соседний dist/index.js относительно ЭТОГО файла.
  // После сборки структура: dist/proxy/stdio-proxy.js -> dist/index.js — на уровень выше.
  // Используем process.argv[1] (а не import.meta.url) — файл всегда entry point,
  // и так оно работает одинаково в CJS и ESM-выводе tsc.
  const entry = process.argv[1];
  if (!entry) {
    throw new Error('process.argv[1] пуст — не удаётся определить путь к dist/index.js');
  }
  const here = path.dirname(path.resolve(entry));
  return path.resolve(here, '..', 'index.js');
}

async function main(): Promise<void> {
  const backendUrl = new URL(process.env.BITRIX_BACKEND_URL ?? DEFAULT_BACKEND_URL);
  const backendToken = process.env.BITRIX_BACKEND_TOKEN;
  const autostart = process.env.BITRIX_BACKEND_AUTOSTART !== '0';
  const scriptPath = resolveBackendScript();

  log(`backend URL: ${backendUrl.origin}`);
  log(`autostart: ${autostart ? 'on' : 'off'}; script: ${scriptPath}`);

  if (autostart) {
    try {
      const result = await ensureBackendUp({
        url: backendUrl,
        scriptPath,
        log,
      });
      log(`ensureBackendUp: ${result}`);
    } catch (err) {
      log(`ensureBackendUp failed: ${(err as Error).message}`);
      // Дальше по обычной логике — попытаемся подключиться, если кто-то всё-таки
      // успел поднять backend параллельно. Если нет, transport.start() кинет ошибку.
    }
  }

  // ── HTTP client transport к backend ────────────────────────────────────────
  // SDK типизирует requestInit через DOM RequestInit; в текущем lib/@types/node
  // форма этого типа может быть урезана. Используем минимальный объект и
  // приводим к типу опций SDK при передаче в конструктор.
  type TransportOpts = ConstructorParameters<typeof StreamableHTTPClientTransport>[1];
  const transportOpts = {} as { requestInit?: { headers?: Record<string, string> } };
  if (backendToken) {
    transportOpts.requestInit = {
      headers: { Authorization: `Bearer ${backendToken}` },
    };
  }
  const httpTransport = new StreamableHTTPClientTransport(
    backendUrl,
    transportOpts as TransportOpts,
  );

  // ── stdio server transport к клиенту (Claude Desktop / Codex / ...) ────────
  const stdioTransport = new StdioServerTransport();

  // Прозрачный мост: всё, что приходит с одной стороны — отправляется в другую.
  // SDK сам разруливает sessions, SSE-стримы, реконнекты внутри httpTransport.
  let closed = false;
  const close = async (reason: string): Promise<void> => {
    if (closed) return;
    closed = true;
    log(`закрываемся: ${reason}`);
    try {
      await httpTransport.close();
    } catch (err) {
      log(`http close error: ${(err as Error).message}`);
    }
    try {
      await stdioTransport.close();
    } catch (err) {
      log(`stdio close error: ${(err as Error).message}`);
    }
    setTimeout(() => process.exit(0), 50).unref();
  };

  httpTransport.onmessage = (msg: JSONRPCMessage) => {
    stdioTransport.send(msg).catch((err: Error) => {
      log(`stdio.send error: ${err.message}`);
    });
  };
  httpTransport.onerror = (err: Error) => {
    log(`http transport error: ${err.message}`);
  };
  httpTransport.onclose = () => {
    void close('http transport closed');
  };

  stdioTransport.onmessage = (msg: JSONRPCMessage) => {
    httpTransport.send(msg).catch((err: Error) => {
      log(`http.send error: ${err.message}`);
    });
  };
  stdioTransport.onerror = (err: Error) => {
    log(`stdio transport error: ${err.message}`);
  };
  stdioTransport.onclose = () => {
    void close('stdio transport closed');
  };

  // Стартуем оба транспорта. HTTP — без сайд-эффектов, stdio — начинает читать stdin.
  await httpTransport.start();
  await stdioTransport.start();

  log('proxy запущен, мост stdio<->HTTP активен');

  process.on('SIGINT', () => void close('SIGINT'));
  process.on('SIGTERM', () => void close('SIGTERM'));
}

main().catch((err) => {
  log(`критическая ошибка: ${(err as Error).message}`);
  process.exit(1);
});
