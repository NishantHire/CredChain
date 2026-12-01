import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JsonRpcProvider, ContractFactory, verifyMessage, getAddress } from 'ethers';
import { createHash, randomUUID } from 'node:crypto';
import { compile } from '../scripts/compile.mjs';
import { applicationFixture, httpClient } from './helpers.mjs';
import { digestOf, idOf } from '../src/core.mjs';

// Actual compiled Solidity bytecode, transactions, HTTP sessions and signatures.
test('local EVM: two issuers, two holders, permissions and one-time presentation', async t => {
  const provider = new JsonRpcProvider(process.env.RPC_URL || 'http://127.0.0.1:18545', undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 100; t.after(() => provider.destroy());
  const signers = await Promise.all(Array.from({ length: 7 }, (_, i) => provider.getSigner(i)));
  const accounts = await Promise.all(signers.map(s => s.getAddress()));
  const [admin, issuer, student, outsider, issuer2, student2, employer] = accounts;
  const artifact = await compile(), contract = await new ContractFactory(artifact.abi, artifact.bytecode, signers[0]).deploy();
  await contract.waitForDeployment();
  for (const signer of signers) await (await contract.connect(signer).registerDID()).wait();
  await (await contract.setIssuer(issuer, 'Arizona State University', true)).wait();
  await (await contract.setIssuer(issuer2, 'Example Technical University', true)).wait();
  const receipt = await contract.deploymentTransaction().wait(), address = await contract.getAddress();
  const chain = {
    provider, contract: contract.connect(provider), recoverSigner: verifyMessage, normalizeAddress: getAddress,
    deployment: { address, chainId: 31337, rpc: process.env.RPC_URL, transactionHash: receipt.hash,
      runtimeCodeHash: createHash('sha256').update(await provider.getCode(address)).digest('hex'),
      accounts: { admin, issuer, student, outsider, issuer2, student2, employer } },
    assertDeployment: async () => { assert.notEqual(await provider.getCode(address), '0x'); },
    registry: {
      async getCredential(id) { const r = await contract.credentials(id); return { exists: r.exists, digest: r.digest, issuer: r.issuer, student: r.student, expiresAt: Number(r.expiresAt), revoked: r.revoked }; },
      async getIssuer(a) { const r = await contract.issuers(a); return { name: r.name, approved: r.approved }; }
    }
  };
  const { base } = await applicationFixture(t, chain);
  const [administrator, university, holder, stranger, universityB, holderB, verifier] = signers.map(s => httpClient(base, s));
  const input = { name: 'Nick', degree: 'MS CS', validDays: 365, studentAccount: student };
  await t.test('unsigned callers and unapproved issuers are blocked', async () => {
    assert.equal((await university.request('issue/prepare', input)).status, 401);
    assert.equal((await stranger.login('university')).status, 403);
    await assert.rejects(contract.connect(signers[3]).setIssuer(outsider, 'Forged University', true));
    await assert.rejects(contract.connect(signers[3]).issueCredential(idOf(randomUUID()), '0x' + '22'.repeat(32), student, Math.floor(Date.now() / 1000) + 86400));
  });
  for (const [client, role] of [[administrator, 'admin'], [university, 'university'], [holder, 'student'], [universityB, 'university'], [holderB, 'student'], [verifier, 'employer']]) assert.equal((await client.login(role)).status, 200);
  const first = await university.issue(input);
  const second = await universityB.issue({ ...input, name: 'Maya', studentAccount: student2 });
  await t.test('multiple issuers deliver correctly; inboxes and contract state agree', async () => {
    assert.equal((await holder.request('credentials')).body.credentials.length, 1);
    assert.equal((await holderB.request('credentials')).body.credentials[0].envelope.credential.student.name, 'Maya');
    assert.equal(await contract.verifyCredential(idOf(first.envelope.credential.id), digestOf(first.envelope.credential)), true);
    assert.equal((await verifier.request('verify', { envelope: first.envelope })).body.status, 'VERIFIED_DOCUMENT');
    assert.equal((await holder.request('issue/prepare', input)).status, 403);
  });
  await t.test('altered documents and cross-university revocation fail', async () => {
    const altered = structuredClone(first.envelope); altered.credential.degree = 'Forged degree';
    assert.equal((await verifier.request('verify', { envelope: altered })).body.status, 'TAMPERED');
    assert.equal((await universityB.request('revoke/prepare', { id: first.envelope.credential.id })).status, 403);
    await assert.rejects(contract.connect(signers[4]).revokeCredential(idOf(first.envelope.credential.id)));
  });
  await t.test('student ownership is required, verifier-bound and single-use', async () => {
    const { request } = (await verifier.request('requests', { envelope: first.envelope })).body;
    assert.equal((await holderB.request('presentations/prepare', { envelope: first.envelope, request })).status, 403);
    const prepared = (await holder.request('presentations/prepare', { envelope: first.envelope, request })).body;
    const proof = { ...prepared.presentation, holderSignature: await signers[2].signMessage(prepared.message) };
    const otherVerifier = httpClient(base, signers[3]); await otherVerifier.login('employer');
    assert.equal((await otherVerifier.request('verify', { presentation: proof })).status, 403);
    assert.equal((await verifier.request('verify', { presentation: proof })).body.status, 'VERIFIED_HOLDER');
    assert.equal((await verifier.request('verify', { presentation: proof })).status, 409);
  });
  await t.test('revocation changes verification and activity includes the transaction', async () => {
    const prepared = await university.request('revoke/prepare', { id: first.envelope.credential.id });
    const sent = await signers[1].sendTransaction(prepared.body.transaction); await sent.wait();
    assert.equal((await university.request('transactions/confirm', { transactionHash: sent.hash })).status, 200);
    assert.equal((await verifier.request('verify', { envelope: first.envelope })).body.status, 'REVOKED');
    const events = (await verifier.request('activity')).body.events;
    assert.ok(events.some(e => e.event === 'CredentialRevoked' && e.transactionHash === sent.hash));
  });
  await t.test('administrator controls approval and disabled issuers cannot keep issuing', async () => {
    const prepared = await administrator.request('issuers/prepare', { account: issuer2, name: 'Example Technical University', approved: false });
    const sent = await signers[0].sendTransaction(prepared.body.transaction); await sent.wait();
    assert.equal((await universityB.request('issue/prepare', input)).status, 403);
    assert.equal((await verifier.request('verify', { envelope: second.envelope })).body.status, 'UNTRUSTED_ISSUER');
    await (await contract.setIssuer(issuer2, 'Example Technical University', true)).wait();
  });
  await t.test('a new wallet self-registers and can become an approved university', async () => {
    const newSigner = await provider.getSigner(7), newAddress = await newSigner.getAddress();
    const newcomer = httpClient(base, newSigner);
    assert.equal((await newcomer.login('university')).status, 403);
    assert.equal((await newcomer.login('student')).status, 200);
    assert.equal((await newcomer.request('session')).body.actor.registered, false);
    const registration = await newcomer.request('identity/prepare', {});
    const registered = await newSigner.sendTransaction(registration.body.transaction); await registered.wait();
    assert.equal((await newcomer.request('transactions/confirm', { transactionHash: registered.hash })).status, 200);
    assert.equal((await newcomer.request('session')).body.actor.registered, true);
    const approval = await administrator.request('issuers/prepare', { account: newAddress, name: 'New University', approved: true });
    const approved = await signers[0].sendTransaction(approval.body.transaction); await approved.wait();
    assert.equal((await newcomer.login('university')).status, 200);
    const credential = await newcomer.issue({ ...input, degree: 'New University Certificate' });
    assert.equal((await verifier.request('verify', { envelope: credential.envelope })).body.status, 'VERIFIED_DOCUMENT');
  });
  await t.test('expiration is enforced by both contract and document verification', async () => {
    await provider.send('evm_increaseTime', [366 * 86400]); await provider.send('evm_mine', []);
    assert.equal((await verifier.request('verify', { envelope: second.envelope })).body.status, 'EXPIRED_OR_NOT_YET_VALID');
    assert.equal(await contract.verifyCredential(idOf(second.envelope.credential.id), digestOf(second.envelope.credential)), false);
    await assert.rejects(contract.connect(signers[1]).issueCredential(idOf(randomUUID()), '0x' + '44'.repeat(32), student, 1));
  });
});
