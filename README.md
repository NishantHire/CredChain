# CredChain: A Decentralized Academic Credential Verification System

CredChain lets approved universities issue signed academic credentials. Students receive their own documents and share them with employers. Employers check the document, its blockchain status, and an optional one-time proof from the student's wallet.

## What works

- Wallet sign-in for universities, students, employers, and the administrator.
- More than one university and student, with separate credential inboxes.
- University signatures, document fingerprints, expiration, and revocation.
- Only the original issuer can revoke its credential.
- Employer requests that a student signs to prove wallet ownership. Requests expire after ten minutes and cannot be reused.
- Administrator approval and removal of university issuers.
- Blockchain activity records.

## Tools

HTML, CSS, JavaScript, Node.js, Solidity, Ethers.js, Hardhat, and MetaMask.

## Start the project

Install Node.js 24 and the official MetaMask browser extension. Open this folder in VS Code.

```bash
npm ci
```

First terminal:

```bash
npm run chain
```

Leave it running. In a second terminal:

```bash
npm run deploy
npm start
```

Open http://localhost:3000. Leave both terminals running.

## Connect the test accounts

1. Open **Wallet sign-in**. Expand **Configured test accounts** to see the addresses and Hardhat account numbers.
2. In your Hardhat terminal, find the private key for the account you want to use. Import that development account into a separate MetaMask test wallet. Never send real funds to development accounts or commit private keys.
3. Select that account in MetaMask, choose its matching role in CredChain, and click **Connect & sign in**.
4. Allow the local network when MetaMask asks. Its RPC is `http://127.0.0.1:8545`, chain ID is `31337`, and currency is `ETH`.
5. Review and sign the login message. Login is a message signature; issuing and revoking also require a transaction confirmation.

The deployment prepares these accounts:

| Hardhat account | Use |
| --- | --- |
| #0 | Administrator |
| #1 | Arizona State University example issuer |
| #2 | Nick / Student A |
| #3 | Unapproved account for permission checks |
| #4 | Example Technical University issuer |
| #5 | Maya / Student B |
| #6 | Employer |

The institution names are examples. This application has no live connection to university systems.

## Try the complete flow

1. Sign in as university account #1. Enter Nick's name, a degree, validity days, and account #2's wallet address. Click **Sign & issue credential**. Sign the document, then confirm the blockchain transaction. The document is delivered to the student inbox. Download a copy.
2. Switch MetaMask to student account #2 and sign in as Student. Select the delivered credential and download or copy it. Student account #5 will not see Nick's document.
3. Switch to employer account #6 and sign in as Employer. Upload the document and verify it. **VERIFIED_DOCUMENT** means the document is valid, but presenter ownership has not yet been checked.
4. Click **Create verification request**. Copy the request into a temporary note before changing accounts.
5. Return to student account #2. Select the credential, paste the request, and click **Sign holder proof**. Download or copy the signed presentation.
6. Return to employer account #6. Paste or upload the presentation and verify it. **VERIFIED_HOLDER** means the student wallet signed this employer's one-time request. Reusing the proof is rejected.
7. Upload the original credential again. Prepare an edited copy and verify it to see **TAMPERED**.
8. Return to the issuing university and revoke the credential. Verifying the original now shows **REVOKED**. University account #4 cannot revoke account #1's credential.
9. Open **Blockchain activity** to inspect the issuance and revocation transactions.

Switching wallet accounts signs out the current user and clears private documents from the page. One browser profile has one active session. Separate browser profiles can be used for different stakeholders.

## Add more participants

Any wallet with local test ETH can sign in as Student and click **Register my identity**. An additional university first registers its identity, then the administrator approves its wallet and institution name under **Administration**. The university can then sign in using the University role. Student and employer roles are self-selected; university and administrator privileges are checked against the contract.

## Checks

```bash
npm test
npm run check
npm run test:chain
```

`test:chain` starts and stops its own Hardhat node on port 18545. It does not reset the website's chain on port 8545.

Optional browser checks:

```bash
npm install --no-save --package-lock=false playwright@1.56.1
npx playwright install chromium
npm run test:browser
```

Browser automation uses a test wallet adapter and registry double. The separate blockchain suite uses actual Solidity transactions. A manual MetaMask walkthrough remains part of acceptance testing.

## Storage and limits

The contract stores wallet addresses, credential fingerprints, expiration, and revocation status. Names and degrees are kept in signed JSON documents outside the blockchain. The backend's local `.data/credentials.json` file provides authenticated delivery; it is not encrypted or decentralized storage.

Wallet control is not proof of a person's legal identity. Universities must check their students before issuing credentials. Sessions expire after 30 minutes. Login challenges and employer requests are kept in memory, so a server restart requires signing in and requesting proof again.

This version runs on a local development chain and supports ordinary Ethereum accounts, not smart contract wallets. It does not claim W3C Verifiable Credential conformance, a security audit, or production readiness. Restarting the blockchain requires redeployment, a server restart, and fresh credentials. The interim version remains in Git history.
