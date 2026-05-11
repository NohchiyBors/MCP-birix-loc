#!/usr/bin/env node
/**
 * Кросс-платформенный launcher backend-а в HTTP-режиме.
 *
 * Используется как `npm run start:backend`. Просто проставляет MCP_TRANSPORT=http
 * (если не задан явно) и spawn'ит dist/index.js, наследуя stdio.
 *
 * Альтернатива на Windows — start-backend.bat (двойной клик, без терминала).
 */

import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const scriptPath = path.resolve(here, '..', 'dist', 'index.js');

const env = { ...process.env };
if (!env.MCP_TRANSPORT) env.MCP_TRANSPORT = 'http';

const child = spawn(process.execPath, [scriptPath], {
  stdio: 'inherit',
  env,
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});

const forwardSignal = (sig) => {
  if (!child.killed) child.kill(sig);
};
process.on('SIGINT', () => forwardSignal('SIGINT'));
process.on('SIGTERM', () => forwardSignal('SIGTERM'));
