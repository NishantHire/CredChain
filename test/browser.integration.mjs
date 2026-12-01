import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applicationFixture, memoryChain } from './helpers.mjs';

// Requires Playwright and Chromium. The injected wallet adapter and registry are
// test doubles; message signatures, HTTP authentication and browser code are real.
test('browser: multi-account issuance, delivery, holder proof, tampering and revocation', async t => {
  const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const { chain, wallets } = memoryChain(), { base } = await applicationFixture(t, chain);
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}) }); t.after(() => browser.close());
  const errors = [];
  async function login(index, role) {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1050 } });
    const page = await context.newPage(), wallet = wallets[index];
    page.on('pageerror', error => errors.push(error.message));
    await page.exposeFunction('walletRequest', async ({ method, params = [] }) => {
      if (['eth_requestAccounts', 'eth_accounts'].includes(method)) return [wallet.address];
      if (method === 'eth_chainId') return '0x7a69';
      if (method === 'personal_sign') return wallet.signMessage(Buffer.from(params[0].slice(2), 'hex'));
      if (method === 'eth_sendTransaction') return (await chain.send(wallet.address, params[0])).hash;
      if (['wallet_switchEthereumChain', 'wallet_addEthereumChain'].includes(method)) return null;
      throw Error('Unexpected wallet method: ' + method);
    });
    await page.addInitScript(() => {
      const handlers = {};
      window.ethereum = { request: input => window.walletRequest(input),
        on: (event, handler) => { (handlers[event] ||= []).push(handler); },
        emit: (event, value) => (handlers[event] || []).forEach(handler => handler(value)) };
    });
    await page.goto(base); await page.locator('#network').filter({ hasText: 'Chain 31337' }).waitFor();
    await page.locator('#account-button').click(); await page.locator('#login-role').selectOption(role);
    await page.locator('#login-form button').click();
    await page.locator('#account-button').filter({ hasText: role }).waitFor();
    return page;
  }
  const university = await login(1, 'university');
  await university.locator('[name="name"]').fill('Nick');
  await university.locator('#student-account').fill(wallets[2].address);
  await university.locator('#issue-form button').click();
  await university.locator('#notice').filter({ hasText: 'delivered to the student' }).waitFor();
  const envelope = JSON.parse(await university.locator('#issued-json').inputValue());
  assert.equal(await university.locator('#issuer-credentials .credential-item').count(), 1);
  const student = await login(2, 'student');
  await student.locator('#student-credentials').getByText('Select credential', { exact: true }).click();
  assert.equal(await student.locator('#wallet-name').textContent(), 'Nick');
  const studentB = await login(5, 'student');
  await studentB.locator('#student-credentials').filter({ hasText: 'No credentials' }).waitFor();
  const employer = await login(6, 'employer');
  await employer.locator('#verify-json').fill(JSON.stringify(envelope)); await employer.locator('#verify').click();
  await employer.locator('#verification-status').filter({ hasText: 'VERIFIED_DOCUMENT' }).waitFor();
  await employer.locator('#create-request').click();
  await employer.waitForFunction(() => document.getElementById('employer-request').value.length > 10);
  await student.locator('#holder-request').fill(await employer.locator('#employer-request').inputValue());
  await student.locator('#sign-presentation').click();
  await student.waitForFunction(() => document.getElementById('holder-presentation').value.length > 10);
  const proof = await student.locator('#holder-presentation').inputValue();
  await employer.locator('#verify-json').fill(proof); await employer.locator('#verify').click();
  await employer.locator('#verification-status').filter({ hasText: 'VERIFIED_HOLDER' }).waitFor();
  await employer.locator('#verify').click();
  await employer.locator('#notice').filter({ hasText: 'already been used' }).waitFor();
  await employer.locator('#verification-status').filter({ hasText: 'VERIFICATION_NOT_COMPLETED' }).waitFor();
  await employer.locator('#verify-json').fill(JSON.stringify(envelope));
  await employer.locator('#tamper').click(); await employer.locator('#verify').click();
  await employer.locator('#verification-status').filter({ hasText: 'TAMPERED' }).waitFor();
  const universityB = await login(4, 'university');
  await universityB.locator('#revoke-id').fill(envelope.credential.id);
  universityB.once('dialog', dialog => dialog.accept()); await universityB.locator('#revoke').click();
  await universityB.locator('#notice').filter({ hasText: 'Only the university that issued' }).waitFor();
  university.once('dialog', dialog => dialog.accept()); await university.locator('#revoke').click();
  await university.locator('#notice').filter({ hasText: 'Revocation confirmed' }).waitFor();
  await employer.locator('#verify-json').fill(JSON.stringify(envelope)); await employer.locator('#verify').click();
  await employer.locator('#verification-status').filter({ hasText: 'REVOKED' }).waitFor();
  await employer.locator('[data-page="activity"]').click();
  await employer.getByText('CredentialRevoked', { exact: true }).waitFor();
  await employer.screenshot({ path: 'cache/qa-desktop.png', fullPage: true });
  await student.evaluate(() => window.ethereum.emit('accountsChanged', []));
  await student.locator('#account-button').filter({ hasText: 'Connect wallet' }).waitFor();
  assert.equal(await student.locator('#wallet-json').inputValue(), '');
  await employer.setViewportSize({ width: 390, height: 844 });
  await employer.locator('[data-page="overview"]').click();
  assert.ok(await employer.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await employer.screenshot({ path: 'cache/qa-mobile.png', fullPage: true });
  assert.deepEqual(errors, []);
});
