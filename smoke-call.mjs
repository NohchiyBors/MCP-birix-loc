// Поднимает MCP-сервер по stdio, делает initialize, затем tools/call user_current.
// Цель: убедиться, что авторизация работает через MCP (с auto-refresh токена).
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const child = spawn('node', [resolve('dist/index.js')], {
  cwd: resolve('.'),
  env: { ...process.env, MCP_TRANSPORT: 'stdio' },
  stdio: ['pipe', 'pipe', 'inherit'],
});

let buf = '';
child.stdout.on('data', (c) => {
  buf += c.toString('utf8');
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    try {
      const j = JSON.parse(line);
      console.log('<<', JSON.stringify(j));
    } catch {
      console.log('[raw]', line);
    }
  }
});

const send = (req) => {
  const s = JSON.stringify(req);
  console.log('>>', s);
  child.stdin.write(s + '\n');
};

setTimeout(() => send({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'smoke-call', version: '0.0.1' } } }), 500);
setTimeout(() => send({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} }), 1500);
setTimeout(() => send({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'user_current', arguments: {} } }), 2000);
setTimeout(() => send({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'bitrix_server_info', arguments: {} } }), 4000);
setTimeout(() => { console.log('\n[done] killing'); child.kill(); process.exit(0); }, 7000);
