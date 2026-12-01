import { JsonRpcProvider, Contract, verifyMessage, getAddress } from 'ethers';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { sameAddress } from './core.mjs';

export async function connectBlockchain() {
  let deployment, artifact;
  try {
    deployment = JSON.parse(await readFile(new URL('../.data/deployment.json', import.meta.url), 'utf8'));
    artifact = JSON.parse(await readFile(new URL('../artifacts/CredentialRegistry.json', import.meta.url), 'utf8'));
  } catch { throw new Error('Deployment missing. Run npm run chain, then npm run deploy.'); }
  const rpc = process.env.RPC_URL || deployment.rpc;
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(rpc).hostname)) throw new Error('This version requires a local Ethereum RPC endpoint.');
  const provider = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
  provider.pollingInterval = 250;
  const network = await provider.getNetwork();
  if (Number(network.chainId) !== deployment.chainId) { provider.destroy(); throw new Error('Wrong chain. Redeploy on the current local node.'); }
  const contract = new Contract(deployment.address, artifact.abi, provider);
  async function assertDeployment() {
    const code = await provider.getCode(deployment.address);
    if (code === '0x' || createHash('sha256').update(code).digest('hex') !== deployment.runtimeCodeHash) throw new Error('The local chain was reset or the contract changed. Redeploy and restart the server.');
    if (deployment.transactionHash) {
      const receipt = await provider.getTransactionReceipt(deployment.transactionHash);
      if (!receipt || !sameAddress(receipt.contractAddress, deployment.address)) throw new Error('Deployment no longer exists. Redeploy and restart the server.');
    }
    if (!sameAddress(await contract.administrator(), deployment.accounts.admin)) throw new Error('Unexpected registry administrator.');
  }
  try { await assertDeployment(); } catch (error) { provider.destroy(); throw error; }
  const registry = {
    async getCredential(id) {
      const r = await contract.credentials(id);
      return { digest: r.digest, issuer: r.issuer, student: r.student, expiresAt: Number(r.expiresAt), revoked: r.revoked, exists: r.exists };
    },
    async getIssuer(address) { const r = await contract.issuers(address); return { name: r.name, approved: r.approved }; }
  };
  // No backend signers: users sign messages and transactions in their wallet.
  return { deployment, provider, contract, registry, recoverSigner: verifyMessage, normalizeAddress: getAddress, assertDeployment };
}
