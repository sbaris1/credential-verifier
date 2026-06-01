const { expect }      = require("chai");
const { ethers }      = require("hardhat");
const { anyValue }    = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { time, loadFixture } = require("@nomicfoundation/hardhat-network-helpers");

// ─── Helpers ─────────────────────────────────────────────────────────────────

async function deployFixture() {
  const [admin, issuer1, issuer2, stranger] = await ethers.getSigners();
  const CR = await ethers.deployContract("CredentialRegistry");
  return { CR, admin, issuer1, issuer2, stranger };
}

/** Build a salted commitment from an arbitrary label string. */
function makeCommitment(label) {
  const docHash   = ethers.keccak256(ethers.toUtf8Bytes(label));
  const salt      = ethers.hexlify(ethers.randomBytes(32));
  const commitment = ethers.keccak256(
    ethers.solidityPacked(["bytes32", "bytes32"], [docHash, salt])
  );
  return { docHash, salt, commitment };
}

/** Create N unique commitment hashes with zero-expiry. */
function makeBatch(n) {
  const hashes   = [];
  const expiries = [];
  for (let i = 0; i < n; i++) {
    const { commitment } = makeCommitment(`Batch-${i}-${ethers.hexlify(ethers.randomBytes(4))}`);
    hashes.push(commitment);
    expiries.push(0);
  }
  return { hashes, expiries };
}

// ─── Test suite ───────────────────────────────────────────────────────────────

