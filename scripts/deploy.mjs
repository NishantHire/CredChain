import { JsonRpcProvider, ContractFactory } from 'ethers';
import { writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { compile } from './compile.mjs';

const rpc = process.env.RPC_URL || 'http://127.0.0.1:8545';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(rpc).hostname)) throw new Error('Use a local development RPC.');
const provider = new JsonRpcProvider(rpc, undefined, { cacheTimeout: -1 });
try {
  const artifact = await compile();
  const signers = await Promise.all(Array.from({ length: 7 }, (_, i) => provider.getSigner(i)));
  const addresses = await Promise.all(signers.map(s => s.getAddress()));
  const [admin, issuer, student, outsider, issuer2, student2, employer] = addresses;
  const contract = await new ContractFactory(artifact.abi, artifact.bytecode, signers[0]).deploy();
  await contract.waitForDeployment();
  for (const signer of signers) await (await contract.connect(signer).registerDID()).wait();
  await (await contract.setIssuer(issuer, 'Arizona State University', true)).wait();
  await (await contract.setIssuer(issuer2, 'Example Technical University', true)).wait();
  const address = await contract.getAddress(), network = await provider.getNetwork();
  const deploymentReceipt = await contract.deploymentTransaction().wait();
  const deployment = {
    address, chainId: Number(network.chainId), rpc,
    transactionHash: deploymentReceipt.hash,
    runtimeCodeHash: createHash('sha256').update(await provider.getCode(address)).digest('hex'),
    accounts: { admin, issuer, student, outsider, issuer2, student2, employer },
    samples: [
      { label: 'Administrator', role: 'admin', account: admin, index: 0 },
      { label: 'Arizona State University', role: 'university', account: issuer, index: 1 },
      { label: 'Nick / Student A', role: 'student', account: student, index: 2 },
      { label: 'Unapproved account', role: 'student', account: outsider, index: 3 },
      { label: 'Example Technical University', role: 'university', account: issuer2, index: 4 },
      { label: 'Maya / Student B', role: 'student', account: student2, index: 5 },
      { label: 'Employer', role: 'employer', account: employer, index: 6 }
    ],
    deployedAt: new Date().toISOString()
  };
  await mkdir(new URL('../.data/', import.meta.url), { recursive: true });
  await writeFile(new URL('../.data/deployment.json', import.meta.url), JSON.stringify(deployment, null, 2));
  console.log('CredChain registry deployed:', address);
  console.log('Two university accounts approved; student accounts registered.');
  for (const sample of deployment.samples) console.log(`Account #${sample.index}: ${sample.label} | ${sample.account}`);
  console.log('Next: npm start. Open http://localhost:3000 and connect your test wallet.');
} finally { provider.destroy(); }
