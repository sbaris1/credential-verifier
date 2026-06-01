/**
 * Sends real transactions to the deployed Sepolia contract so the
 * Etherscan page has live, visible activity to show during a presentation.
 */
require("dotenv").config();
const https  = require("https");
const fs     = require("fs");
const path   = require("path");
const { ethers } = require("ethers");

const RPC_URL     = process.env.SEPOLIA_RPC_URL;
const PRIVATE_KEY = process.env.PRIVATE_KEY;
const CONTRACT    = "0x5E99b65C80c5aC3A01398656D1B509bE4b29e1c5";

function rpcFetch(url, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const u    = new URL(url);
    const req  = https.request(
      { hostname: u.hostname, path: u.pathname + u.search, method: "POST",
        headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } },
      res => { let b = ""; res.on("data", c => b += c); res.on("end", () => resolve(JSON.parse(b))); }
    );
    req.on("error", reject);
    req.write(data); req.end();
  });
}

class NativeProvider extends ethers.JsonRpcProvider {
  async _send(payload) {
    const r = await rpcFetch(RPC_URL, payload);
    return Array.isArray(r) ? r : [r];
  }
}

function makeCommitment(label) {
  const docHash    = ethers.keccak256(ethers.toUtf8Bytes(label));
  const salt       = ethers.hexlify(ethers.randomBytes(32));
  const commitment = ethers.keccak256(ethers.solidityPacked(["bytes32","bytes32"],[docHash,salt]));
  return { docHash, salt, commitment };
}

const LINE = "─".repeat(60);
function row(label, value) { console.log(`  ${label.padEnd(26)} ${value}`); }

async function main() {
  const provider = new NativeProvider(RPC_URL, "sepolia");
  const wallet   = new ethers.Wallet(PRIVATE_KEY, provider);
  const artifact = JSON.parse(fs.readFileSync(
    path.join(__dirname,"..","artifacts","contracts","CredentialRegistry.sol","CredentialRegistry.json")
  ));
  const CR = new ethers.Contract(CONTRACT, artifact.abi, wallet);

  console.log(`\n${LINE}`);
  console.log("  Sending live transactions to Sepolia...");
  console.log(LINE);

  // ── TX 1: Issue Alice's credential ─────────────────────────────────────────
  console.log("\n  [TX 1]  Issue credential — Alice Smith, BSc Computer Science");
  const alice = makeCommitment("Alice Smith | BSc Computer Science | GPA 3.85 | June 2026");
  const tx1   = await CR.issueCredential(alice.commitment, 0);
  console.log(`  TX submitted : https://sepolia.etherscan.io/tx/${tx1.hash}`);
  await tx1.wait(1);
  console.log(`  ✓ Confirmed`);
  row("  Commitment on-chain:", alice.commitment.slice(0,18) + "...");
  row("  verifyCredential:", String(await CR.verifyCredential(alice.commitment)));

  // ── TX 2: Issue Bob's credential (with expiry) ─────────────────────────────
  console.log("\n  [TX 2]  Issue credential — Bob Johnson, MSc AI (1-year expiry)");
  const bob     = makeCommitment("Bob Johnson | MSc Artificial Intelligence | June 2026");
  const oneYear = Math.floor(Date.now() / 1000) + 365 * 24 * 3600;
  const tx2     = await CR.issueCredential(bob.commitment, oneYear);
  console.log(`  TX submitted : https://sepolia.etherscan.io/tx/${tx2.hash}`);
  await tx2.wait(1);
  console.log(`  ✓ Confirmed`);
  row("  verifyCredential:", String(await CR.verifyCredential(bob.commitment)));

  // ── TX 3: Issue Carol's credential then revoke it ──────────────────────────
  console.log("\n  [TX 3]  Issue credential — Carol Williams, MBA");
  const carol = makeCommitment("Carol Williams | MBA Finance | June 2026");
  const tx3   = await CR.issueCredential(carol.commitment, 0);
  console.log(`  TX submitted : https://sepolia.etherscan.io/tx/${tx3.hash}`);
  await tx3.wait(1);
  console.log(`  ✓ Confirmed`);

  console.log("\n  [TX 4]  Revoke Carol's credential (demonstrates lifecycle)");
  const tx4 = await CR.revokeCredential(carol.commitment);
  console.log(`  TX submitted : https://sepolia.etherscan.io/tx/${tx4.hash}`);
  await tx4.wait(1);
  console.log(`  ✓ Confirmed`);
  row("  verifyCredential after revoke:", String(await CR.verifyCredential(carol.commitment)));

  // ── Summary ────────────────────────────────────────────────────────────────
  console.log(`\n${LINE}`);
  console.log("  DONE — your Etherscan page now has live transactions\n");
  console.log(`  Contract : https://sepolia.etherscan.io/address/${CONTRACT}`);
  console.log(`\n  Save these for the presentation:`);
  console.log(`\n  Alice's commitment (VALID):`);
  console.log(`    ${alice.commitment}`);
  console.log(`\n  Carol's commitment (REVOKED):`);
  console.log(`    ${carol.commitment}`);
  console.log(`\n  Wrong commitment (NEVER ISSUED — will return false):`);
  const fake = ethers.keccak256(ethers.toUtf8Bytes("this was never issued"));
  console.log(`    ${fake}`);
  console.log(`\n${LINE}\n`);
}

main().catch(err => { console.error(err); process.exit(1); });
