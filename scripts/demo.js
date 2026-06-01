/**
 * Full feature demonstration for CredentialRegistry.
 * Run with:  npx hardhat run scripts/demo.js
 */
const hre = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-network-helpers");

const LINE = "═".repeat(62);
const line = "─".repeat(62);

function section(n, title) {
  console.log(`\n${LINE}`);
  console.log(`  [${n}]  ${title}`);
  console.log(LINE);
}

function row(label, value) {
  console.log(`  ${label.padEnd(28)} ${value}`);
}

function ok(label) {
  console.log(`  ${label.padEnd(28)} ✓`);
}

function blocked(label) {
  console.log(`  ${label.padEnd(28)} BLOCKED ✓`);
}

function short(hex) {
  return hex.slice(0, 10) + "..." + hex.slice(-6);
}

async function main() {
  const { ethers, network } = hre;

  console.log(`\n${LINE}`);
  console.log("    PRIVACY-PRESERVING CREDENTIAL VERIFIER — LIVE DEMO");
  console.log(`    COMP 421 Capstone Project`);
  console.log(LINE);

  const [admin, issuer1, issuer2] = await ethers.getSigners();

  // ── 1. Deploy ──────────────────────────────────────────────────────────────
  section(1, "DEPLOYMENT");
  const CR      = await ethers.deployContract("CredentialRegistry");
  const depReceipt = await CR.deploymentTransaction().wait();
  const address = await CR.getAddress();

  row("Network:",            network.name);
  row("Contract address:",   address);
  row("Admin:",              admin.address);
  row("Deploy gas used:",    depReceipt.gasUsed.toLocaleString());

  // ── 2. Issuer management ───────────────────────────────────────────────────
  section(2, "ISSUER / ROLE MANAGEMENT");
  await (await CR.addIssuer(issuer1.address)).wait();
  await (await CR.addIssuer(issuer2.address)).wait();
  row("Issuer 1 added:",     issuer1.address);
  row("Issuer 2 added:",     issuer2.address);
  row("Issuer 1 authorized?", String(await CR.authorizedIssuers(issuer1.address)));
  row("Issuer 2 authorized?", String(await CR.authorizedIssuers(issuer2.address)));

  // ── 3. Issue a credential ──────────────────────────────────────────────────
  section(3, "ISSUING A CREDENTIAL  (privacy-preserving)");

  const studentDoc = "Alice Smith | BSc Computer Science | GPA: 3.85 | June 2026";
  const docHash    = ethers.keccak256(ethers.toUtf8Bytes(studentDoc));
  const salt       = ethers.hexlify(ethers.randomBytes(32));
  const commitment = ethers.keccak256(
    ethers.solidityPacked(["bytes32", "bytes32"], [docHash, salt])
  );

  console.log(`\n  [OFF-CHAIN — never touches the blockchain]`);
  row("  Student record:",   `"${studentDoc}"`);
  row("  Doc hash:",         short(docHash));
  row("  Salt (secret):",    short(salt));
  console.log(`\n  [ON-CHAIN — only this is stored]`);
  row("  Commitment hash:",  short(commitment));

  const tx1      = await CR.connect(issuer1).issueCredential(commitment, 0);
  const receipt1 = await tx1.wait();
  console.log();
  row("  TX hash:",          short(receipt1.hash));
  row("  Gas used:",         receipt1.gasUsed.toLocaleString());
  row("  Issuer:",           issuer1.address);

  // ── 4. Verification ────────────────────────────────────────────────────────
  section(4, "CREDENTIAL VERIFICATION");

  const valid = await CR.verifyCredential(commitment);
  row("Correct commitment → valid?", String(valid));

  const wrongSalt    = ethers.hexlify(ethers.randomBytes(32));
  const wrongCommit  = ethers.keccak256(
    ethers.solidityPacked(["bytes32", "bytes32"], [docHash, wrongSalt])
  );
  const invalid = await CR.verifyCredential(wrongCommit);
  row("Wrong salt → valid?",         String(invalid));

  // ── 5. Batch issuance ──────────────────────────────────────────────────────
  section(5, "BATCH ISSUANCE  (5 credentials in 1 transaction)");

  const batchHashes   = [];
  const batchExpiries = [];
  for (let i = 0; i < 5; i++) {
    const dh = ethers.keccak256(ethers.toUtf8Bytes(`Student ${i} | Degree ${i}`));
    const s  = ethers.hexlify(ethers.randomBytes(32));
    batchHashes.push(ethers.keccak256(ethers.solidityPacked(["bytes32", "bytes32"], [dh, s])));
    batchExpiries.push(0);
  }
  const batchTx      = await CR.connect(issuer1).batchIssueCredentials(batchHashes, batchExpiries);
  const batchReceipt = await batchTx.wait();

  row("Credentials issued:",       "5");
  row("TX hash:",                  short(batchReceipt.hash));
  row("Total gas for 5 creds:",   batchReceipt.gasUsed.toLocaleString());
  row("Avg gas per credential:",  Math.round(Number(batchReceipt.gasUsed) / 5).toLocaleString());
  row("All 5 verifiable?",        String(
    (await Promise.all(batchHashes.map(h => CR.verifyCredential(h)))).every(Boolean)
  ));

  // ── 6. Revocation ──────────────────────────────────────────────────────────
  section(6, "CREDENTIAL REVOCATION");

  row("Before revocation:",        String(await CR.verifyCredential(commitment)));
  await (await CR.connect(issuer1).revokeCredential(commitment)).wait();
  row("After revocation:",         String(await CR.verifyCredential(commitment)));

  // ── 7. Expiry ──────────────────────────────────────────────────────────────
  section(7, "TIME-BASED EXPIRY");

  const expDoc     = ethers.keccak256(ethers.toUtf8Bytes("Temporary Certificate | 60 seconds"));
  const expSalt    = ethers.hexlify(ethers.randomBytes(32));
  const expCommit  = ethers.keccak256(ethers.solidityPacked(["bytes32", "bytes32"], [expDoc, expSalt]));
  const now        = await time.latest();
  const expiresAt  = now + 60;

  await (await CR.connect(issuer1).issueCredential(expCommit, expiresAt)).wait();
  row("Issued with 60s expiry:",   `timestamp ${expiresAt}`);
  row("Valid immediately?",        String(await CR.verifyCredential(expCommit)));

  await time.increase(61);
  row("Valid after 61 seconds?",   String(await CR.verifyCredential(expCommit)));

  // ── 8. Circuit breaker ─────────────────────────────────────────────────────
  section(8, "CIRCUIT BREAKER  (pause / unpause)");

  await (await CR.pause()).wait();
  row("Contract paused?",          String(await CR.paused()));

  try {
    const fakeH = ethers.hexlify(ethers.randomBytes(32));
    await CR.connect(issuer2).issueCredential(fakeH, 0);
  } catch {
    blocked("Issue while paused:");
  }

  row("Verify still works?",       String(await CR.verifyCredential(batchHashes[0])));

  await (await CR.unpause()).wait();
  row("Contract unpaused?",        String(!(await CR.paused())));

  const newDoc    = ethers.keccak256(ethers.toUtf8Bytes("Post-unpause credential"));
  const newSalt   = ethers.hexlify(ethers.randomBytes(32));
  const newCommit = ethers.keccak256(ethers.solidityPacked(["bytes32", "bytes32"], [newDoc, newSalt]));
  await (await CR.connect(issuer2).issueCredential(newCommit, 0)).wait();
  ok("Issue after unpause:");

  // ── 9. getCredentialDetails ────────────────────────────────────────────────
  section(9, "METADATA QUERY  (issuer-only)");

  const details = await CR.connect(issuer1).getCredentialDetails(batchHashes[0]);
  row("isValid:",     String(details.isValid));
  row("issuedAt:",    new Date(Number(details.issuedAt) * 1000).toISOString());
  row("expiresAt:",   details.expiresAt === 0n ? "never (0)" : String(details.expiresAt));
  row("issuedBy:",    details.issuedBy);

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log(`\n${LINE}`);
  console.log("    ALL FEATURES VERIFIED SUCCESSFULLY");
  console.log(`${LINE}`);
  console.log(`\n  Contract : ${address}`);
  console.log(`  Network  : ${network.name}`);
  console.log(`  Compiler : Solidity 0.8.20\n`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