describe("CredentialRegistry", function () {

  // ── 1. Deployment ─────────────────────────────────────────────────────────
  describe("1 · Deployment", function () {
    it("sets admin to deployer", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      expect(await CR.admin()).to.equal(admin.address);
    });

    it("marks deployer as an authorized issuer", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      expect(await CR.authorizedIssuers(admin.address)).to.equal(true);
    });

    it("starts unpaused", async function () {
      const { CR } = await loadFixture(deployFixture);
      expect(await CR.paused()).to.equal(false);
    });
  });

  // ── 2. Issuer Management ──────────────────────────────────────────────────
  describe("2 · Issuer Management", function () {
    it("admin can add a new issuer", async function () {
      const { CR, issuer1 } = await loadFixture(deployFixture);
      await CR.addIssuer(issuer1.address);
      expect(await CR.authorizedIssuers(issuer1.address)).to.equal(true);
    });

    it("emits IssuerAdded with correct args", async function () {
      const { CR, admin, issuer1 } = await loadFixture(deployFixture);
      await expect(CR.addIssuer(issuer1.address))
        .to.emit(CR, "IssuerAdded")
        .withArgs(issuer1.address, admin.address);
    });

    it("reverts when non-admin tries to add an issuer", async function () {
      const { CR, issuer1, stranger } = await loadFixture(deployFixture);
      await expect(CR.connect(stranger).addIssuer(issuer1.address))
        .to.be.revertedWith("CR: caller is not admin");
    });

    it("reverts when adding the zero address", async function () {
      const { CR } = await loadFixture(deployFixture);
      await expect(CR.addIssuer(ethers.ZeroAddress))
        .to.be.revertedWith("CR: zero address");
    });

    it("reverts when adding an already-authorized issuer", async function () {
      const { CR, issuer1 } = await loadFixture(deployFixture);
      await CR.addIssuer(issuer1.address);
      await expect(CR.addIssuer(issuer1.address))
        .to.be.revertedWith("CR: already an issuer");
    });

    it("admin can remove an issuer", async function () {
      const { CR, issuer1 } = await loadFixture(deployFixture);
      await CR.addIssuer(issuer1.address);
      await CR.removeIssuer(issuer1.address);
      expect(await CR.authorizedIssuers(issuer1.address)).to.equal(false);
    });

    it("emits IssuerRemoved with correct args", async function () {
      const { CR, admin, issuer1 } = await loadFixture(deployFixture);
      await CR.addIssuer(issuer1.address);
      await expect(CR.removeIssuer(issuer1.address))
        .to.emit(CR, "IssuerRemoved")
        .withArgs(issuer1.address, admin.address);
    });

    it("reverts when removing the admin as issuer", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      await expect(CR.removeIssuer(admin.address))
        .to.be.revertedWith("CR: cannot remove the admin");
    });
  });

  // ── 3. issueCredential ────────────────────────────────────────────────────
  describe("3 · issueCredential", function () {
    it("authorized issuer can issue a credential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Alice | BSc Computer Science | 2026");
      await expect(CR.issueCredential(commitment, 0)).to.not.be.reverted;
    });

    it("emits CredentialIssued with correct args", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Bob | MSc AI | 2026");
      await expect(CR.issueCredential(commitment, 0))
        .to.emit(CR, "CredentialIssued")
        .withArgs(commitment, admin.address, anyValue, 0n);
    });

    it("reverts for unauthorized caller", async function () {
      const { CR, stranger } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Fake degree");
      await expect(CR.connect(stranger).issueCredential(commitment, 0))
        .to.be.revertedWith("CR: caller is not an authorized issuer");
    });

    it("reverts on zero commitment hash", async function () {
      const { CR } = await loadFixture(deployFixture);
      await expect(CR.issueCredential(ethers.ZeroHash, 0))
        .to.be.revertedWith("CR: empty commitment hash");
    });

    it("reverts when issuing a duplicate hash", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Carol | PhD Mathematics");
      await CR.issueCredential(commitment, 0);
      await expect(CR.issueCredential(commitment, 0))
        .to.be.revertedWith("CR: credential already issued");
    });

    it("reverts when expiry timestamp is in the past", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Dave | MBA Finance");
      const past = (await time.latest()) - 1;
      await expect(CR.issueCredential(commitment, past))
        .to.be.revertedWith("CR: expiry timestamp is in the past");
    });

    it("accepts expiresAt = 0 meaning no expiry", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Eve | Perpetual cert");
      await CR.issueCredential(commitment, 0);
      expect(await CR.verifyCredential(commitment)).to.equal(true);
    });

    it("a second issuer can also issue credentials", async function () {
      const { CR, issuer1 } = await loadFixture(deployFixture);
      await CR.addIssuer(issuer1.address);
      const { commitment } = makeCommitment("Frank | MEng via issuer1");
      await expect(CR.connect(issuer1).issueCredential(commitment, 0)).to.not.be.reverted;
    });
  });

  // ── 4. revokeCredential ───────────────────────────────────────────────────
  describe("4 · revokeCredential", function () {
    it("issuer can revoke a valid credential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Grace | MEng Robotics");
      await CR.issueCredential(commitment, 0);
      await expect(CR.revokeCredential(commitment)).to.not.be.reverted;
    });

    it("emits CredentialRevoked with correct args", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Heidi | Diploma 2025");
      await CR.issueCredential(commitment, 0);
      await expect(CR.revokeCredential(commitment))
        .to.emit(CR, "CredentialRevoked")
        .withArgs(commitment, admin.address, anyValue);
    });

    it("revoked credential returns false from verifyCredential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Ivan | Revoked cred");
      await CR.issueCredential(commitment, 0);
      await CR.revokeCredential(commitment);
      expect(await CR.verifyCredential(commitment)).to.equal(false);
    });

    it("reverts when revoking a non-existent credential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Never issued");
      await expect(CR.revokeCredential(commitment))
        .to.be.revertedWith("CR: not found or already revoked");
    });

    it("reverts when revoking an already-revoked credential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Judy | Double revoke");
      await CR.issueCredential(commitment, 0);
      await CR.revokeCredential(commitment);
      await expect(CR.revokeCredential(commitment))
        .to.be.revertedWith("CR: not found or already revoked");
    });
  });

  // ── 5. verifyCredential ───────────────────────────────────────────────────
  describe("5 · verifyCredential", function () {
    it("returns true for a valid, non-expired credential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Karl | Valid cert");
      await CR.issueCredential(commitment, 0);
      expect(await CR.verifyCredential(commitment)).to.equal(true);
    });

    it("returns false once the credential expires", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Laura | Temp cert");
      const expiresAt = (await time.latest()) + 60;
      await CR.issueCredential(commitment, expiresAt);

      expect(await CR.verifyCredential(commitment)).to.equal(true);
      await time.increase(61);
      expect(await CR.verifyCredential(commitment)).to.equal(false);
    });

    it("returns false for a revoked credential", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Mallory | Revoked");
      await CR.issueCredential(commitment, 0);
      await CR.revokeCredential(commitment);
      expect(await CR.verifyCredential(commitment)).to.equal(false);
    });

    it("returns false for a commitment that was never issued", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Nobody | Not on chain");
      expect(await CR.verifyCredential(commitment)).to.equal(false);
    });
  });

  // ── 6. batchIssueCredentials ──────────────────────────────────────────────
  describe("6 · batchIssueCredentials", function () {
    it("issues a valid batch of 10 credentials", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { hashes, expiries } = makeBatch(10);
      await expect(CR.batchIssueCredentials(hashes, expiries)).to.not.be.reverted;
      for (const h of hashes) {
        expect(await CR.verifyCredential(h)).to.equal(true);
      }
    });

    it("emits CredentialIssued for every item in the batch", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { hashes, expiries } = makeBatch(4);
      const tx      = await CR.batchIssueCredentials(hashes, expiries);
      const receipt = await tx.wait();
      const issued  = receipt.logs
        .map(log => { try { return CR.interface.parseLog(log); } catch { return null; } })
        .filter(e => e && e.name === "CredentialIssued");
      expect(issued.length).to.equal(4);
    });

    it("reverts when batch size exceeds 100", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { hashes, expiries } = makeBatch(101);
      await expect(CR.batchIssueCredentials(hashes, expiries))
        .to.be.revertedWith("CR: batch size must be 1 to 100");
    });

    it("reverts when hashes and expiries arrays have different lengths", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { hashes } = makeBatch(3);
      await expect(CR.batchIssueCredentials(hashes, [0, 0]))
        .to.be.revertedWith("CR: array length mismatch");
    });

    it("reverts on a zero hash inside the batch", async function () {
      const { CR } = await loadFixture(deployFixture);
      await expect(CR.batchIssueCredentials([ethers.ZeroHash], [0]))
        .to.be.revertedWith("CR: empty hash in batch");
    });

    it("reverts on a duplicate hash inside the batch", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Dup test");
      await expect(CR.batchIssueCredentials([commitment, commitment], [0, 0]))
        .to.be.revertedWith("CR: duplicate hash in batch");
    });
  });

  // ── 7. Pause / Unpause ────────────────────────────────────────────────────
  describe("7 · Pause / Unpause", function () {
    it("admin can pause the contract", async function () {
      const { CR } = await loadFixture(deployFixture);
      await CR.pause();
      expect(await CR.paused()).to.equal(true);
    });

    it("emits ContractPaused event", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      await expect(CR.pause())
        .to.emit(CR, "ContractPaused")
        .withArgs(admin.address);
    });

    it("issueCredential reverts while paused", async function () {
      const { CR } = await loadFixture(deployFixture);
      await CR.pause();
      const { commitment } = makeCommitment("Pause test");
      await expect(CR.issueCredential(commitment, 0))
        .to.be.revertedWith("CR: contract is paused");
    });

    it("batchIssueCredentials reverts while paused", async function () {
      const { CR } = await loadFixture(deployFixture);
      await CR.pause();
      const { commitment } = makeCommitment("Batch pause test");
      await expect(CR.batchIssueCredentials([commitment], [0]))
        .to.be.revertedWith("CR: contract is paused");
    });

    it("verifyCredential works regardless of pause state", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Pre-pause credential");
      await CR.issueCredential(commitment, 0);
      await CR.pause();
      expect(await CR.verifyCredential(commitment)).to.equal(true);
    });

    it("admin can unpause; issuance resumes normally", async function () {
      const { CR } = await loadFixture(deployFixture);
      await CR.pause();
      await CR.unpause();
      expect(await CR.paused()).to.equal(false);
      const { commitment } = makeCommitment("Post-unpause cred");
      await expect(CR.issueCredential(commitment, 0)).to.not.be.reverted;
    });

    it("emits ContractUnpaused event", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      await CR.pause();
      await expect(CR.unpause())
        .to.emit(CR, "ContractUnpaused")
        .withArgs(admin.address);
    });

    it("non-admin cannot pause", async function () {
      const { CR, stranger } = await loadFixture(deployFixture);
      await expect(CR.connect(stranger).pause())
        .to.be.revertedWith("CR: caller is not admin");
    });
  });

  // ── 8. Admin Transfer ─────────────────────────────────────────────────────
  describe("8 · Admin Transfer", function () {
    it("admin can transfer the admin role", async function () {
      const { CR, issuer1 } = await loadFixture(deployFixture);
      await CR.transferAdmin(issuer1.address);
      expect(await CR.admin()).to.equal(issuer1.address);
    });

    it("emits AdminTransferred event", async function () {
      const { CR, admin, issuer1 } = await loadFixture(deployFixture);
      await expect(CR.transferAdmin(issuer1.address))
        .to.emit(CR, "AdminTransferred")
        .withArgs(admin.address, issuer1.address);
    });

    it("new admin is automatically granted issuer rights", async function () {
      const { CR, issuer1 } = await loadFixture(deployFixture);
      await CR.transferAdmin(issuer1.address);
      expect(await CR.authorizedIssuers(issuer1.address)).to.equal(true);
    });

    it("new admin can call admin-only functions", async function () {
      const { CR, issuer1, issuer2 } = await loadFixture(deployFixture);
      await CR.transferAdmin(issuer1.address);
      await expect(CR.connect(issuer1).addIssuer(issuer2.address)).to.not.be.reverted;
    });

    it("reverts when transferring to the zero address", async function () {
      const { CR } = await loadFixture(deployFixture);
      await expect(CR.transferAdmin(ethers.ZeroAddress))
        .to.be.revertedWith("CR: zero address");
    });

    it("non-admin cannot call transferAdmin", async function () {
      const { CR, stranger, issuer1 } = await loadFixture(deployFixture);
      await expect(CR.connect(stranger).transferAdmin(issuer1.address))
        .to.be.revertedWith("CR: caller is not admin");
    });
  });

  // ── 9. Privacy Model & computeCommitment ──────────────────────────────────
  describe("9 · Privacy Model & computeCommitment", function () {
    it("computeCommitment matches JS-side keccak256", async function () {
      const { CR } = await loadFixture(deployFixture);
      const docHash  = ethers.keccak256(ethers.toUtf8Bytes("Alice Smith | BSc CS | GPA 3.9 | 2026"));
      const salt     = ethers.hexlify(ethers.randomBytes(32));
      const onChain  = await CR.computeCommitment(docHash, salt);
      const offChain = ethers.keccak256(ethers.solidityPacked(["bytes32", "bytes32"], [docHash, salt]));
      expect(onChain).to.equal(offChain);
    });

    it("same document with two different salts yields different commitments", async function () {
      const { CR } = await loadFixture(deployFixture);
      const docHash = ethers.keccak256(ethers.toUtf8Bytes("Identical document content"));
      const c1 = await CR.computeCommitment(docHash, ethers.hexlify(ethers.randomBytes(32)));
      const c2 = await CR.computeCommitment(docHash, ethers.hexlify(ethers.randomBytes(32)));
      expect(c1).to.not.equal(c2);
    });

    it("end-to-end: issue → correct salt passes, wrong salt fails", async function () {
      const { CR } = await loadFixture(deployFixture);
      const { docHash, salt, commitment } = makeCommitment("Nicole | PhD Physics | Grade A");
      await CR.issueCredential(commitment, 0);

      // Holder presents correct (docHash, salt) → verifier recomputes → true
      const correctC = await CR.computeCommitment(docHash, salt);
      expect(await CR.verifyCredential(correctC)).to.equal(true);

      // Attacker guesses wrong salt → different commitment → false
      const wrongC = await CR.computeCommitment(docHash, ethers.hexlify(ethers.randomBytes(32)));
      expect(await CR.verifyCredential(wrongC)).to.equal(false);
    });

    it("getCredentialDetails returns correct metadata (issuer role required)", async function () {
      const { CR, admin } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Oscar | MEng Software");
      const issuedAtBefore = await time.latest();
      await CR.issueCredential(commitment, 0);
      const d = await CR.getCredentialDetails(commitment);
      expect(d.isValid).to.equal(true);
      expect(Number(d.issuedAt)).to.be.gte(issuedAtBefore);
      expect(Number(d.expiresAt)).to.equal(0);
      expect(d.issuedBy).to.equal(admin.address);
    });

    it("getCredentialDetails reverts for non-issuers", async function () {
      const { CR, stranger } = await loadFixture(deployFixture);
      const { commitment } = makeCommitment("Peggy | Protected credential");
      await CR.issueCredential(commitment, 0);
      await expect(CR.connect(stranger).getCredentialDetails(commitment))
        .to.be.revertedWith("CR: caller is not an authorized issuer");
    });
  });

});
