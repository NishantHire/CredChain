# CredChain: A Decentralized Academic Credential Verification System

CredChain helps a university issue a signed digital credential, a student keep and share it, and an employer check whether it is valid. The employer can also ask the student to prove ownership using their wallet.

I developed CredChain for my blockchain course at Arizona State University. Sarvesh Thakre contributed the initial Hardhat setup and an early contract draft, which is kept in `docs/previous-design`.

I built the website using HTML, CSS, JavaScript, and Node.js. The blockchain part uses Solidity, Ethers.js, and Hardhat. MetaMask is used to sign in and approve actions.

## What I built

- **Smart contract:** a Solidity registry for approved universities, issued credentials, expiration, and revocation.
- **Backend:** Node.js REST APIs with wallet sign-in, sessions, and role checks.
- **Verification:** checks that catch edited, expired, and revoked credentials, and one-time proofs that the student controls the wallet.
- **Web interface:** separate views for universities, students, and employers.
- **Tests:** 37 Node.js tests, 9 blockchain tests, and one browser workflow passed in the recorded run. See [validation results](docs/VALIDATION.md).

## What you need

- [Node.js 24](https://nodejs.org/en/download), which includes npm.
- [Git](https://git-scm.com/downloads/) to download the code.
- [VS Code](https://code.visualstudio.com/download).
- Chrome with the official [MetaMask extension](https://metamask.com/download).

This project runs on your computer with test ETH. You do not need to buy cryptocurrency or enter payment details.

## Download and start

Download the project:

```bash
git clone https://github.com/NishantHire/CredChain.git
cd CredChain
```

Open the downloaded folder in VS Code. Choose **Terminal → New Terminal** and run:

```bash
npm ci
npm run chain
```

Leave this terminal running. Open a second terminal in the same folder:

```bash
npm run deploy
npm start
```

Open http://localhost:3000. Keep both terminals running.

## Set up MetaMask and use the website

Follow the [step-by-step beginner guide](docs/SETUP.md). It explains:

1. How to import the university, student, and employer test accounts.
2. How to connect the correct MetaMask account to localhost.
3. How to issue, download, and verify a credential.
4. How the student signs an employer's ownership request.
5. How to test edited documents, reused proofs, and revocation.
6. What to check if the student inbox is empty or a request expires.

## Main features

- Wallet sign-in and separate student inboxes.
- Support for multiple approved universities and students.
- Signed credentials with expiration and revocation.
- One-time student wallet ownership proofs for employers.
- Administrator approval of universities.
- Blockchain activity records.

## Run the checks

```bash
npm test
npm run check
npm run test:chain
```

The blockchain tests start their own test node on port 18545. The website uses port 8545.

See [validation results](docs/VALIDATION.md) for what was tested, and [architecture](docs/ARCHITECTURE.md) for the main code files.

## A few limits

This is a local academic prototype. Institution names are examples. Wallet ownership does not prove a person's legal identity or that they earned a degree.

The contract stores document fingerprints, wallet addresses, and credential status. Full documents are kept in the backend's local JSON file for delivery. That file is not encrypted or decentralized storage.

Restarting the blockchain requires deploying again, restarting the website server, and issuing fresh credentials. Session and ownership-request details are explained in the beginner guide.
