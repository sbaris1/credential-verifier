# Privacy-Preserving Blockchain Credential Verifier

![Solidity](https://img.shields.io/badge/Solidity-0.8.20-blue?logo=solidity)
![Hardhat](https://img.shields.io/badge/Hardhat-2.22-yellow)
![Tests](https://img.shields.io/badge/Tests-53%20passing-brightgreen)
![License](https://img.shields.io/badge/License-MIT-green)
![Node](https://img.shields.io/badge/Node-v20-brightgreen)

> **COMP 421 — Semester Capstone Project**
> A production-ready Ethereum smart contract system that lets universities issue tamper-proof academic credentials while keeping all personal data off-chain.

---

## How It Works

```
┌──────────────────────────────────────────────────────────┐
│                 Issuer  (University)                      │
│  1. docHash  = keccak256(rawDocument)        OFF-CHAIN   │
│  2. salt     = cryptoRandom(32 bytes)        OFF-CHAIN   │
│  3. commit   = keccak256(docHash ‖ salt)     OFF-CHAIN   │
│  4. issueCredential(commit, expiresAt)  ──►  ON-CHAIN    │
└──────────────────────────────┬───────────────────────────┘
                               │  only the 32-byte hash
                               ▼  is ever written on-chain
┌──────────────────────────────────────────────────────────┐
│         CredentialRegistry.sol  (Ethereum)               │
│  _credentials[commit] = { isValid, issuedAt,             │
│                           expiresAt, issuedBy }          │
└──────────────────────────────┬───────────────────────────┘
                               │  holder shares (docHash, salt)
                               ▼  with employer
┌──────────────────────────────────────────────────────────┐
│                 Verifier  (Employer)                      │
│  1. recompute  commit = keccak256(docHash ‖ salt)        │
│  2. verifyCredential(commit)  ──►  true / false  FREE    │
└──────────────────────────────────────────────────────────┘
```

**The private document never leaves the issuer/holder.** The blockchain stores only a salted hash — pre-image and brute-force attacks are computationally infeasible.

---

## Features

| Feature | Details |
|---------|---------|
| Salted commitment scheme | `keccak256(docHash ‖ salt)` — content and identity never on-chain |
| Multi-issuer roles | Admin can authorize/revoke multiple universities as issuers |
| Credential revocation | `revokeCredential()` marks a hash invalid; audit record retained |
| Time-based expiry | Optional `expiresAt` timestamp; `verifyCredential()` auto-checks |
| Batch issuance | Up to 100 credentials in one transaction (saves ~28% gas) |
| Circuit breaker | `pause()` / `unpause()` — halts writes, keeps verification live |
| Admin rotation | `transferAdmin()` with atomic issuer grant to prevent lockout |
| Gas-optimised storage | Packed `uint48` timestamps → 1 slot saved per record |
| Free public verification | `verifyCredential()` is a `view` — costs zero gas for employers |

---

## Project Structure

```
credential-verifier/
├── contracts/
│   └── CredentialRegistry.sol   ← the smart contract
├── test/
│   └── CredentialRegistry.test.js  ← 53 tests, 9 groups
├── scripts/
│   ├── deploy.js                ← deployment script
│   └── demo.js                  ← live feature demonstration
├── hardhat.config.js
├── package.json
└── README.md
```

---

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Compile the contract
npx hardhat compile

# 3. Run the full test suite (53 tests)
npx hardhat test

# 4. Run the live feature demo
npx hardhat run scripts/demo.js

# 5. Deploy to local Hardhat node
npx hardhat node           # terminal 1
npx hardhat run scripts/deploy.js --network localhost   # terminal 2
```

---

## Test Results

```
  CredentialRegistry
    1 · Deployment
      ✔ sets admin to deployer (386ms)
      ✔ marks deployer as an authorized issuer
      ✔ starts unpaused
    2 · Issuer Management
      ✔ admin can add a new issuer
      ✔ emits IssuerAdded with correct args
      ✔ reverts when non-admin tries to add an issuer
      ✔ reverts when adding the zero address
      ✔ reverts when adding an already-authorized issuer
      ✔ admin can remove an issuer
      ✔ emits IssuerRemoved with correct args
      ✔ reverts when removing the admin as issuer
    3 · issueCredential
      ✔ authorized issuer can issue a credential
      ✔ emits CredentialIssued with correct args
      ✔ reverts for unauthorized caller
      ✔ reverts on zero commitment hash
      ✔ reverts when issuing a duplicate hash
      ✔ reverts when expiry timestamp is in the past
      ✔ accepts expiresAt = 0 meaning no expiry
      ✔ a second issuer can also issue credentials
    4 · revokeCredential
      ✔ issuer can revoke a valid credential
      ✔ emits CredentialRevoked with correct args
      ✔ revoked credential returns false from verifyCredential
      ✔ reverts when revoking a non-existent credential
      ✔ reverts when revoking an already-revoked credential
    5 · verifyCredential
      ✔ returns true for a valid, non-expired credential
      ✔ returns false once the credential expires
      ✔ returns false for a revoked credential
      ✔ returns false for a commitment that was never issued
    6 · batchIssueCredentials
      ✔ issues a valid batch of 10 credentials
      ✔ emits CredentialIssued for every item in the batch
      ✔ reverts when batch size exceeds 100 (45ms)
      ✔ reverts when hashes and expiries arrays have different lengths
      ✔ reverts on a zero hash inside the batch
      ✔ reverts on a duplicate hash inside the batch
    7 · Pause / Unpause
      ✔ admin can pause the contract
      ✔ emits ContractPaused event
      ✔ issueCredential reverts while paused
      ✔ batchIssueCredentials reverts while paused
      ✔ verifyCredential works regardless of pause state
      ✔ admin can unpause; issuance resumes normally
      ✔ emits ContractUnpaused event
      ✔ non-admin cannot pause
    8 · Admin Transfer
      ✔ admin can transfer the admin role
      ✔ emits AdminTransferred event
      ✔ new admin is automatically granted issuer rights
      ✔ new admin can call admin-only functions
      ✔ reverts when transferring to the zero address
      ✔ non-admin cannot call transferAdmin
    9 · Privacy Model & computeCommitment
      ✔ computeCommitment matches JS-side keccak256
      ✔ same document with two different salts yields different commitments
      ✔ end-to-end: issue → correct salt passes, wrong salt fails
      ✔ getCredentialDetails returns correct metadata (issuer role required)
      ✔ getCredentialDetails reverts for non-issuers

  53 passing (822ms)
```

---

## Live Demo Output

```
══════════════════════════════════════════════════════════════
    PRIVACY-PRESERVING CREDENTIAL VERIFIER — LIVE DEMO
    COMP 421 Capstone Project
══════════════════════════════════════════════════════════════

══════════════════════════════════════════════════════════════
  [1]  DEPLOYMENT
══════════════════════════════════════════════════════════════
  Network:                     hardhat
  Contract address:            0x5FbDB2315678afecb367f032d93F642f64180aa3
  Admin:                       0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
  Deploy gas used:             1,021,525

══════════════════════════════════════════════════════════════
  [2]  ISSUER / ROLE MANAGEMENT
══════════════════════════════════════════════════════════════
  Issuer 1 added:              0x70997970C51812dc3A010C7d01b50e0d17dc79C8
  Issuer 2 added:              0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC
  Issuer 1 authorized?         true
  Issuer 2 authorized?         true

══════════════════════════════════════════════════════════════
  [3]  ISSUING A CREDENTIAL  (privacy-preserving)
══════════════════════════════════════════════════════════════

  [OFF-CHAIN — never touches the blockchain]
    Student record:            "Alice Smith | BSc CS | GPA: 3.85 | June 2026"
    Doc hash:                  0xf198e2fc...d762af
    Salt (secret):             0x48bb787f...2d7326

  [ON-CHAIN — only this is stored]
    Commitment hash:           0xec1f6f93...b4da9e

    TX hash:                   0xd3318b7d...c2d9ad
    Gas used:                  73,376
    Issuer:                    0x70997970C51812dc3A010C7d01b50e0d17dc79C8

══════════════════════════════════════════════════════════════
  [4]  CREDENTIAL VERIFICATION
══════════════════════════════════════════════════════════════
  Correct commitment → valid?  true
  Wrong salt → valid?          false

══════════════════════════════════════════════════════════════
  [5]  BATCH ISSUANCE  (5 credentials in 1 transaction)
══════════════════════════════════════════════════════════════
  Credentials issued:          5
  Total gas for 5 creds:       266,545
  Avg gas per credential:      53,309
  All 5 verifiable?            true

══════════════════════════════════════════════════════════════
  [6]  CREDENTIAL REVOCATION
══════════════════════════════════════════════════════════════
  Before revocation:           true
  After revocation:            false

══════════════════════════════════════════════════════════════
  [7]  TIME-BASED EXPIRY
══════════════════════════════════════════════════════════════
  Issued with 60s expiry:      timestamp 1780339837
  Valid immediately?           true
  Valid after 61 seconds?      false

══════════════════════════════════════════════════════════════
  [8]  CIRCUIT BREAKER  (pause / unpause)
══════════════════════════════════════════════════════════════
  Contract paused?             true
  Issue while paused:          BLOCKED ✓
  Verify still works?          true
  Contract unpaused?           true
  Issue after unpause:         ✓

══════════════════════════════════════════════════════════════
  [9]  METADATA QUERY  (issuer-only)
══════════════════════════════════════════════════════════════
  isValid:                     true
  issuedAt:                    2026-06-01T18:49:36.000Z
  expiresAt:                   never (0)
  issuedBy:                    0x70997970C51812dc3A010C7d01b50e0d17dc79C8

══════════════════════════════════════════════════════════════
    ALL FEATURES VERIFIED SUCCESSFULLY
══════════════════════════════════════════════════════════════

  Contract : 0x5FbDB2315678afecb367f032d93F642f64180aa3
  Network  : hardhat
  Compiler : Solidity 0.8.20
```

---

## Gas Analysis (measured)

| Function | Gas (avg) | Notes |
|----------|-----------|-------|
| Deploy | 1,021,525 | One-time cost |
| `issueCredential` | **73,377** | ~$2.20 @ 30 Gwei / $3,000 ETH |
| `revokeCredential` | **31,168** | ~$0.93 @ same rate |
| `batchIssueCredentials` (10×) | **~43,600 / cred** | 28% cheaper than individual |
| `addIssuer` | **47,853** | Admin only, rare operation |
| `transferAdmin` | **50,870** | Admin only, rare operation |
| `pause` / `unpause` | **46,643 / 24,760** | Emergency use only |
| `verifyCredential` | **0** | Free — pure `view` call |

> **Key insight:** verification (the most frequent operation, called by every employer) costs zero gas because it is a `view` function called via `eth_call`, not a transaction.

---

## Deployment Output

```
────────────────────────────────────────────────────────
  CredentialRegistry — Deployment
────────────────────────────────────────────────────────
  Network   : hardhat
  Deployer  : 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
  Balance   : 10000.0 ETH
────────────────────────────────────────────────────────

  Deploying...

  Contract Address : 0x5FbDB2315678afecb367f032d93F642f64180aa3
  TX Hash          : 0xf46673b2...a7ca94c
  Gas Used         : 1,021,525
  Block            : 1

  Deployment complete.
────────────────────────────────────────────────────────

  Admin set to     : 0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266
  Admin == deployer: true
```

---

## Contract Reference

### State Variables

| Variable | Type | Visibility | Description |
|----------|------|-----------|-------------|
| `admin` | `address` | public | Current administrator |
| `authorizedIssuers` | `mapping(address ⇒ bool)` | public | Issuer whitelist |
| `paused` | `bool` | public | Circuit-breaker state |

### Functions

| Function | Access | Description |
|----------|--------|-------------|
| `issueCredential(bytes32, uint48)` | Issuer | Register a salted commitment hash |
| `revokeCredential(bytes32)` | Issuer | Invalidate a credential (record kept) |
| `batchIssueCredentials(bytes32[], uint48[])` | Issuer | Issue up to 100 at once |
| `verifyCredential(bytes32)` | Anyone | Returns `true` if valid, not revoked, not expired |
| `getCredentialDetails(bytes32)` | Issuer | Returns full record metadata |
| `computeCommitment(bytes32, bytes32)` | Anyone (pure) | Off-chain helper: `keccak256(docHash ‖ salt)` |
| `addIssuer(address)` | Admin | Grant issuer role |
| `removeIssuer(address)` | Admin | Revoke issuer role |
| `transferAdmin(address)` | Admin | Rotate admin key atomically |
| `pause()` / `unpause()` | Admin | Circuit breaker |

### Events

| Event | Emitted When |
|-------|-------------|
| `CredentialIssued(hash, issuer, issuedAt, expiresAt)` | New credential registered |
| `CredentialRevoked(hash, revokedBy, revokedAt)` | Credential invalidated |
| `IssuerAdded(issuer, addedBy)` | New issuer authorized |
| `IssuerRemoved(issuer, removedBy)` | Issuer de-authorized |
| `AdminTransferred(prev, next)` | Admin role rotated |
| `ContractPaused(by)` / `ContractUnpaused(by)` | Circuit breaker toggled |

---

## Privacy Guarantee

| Property | Provided? | Mechanism |
|----------|-----------|-----------|
| Document content hidden | **Yes** | Never submitted to chain |
| Student identity hidden | **Yes** | No name/ID stored on-chain |
| Pre-image resistance | **Yes** | keccak256 is one-way |
| Brute-force resistance | **Yes** | 2²⁵⁶ salt space |
| Verification linkability | Partial | Same commitment seen by all verifiers; ZKP needed for full unlinkability |

---

## Security Properties

| Threat | Mitigation |
|--------|-----------|
| Unauthorized issuance | `onlyIssuer` modifier on all write functions |
| Credential replay after revoke | Re-issuance of a revoked hash is blocked |
| Reentrancy | No external calls; checks-effects-events pattern |
| Integer overflow | Solidity 0.8.20 built-in protection |
| Admin key compromise | `transferAdmin()` enables key rotation |
| Timestamp manipulation | ±12s validator wiggle acceptable for year-scale expiries |
| Denial of service | Batch capped at 100; circuit breaker halts writes only |

---

## Testnet Deployment (Sepolia)

To deploy on a public testnet:

```bash
# 1. Copy and fill in your keys
cp .env.example .env

# 2. Deploy
npx hardhat run scripts/deploy.js --network sepolia

# 3. Verify on Etherscan
npx hardhat verify --network sepolia <DEPLOYED_ADDRESS>
```

> **Note:** Sepolia ETH is free from any Sepolia faucet (e.g. sepoliafaucet.com).

---

## Tech Stack

- **Solidity 0.8.20** — smart contract language
- **Hardhat 2.22** — development environment, testing, deployment
- **ethers.js v6** — JavaScript library for Ethereum interaction
- **Chai / Mocha** — test assertion framework
- **@nomicfoundation/hardhat-toolbox** — gas reporter, coverage, chai matchers
- **@nomicfoundation/hardhat-network-helpers** — time manipulation in tests
- **Node.js v20** — JavaScript runtime

---

## License

MIT — see [LICENSE](LICENSE) for details.
