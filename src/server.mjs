import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCredentialService } from './credentials.mjs';
import { createStore } from './store.mjs';
import { createAuth, HttpError, requireThat } from './auth.mjs';
import { TITLE, didFor } from './core.mjs';

export function createApplication(chain, options = {}) {
  const store = createStore({ path: options.storePath || fileURLToPath(new URL('../.data/credentials.json', import.meta.url)),
    namespace: `${chain.deployment.chainId}:${chain.deployment.address}:${chain.deployment.transactionHash || chain.deployment.deployedAt}` });
  const auth = createAuth({ chainId: chain.deployment.chainId, recoverSigner: chain.recoverSigner,
    normalizeAddress: chain.normalizeAddress, now: options.now });
  const service = createCredentialService(chain, store, { now: options.now });
  const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'] };
  const server = createServer(async (req, res) => {
    const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
      'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" };
    const send = (status, body, extra = {}) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra });
      res.end(JSON.stringify(body));
    };
    try {
      const host = req.headers.host || '';
      requireThat(/^(localhost|127\.0\.0\.1):\d{1,5}$/.test(host), 403, 'Open this application using localhost.');
      requireThat((!req.headers.origin || req.headers.origin === 'http://' + host) && req.headers['sec-fetch-site'] !== 'cross-site', 403, 'Cross-origin requests are blocked.');
      const path = new URL(req.url, 'http://' + host).pathname;
      if (req.method === 'GET' && files[path]) {
        const [name, type] = files[path], bytes = await readFile(new URL('../public/' + name, import.meta.url));
        res.writeHead(200, { ...headers, 'Content-Type': type + '; charset=utf-8' }); return res.end(bytes);
      }
      if (path === '/api/config' && req.method === 'GET') {
        await chain.assertDeployment();
        return send(200, { title: TITLE, chainId: chain.deployment.chainId, contract: chain.deployment.address,
          walletNetwork: { chainId: '0x' + chain.deployment.chainId.toString(16), chainName: 'CredChain Local Ethereum',
            rpcUrls: ['http://127.0.0.1:8545'], nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 } },
          accounts: chain.deployment.accounts, samples: chain.deployment.samples || [] });
      }
      if (path === '/api/session' && req.method === 'GET') {
        let actor;
        try { actor = auth.session(req); } catch (error) { if (error.status === 401) return send(200, { actor: null }); throw error; }
        await chain.assertDeployment();
        return send(200, { actor: { account: actor.account, role: actor.role, csrf: actor.csrf, expires: actor.expires,
          did: didFor(chain.deployment.chainId, actor.account), registered: await chain.contract.didRegistered(actor.account),
          issuer: await chain.registry.getIssuer(actor.account) } });
      }
      if (!path.startsWith('/api/')) return send(404, { error: 'Not found' });
      let body;
      if (req.method === 'POST') {
        requireThat(req.headers['content-type']?.startsWith('application/json'), 415, 'Use application/json.');
        requireThat(!(Number(req.headers['content-length']) > 98304), 413, 'Document exceeds 96 KB.');
        const chunks = []; let length = 0;
        for await (const chunk of req) { length += chunk.length; requireThat(length <= 98304, 413, 'Document exceeds 96 KB.'); chunks.push(chunk); }
        try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new HttpError(400, 'Enter valid JSON.'); }
        requireThat(body && typeof body === 'object' && !Array.isArray(body), 400, 'Expected a JSON object.');
      } else requireThat(req.method === 'GET', 405, 'Method not allowed.');
      if (path === '/api/auth/challenge' && req.method === 'POST') {
        await chain.assertDeployment();
        return send(200, auth.challenge(body, host));
      }
      if (path === '/api/auth/login' && req.method === 'POST') {
        await chain.assertDeployment();
        const { session, cookie } = await auth.login(body, host, async challenge => {
          if (challenge.role === 'admin') await service.role(challenge, 'admin');
          if (challenge.role === 'university') await service.role(challenge, 'university');
        });
        // Replacing a browser session also invalidates the previous token.
        auth.logout(req);
        return send(200, { account: session.account, role: session.role }, { 'Set-Cookie': cookie });
      }
      const actor = auth.session(req, req.method === 'POST');
      if (path === '/api/auth/logout' && req.method === 'POST') return send(200, { signedOut: true }, { 'Set-Cookie': auth.logout(req) });
      await chain.assertDeployment();
      if (path === '/api/credentials' && req.method === 'GET') return send(200, { credentials: await service.list(actor) });
      if (path === '/api/activity' && req.method === 'GET') {
        const latest = Number(BigInt(await chain.provider.send('eth_blockNumber', [])));
        const logs = await chain.provider.getLogs({ address: chain.deployment.address, fromBlock: Math.max(0, latest - 2000), toBlock: latest });
        return send(200, { events: logs.slice(-80).reverse().map(log => {
          const event = chain.contract.interface.parseLog(log);
          return { event: event.name, block: log.blockNumber, transactionHash: log.transactionHash,
            identifier: event.args.id || event.args.issuer || event.args.controller || '' };
        }) });
      }
      if (req.method !== 'POST') return send(404, { error: 'Not found' });
      if (path === '/api/issue/prepare') return send(200, await service.prepareIssue(body, actor));
      if (path === '/api/credentials/record') return send(201, await service.record(body, actor));
      if (path === '/api/revoke/prepare') return send(200, await service.prepareRevoke(body, actor));
      if (path === '/api/identity/prepare') return send(200, await service.prepareIdentity(actor));
      if (path === '/api/issuers/prepare') return send(200, await service.prepareIssuer(body, actor));
      if (path === '/api/transactions/confirm') return send(200, await service.confirm(body.transactionHash, actor));
      if (path === '/api/requests') return send(201, await service.createRequest(body, actor));
      if (path === '/api/presentations/prepare') return send(200, await service.preparePresentation(body, actor));
      if (path === '/api/verify') {
        await service.role(actor, 'employer');
        if (body.presentation) return send(200, await service.verifyPresentation(body.presentation, actor));
        const result = await service.verify(body.envelope || body);
        return send(200, { ...result, holderVerified: false,
          ...(result.valid ? { status: 'VERIFIED_DOCUMENT', message: 'Document and registry verified. The presenter has not yet proved control of the student wallet.' } : {}) });
      }
      return send(404, { error: 'Not found' });
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      // Schema errors are safe input feedback; never return stack traces or RPC bodies.
      if (/^(Unsupported credential|Invalid (credential|issuer|DID|signature)|DID does not)/.test(error.message || '')) return send(400, { error: error.message });
      console.error('Request failed:', error.shortMessage || error.message);
      send(503, { error: 'Could not complete this request. Check the blockchain and server terminal. If the chain was restarted, redeploy and restart the server.' });
    }
  });
  server.requestTimeout = 30000;
  return { server, service, auth };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { connectBlockchain } = await import('./blockchain.mjs');
    const chain = await connectBlockchain(), { server } = createApplication(chain);
    const port = Number(process.env.PORT || 3000);
    requireThat(Number.isInteger(port) && port >= 1 && port <= 65535, 400, 'Invalid PORT.');
    server.listen(port, '127.0.0.1', () => {
      console.log(TITLE); console.log(`Website: http://localhost:${port}`);
      console.log('Wallet authentication enabled. Chain:', chain.deployment.chainId);
      console.log('Wallets sign application transactions. Local test ETH only.');
    });
    server.on('error', error => { console.error(error.message); chain.provider.destroy(); process.exitCode = 1; });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => { chain.provider.destroy(); process.exit(0); }));
  } catch (error) { console.error('Startup failed:', error.message); process.exitCode = 1; }
}
