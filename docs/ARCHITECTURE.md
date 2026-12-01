# CredChain architecture

The browser calls a Node.js HTTP server. The server reads the Solidity registry through Ethers.js and prepares contract calls. The connected browser wallet signs the messages and sends all application transactions. Only the local deployment script uses Hardhat's unlocked accounts to create the initial registry and example participants.

## Main files

| File | Purpose |
| --- | --- |
| `contracts/CredentialRegistry.sol` | DID registration, issuer approval, credential records, revocation, and events. |
| `src/auth.mjs` | Domain-bound wallet challenges, one-use nonces, expiring sessions, and CSRF validation. |
| `src/credentials.mjs` | Prepare wallet transactions, validate delivered documents, scope inboxes, and handle holder proofs. |
| `src/core.mjs` | Credential schema, deterministic JSON serialization, SHA-256 fingerprints, and verification checks. |
| `src/blockchain.mjs` | Read-only registry connection and deployment checks. No application signers. |
| `src/store.mjs` | Atomic, deployment-scoped off-chain document delivery. |
| `src/server.mjs` | API routes, role checks, same-origin restrictions, static files, and session cookies. |
| `public/app.js` | MetaMask connection, message signing, transaction submission, inboxes, and verification UI. |
| `scripts/deploy.mjs` | Deploy and prepare example accounts locally. |

## Issuance

1. A registered, administrator-approved university authenticates its wallet with an ERC-4361-format sign-in message.
2. The API checks its current on-chain approval and the recipient's registration. It returns the credential, canonical signing text, and encoded transaction.
3. The wallet signs the credential using EIP-191 personal signing and sends the registry transaction.
4. The server checks the mined transaction's sender, destination, method, credential identifier and digest. It separately verifies the signature and current registry record.
5. The complete signed envelope is delivered to an off-chain file. API queries return it only to its issuer or subject wallet. A failed delivery can be retried without issuing a second credential.

## Verification

Document verification checks the issuer signature, current issuer approval/name, registry existence, fingerprint, issuer/student addresses, expiration consistency, current validity period, revocation, and chain ID. It does not by itself establish who presented a downloaded file.

An employer can request a one-time holder presentation bound to its own wallet, the student wallet, the document ID and digest, the chain, the registry address, a random nonce, and a ten-minute expiry. The student signs this request with the wallet recorded in the credential. The employer submits the presentation; the server validates all bindings and consumes the request only after successful verification. Replays, other employers, expired requests, and other student signatures fail. This is a project-specific presentation format, not a W3C VP implementation.

## Identity and authorization

Only the registry administrator can approve university wallets. Universities must be approved at login and again on protected operations. Students and employers can choose those roles themselves; doing so grants no university privilege. A student must register before receiving a credential. Wallet authentication proves key control, not real-world identity or enrollment. Institutional checks are an off-chain responsibility.

Session cookies are HTTP-only, SameSite=Strict, host-bound, and expire after thirty minutes. Authenticated writes require a separate CSRF token. A nonce is consumed on each login attempt. The app accepts only its exact server-generated sign-in message and only ordinary externally owned accounts. The local HTTP setup does not use Secure cookies; an Internet deployment would require HTTPS and a new security review.

## Storage and deployment boundaries

The local off-chain store contains plaintext signed documents for authenticated delivery and survives application restarts. The deployment namespace prevents records from a previous local chain from appearing as current inbox entries. No private keys are stored or returned by the HTTP server. Blockchain events and wallet addresses remain public to local chain participants.

The JSON canonicalizer is deliberately schema-limited and educational, not RFC 8785. The registry is not upgradeable. Off-chain delivery is centralized. Browser wallets, the local RPC, server host, administrator, and approved universities remain explicit trust assumptions.
