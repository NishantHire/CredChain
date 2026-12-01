# Final implementation acceptance checklist

Use example information and a separate test wallet. Keep the blockchain and server running. See the README for setup and account numbers.

- [ ] Wallet signature login succeeds for university #1, student #2, and employer #6.
- [ ] University #4 issues a different credential to student #5.
- [ ] Student #2 sees only its own inbox, and student #5 sees only its own inbox.
- [ ] An unapproved account cannot sign in as University or Administrator.
- [ ] A raw credential gives VERIFIED_DOCUMENT and explicitly says holder ownership is unproved.
- [ ] A fresh employer request signed by the matching student gives VERIFIED_HOLDER.
- [ ] Reusing the presentation fails. Another employer cannot use that presentation.
- [ ] Editing the degree gives TAMPERED.
- [ ] University #4 cannot revoke university #1's credential.
- [ ] The original issuer can revoke; the original document then gives REVOKED.
- [ ] The administrator can disable a university; its existing session cannot issue new credentials.
- [ ] A newly created local wallet can sign in, register its identity, and receive a credential.
- [ ] Account or network changes sign out and clear displayed documents.
- [ ] Restarting only the server preserves delivered documents but expires sessions and pending proof requests.
- [ ] Blockchain issuance and revocation events are visible.
- [ ] `npm test`, `npm run check`, and `npm run test:chain` pass on your machine.

Do not merge based only on this checklist existing. Mark items after observing the actual result.
