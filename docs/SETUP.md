# How to run and try CredChain

This guide starts from downloading the project. You can play the university, student, and employer roles on one laptop by switching test accounts.

## 1. Install the tools

Install Node.js 24, Git, VS Code, and the official MetaMask extension for Chrome. Links are in the main README.

Open MetaMask and finish its setup. Use a separate test wallet for this project. Keep its recovery phrase private. Our local blockchain uses test ETH, so you do not need to buy any.

You can check Node.js, npm, and Git in your computer's terminal:

```bash
node --version
npm --version
git --version
```

If a command is missing, finish installing that tool and reopen your terminal.

## 2. Get the code

In a terminal, run:

```bash
git clone https://github.com/sarveshthakre1/CredChain.git
cd CredChain
```

If PR #2 is still open and you want to try the final version, run:

```bash
git switch final-project
```

You can also use **Code → Download ZIP** on GitHub. Choose the final-project branch first while PR #2 is unmerged, extract the ZIP, and open the extracted folder in VS Code.

## 3. Start the blockchain and website

In VS Code, choose **Terminal → New Terminal**. Make sure the terminal is inside the project folder, where package.json is located.

First terminal:

```bash
npm ci
npm run chain
```

This starts the local blockchain and prints its development accounts. Leave it running.

Open a second terminal in the same folder:

```bash
npm run deploy
npm start
```

Deploy prepares the contract and example accounts. Start runs the website. Open http://localhost:3000 and leave both terminals running.

## 4. Import the test accounts into MetaMask

Open **Wallet sign-in → Configured test accounts** on the website to see the account addresses.

In the terminal running npm run chain, scroll up to the account list. Each account has a public address and a private key underneath it. Account #0 is the first account; Account #1 is the second.

To import one account:

1. Open MetaMask and click the account name at the top.
2. Choose **Add wallet → Import an account**.
3. Paste the private key from the matching Hardhat account and click **Import**.
4. Give it a clear name, such as CredChain University.

Use only these local development keys for this exercise. Do not add real funds to them or paste a real wallet key into the project, GitHub, or a chat.

| Hardhat account | Suggested name | Role in CredChain | Address starts with |
| --- | --- | --- | --- |
| #0 | CredChain Admin | Administrator | 0xf39f |
| #1 | CredChain University | University | 0x7099 |
| #2 | CredChain Student | Student | 0x3c44 |
| #3 | Unapproved Account | Student, for testing | 0x90f7 |
| #4 | CredChain University B | University | 0x15d3 |
| #5 | CredChain Student B | Student | 0x9965 |
| #6 | CredChain Employer | Employer | 0x976e |

Start with accounts #1, #2, and #6. You can import the others when you want to test their roles. There is no need to create a new account every time you sign in.

## 5. Connect the university

1. Select CredChain University in MetaMask.
2. Return to the website and refresh it after installing the extension.
3. Choose **University → Connect & sign in**.
4. In MetaMask, connect the university account to localhost:3000.
5. Approve adding or switching to the local network when asked.
6. Sign the login message.

Local network settings:

| Setting | Value |
| --- | --- |
| Name | CredChain Local Ethereum |
| RPC URL | http://127.0.0.1:8545 |
| Chain ID | 31337 |
| Currency | ETH |

Check the website's top-right account badge. It should say university and start with 0x7099.

When switching roles later, select the right wallet in MetaMask and connect that account to localhost too. If MetaMask says **Not connected**, use its **Connect** button. Selecting a wallet in MetaMask alone may leave the website connected to the previous account.

## 6. Issue a credential

On the University page, enter:

| Field | Example |
| --- | --- |
| Student name | Nick |
| Degree | Master of Science in Computer Science |
| Validity in days | 365 |
| Student wallet address | The public address beside Hardhat Account #2 |

For the standard local account setup, Nick's public address is:

```text
0x3c44cdddb6a900fa2b585dd299e03d12fa4293bc
```

Use the public address in the form. Private keys are entered only into MetaMask when importing an account.

Click **Sign & issue credential**. Approve the document signature, then confirm the blockchain transaction. Wait for the message that the credential was signed, registered, and delivered. Download the original credential JSON.

## 7. Open the student's inbox

