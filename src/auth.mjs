import { randomBytes } from 'node:crypto';
import { isAddress, sameAddress } from './core.mjs';

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const requireThat = (condition, status, message) => {
  if (!condition) throw new HttpError(status, message);
};

// EOA authentication using ERC-4361's message format. Only the exact message
// generated here is accepted. ERC-1271 contract wallets are outside this scope.
export function createAuth({ chainId, recoverSigner, normalizeAddress = a => a, now = Date.now }) {
  const challenges = new Map(), sessions = new Map();
  const lifetime = 30 * 60 * 1000;
  const token = () => randomBytes(32).toString('hex');
  function prune() {
    for (const map of [challenges, sessions]) for (const [key, value] of map) {
      if (value.expires <= now()) map.delete(key);
    }
  }
  return {
    challenge({ account, role }, host) {
      prune();
      requireThat(isAddress(account), 400, 'Enter a valid wallet address.');
      requireThat(['university', 'student', 'employer', 'admin'].includes(role), 400, 'Choose a supported role.');
      requireThat(challenges.size < 1000, 429, 'Too many sign-in requests. Try again shortly.');
      requireThat([...challenges.values()].filter(c => sameAddress(c.account, account)).length < 5, 429, 'Too many pending requests for this account. Wait five minutes.');
      const id = token(), expires = now() + 5 * 60 * 1000, address = normalizeAddress(account);
      const message = `${host} wants you to sign in with your Ethereum account:\n${address}\n\nSign in to CredChain as ${role}. This does not send a transaction.\n\nURI: http://${host}/\nVersion: 1\nChain ID: ${chainId}\nNonce: ${id}\nIssued At: ${new Date(now()).toISOString()}\nExpiration Time: ${new Date(expires).toISOString()}`;
      challenges.set(id, { account: address, role, host, expires, message });
      return { id, message, expiresAt: new Date(expires).toISOString() };
    },
    async login({ id, signature }, host, authorize) {
      prune();
      const challenge = challenges.get(id);
      challenges.delete(id);
      requireThat(challenge && challenge.host === host, 401, 'Sign-in request expired or already used. Please reconnect.');
      let signer;
      try { signer = await recoverSigner(challenge.message, signature); } catch {}
      requireThat(sameAddress(signer, challenge.account), 401, 'The signature does not match the requested wallet.');
      await authorize(challenge);
      requireThat(sessions.size < 1000, 429, 'Too many active sessions. Try again later.');
      const sessionToken = token(), session = { account: challenge.account, role: challenge.role, host,
        csrf: token(), expires: now() + lifetime };
      sessions.set(sessionToken, session);
      return { session, cookie: `credchain_session=${sessionToken}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${lifetime / 1000}` };
    },
    session(req, write = false) {
      prune();
      const value = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith('credchain_session='))?.slice(18);
      const session = sessions.get(value);
      requireThat(session && session.host === req.headers.host, 401, 'Sign in with your wallet to continue.');
      if (write) requireThat(req.headers['x-csrf-token'] === session.csrf, 403, 'Session check failed. Sign in again.');
      return session;
    },
    logout(req) {
      const value = (req.headers.cookie || '').split(';').map(c => c.trim()).find(c => c.startsWith('credchain_session='))?.slice(18);
      sessions.delete(value);
      return 'credchain_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0';
    }
  };
}
