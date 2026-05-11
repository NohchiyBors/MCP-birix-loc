/**
 * backend-manager — отвечает за то, что HTTP-backend MCP-сервера (то есть
 * `node dist/index.js` с MCP_TRANSPORT=http) запущен и доступен на нужном URL.
 *
 * Логика:
 *   1. Сначала пингуем GET ${url}/healthz с коротким таймаутом.
 *      Если ответ 2xx — backend уже жив, ничего не делаем.
 *   2. Если /healthz недоступен — spawn-им backend как detached-процесс с
 *      MCP_TRANSPORT=http и ждём, пока /healthz начнёт отвечать (poll каждые 250мс).
 *   3. Если backend не поднялся за startupTimeoutMs (по умолчанию 10с) — throw.
 *
 * Single-instance lock сделан в самом backend через bind порта (EADDRINUSE -> exit 0).
 * Поэтому даже если из-за гонки два proxy одновременно решат стартовать backend,
 * один из spawn-ов выйдет с кодом 0 (already running), а /healthz отвечает
 * единственный живой инстанс.
 */

import { spawn } from 'node:child_process';

export interface EnsureBackendOptions {
  /** Базовый URL backend-а, например http://127.0.0.1:3001. */
  url: URL;
  /** Абсолютный путь к backend-скрипту (обычно dist/index.js). */
  scriptPath: string;
  /**
   * Дополнительные env для backend.
   * MCP_TRANSPORT, MCP_HTTP_PORT, MCP_HTTP_HOST выставляются автоматически
   * на основе url, но могут быть перетёрты этим объектом.
   */
  env?: Record<string, string | undefined>;
  /** Таймаут ожидания /healthz после spawn (мс). По умолчанию 10000. */
  startupTimeoutMs?: number;
  /** Таймаут одного /healthz-пинга (мс). По умолчанию 500. */
  pingTimeoutMs?: number;
  /**
   * Логгер диагностики. По умолчанию process.stderr —
   * stdout у proxy занят MCP JSON-RPC.
   */
  log?: (msg: string) => void;
}

export type EnsureResult = 'already-running' | 'started';

const DEFAULT_STARTUP_TIMEOUT_MS = 10_000;
const DEFAULT_PING_TIMEOUT_MS = 500;
const POLL_INTERVAL_MS = 250;

function defaultLog(msg: string): void {
  process.stderr.write(`[backend-manager] ${msg}\n`);
}

function healthUrl(base: URL): URL {
  return new URL('/healthz', base);
}

export async function pingHealth(
  url: URL,
  timeoutMs = DEFAULT_PING_TIMEOUT_MS,
): Promise<boolean> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = (await fetch(healthUrl(url), {
      method: 'GET',
      signal: ctrl.signal,
    })) as { status: number };
    return res.status >= 200 && res.status < 300;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureBackendUp(
  opts: EnsureBackendOptions,
): Promise<EnsureResult> {
  const log = opts.log ?? defaultLog;
  const startupTimeout = opts.startupTimeoutMs ?? DEFAULT_STARTUP_TIMEOUT_MS;
  const pingTimeout = opts.pingTimeoutMs ?? DEFAULT_PING_TIMEOUT_MS;

  if (await pingHealth(opts.url, pingTimeout)) {
    log(`backend already up at ${opts.url.origin}`);
    return 'already-running';
  }

  const port =
    opts.url.port || (opts.url.protocol === 'https:' ? '443' : '80');
  const host = opts.url.hostname;

  log(`backend at ${opts.url.origin} not responding, spawning detached`);

  const childEnv: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (typeof v === 'string') childEnv[k] = v;
  }
  childEnv.MCP_TRANSPORT = 'http';
  childEnv.MCP_HTTP_PORT = port;
  childEnv.MCP_HTTP_HOST = host;
  if (opts.env) {
    for (const [k, v] of Object.entries(opts.env)) {
      if (typeof v === 'string') childEnv[k] = v;
      else delete childEnv[k];
    }
  }

  const child = spawn(process.execPath, [opts.scriptPath], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    env: childEnv,
  });
  child.on('error', (err) => log(`spawn error: ${err.message}`));
  child.unref();

  const start = Date.now();
  const deadline = start + startupTimeout;
  await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  while (Date.now() < deadline) {
    if (await pingHealth(opts.url, pingTimeout)) {
      log(`backend came up in ~${Date.now() - start}ms`);
      return 'started';
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }

  throw new Error(
    `backend did not respond at ${healthUrl(opts.url).href} within ${startupTimeout}ms`,
  );
}