Switch MetaMask to CredChain Student, connect it to localhost, and sign in on the website using the Student role.

The website's account badge should start with 0x3c44. Open **Student wallet → Refresh inbox**. Nick's credential should appear. Click **Select credential**.

You can download or copy the document. Changing the account connected to the website signs out the previous user and clears the documents shown on the page. Delivered documents remain in their owner's inbox.

## 8. Verify as an employer

Switch to CredChain Employer and connect it to localhost. Choose Employer on the website and sign in. The website's account badge should start with 0x976e.

On **Employer verifier**, choose the original downloaded credential file and click **Verify credential**.

Expected result: **VERIFIED_DOCUMENT**. The document passed its checks. This does not yet prove that the presenter controls the student wallet.

## 9. Ask for student ownership proof

While signed in as Employer:

1. Click **Create verification request** below the verification results.
2. Click **Copy request** and paste it into a temporary note. Account changes clear the page fields.

Switch to the Student account and sign in:

1. Select Nick's credential.
2. Scroll down to **Prove ownership to an employer**.
3. Paste the copied request into **Employer request JSON**.
4. Click **Sign holder proof** and approve the signature.
5. Click **Download presentation**.

Return to the Employer account, sign in, upload **CredChain-presentation.json**, and click Verify credential.

Expected result: **VERIFIED_HOLDER** with a student wallet ownership check. Requests expire after ten minutes. If a request expires, the employer needs to create another one.

## 10. Try the rejection checks

| Check | What to do | Expected result |
| --- | --- | --- |
| Reused proof | Verify the same presentation a second time. | The result card says the request has already been used. |
| Edited document | Upload the original credential, click Prepare edited copy, then verify. | TAMPERED |
| Revocation | As the original University, select the credential for revocation, click Revoke credential, and confirm the transaction. Verify the original file as Employer. | REVOKED |
| Separate inboxes | Sign in as Student B using account #5. | Nick's credential is absent. |
| University ownership | Try to revoke University A's credential using University B. | Only the original issuer can revoke it. |

Revocation cannot be undone. Issue a fresh credential when preparing a new demonstration.

## 11. Administrator and new participants

The administrator uses account #0. In **Administration**, it can approve or disable a registered university wallet and enter the university name.

For a new local wallet, sign in as Student and click **Register my identity**. It needs local test ETH for this transaction. An additional university first registers its identity, then the administrator approves its wallet. It can then sign in using the University role.

University and administrator permissions are checked against the contract. Choosing their role in a dropdown does not grant those permissions.

## 12. Run the tests

In another terminal inside the project folder:

```bash
npm test
npm run check
npm run test:chain
```

The blockchain suite starts and stops an isolated Hardhat node. It does not reset the website's blockchain.

For the optional browser suite:

```bash
npm install --no-save --package-lock=false playwright@1.56.1
npx playwright install chromium
npm run test:browser
```

The automated browser uses a test wallet adapter. It does not click through the real MetaMask extension.

## Common problems

**MetaMask is not detected:** install or enable the official extension in the same browser and refresh the website.

**Student inbox is empty:** check the address on the website itself. Nick's starts with 0x3c44. Connect the matching MetaMask account to localhost and sign in again. The account displayed in MetaMask may differ from the account currently connected to the site.

**Cannot find the proof section:** it is near the bottom of Student wallet. Press Command + F on Mac or Control + F on Windows and search for Sign holder proof.

**The request expired or was already used:** the employer must create a fresh request. A successful proof cannot be reused.

**The old version only shows an empty verification card after a rejected proof:** update final-project with git pull, refresh, and upload the presentation again. The updated version shows the error inside the result card.

**Port already in use:** an earlier blockchain or website may still be running. Keep using the running process or stop your old process with Control + C before starting another.

**You restarted the blockchain:** stop the website server, run npm run deploy again, then npm start. Issue a fresh credential. Old downloads belong to the previous registry.

**You restarted only the website server:** delivered documents stay in the local file, but you must sign in again and create fresh ownership requests.

Sessions last thirty minutes. The example institution names are not connected to actual university systems. Full documents are stored outside the chain in a local, unencrypted JSON file. This is a coursework prototype, not a production identity service.
