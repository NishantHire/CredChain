import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicationFixture, httpClient, memoryChain } from './helpers.mjs';
import { presentationMessage } from '../src/credentials.mjs';

// Real HTTP, cookies, persistent storage and ECDSA signatures. Registry reads and
// writes use a test double; test:chain independently checks the real EVM path.
test('authenticated multi-user workflows and ownership proofs', async t => {
  const { chain, signers, wallets } = memoryChain();
  const { base } = await applicationFixture(t, chain);
  const [admin, university, student, outsider, universityB, studentB, employer] = signers.map(s => httpClient(base, s));
  const input = { name: 'Nick', degree: 'MS Computer Science', validDays: 365, studentAccount: wallets[2].address };
  await t.test('anonymous access and unsigned privileged writes are rejected', async () => {
    assert.equal((await university.request('credentials')).status, 401);
    assert.equal((await university.request('issue/prepare', input)).status, 401);
    assert.equal((await university.request('auth/challenge', { account: wallets[1].address, role: 'university' }, { Origin: 'https://attacker.example' })).status, 403);
    assert.equal((await fetch(base + '/.data/credentials.json')).status, 404);
  });
  await t.test('only approved universities and the actual administrator can use privileged roles', async () => {
    assert.equal((await outsider.login('university')).status, 403);
    assert.equal((await outsider.login('admin')).status, 403);
    for (const [client, role] of [[admin, 'admin'], [university, 'university'], [universityB, 'university'], [student, 'student'], [studentB, 'student'], [employer, 'employer']]) {
      assert.equal((await client.login(role)).status, 200);
    }
    assert.equal((await student.request('issue/prepare', input)).status, 403);
    assert.equal((await university.request('issue/prepare', input, { 'X-CSRF-Token': 'forged' })).status, 403);
  });
  let a, b;
  await t.test('two universities deliver independent signed credentials to different students', async () => {
    a = await university.issue(input);
    b = await universityB.issue({ ...input, name: 'Maya', studentAccount: wallets[5].address });
    assert.equal((await student.request('credentials')).body.credentials.length, 1);
    assert.equal((await studentB.request('credentials')).body.credentials.length, 1);
    assert.equal((await university.request('credentials')).body.credentials[0].envelope.credential.id, a.envelope.credential.id);
    assert.equal((await universityB.request('credentials')).body.credentials[0].envelope.credential.id, b.envelope.credential.id);
    assert.equal((await employer.request('credentials')).status, 403);
  });
  await t.test('valid documents do not falsely claim presenter ownership; tampered content fails', async () => {
    const original = await employer.request('verify', { envelope: a.envelope });
    assert.equal(original.body.status, 'VERIFIED_DOCUMENT'); assert.equal(original.body.holderVerified, false);
    const changed = structuredClone(a.envelope); changed.credential.degree = 'Forged PhD';
    assert.equal((await employer.request('verify', { envelope: changed })).body.status, 'TAMPERED');
    assert.equal((await student.request('verify', { envelope: a.envelope })).status, 403);
  });
  await t.test('holder proof rejects another student, wrong signatures and other employer accounts', async () => {
    const { request } = (await employer.request('requests', { envelope: a.envelope })).body;
    assert.equal((await studentB.request('presentations/prepare', { envelope: a.envelope, request })).status, 403);
    const prepared = await student.request('presentations/prepare', { envelope: a.envelope, request });
    assert.equal(prepared.status, 200);
    const bad = { ...prepared.body.presentation, holderSignature: await wallets[5].signMessage(prepared.body.message) };
    assert.equal((await employer.request('verify', { presentation: bad })).status, 403);
    const proof = { ...prepared.body.presentation, holderSignature: await wallets[2].signMessage(prepared.body.message) };
    const anotherEmployer = httpClient(base, signers[3]); await anotherEmployer.login('employer');
    assert.equal((await anotherEmployer.request('verify', { presentation: proof })).status, 403);
    assert.equal((await employer.request('verify', { presentation: proof })).body.status, 'VERIFIED_HOLDER');
    assert.equal((await employer.request('verify', { presentation: proof })).status, 409);
  });
  await t.test('forged verification requests cannot establish ownership', async () => {
    const { request } = (await employer.request('requests', { envelope: b.envelope })).body;
    const altered = { ...request, verifier: wallets[3].address };
    assert.equal((await studentB.request('presentations/prepare', { envelope: b.envelope, request: altered })).status, 400);
    assert.equal(typeof presentationMessage(b.envelope, request), 'string');
  });
  await t.test('cross-university revocation and stolen-document delivery are blocked', async () => {
    assert.equal((await universityB.request('revoke/prepare', { id: a.envelope.credential.id })).status, 403);
    assert.equal((await universityB.request('credentials/record', { envelope: a.envelope, transactionHash: a.transactionHash })).status, 403);
    const prepared = await university.request('revoke/prepare', { id: a.envelope.credential.id });
    const sent = await signers[1].sendTransaction(prepared.body.transaction);
    assert.equal((await university.request('transactions/confirm', { transactionHash: sent.hash })).status, 200);
    assert.equal((await employer.request('verify', { envelope: a.envelope })).body.status, 'REVOKED');
  });
  await t.test('administrator changes issuer approval; existing sessions cannot bypass revocation', async () => {
    const body = { account: wallets[4].address, name: 'Example Technical University', approved: false };
    assert.equal((await university.request('issuers/prepare', body)).status, 403);
    const prepared = await admin.request('issuers/prepare', body);
    await signers[0].sendTransaction(prepared.body.transaction);
    assert.equal((await universityB.request('issue/prepare', input)).status, 403);
    assert.equal((await employer.request('verify', { envelope: b.envelope })).body.status, 'UNTRUSTED_ISSUER');
  });
  await t.test('expiry is detected and logout removes protected access', async () => {
    chain.issuers.get(wallets[4].address.toLowerCase()).approved = true;
    chain.advance(366 * 86400);
    assert.equal((await employer.request('verify', { envelope: b.envelope })).body.status, 'EXPIRED_OR_NOT_YET_VALID');
    assert.equal((await student.request('auth/logout', {})).status, 200);
    assert.equal((await student.request('credentials')).status, 401);
  });
});

test('verification requests expire even when signed by the correct holder', async t => {
  let time = Date.now(); const { chain, signers, wallets } = memoryChain();
  const { base } = await applicationFixture(t, chain, { now: () => time });
  const university = httpClient(base, signers[1]), employer = httpClient(base, signers[6]);
  await university.login('university'); await employer.login('employer');
  const entry = await university.issue({ name: 'Nick', degree: 'MS CS', validDays: 365, studentAccount: wallets[2].address });
  const { request } = (await employer.request('requests', { envelope: entry.envelope })).body;
  const proof = { envelope: entry.envelope, request, holderSignature: await wallets[2].signMessage(presentationMessage(entry.envelope, request)) };
  time += 600001;
  assert.equal((await employer.request('verify', { presentation: proof })).status, 400);
});
