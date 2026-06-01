/**
 * Standalone Sepolia deployer — uses Node.js native https instead of undici,
 * which fixes the WSL2 ConnectTimeoutError seen with hardhat's default transport.
 */
require("dotenv").config();
const https  = require("https");
const fs     = require("fs");
const path   = require("path");
const { ethers } = require("ethers");

const RPC_URL    = process.env.SEPOLIA_RPC_URL;
const PRIVATE_KEY = process.env.PRIVATE_KEY;

if (!RPC_URL || !PRIVATE_KEY) {
  console.error("Missing SEPOLIA_RPC_URL or PRIVATE_KEY in .env");
  process.exit(1);
}

// ── Native-HTTPS JSON-RPC fetch ───────────────────────────────────────────────
function rpcFetch(url, body) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(body);
    const u    = new URL(url);
    const opts = {
      hostname : u.hostname,
      path     : u.pathname + u.search,
      method   : "POST",
      headers  : { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
    };
    const req = https.request(opts, res => {
      let buf = "";
      res.on("data", c => (buf += c));
      res.on("end", () => resolve(JSON.parse(buf)));
    });
    req.on("error", reject);
    req.write(data);
    req.end();
  });
}

// ── ethers FetchRequest override ─────────────────────────────────────────────
class NativeProvider extends ethers.JsonRpcProvider {
  async _send(payload) {
    const response = await rpcFetch(RPC_URL, payload);
    return Array.isArray(response) ? response : [response];
  }
}

// ── Load compiled artifact ───────────────────────────────────────────────────
const artifactPath = path.join(
  __dirname, "..", "artifacts", "contracts",
  "CredentialRegistry.sol", "CredentialRegistry.json"
);
if (!fs.existsSync(artifactPath)) {
  console.error("Artifact not found — run: npx hardhat compile");
  process.exit(1);
}
const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));

// ── Deploy ───────────────────────────────────────────────────────────────────
async function main() {
  const provider = new NativeProvider(RPC_URL, "sepolia");
  const wallet   = new ethers.Wallet(PRIVATE_KEY, provider);
  const balance  = await provider.getBalance(wallet.address);

  const LINE = "─".repeat(56);
  console.log(LINE);
  console.log("  CredentialRegistry — Sepolia Deployment");
  console.log(LINE);
  console.log(`  Network   : Sepolia (chainId 11155111)`);
  console.log(`  Deployer  : ${wallet.address}`);
  console.log(`  Balance   : ${ethers.formatEther(balance)} ETH`);
  console.log(LINE);

  if (balance === 0n) { console.error("  ERROR: wallet has no Sepolia ETH"); process.exit(1); }

  console.log("\n  Deploying...");
  const factory = new ethers.ContractFactory(artifact.abi, artifact.bytecode, wallet);
  const contract = await factory.deploy();
  console.log(`  TX submitted : ${contract.deploymentTransaction().hash}`);
  console.log("  Waiting for confirmation...");

  const receipt = await contract.deploymentTransaction().wait(2); // 2 confirmations
  const address = await contract.getAddress();

  console.log(`\n  ✓ Contract deployed!`);
  console.log(`  Address      : ${address}`);
  console.log(`  TX Hash      : ${receipt.hash}`);
  console.log(`  Block        : ${receipt.blockNumber}`);
  console.log(`  Gas Used     : ${receipt.gasUsed.toLocaleString()}`);
  console.log(`  Etherscan    : https://sepolia.etherscan.io/address/${address}`);
  console.log(`\n${LINE}`);

  // Verify admin
  const deployed = new ethers.Contract(address, artifact.abi, provider);
  const admin    = await deployed.admin();
  console.log(`  Admin set to : ${admin}`);
  console.log(LINE + "\n");
}

main().catch(err => { console.error(err); process.exit(1); });
