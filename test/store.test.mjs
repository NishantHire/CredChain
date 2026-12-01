import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../src/store.mjs';
const a = '0x' + '11'.repeat(20), b = '0x' + '22'.repeat(20), u = '0x' + '33'.repeat(20);
const entry = (id, account) => ({ envelope: { credential: { id, issuer: u, student: { account } } } });
async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'credchain-store-')); t.after(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'credentials.json'); return { path, store: createStore({ path, namespace: 'registry-A' }) };
}
test('parallel deliveries persist without losing documents and remain isolated by wallet', async t => {
  const { store } = await setup(t);
  await Promise.all([store.put(entry('A', a)), store.put(entry('B', b)), store.put(entry('C', a))]);
  assert.equal((await store.list(a, 'student')).length, 2);
  assert.equal((await store.list(b, 'student')).length, 1);
  assert.equal((await store.list(u, 'university')).length, 3);
  assert.equal((await store.list(u, 'employer')).length, 0);
});
test('documents survive a store restart and duplicate delivery is idempotent', async t => {
  const { path, store } = await setup(t); await store.put(entry('A', a)); await store.put(entry('A', a));
  const reopened = createStore({ path, namespace: 'registry-A' });
  assert.equal((await reopened.list(a, 'student')).length, 1);
  assert.equal((await createStore({ path, namespace: 'registry-B' }).list(a, 'student')).length, 0);
});
test('corrupt storage fails closed rather than silently deleting records', async t => {
  const { path, store } = await setup(t); await writeFile(path, 'broken JSON');
  await assert.rejects(store.list(a, 'student'));
  await assert.rejects(store.put(entry('A', a)));
});
