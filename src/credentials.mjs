import { randomUUID, randomBytes } from 'node:crypto';
import { SCHEMA, didFor, canonicalize, digestOf, idOf, verifyEnvelope, validateEnvelope, sameAddress, isAddress } from './core.mjs';
import { requireThat } from './auth.mjs';

export function presentationMessage(envelope, request) {
  return canonicalize({ purpose: 'CredChain holder presentation v1', credentialId: envelope.credential.id,
    digest: digestOf(envelope.credential), request });
}

export function createCredentialService(chain, store, { now = Date.now } = {}) {
  const requests = new Map();
  const tx = (actor, method, args) => ({ from: actor.account, to: chain.deployment.address,
    chainId: '0x' + chain.deployment.chainId.toString(16), data: chain.contract.interface.encodeFunctionData(method, args) });
  const transactionId = value => requireThat(typeof value === 'string' && /^0x[0-9a-f]{64}$/i.test(value), 400, 'Enter a valid transaction hash.');
  async function role(actor, name) {
    requireThat(actor?.role === name, 403, `Sign in as ${name} for this action.`);
    if (name === 'university') requireThat((await chain.registry.getIssuer(actor.account)).approved, 403, 'This university is not currently approved.');
    if (name === 'admin') requireThat(sameAddress(actor.account, chain.deployment.accounts.admin), 403, 'Administrator account required.');
  }
  async function verify(envelope) {
    await chain.assertDeployment();
    const block = await chain.provider.getBlock('latest');
    return verifyEnvelope(envelope, { registry: chain.registry, recoverSigner: chain.recoverSigner,
      chainId: chain.deployment.chainId, now: () => Math.max(Math.floor(now() / 1000), block.timestamp) });
  }
  async function confirm(hash, actor, method) {
    transactionId(hash);
    const receipt = await chain.provider.waitForTransaction(hash, 1, 20000);
    requireThat(receipt?.status === 1, 400, 'Transaction has not succeeded. Check your wallet and try again.');
    const sent = await chain.provider.getTransaction(hash);
    requireThat(sent && sameAddress(sent.from, actor.account) && sameAddress(sent.to, chain.deployment.address), 403, 'This transaction does not belong to your wallet and registry.');
    const parsed = chain.contract.interface.parseTransaction({ data: sent.data });
    requireThat(parsed && (!method || parsed.name === method), 400, 'Unexpected registry transaction.');
    return { transactionHash: receipt.hash, blockNumber: receipt.blockNumber, gasUsed: receipt.gasUsed.toString(), method: parsed.name, args: parsed.args };
  }
  function activeRequest(request) {
    const saved = request && requests.get(request.id);
    requireThat(saved && canonicalize(saved.request) === canonicalize(request), 400, 'Verification request was not issued by this server.');
    requireThat(!saved.used, 409, 'This verification request has already been used. Create a new request.');
    requireThat(saved.request.expiresAt > now(), 400, 'Verification request expired. Ask the employer for a new request.');
    return saved;
  }
  return {
    role, verify,
    async prepareIssue({ name, degree, validDays, studentAccount }, actor) {
      await role(actor, 'university');
      requireThat([name, degree].every(v => typeof v === 'string' && v.trim() && v.length <= 120), 400, 'Enter a student name and degree of 1–120 characters.');
      const days = Number(validDays);
      requireThat(Number.isInteger(days) && days >= 1 && days <= 3650, 400, 'Validity must be 1–3650 days.');
      requireThat(isAddress(studentAccount), 400, 'Enter the student wallet address.');
      requireThat(await chain.contract.didRegistered(studentAccount), 400, 'The student must register their identity first.');
      const block = await chain.provider.getBlock('latest'), issuedAt = Math.max(Math.floor(now() / 1000), block.timestamp);
      const issuer = actor.account, chainId = chain.deployment.chainId;
      const credential = { schema: SCHEMA, id: randomUUID(), chainId, issuer, issuerDid: didFor(chainId, issuer),
        institution: (await chain.registry.getIssuer(issuer)).name,
        student: { account: studentAccount, did: didFor(chainId, studentAccount), name: name.trim() },
        degree: degree.trim(), issuedAt, expiresAt: issuedAt + days * 86400 };
      return { credential, message: canonicalize(credential), transaction: tx(actor, 'issueCredential',
        [idOf(credential.id), digestOf(credential), studentAccount, credential.expiresAt]) };
    },
    async record({ envelope, transactionHash }, actor) {
      await role(actor, 'university');
      const c = validateEnvelope(envelope);
      requireThat(sameAddress(c.issuer, actor.account), 403, 'You can only deliver your own university credentials.');
      const receipt = await confirm(transactionHash, actor, 'issueCredential');
      const result = await verify(envelope);
      requireThat(result.valid, 400, 'Credential does not match a currently valid signed registry record.');
      requireThat(receipt.args[0] === idOf(c.id) && receipt.args[1] === digestOf(c), 400, 'The transaction does not issue this document.');
      const { args, ...details } = receipt;
      await store.put({ envelope, ...details });
      return { envelope, ...details };
    },
    async list(actor) {
      requireThat(['university', 'student'].includes(actor.role), 403, 'Only universities and students have a credential inbox.');
      if (actor.role === 'university') await role(actor, 'university');
      const entries = await store.list(actor.account, actor.role);
      return Promise.all(entries.map(async entry => {
        const result = await verify(entry.envelope);
        return { ...entry, status: result.status, valid: result.valid };
      }));
    },
    async prepareRevoke({ id }, actor) {
      await role(actor, 'university');
      requireThat(typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id), 400, 'Enter a valid credential ID.');
      const record = await chain.registry.getCredential(idOf(id));
      requireThat(record.exists && sameAddress(record.issuer, actor.account), 403, 'Only the university that issued this credential can revoke it.');
      requireThat(!record.revoked, 400, 'This credential is already revoked.');
      return { transaction: tx(actor, 'revokeCredential', [idOf(id)]) };
    },
    async prepareIdentity(actor) {
      requireThat(!await chain.contract.didRegistered(actor.account), 400, 'Your identity is already registered.');
      return { transaction: tx(actor, 'registerDID', []) };
    },
    async prepareIssuer({ account, name, approved }, actor) {
      await role(actor, 'admin');
      requireThat(isAddress(account), 400, 'Enter a valid university wallet address.');
      requireThat(typeof name === 'string' && name.trim() && name.length <= 120 && typeof approved === 'boolean', 400, 'Enter a university name and approval status.');
      requireThat(await chain.contract.didRegistered(account), 400, 'The university wallet must register its identity first.');
      return { transaction: tx(actor, 'setIssuer', [account, name.trim(), approved]) };
    },
    async confirm(hash, actor) { const { args, ...receipt } = await confirm(hash, actor); return receipt; },
    async createRequest({ envelope }, actor) {
      await role(actor, 'employer');
      const c = validateEnvelope(envelope);
      for (const [id, value] of requests) if (value.request.expiresAt <= now()) requests.delete(id);
      requireThat(requests.size < 1000, 429, 'Too many active verification requests. Try again later.');
      requireThat((await verify(envelope)).valid, 400, 'A valid credential is required to request holder proof.');
      const request = { id: randomUUID(), nonce: randomBytes(24).toString('hex'), verifier: actor.account,
        holder: c.student.account, credentialId: c.id, digest: digestOf(c), chainId: chain.deployment.chainId,
        registry: chain.deployment.address, expiresAt: now() + 10 * 60 * 1000 };
      requests.set(request.id, { request, used: false });
      return { request };
    },
    async preparePresentation({ envelope, request }, actor) {
      await role(actor, 'student');
      const c = validateEnvelope(envelope);
      activeRequest(request);
      requireThat(sameAddress(c.student.account, actor.account) && sameAddress(request.holder, actor.account), 403, 'Only this credential’s student wallet can present it.');
      requireThat(request.credentialId === c.id && request.digest === digestOf(c), 400, 'Request belongs to a different credential.');
      requireThat((await verify(envelope)).valid, 400, 'This credential is not currently valid.');
      return { message: presentationMessage(envelope, request), presentation: { envelope, request } };
    },
    async verifyPresentation({ envelope, request, holderSignature }, actor) {
      await role(actor, 'employer');
      const result = await verify(envelope);
      if (!result.valid) return { ...result, holderVerified: false };
      requireThat(request && sameAddress(request.verifier, actor.account), 403, 'This holder proof is intended for another employer wallet.');
      const saved = activeRequest(request), c = envelope.credential;
      requireThat(request.credentialId === c.id && request.digest === digestOf(c) && sameAddress(request.holder, c.student.account), 400, 'Holder proof belongs to a different credential.');
      let signer;
      try { signer = await chain.recoverSigner(presentationMessage(envelope, request), holderSignature); } catch {}
      requireThat(sameAddress(signer, c.student.account), 403, 'Holder signature does not match the student wallet.');
      requireThat(!saved.used && saved.request.expiresAt > now(), 409, 'Holder proof expired or has already been used.');
      saved.used = true;
      return { ...result, status: 'VERIFIED_HOLDER', holderVerified: true,
        message: 'Credential verified and student wallet ownership proved for this one-time employer request.',
        checks: [...result.checks, { name: 'Student wallet ownership (one-time proof)', passed: true }] };
    }
  };
}
