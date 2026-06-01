// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title  CredentialRegistry
 * @notice Privacy-preserving on-chain credential verification using
 *         salted keccak256 commitments.  Credential content is NEVER
 *         stored on-chain; only the commitment hash is recorded.
 *
 * Privacy model (commit-reveal):
 *   commitment = keccak256(abi.encodePacked(documentHash, salt))
 *
 *   - The issuer computes the commitment off-chain and submits it.
 *   - The holder proves possession by revealing (documentHash, salt).
 *   - A verifier recomputes the commitment and calls verifyCredential().
 *   - Raw credential content never touches the chain.
 */
contract CredentialRegistry {

    // ── Roles ────────────────────────────────────────────────────────────────
    address public admin;
    mapping(address => bool) public authorizedIssuers;

    // ── Data structures ──────────────────────────────────────────────────────
    struct CredentialRecord {
        bool    isValid;
        uint48  issuedAt;    // unix timestamp; uint48 is sufficient until year 8921
        uint48  expiresAt;   // 0 = never expires
        address issuedBy;
    }

    /// @dev Mapping is private to prevent Solidity-level enumeration of all hashes.
    mapping(bytes32 => CredentialRecord) private _credentials;

    bool public paused;

    // ── Events ───────────────────────────────────────────────────────────────
    event CredentialIssued(
        bytes32 indexed commitmentHash,
        address indexed issuer,
        uint256         issuedAt,
        uint256         expiresAt
    );
    event CredentialRevoked(
        bytes32 indexed commitmentHash,
        address indexed revokedBy,
        uint256         revokedAt
    );
    event IssuerAdded(address indexed issuer, address indexed addedBy);
    event IssuerRemoved(address indexed issuer, address indexed removedBy);
    event AdminTransferred(address indexed previousAdmin, address indexed newAdmin);
    event ContractPaused(address indexed by);
    event ContractUnpaused(address indexed by);

    // ── Modifiers ────────────────────────────────────────────────────────────
    modifier onlyAdmin() {
        require(msg.sender == admin, "CR: caller is not admin");
        _;
    }

    modifier onlyIssuer() {
        require(authorizedIssuers[msg.sender], "CR: caller is not an authorized issuer");
        _;
    }

    modifier whenNotPaused() {
        require(!paused, "CR: contract is paused");
        _;
    }

    // ── Constructor ──────────────────────────────────────────────────────────
    constructor() {
        admin = msg.sender;
        authorizedIssuers[msg.sender] = true;
        emit IssuerAdded(msg.sender, msg.sender);
    }

    // ── Admin: access control ────────────────────────────────────────────────
    function addIssuer(address _issuer) external onlyAdmin {
        require(_issuer != address(0), "CR: zero address");
        require(!authorizedIssuers[_issuer], "CR: already an issuer");
        authorizedIssuers[_issuer] = true;
        emit IssuerAdded(_issuer, msg.sender);
    }

    function removeIssuer(address _issuer) external onlyAdmin {
        require(_issuer != admin, "CR: cannot remove the admin");
        require(authorizedIssuers[_issuer], "CR: not an issuer");
        authorizedIssuers[_issuer] = false;
        emit IssuerRemoved(_issuer, msg.sender);
    }

    function transferAdmin(address _newAdmin) external onlyAdmin {
        require(_newAdmin != address(0), "CR: zero address");
        emit AdminTransferred(admin, _newAdmin);
        authorizedIssuers[_newAdmin] = true;
        admin = _newAdmin;
    }

    // ── Admin: circuit breaker ───────────────────────────────────────────────
    function pause() external onlyAdmin {
        paused = true;
        emit ContractPaused(msg.sender);
    }

    function unpause() external onlyAdmin {
        paused = false;
        emit ContractUnpaused(msg.sender);
    }

    // ── Issuer: write operations ─────────────────────────────────────────────
    /**
     * @notice Record a salted commitment hash for a single credential.
     * @param _commitmentHash  keccak256(abi.encodePacked(documentHash, salt))
     * @param _expiresAt       Unix timestamp of expiry; pass 0 for no expiry.
     */
    function issueCredential(bytes32 _commitmentHash, uint48 _expiresAt)
        external
        onlyIssuer
        whenNotPaused
    {
        require(_commitmentHash != bytes32(0), "CR: empty commitment hash");
        require(!_credentials[_commitmentHash].isValid, "CR: credential already issued");
        require(
            _expiresAt == 0 || _expiresAt > block.timestamp,
            "CR: expiry timestamp is in the past"
        );

        _credentials[_commitmentHash] = CredentialRecord({
            isValid   : true,
            issuedAt  : uint48(block.timestamp),
            expiresAt : _expiresAt,
            issuedBy  : msg.sender
        });

        emit CredentialIssued(_commitmentHash, msg.sender, block.timestamp, _expiresAt);
    }

    /**
     * @notice Revoke a previously issued credential.
     *         Sets isValid = false; the record is retained for audit purposes.
     */
    function revokeCredential(bytes32 _commitmentHash) external onlyIssuer {
        require(_credentials[_commitmentHash].isValid, "CR: not found or already revoked");
        _credentials[_commitmentHash].isValid = false;
        emit CredentialRevoked(_commitmentHash, msg.sender, block.timestamp);
    }

    /**
     * @notice Issue up to 100 credentials in one transaction to reduce gas overhead.
     */
    function batchIssueCredentials(
        bytes32[] calldata _hashes,
        uint48[]  calldata _expiries
    ) external onlyIssuer whenNotPaused {
        uint256 len = _hashes.length;
        require(len > 0 && len <= 100, "CR: batch size must be 1 to 100");
        require(len == _expiries.length, "CR: array length mismatch");

        for (uint256 i = 0; i < len; ) {
            bytes32 h = _hashes[i];
            uint48  e = _expiries[i];

            require(h != bytes32(0), "CR: empty hash in batch");
            require(!_credentials[h].isValid, "CR: duplicate hash in batch");
            require(e == 0 || e > block.timestamp, "CR: past expiry in batch");

            _credentials[h] = CredentialRecord({
                isValid   : true,
                issuedAt  : uint48(block.timestamp),
                expiresAt : e,
                issuedBy  : msg.sender
            });

            emit CredentialIssued(h, msg.sender, block.timestamp, e);

            unchecked { ++i; }
        }
    }

    // ── Public: read operations ──────────────────────────────────────────────
    /**
     * @notice Returns true iff the credential exists, has not been revoked,
     *         and has not expired.
     */
    function verifyCredential(bytes32 _commitmentHash) public view returns (bool) {
        CredentialRecord storage r = _credentials[_commitmentHash];
        if (!r.isValid)                                         return false;
        if (r.expiresAt != 0 && block.timestamp > r.expiresAt) return false;
        return true;
    }

    /**
     * @notice Returns full record metadata. Restricted to issuers to limit
     *         metadata leakage to untrusted parties.
     */
    function getCredentialDetails(bytes32 _commitmentHash)
        external
        view
        onlyIssuer
        returns (
            bool    isValid,
            uint256 issuedAt,
            uint256 expiresAt,
            address issuedBy
        )
    {
        CredentialRecord storage r = _credentials[_commitmentHash];
        return (r.isValid, r.issuedAt, r.expiresAt, r.issuedBy);
    }

    /**
     * @notice Pure helper to compute the commitment off-chain.
     *         Do NOT call this on-chain — inputs would appear in calldata.
     */
    function computeCommitment(bytes32 _documentHash, bytes32 _salt)
        external
        pure
        returns (bytes32)
    {
        return keccak256(abi.encodePacked(_documentHash, _salt));
    }
}
