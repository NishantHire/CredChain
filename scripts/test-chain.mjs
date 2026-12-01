import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Use an isolated local node, leaving the running website's chain untouched.
const port = Number(process.env.CREDCHAIN_TEST_PORT || 18545);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid CREDCHAIN_TEST_PORT');
const rpc = `http://127.0.0.1:${port}`;
try {
  await fetch(rpc, { method: 'POST', body: '{}', signal: AbortSignal.timeout(500) });
  throw new Error(`Port ${port} is already in use. Choose another CREDCHAIN_TEST_PORT.`);
} catch (error) { if (error.message.includes('already in use')) throw error; }
const child = spawn(process.execPath, [fileURLToPath(new URL('../node_modules/hardhat/dist/src/cli.js', import.meta.url)),
  'node', '--network', 'local', '--hostname', '127.0.0.1', '--port', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] });
let output = '', exited = false;
for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { output = (output + chunk).slice(-12000); });
child.on('exit', () => { exited = true; });
async function stop() {
  if (exited) return;
  child.kill('SIGTERM');
  await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 3000))]);
  if (!exited) child.kill('SIGKILL');
}
try {
  const deadline = Date.now() + 30000;
  let ready = false;
  while (Date.now() < deadline && !exited) {
    try {
      const res = await fetch(rpc, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_chainId', params: [] }), signal: AbortSignal.timeout(1000) });
      ready = (await res.json()).result === '0x7a69'; if (ready) break;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  if (!ready) throw new Error('Could not start the isolated Hardhat node.\n' + output);
  const test = spawn(process.execPath, ['--test', 'test/chain.integration.mjs'], { stdio: 'inherit', env: { ...process.env, RPC_URL: rpc } });
  const code = await new Promise(resolve => test.once('exit', resolve));
  process.exitCode = code ?? 1;
} finally { await stop(); }
