// Эмулирует то, что делает Claude Desktop: запускает dist/index.js child-процессом,
// шлёт ему JSON-RPC initialize, печатает ответ или ошибку.
// Нужно, чтобы сразу увидеть реальную причину падения, а не «Server disconnected».
import { spawn } from 'node:child_process';
import { resolve } from 'node:path';

const SERVER = resolve('dist/index.js');
const child = spawn('node', [SERVER], {
  cwd: resolve('.'),
  env: { ...process.env, MCP_TRANSPORT: 'stdio' },
  stdio: ['pipe', 'pipe', 'inherit'],  // stderr напрямую в наш stderr
});

const initRequest = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'smoke-test', version: '0.0.1' },
  },
}) + '\n';

let stdoutBuf = '';
child.stdout.on('data', (chunk) => {
  stdoutBuf += chunk.toString('utf8');
  console.log('[server stdout]', chunk.toString('utf8').trim());
});

child.on('exit', (code, signal) => {
  console.log(`\n[server exited] code=${code} signal=${signal}`);
  process.exit(code ?? 1);
});

child.on('error', (err) => {
  console.log('[spawn error]', err.message);
  process.exit(1);
});

// дать серверу секунду на инициализацию (initAuth, регистрация tools)
setTimeout(() => {
  console.log('[client] sending initialize...');
  child.stdin.write(initRequest);
}, 1000);

// и завершить через 5 сек
setTimeout(() => {
  console.log('\n[client] 5 sec elapsed, sending tools/list to verify tools registered...');
  child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');
}, 3000);

setTimeout(() => {
  console.log('\n[client] killing child');
  child.kill();
  process.exit(0);
}, 5000);
