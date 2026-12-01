import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet, verifyMessage, getAddress } from 'ethers';
import { createAuth } from '../src/auth.mjs';

const wallet = Wallet.createRandom(), other = Wallet.createRandom(), host = 'localhost:3000';
function setup() {
  let time = Date.now();
  const auth = createAuth({ chainId: 31337, recoverSigner: verifyMessage, normalizeAddress: getAddress, now: () => time });
  return { auth, advance: ms => { time += ms; } };
}
async function login(auth, role = 'student') {
  const challenge = auth.challenge({ account: wallet.address, role }, host);
  return auth.login({ id: challenge.id, signature: await wallet.signMessage(challenge.message) }, host, async () => {});
}
const request = (cookie, csrf, requestHost = host) => ({ headers: { cookie: cookie.split(';')[0], host: requestHost, 'x-csrf-token': csrf } });

test('real wallet signature establishes a domain-bound HTTP-only session', async () => {
  const { auth } = setup(), challenge = auth.challenge({ account: wallet.address, role: 'student' }, host);
  assert.match(challenge.message, /Version: 1\nChain ID: 31337\nNonce: [a-f0-9]{64}/);
  assert.match(challenge.message, /URI: http:\/\/localhost:3000\//);
  const { session, cookie } = await auth.login({ id: challenge.id, signature: await wallet.signMessage(challenge.message) }, host, async () => {});
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  assert.equal(auth.session(request(cookie, session.csrf), true).account, wallet.address);
});
test('another wallet cannot satisfy a challenge for the student', async () => {
  const { auth } = setup(), c = auth.challenge({ account: wallet.address, role: 'student' }, host);
  await assert.rejects(auth.login({ id: c.id, signature: await other.signMessage(c.message) }, host, async () => {}), { status: 401 });
});
test('a sign-in signature cannot be replayed', async () => {
  const { auth } = setup(), c = auth.challenge({ account: wallet.address, role: 'student' }, host);
  const body = { id: c.id, signature: await wallet.signMessage(c.message) };
  await auth.login(body, host, async () => {});
  await assert.rejects(auth.login(body, host, async () => {}), { status: 401 });
});
test('changing the signed role causes signature verification to fail', async () => {
  const { auth } = setup(), c = auth.challenge({ account: wallet.address, role: 'student' }, host);
  const signature = await wallet.signMessage(c.message.replace('as student.', 'as admin.'));
  await assert.rejects(auth.login({ id: c.id, signature }, host, async () => {}), { status: 401 });
});
test('expired challenges and cross-domain challenges are rejected', async () => {
  const { auth, advance } = setup(), c = auth.challenge({ account: wallet.address, role: 'student' }, host);
  const signature = await wallet.signMessage(c.message);
  advance(300001);
  await assert.rejects(auth.login({ id: c.id, signature }, host, async () => {}), { status: 401 });
  const d = auth.challenge({ account: wallet.address, role: 'student' }, host);
  await assert.rejects(auth.login({ id: d.id, signature: await wallet.signMessage(d.message) }, 'localhost:4000', async () => {}), { status: 401 });
});
test('write requests require the session CSRF token', async () => {
  const { auth } = setup(), { cookie, session } = await login(auth);
  assert.throws(() => auth.session(request(cookie, 'wrong'), true), { status: 403 });
  assert.throws(() => auth.session(request(cookie, session.csrf, 'localhost:4000')), { status: 401 });
});
test('logout and session expiry invalidate the session', async () => {
  const { auth, advance } = setup(), a = await login(auth);
  auth.logout(request(a.cookie, a.session.csrf));
  assert.throws(() => auth.session(request(a.cookie, a.session.csrf)), { status: 401 });
  const b = await login(auth); advance(1800001);
  assert.throws(() => auth.session(request(b.cookie, b.session.csrf)), { status: 401 });
});
test('successful signature alone does not grant an unauthorized privileged role', async () => {
  const { auth } = setup(), c = auth.challenge({ account: wallet.address, role: 'admin' }, host);
  await assert.rejects(auth.login({ id: c.id, signature: await wallet.signMessage(c.message) }, host,
    async () => { throw new Error('Not an administrator'); }), /Not an administrator/);
});
test('pending challenges are bounded per wallet', () => {
  const { auth } = setup();
  for (let i = 0; i < 5; i++) auth.challenge({ account: wallet.address, role: 'student' }, host);
  assert.throws(() => auth.challenge({ account: wallet.address, role: 'student' }, host), { status: 429 });
});
