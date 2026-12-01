const $ = id => document.getElementById(id);
const json = value => JSON.stringify(value, null, 2);
const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.toLowerCase() === b.toLowerCase();
const short = value => value.slice(0, 6) + '…' + value.slice(-4);
let config, actor = null, issued = null, wallet = null, presentation = null, pendingTransaction = null;
let generation = 0, connecting = false;

function notice(text, error = false) {
  $('notice').textContent = text;
  $('notice').classList.toggle('error', error);
  $('notice').hidden = false;
}
async function api(path, body) {
  const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
  if (actor?.csrf) headers['X-CSRF-Token'] = actor.csrf;
  const response = await fetch('/api/' + path, { method: body === undefined ? 'GET' : 'POST', headers,
    credentials: 'same-origin', ...(body === undefined ? {} : { body: json(body) }) });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401) { clearSensitive(); paintSession(null); showPage('account'); }
    throw new Error(data.error || 'Request failed.');
  }
  return data;
}
function readJSON(value) {
  if (!value || value.length > 96000) throw new Error('Supply a JSON document under 96 KB.');
  try { return JSON.parse(value); } catch { throw new Error('The JSON is not valid.'); }
}
function readEnvelope(value) {
  const envelope = typeof value === 'string' ? readJSON(value) : value;
  if (!envelope?.credential || typeof envelope.signature !== 'string') throw new Error('Include both the credential and its university signature.');
  return envelope;
}
function sharedDocument() {
  const value = readJSON($('verify-json').value);
  if (value?.envelope && value?.request) return { presentation: value, envelope: readEnvelope(value.envelope) };
  return { envelope: readEnvelope(value) };
}
function download(value, filename = 'CredChain-credential.json') {
  if (!value) throw new Error('Select or create a document first.');
  const url = URL.createObjectURL(new Blob([json(value)], { type: 'application/json' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function copy(value) {
  if (!value) throw new Error('Create or select a document first.');
  await navigator.clipboard.writeText(typeof value === 'string' ? value : json(value));
  notice('Copied. Share it only with the intended recipient.');
}
function clearVerification() { $('verification-result').hidden = true; $('verification-empty').hidden = false; }
function clearSensitive() {
  generation++; issued = wallet = presentation = pendingTransaction = null;
  for (const id of ['issued-json', 'wallet-json', 'verify-json', 'holder-request', 'holder-presentation', 'employer-request', 'revoke-id']) $(id).value = '';
  for (const id of ['issuer-credentials', 'student-credentials', 'events', 'checks', 'verification-details', 'wallet-name', 'wallet-degree', 'wallet-institution', 'wallet-id']) $(id).replaceChildren();
  for (const id of ['issue-receipt', 'revoke-receipt', 'admin-receipt']) $(id).hidden = true;
  for (const id of ['wallet-file', 'verify-file']) $(id).value = '';
  $('issue-form').reset();
  renderWallet(); clearVerification();
}
function paintSession(next) {
  actor = next;
  $('session-card').hidden = !actor;
  $('account-button').textContent = actor ? `${actor.role} · ${short(actor.account)}` : 'Connect wallet';
  if (!actor) return;
  $('session-role').textContent = actor.role;
  $('session-address').textContent = actor.account;
  $('session-did').textContent = actor.did;
  $('session-registration').textContent = actor.registered ? 'Registered on the current Ethereum registry' : 'Not registered yet';
  $('register-identity').hidden = actor.registered;
  $('issuer-label').textContent = actor.issuer?.approved ? actor.issuer.name : 'Your university';
}
async function refreshSession() { const data = await api('session'); paintSession(data.actor); }
async function signOut(message = 'Signed out.') {
  try { if (actor) await api('auth/logout', {}); }
  finally { clearSensitive(); paintSession(null); showPage('account'); notice(message); }
}
function showPage(name) {
  const needed = { issuer: 'university', student: 'student', verifier: 'employer', admin: 'admin' }[name];
  let gated = false;
  if ((needed && actor?.role !== needed) || (name === 'activity' && !actor)) {
    if (needed) $('login-role').value = needed;
    name = 'account'; gated = true;
  }
  document.querySelectorAll('.page').forEach(section => { section.hidden = section.id !== name; });
  document.querySelectorAll('[data-page]').forEach(button => {
    const active = button.dataset.page === name;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  });
  const titles = { overview: 'Overview', account: 'Wallet sign-in', issuer: 'University', student: 'Student wallet', verifier: 'Employer verifier', activity: 'Blockchain activity', admin: 'Administration' };
  $('page-name').textContent = titles[name];
  $('notice').hidden = true;
  if (gated) notice('Sign in using the matching role and wallet to open this workspace.');
  if (['issuer', 'student'].includes(name)) refreshCredentials().catch(error => notice(error.message, true));
  if (name === 'activity') refreshActivity().catch(error => notice(error.message, true));
}
function requireWallet() {
  if (!window.ethereum?.request) throw new Error('Install or enable MetaMask in this browser, then reload the page.');
  if (!config) throw new Error('Wait for the blockchain connection.');
  return window.ethereum;
}
async function ensureWallet() {
  const provider = requireWallet();
  if (!actor) throw new Error('Sign in first.');
  const accounts = await provider.request({ method: 'eth_accounts' });
  const chainId = Number(BigInt(await provider.request({ method: 'eth_chainId' })));
  if (!same(accounts[0], actor.account) || chainId !== config.chainId) {
    await signOut('Your wallet account or network changed. Sign in again.');
    throw new Error('Wallet does not match your signed-in session.');
  }
  return provider;
}
async function signMessage(message) {
  const provider = await ensureWallet();
  const hex = '0x' + [...new TextEncoder().encode(message)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return provider.request({ method: 'personal_sign', params: [hex, actor.account] });
}
async function sendTransaction(transaction) {
  const provider = await ensureWallet();
  if (!same(transaction.from, actor.account) || !same(transaction.to, config.contract)) throw new Error('Transaction identity or registry does not match.');
  notice('Review and confirm the transaction in your wallet.');
  return provider.request({ method: 'eth_sendTransaction', params: [transaction] });
}
function receipt(id, data) {
  $(id).textContent = `Transaction: ${data.transactionHash}\nBlock: ${data.blockNumber} · Gas used: ${data.gasUsed}`;
  $(id).hidden = false;
}
function bind(id, operation) {
  $(id).addEventListener('click', async event => {
    const button = event.currentTarget; button.disabled = true;
    try { await operation(); } catch (error) { notice(error.code === 4001 ? 'Wallet request cancelled. Nothing was submitted by this action.' : error.message, true); }
    finally { button.disabled = false; }
  });
}
function form(id, operation) {
  $(id).addEventListener('submit', async event => {
    event.preventDefault(); const button = event.target.querySelector('button'); button.disabled = true;
    try { await operation(event.target); } catch (error) { notice(error.code === 4001 ? 'Wallet request cancelled.' : error.message, true); }
    finally { button.disabled = false; }
  });
}
function renderWallet() {
  $('wallet-empty').hidden = !!wallet; $('wallet-card').hidden = !wallet;
  if (!wallet) { $('wallet-json').value = ''; return; }
  const c = wallet.credential;
  $('wallet-json').value = json(wallet);
  $('wallet-name').textContent = c.student.name; $('wallet-degree').textContent = c.degree;
  $('wallet-institution').textContent = c.institution; $('wallet-id').textContent = c.id;
  $('wallet-card').querySelector('.pill').textContent = 'DOCUMENT SELECTED · VERIFY CURRENT STATUS BEFORE RELYING ON IT';
}
function selectWallet(envelope) {
  if (actor?.role !== 'student' || !same(envelope.credential.student?.account, actor.account)) throw new Error('This credential belongs to another student wallet.');
  wallet = envelope; presentation = null; $('holder-presentation').value = ''; renderWallet();
}
function credentialCard(entry, university) {
  const c = entry.envelope.credential, item = document.createElement('article'); item.className = 'credential-item';
  const heading = document.createElement('h3'); heading.textContent = c.degree;
  const owner = document.createElement('p'); owner.textContent = `${c.student.name} · ${c.institution}`;
  const status = document.createElement('p'); status.textContent = `Status: ${entry.status} · ID: ${c.id}`;
  const address = document.createElement('p'); address.textContent = 'Student: ' + c.student.account;
  const actions = document.createElement('div'); actions.className = 'actions';
  const button = (label, action) => {
    const b = document.createElement('button'); b.className = 'secondary'; b.textContent = label;
    b.addEventListener('click', () => Promise.resolve().then(action).catch(error => notice(error.message, true)));
    actions.append(b);
  };
  button('Download', () => download(entry.envelope));
  if (university) button('Select for revocation', () => { $('revoke-id').value = c.id; $('revoke-id').scrollIntoView({ behavior: 'smooth', block: 'center' }); });
  else button('Select credential', () => { selectWallet(entry.envelope); notice('Credential selected. Download it or sign an employer request below.'); });
  item.append(heading, owner, status, address, actions); return item;
}
async function refreshCredentials() {
  if (!actor || !['university', 'student'].includes(actor.role)) return;
  const revision = generation, university = actor.role === 'university';
  const data = await api('credentials'); if (revision !== generation) return;
  const target = $(university ? 'issuer-credentials' : 'student-credentials'); target.replaceChildren();
  if (!data.credentials.length) { target.textContent = 'No credentials delivered to this account yet.'; return; }
  data.credentials.forEach(entry => target.append(credentialCard(entry, university)));
}
async function refreshActivity() {
  const revision = generation, data = await api('activity'); if (revision !== generation) return;
  const target = $('events'); target.replaceChildren();
  for (const event of data.events) {
    const row = document.createElement('div'); row.className = 'event';
    const name = document.createElement('strong'); name.textContent = event.event;
    const details = document.createElement('div'), block = document.createElement('span'), id = document.createElement('code'), hash = document.createElement('small');
    block.textContent = 'Block ' + event.block; id.textContent = event.identifier; hash.textContent = 'Transaction: ' + event.transactionHash;
    details.append(block, id, hash); row.append(name, details); target.append(row);
  }
}
document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.page)));
document.querySelectorAll('[data-goto]').forEach(button => button.addEventListener('click', () => showPage(button.dataset.goto)));
bind('account-button', () => showPage('account'));
form('login-form', async () => {
  const provider = requireWallet(); connecting = true;
  try {
    if (actor) await signOut('Choose your wallet account and approve the sign-in message.');
    const accounts = await provider.request({ method: 'eth_requestAccounts' });
    if (!accounts[0]) throw new Error('Choose an account in your wallet.');
    const chain = config.walletNetwork;
    if (Number(BigInt(await provider.request({ method: 'eth_chainId' }))) !== config.chainId) {
      try { await provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chain.chainId }] }); }
      catch (error) { if (error.code !== 4902) throw error; await provider.request({ method: 'wallet_addEthereumChain', params: [chain] }); }
    }
    if (Number(BigInt(await provider.request({ method: 'eth_chainId' }))) !== config.chainId) throw new Error('Select the CredChain local network in your wallet.');
    const account = (await provider.request({ method: 'eth_accounts' }))[0], role = $('login-role').value;
    const challenge = await api('auth/challenge', { account, role });
    const hex = '0x' + [...new TextEncoder().encode(challenge.message)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    const signature = await provider.request({ method: 'personal_sign', params: [hex, account] });
    await api('auth/login', { id: challenge.id, signature });
    clearSensitive(); await refreshSession(); await ensureWallet();
    showPage({ university: 'issuer', student: 'student', employer: 'verifier', admin: 'admin' }[actor.role]);
    notice('Wallet signature verified. You are signed in.');
  } finally { connecting = false; }
});
bind('sign-out', () => signOut());
bind('register-identity', async () => {
  const prepared = await api('identity/prepare', {});
  const transactionHash = await sendTransaction(prepared.transaction);
  await api('transactions/confirm', { transactionHash }); await refreshSession();
  notice('Your wallet identity is now registered on the blockchain.');
});
$('student-account').addEventListener('input', () => {
  const value = $('student-account').value.trim();
  $('student-did').value = /^0x[0-9a-f]{40}$/i.test(value) ? `did:pkh:eip155:${config.chainId}:${value.toLowerCase()}` : '';
});
form('issue-form', async target => {
  await ensureWallet();
  const prepared = await api('issue/prepare', Object.fromEntries(new FormData(target)));
  const signature = await signMessage(prepared.message);
  issued = { credential: prepared.credential, signature }; $('issued-json').value = json(issued);
  $('revoke-id').value = issued.credential.id;
  pendingTransaction = await sendTransaction(prepared.transaction);
  notice('Transaction submitted. Confirming the record and delivering the document to the student…');
  const data = await api('credentials/record', { envelope: issued, transactionHash: pendingTransaction });
  receipt('issue-receipt', data); pendingTransaction = null; await refreshCredentials();
  notice('Credential signed, registered, and delivered to the student’s inbox.');
});
bind('save-issued', async () => {
  if (!issued || !pendingTransaction) throw new Error('No pending delivery. Successful credentials are already in the student’s inbox.');
  const data = await api('credentials/record', { envelope: issued, transactionHash: pendingTransaction });
  receipt('issue-receipt', data); pendingTransaction = null; await refreshCredentials(); notice('Student delivery complete.');
});
bind('download-issued', () => download(issued));
bind('refresh-issued', refreshCredentials); bind('refresh-wallet', refreshCredentials);
bind('revoke', async () => {
  const id = $('revoke-id').value.trim();
  if (!confirm('Revoke this credential? This action cannot be undone.')) return;
  const prepared = await api('revoke/prepare', { id }), transactionHash = await sendTransaction(prepared.transaction);
  const data = await api('transactions/confirm', { transactionHash }); receipt('revoke-receipt', data);
  await refreshCredentials(); notice('Revocation confirmed. Future verification will show this credential as revoked.');
});
form('issuer-admin-form', async () => {
  const body = { account: $('admin-issuer-address').value.trim(), name: $('admin-issuer-name').value.trim(), approved: $('admin-issuer-approved').value === 'true' };
  const prepared = await api('issuers/prepare', body), transactionHash = await sendTransaction(prepared.transaction);
  receipt('admin-receipt', await api('transactions/confirm', { transactionHash }));
  notice('University approval updated on the registry.');
});
bind('import-wallet', () => { selectWallet(readEnvelope($('wallet-json').value)); notice('Document opened. Its current authenticity and status must still be verified.'); });
bind('download-wallet', () => download(wallet)); bind('present-wallet', () => copy(wallet));
bind('forget-wallet', () => { wallet = null; presentation = null; $('holder-presentation').value = ''; renderWallet(); notice('Selection cleared. The delivered document remains in your inbox.'); });
for (const [input, target] of [['wallet-file', 'wallet-json'], ['verify-file', 'verify-json']]) $(input).addEventListener('change', async event => {
  try { const file = event.target.files[0]; if (!file) return;
    if (file.size > 96000) throw new Error('Choose a JSON file under 96 KB.');
    const text = await file.text(); readJSON(text); $(target).value = text;
    if (target === 'verify-json') clearVerification();
  } catch (error) { notice(error.message, true); }
});
$('verify-json').addEventListener('input', clearVerification);
bind('verify', async () => {
  try {
    clearVerification(); const shared = sharedDocument();
    const result = await api('verify', shared.presentation ? { presentation: shared.presentation } : { envelope: shared.envelope });
    $('verification-empty').hidden = true; $('verification-result').hidden = false;
    $('verification-status').textContent = result.status + ' · ' + result.message;
    $('verification-status').classList.toggle('failure', !result.valid);
    $('verification-status').classList.toggle('document-only', result.valid && !result.holderVerified);
    $('checks').replaceChildren();
    for (const check of result.checks || []) {
      const line = document.createElement('div'); line.className = 'check ' + (check.passed ? 'pass' : 'fail');
      line.textContent = (check.passed ? '✓ ' : '✕ ') + check.name; $('checks').append(line);
    }
    const c = result.credential;
    $('verification-details').textContent = c ? json({ student: c.student.name, studentWallet: c.student.account,
      degree: c.degree, institution: c.institution, credentialId: c.id, holderWalletProved: !!result.holderVerified }) : '';
  } catch (error) {
    if (actor?.role === 'employer') {
      $('verification-empty').hidden = true;
      $('verification-result').hidden = false;
      $('verification-status').textContent = 'VERIFICATION_NOT_COMPLETED · ' + error.message;
      $('verification-status').classList.add('failure');
      $('verification-status').classList.remove('document-only');
      $('checks').replaceChildren();
      $('verification-details').textContent = '';
    }
    throw error;
  }
});
bind('tamper', () => {
  const value = readJSON($('verify-json').value), envelope = value.envelope || value;
  readEnvelope(envelope); envelope.credential.degree = 'PhD in Computer Science — unauthorized edit';
  $('verify-json').value = json(value); clearVerification(); notice('An edited copy is ready. Verify it to check rejection.');
});
bind('create-request', async () => {
  const { request } = await api('requests', { envelope: sharedDocument().envelope });
  $('employer-request').value = json(request); notice('Request created. Share it with the student. It expires in ten minutes.');
});
bind('copy-request', () => copy($('employer-request').value));
bind('sign-presentation', async () => {
  if (!wallet) throw new Error('Select your credential first.');
  const request = readJSON($('holder-request').value);
  const prepared = await api('presentations/prepare', { envelope: wallet, request });
  const holderSignature = await signMessage(prepared.message);
  presentation = { ...prepared.presentation, holderSignature }; $('holder-presentation').value = json(presentation);
  notice('Ownership proof signed. Share this presentation with the employer who created the request.');
});
bind('copy-presentation', () => copy(presentation));
bind('download-presentation', () => download(presentation, 'CredChain-presentation.json'));
bind('refresh-activity', refreshActivity);
if (window.ethereum?.on) {
  for (const event of ['accountsChanged', 'chainChanged', 'disconnect']) window.ethereum.on(event, () => {
    if (actor && !connecting) signOut('Your wallet changed or disconnected. Sign in again.').catch(error => notice(error.message, true));
  });
}
(async () => {
  try {
    config = await api('config');
    $('network').textContent = `LOCAL ETHEREUM · Chain ${config.chainId} · Registry ${config.contract}`;
    for (const sample of config.samples) {
      const row = document.createElement('p'), code = document.createElement('code');
      row.textContent = `Hardhat account #${sample.index} · ${sample.label}`; code.textContent = sample.account;
      row.append(code); $('sample-accounts').append(row);
    }
    if (config.accounts.student) { $('student-account').value = config.accounts.student; $('student-account').dispatchEvent(new Event('input')); }
    await refreshSession(); if (actor && window.ethereum?.request) await ensureWallet();
    renderWallet();
  } catch (error) { $('network').textContent = 'BLOCKCHAIN CONNECTION UNAVAILABLE'; notice(error.message, true); }
})();
