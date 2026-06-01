/**
 * Deployment script for CredentialRegistry.
 * Usage:
 *   npx hardhat run scripts/deploy.js                   # in-process Hardhat network
 *   npx hardhat run scripts/deploy.js --network localhost # local node (npx hardhat node)
 *   npx hardhat run scripts/deploy.js --network sepolia  # testnet (requires .env)
 */
const hre = require("hardhat");

async function main() {
  const { ethers, network } = hre;
  const [deployer] = await ethers.getSigners();
  const balance    = await ethers.provider.getBalance(deployer.address);

  console.log("─".repeat(56));
  console.log("  CredentialRegistry — Deployment");
  console.log("─".repeat(56));
  console.log(`  Network   : ${network.name}`);
  console.log(`  Deployer  : ${deployer.address}`);
  console.log(`  Balance   : ${ethers.formatEther(balance)} ETH`);
  console.log("─".repeat(56));

  console.log("\n  Deploying...");
  const CR      = await ethers.deployContract("CredentialRegistry");
  const receipt = await CR.deploymentTransaction().wait();
  const address = await CR.getAddress();

  console.log(`\n  Contract Address : ${address}`);
  console.log(`  TX Hash          : ${receipt.hash}`);
  console.log(`  Gas Used         : ${receipt.gasUsed.toLocaleString()}`);
  console.log(`  Block            : ${receipt.blockNumber}`);
  console.log("\n  Deployment complete.");
  console.log("─".repeat(56));

  // Verify admin was set correctly
  const admin = await CR.admin();
  console.log(`\n  Admin set to     : ${admin}`);
  console.log(`  Admin == deployer: ${admin.toLowerCase() === deployer.address.toLowerCase()}`);

  return address;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
