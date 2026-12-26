# Test results

## Automated tests

GitHub Actions runs these on every push to the main branch:

| Tests | What they check |
| --- | --- |
| **37 Node.js tests** | Document fingerprints, wallet sign-in, sessions, credential delivery, and the HTTP routes |
| **9 blockchain tests** | The compiled Solidity contract on a local Hardhat node: approving universities, issuing, revoking, expiration, and student ownership proofs |
| **1 browser workflow** | Signing in, issuing, separate inboxes, ownership proofs, edited documents, and revocation in Chrome |

The HTTP tests use a stand-in for the blockchain registry. The browser test uses a stand-in for both the registry and the wallet, so it doesn't click through the real MetaMask extension.

## Tested by hand with MetaMask

On December 1, 2026, I ran the project on my Mac with the real MetaMask extension and checked that:

- The university, student, and employer accounts could each sign in.
- A credential could be issued, delivered to the student, and verified by the employer.
- A student could prove they controlled the wallet, and the same proof couldn't be used twice.
- Edited and revoked credentials were rejected.
- A second student couldn't see the first student's credential.

## What hasn't been tested

This is a class prototype that runs on one computer. It hasn't been deployed to a public network, connected to a real university, or given a security audit. `npm audit` also reports advisories in some of the packages it uses.
