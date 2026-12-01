import { readFile, writeFile, mkdir, rename, rm } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';
import { sameAddress } from './core.mjs';

// Off-chain delivery store; this is not a decentralized storage layer.
export function createStore({ path, namespace }) {
  let queue = Promise.resolve();
  async function read() {
    try {
      const data = JSON.parse(await readFile(path, 'utf8'));
      if (data.namespace !== namespace) return { namespace, credentials: [] };
      if (!Array.isArray(data.credentials)) throw new Error('Invalid credential store');
      return data;
    } catch (error) {
      if (error.code === 'ENOENT') return { namespace, credentials: [] };
      throw error;
    }
  }
  return {
    async list(account, role) {
      await queue;
      const data = await read();
      return data.credentials.filter(({ envelope: { credential: c } }) =>
        role === 'university' ? sameAddress(c.issuer, account) :
          role === 'student' && sameAddress(c.student.account, account));
    },
    put(entry) {
      const operation = queue.then(async () => {
        const data = await read(), id = entry.envelope.credential.id;
        if (data.credentials.some(e => e.envelope.credential.id === id)) return;
        data.credentials.push(entry);
        await mkdir(dirname(path), { recursive: true, mode: 0o700 });
        const temporary = path + '.' + randomBytes(8).toString('hex') + '.tmp';
        try {
          await writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' });
          await rename(temporary, path);
        } finally { await rm(temporary, { force: true }); }
      });
      queue = operation.catch(() => {});
      return operation;
    }
  };
}
