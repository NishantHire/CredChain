# Validation record

## Checks executed in this workspace

- 37 passing Node tests: schema/digests, actual ECDSA wallet login signatures, challenge replay/expiry/domain/role binding, session expiry/logout/CSRF, persistent delivery, and authenticated multi-user HTTP flows.
- JavaScript syntax and HTML/JavaScript ID reference checks pass.
- The HTTP suite uses a registry test double. Its wallet signatures are real, but it is not an EVM test.

The npm registry rejects package downloads in this workspace. Ethers 6.17.0's official bundled distribution was loaded from the tagged `ethers-io/ethers.js` repository for local authentication/HTTP checks. This temporary runtime is ignored by Git; normal installs use the package lock.

## Additional execution evidence

GitHub Actions run [46732033325](https://github.com/sarveshthakre1/CredChain/actions/runs/46732033325) successfully installed dependencies and passed static checks, all 37 Node tests, and all 8 reported EVM tests. That run stopped at browser installation because its Ubuntu 26.04 image was unsupported by the pinned Playwright version. The workflow now pins Ubuntu 24.04; the browser result must be checked on the subsequent run.

## Acceptance checks

- `npm run test:chain`: compiles the unchanged registry and starts an isolated Hardhat node. Covers real transactions for two issuers and holders, cross-university revocation, issuer disabling, signatures, one-time holder proofs, expiry and activity logs.
- `npm run test:browser`: real browser/HTTP/signatures with an injected test wallet adapter and registry double. Covers role sign-in, document delivery and inbox isolation, ownership proof/replay, tampering, revocation, account-change sign-out, and mobile overflow.
- Manual MetaMask acceptance: import local development accounts, sign in, issue, switch accounts, sign a holder presentation, verify, and revoke. Automated wallet adapters cannot verify MetaMask extension dialogs.

A GitHub Actions workflow runs installation, static checks, Node tests, the EVM suite, and the browser suite. Consult the run result for the final-project commit; do not treat a configured workflow as a passing result.

No public testnet deployment, real university integration, security audit, W3C credential conformance, encrypted storage, or real-world student identity verification is claimed.
