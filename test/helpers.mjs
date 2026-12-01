import { Wallet, verifyMessage, getAddress, Interface, id } from 'ethers';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApplication } from '../src/server.mjs';

export const registryABI = [
  'function registerDID()', 'function setIssuer(address issuer,string name,bool approved)',
  'function issueCredential(bytes32 id,bytes32 digest,address student,uint64 expiresAt)', 'function revokeCredential(bytes32 id)',
  'event DIDRegistered(address indexed controller)', 'event IssuerUpdated(address indexed issuer,string name,bool approved)',
  'event CredentialIssued(bytes32 indexed id,bytes32 digest,address indexed issuer,address indexed student,uint64 expiresAt)',
  'event CredentialRevoked(bytes32 indexed id,address indexed issuer)'
];
export async function applicationFixture(t, chain, options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'credchain-http-'));
  const app = createApplication(chain, { storePath: join(dir, 'credentials.json'), ...options });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { await new Promise(resolve => app.server.close(resolve)); await rm(dir, { recursive: true, force: true }); });
  return { ...app, base: 'http://127.0.0.1:' + app.server.address().port };
}
export function httpClient(base, signer) {
  let cookie = '', csrf = '';
  const client = {
    async request(path, body, extraHeaders = {}) {
      const response = await fetch(base + '/api/' + path, { method: body === undefined ? 'GET' : 'POST',
        headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), Cookie: cookie,
          'X-CSRF-Token': csrf, ...extraHeaders }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const set = response.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
      return { status: response.status, body: await response.json() };
    },
    async login(role) {
      const challenge = await client.request('auth/challenge', { account: await signer.getAddress(), role });
      if (challenge.status !== 200) return challenge;
      const result = await client.request('auth/login', { id: challenge.body.id, signature: await signer.signMessage(challenge.body.message) });
      if (result.status === 200) csrf = (await client.request('session')).body.actor.csrf;
      return result;
    },
    async issue(input) {
      const prepared = await client.request('issue/prepare', input);
      if (prepared.status !== 200) throw Error(JSON.stringify(prepared));
      const envelope = { credential: prepared.body.credential, signature: await signer.signMessage(prepared.body.message) };
      const sent = await signer.sendTransaction(prepared.body.transaction);
      await sent.wait();
      const record = await client.request('credentials/record', { envelope, transactionHash: sent.hash });
      if (record.status !== 201) throw Error(JSON.stringify(record));
      return record.body;
    }
  };
  return client;
}

// Application/HTTP test double, NOT an EVM. Signatures are real ECDSA.
// The separate chain.integration.mjs suite deploys actual Solidity bytecode.
export function memoryChain() {
  const wallets = Array.from({ length: 7 }, () => Wallet.createRandom());
  const [admin, issuer, student, outsider, issuer2, student2, employer] = wallets.map(w => w.address);
  const registered = new Set(wallets.slice(0, 6).map(w => w.address.toLowerCase()));
  const issuers = new Map([[issuer.toLowerCase(), { name: 'Arizona State University', approved: true }],
    [issuer2.toLowerCase(), { name: 'Example Technical University', approved: true }]]);
  const records = new Map(), transactions = new Map(), receipts = new Map(), logs = [];
  const iface = new Interface(registryABI), address = Wallet.createRandom().address;
  let blockNumber = 1, timestamp = Math.floor(Date.now() / 1000);
  const chain = {
    deployment: { address, chainId: 31337, rpc: 'http://127.0.0.1:8545', deployedAt: new Date().toISOString(),
      accounts: { admin, issuer, student, outsider, issuer2, student2, employer },
      samples: wallets.map((w, i) => ({ label: ['Administrator', 'Arizona State University', 'Nick', 'Unapproved', 'Example Technical University', 'Maya', 'Employer'][i], index: i, account: w.address })) },
    contract: { interface: iface, didRegistered: async a => registered.has(a.toLowerCase()) },
    registry: {
      getIssuer: async a => issuers.get(a.toLowerCase()) || { name: '', approved: false },
      getCredential: async k => records.get(k) || { exists: false }
    },
    recoverSigner: verifyMessage, normalizeAddress: getAddress, assertDeployment: async () => {},
    provider: {
      getBlock: async () => ({ timestamp }),
      waitForTransaction: async h => receipts.get(h),
      getTransaction: async h => transactions.get(h),
      send: async () => '0x' + blockNumber.toString(16),
      getLogs: async () => logs
    },
    async send(from, transaction) {
      const call = iface.parseTransaction({ data: transaction.data }), args = call.args;
      let event, eventArgs;
      if (call.name === 'registerDID') { registered.add(from.toLowerCase()); event = 'DIDRegistered'; eventArgs = [from]; }
      if (call.name === 'setIssuer') {
        if (from !== admin) throw Error('Administrator only');
        issuers.set(args[0].toLowerCase(), { name: args[1], approved: args[2] }); event = 'IssuerUpdated'; eventArgs = [...args];
      }
      if (call.name === 'issueCredential') {
        if (!issuers.get(from.toLowerCase())?.approved) throw Error('Approved issuer only');
        records.set(args[0], { exists: true, digest: args[1], student: args[2], expiresAt: Number(args[3]), issuer: from, revoked: false });
        event = 'CredentialIssued'; eventArgs = [...args.slice(0, 2), from, args[2], args[3]];
      }
      if (call.name === 'revokeCredential') {
        const record = records.get(args[0]); if (record.issuer !== from) throw Error('Issuing university only');
        record.revoked = true; event = 'CredentialRevoked'; eventArgs = [args[0], from];
      }
      blockNumber++;
      const hash = id('test-only-transaction-' + blockNumber);
      transactions.set(hash, { ...transaction, from, to: address, data: transaction.data });
      receipts.set(hash, { hash, status: 1, blockNumber, gasUsed: 100000n });
      const log = iface.encodeEventLog(iface.getEvent(event), eventArgs);
      logs.push({ ...log, blockNumber, transactionHash: hash });
      return { hash, wait: async () => receipts.get(hash) };
    },
    advance(seconds) { timestamp += seconds; }, issuers, records
  };
  const signers = wallets.map(w => ({ address: w.address, getAddress: async () => w.address,
    signMessage: message => w.signMessage(message), sendTransaction: transaction => chain.send(w.address, transaction) }));
  return { chain, wallets, signers };
}
