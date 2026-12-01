# Validation record

## Passing automated checks

[GitHub Actions run 46733161565](https://github.com/sarveshthakre1/CredChain/actions/runs/46733161565) passed for implementation commit `5b3feed1a6e732643b4aa4225c22d0fee7667a76`:

- Clean `npm ci` installation on Node.js 24 / Ubuntu 24.04.
- JavaScript syntax and HTML/JavaScript ID reference checks.
- All 37 reported Node tests: schema/digests, actual ECDSA wallet login signatures, challenge replay/expiry/domain/role binding, session expiry/logout/CSRF, persistent delivery and authenticated multi-user HTTP flows.
- All 9 reported EVM tests: actual compiled Solidity on an isolated Hardhat node, two issuers and holders, cross-university revocation rejection, issuer approval/disable, new-wallet registration/onboarding, signatures, one-time holder proof, expiry and activity logs.
- One passing Chrome browser workflow: sign-in, issuance, inbox isolation, holder proof/replay, tampering, revocation, account-change sign-out and mobile overflow.

The HTTP tests use a registry double with real signatures. The separate EVM suite uses the actual Solidity bytecode. Browser automation uses an injected wallet adapter and registry double; browser code, HTTP authentication and signatures are real. Do not describe the browser adapter as a tested MetaMask extension.

The workspace itself passed the 37 Node tests and static checks. Its npm downloads were blocked and its browser binary unavailable, so full integration/browser validation was completed in GitHub Actions instead. Earlier workflow failures were browser environment setup failures; the successful run uses the runner's preinstalled Chrome.

## Manual acceptance still required

Run the README workflow with the real MetaMask extension on the presentation machine: import development accounts, sign in, issue a credential, switch accounts, sign and verify a holder presentation, and revoke. Use `docs/LOCAL_ACCEPTANCE.md` to record the observed results. The old interim walkthrough does not count as testing these new wallet dialogs.

The dependency installation reports npm audit advisories in the existing dependency tree. A functional test pass is not a dependency security audit; no forced dependency upgrade was applied.

No public testnet deployment, real university integration, security audit, W3C credential conformance, encrypted storage, or real-world student identity verification is claimed.
