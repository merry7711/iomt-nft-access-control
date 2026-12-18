// SPDX-License-Identifier: MIT
pragma solidity 0.8.20;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/AccessControl.sol";
import "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";

/// @notice New experimental deployment, not an upgrade of historical storage.
/// @dev Store ONLY random opaque identifiers; all chain state and events are public.
contract NFTIoTFinalV2 is ERC721, AccessControl, EIP712 {
    bytes32 public constant ADMIN_ROLE = keccak256("ADMIN_ROLE");
    bytes32 public constant FOG_ROLE = keccak256("FOG_ROLE");
    bytes32 public constant DOCTOR_ROLE = keccak256("DOCTOR_ROLE");
    bytes32 private constant ENROLL_TYPEHASH = keccak256("Enrollment(bytes32 deviceId,bytes32 fogId,address patient,address wallet,uint256 deadline)");
    bytes32 private constant DATA_TYPEHASH = keccak256("DeviceData(bytes32 deviceId,address patient,address doctor,bytes32 dataHash,uint256 nonce,uint256 deadline,uint256 grantVersion)");
    uint256 public constant MAX_ACCESS_DURATION = 30 days;
    uint256 public constant MAX_MESSAGE_AGE = 10 minutes;
    uint256 private nextToken = 1;

    struct Patient { uint256 tokenId; bytes32 opaqueId; }
    struct Device { bytes32 fogId; address wallet; address patient; bool active; bool confirmed; uint256 nonce; }
    struct Grant { bool requested; bool approved; uint256 expiresAt; uint256 version; uint256 doctorEpoch; uint256 fogEpoch; }
    mapping(bytes32 => mapping(address => uint256)) public roleEpoch;
    mapping(address => bool) public usedFogWallets;
    mapping(address => Patient) public patients;
    mapping(bytes32 => bool) public usedPatientIds;
    mapping(bytes32 => address) public fogNodes;
    mapping(bytes32 => Device) public devices;
    mapping(address => bool) public usedDeviceWallets;
    mapping(bytes32 => mapping(address => Grant)) public grants;

    event PatientRegistered(address indexed patient, uint256 tokenId, bytes32 opaqueId);
    event FogRegistered(bytes32 indexed fogId, address wallet);
    event DeviceRegistered(bytes32 indexed deviceId, bytes32 fogId, address wallet, address patient);
    event DeviceConfirmed(bytes32 indexed deviceId, address patient);
    event RoleInvalidated(bytes32 indexed role, address indexed account, uint256 epoch);
    event DeviceActiveChanged(bytes32 indexed deviceId, bool active);
    event AccessRequested(bytes32 indexed deviceId, address indexed doctor);
    event AccessChanged(bytes32 indexed deviceId, address indexed doctor, bool approved, uint256 expiresAt, uint256 version);
    event DeviceDataSubmitted(bytes32 indexed deviceId, address indexed doctor, bytes32 dataHash, uint256 nonce, uint256 grantVersion);

    constructor(address admin) ERC721("IoMT Patient Identity", "IPID") EIP712("NFTIoTFinalV2", "2") {
        require(admin != address(0), "Zero admin");
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(ADMIN_ROLE, admin);
    }

    function registerPatient(address patient, bytes32 opaqueId) external onlyRole(ADMIN_ROLE) {
        require(patient != address(0) && opaqueId != bytes32(0), "Invalid patient");
        require(patients[patient].tokenId == 0 && !usedPatientIds[opaqueId], "Patient exists");
        uint256 id = nextToken++;
        patients[patient] = Patient(id, opaqueId);
        usedPatientIds[opaqueId] = true;
        _mint(patient, id);
        emit PatientRegistered(patient, id, opaqueId);
    }

    function registerFog(bytes32 fogId, address wallet) external onlyRole(ADMIN_ROLE) {
        require(fogId != bytes32(0) && wallet != address(0), "Invalid fog");
        require(fogNodes[fogId] == address(0) && !usedFogWallets[wallet], "Fog exists");
        usedFogWallets[wallet] = true;
        fogNodes[fogId] = wallet;
        _grantRole(FOG_ROLE, wallet);
        emit FogRegistered(fogId, wallet);
    }

    /// @dev Device key must sign enrollment; physical device provenance remains an off-chain responsibility.
    function registerDevice(bytes32 deviceId, bytes32 fogId, address wallet, address patient, uint256 deadline, bytes calldata signature) external onlyRole(FOG_ROLE) {
        require(deviceId != bytes32(0) && wallet != address(0), "Invalid device");
        require(devices[deviceId].wallet == address(0) && !usedDeviceWallets[wallet], "Device exists");
        require(fogNodes[fogId] == msg.sender, "Wrong fog");
        require(patients[patient].tokenId != 0, "Unknown patient");
        _fresh(deadline);
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(ENROLL_TYPEHASH, deviceId, fogId, patient, wallet, deadline)));
        require(ECDSA.recover(digest, signature) == wallet, "Invalid device signature");
        devices[deviceId] = Device(fogId, wallet, patient, true, false, 0);
        usedDeviceWallets[wallet] = true;
        emit DeviceRegistered(deviceId, fogId, wallet, patient);
    }

    function confirmDevice(bytes32 deviceId) external {
        Device storage d = devices[deviceId];
        require(d.patient == msg.sender && d.active && !d.confirmed, "Invalid confirmation");
        d.confirmed = true;
        emit DeviceConfirmed(deviceId, msg.sender);
    }

    /// @notice Retirement is irreversible; use a fresh ID and key for replacement.
    function retireDevice(bytes32 deviceId) external {
        Device storage d = devices[deviceId];
        require(d.wallet != address(0), "Unknown device");
        require(msg.sender == d.patient || hasRole(ADMIN_ROLE, msg.sender), "Not authorized");
        d.active = false;
        emit DeviceActiveChanged(deviceId, false);
    }

    function requestAccess(address patient, bytes32 deviceId) external onlyRole(DOCTOR_ROLE) {
        Device storage d = devices[deviceId];
        require(d.patient == patient && d.active && d.confirmed, "Invalid patient device");
        Grant storage g = grants[deviceId][msg.sender];
        require(!g.requested, "Already requested");
        g.requested = true;
        emit AccessRequested(deviceId, msg.sender);
    }

    /// @dev Denial/revocation clears expiry. Reapproval increments version, invalidating old signatures.
    function approveAccess(address doctor, bytes32 deviceId, bool approved, uint256 expiresAt) external {
        Device storage d = devices[deviceId];
        require(d.patient == msg.sender && d.active && d.confirmed, "Not device patient");
        Grant storage g = grants[deviceId][doctor];
        require(g.requested, "No request");
        if (approved) {
            require(hasRole(DOCTOR_ROLE, doctor), "Not doctor");
            require(hasRole(FOG_ROLE, fogNodes[d.fogId]), "Inactive fog");
            require(expiresAt > block.timestamp && expiresAt <= block.timestamp + MAX_ACCESS_DURATION, "Invalid expiry");
        } else {
            require(expiresAt == 0, "Expiry must be zero");
        }
        g.approved = approved;
        g.expiresAt = approved ? expiresAt : 0;
        g.version++;
        g.doctorEpoch = roleEpoch[DOCTOR_ROLE][doctor];
        g.fogEpoch = roleEpoch[FOG_ROLE][fogNodes[d.fogId]];
        emit AccessChanged(deviceId, doctor, approved, g.expiresAt, g.version);
    }

    function hasAccess(address patient, bytes32 deviceId, address doctor) public view returns (bool) {
        Device storage d = devices[deviceId];
        Grant storage g = grants[deviceId][doctor];
        return d.patient == patient && d.wallet != address(0) && d.active && d.confirmed && hasRole(FOG_ROLE, fogNodes[d.fogId]) && hasRole(DOCTOR_ROLE, doctor) && g.approved && g.expiresAt > block.timestamp && g.doctorEpoch == roleEpoch[DOCTOR_ROLE][doctor] && g.fogEpoch == roleEpoch[FOG_ROLE][fogNodes[d.fogId]];
    }

    function verifyAndSubmitData(address patient, bytes32 deviceId, address doctor, bytes32 dataHash, uint256 nonce, uint256 deadline, bytes calldata signature) external onlyRole(FOG_ROLE) {
        Device storage d = devices[deviceId];
        require(fogNodes[d.fogId] == msg.sender, "Wrong fog");
        require(hasAccess(patient, deviceId, doctor), "Access denied");
        require(dataHash != bytes32(0) && nonce == d.nonce, "Invalid hash or nonce");
        _fresh(deadline);
        uint256 version = grants[deviceId][doctor].version;
        bytes32 digest = _hashTypedDataV4(keccak256(abi.encode(DATA_TYPEHASH, deviceId, patient, doctor, dataHash, nonce, deadline, version)));
        require(ECDSA.recover(digest, signature) == d.wallet, "Invalid device signature");
        d.nonce++;
        emit DeviceDataSubmitted(deviceId, doctor, dataHash, nonce, version);
    }

    function _fresh(uint256 deadline) private view {
        require(deadline >= block.timestamp && deadline <= block.timestamp + MAX_MESSAGE_AGE, "Invalid deadline");
    }

    // Both revokeRole and renounceRole use this hook. Granting a role cannot
    // revive grants from an earlier epoch; patient reapproval is required.
    function _revokeRole(bytes32 role, address account) internal override {
        if (hasRole(role, account)) {
            roleEpoch[role][account]++;
            emit RoleInvalidated(role, account, roleEpoch[role][account]);
        }
        super._revokeRole(role, account);
    }

    function approve(address, uint256) public pure override { revert("Identity nontransferable"); }
    function setApprovalForAll(address, bool) public pure override { revert("Identity nontransferable"); }
    function _beforeTokenTransfer(address from, address to, uint256 firstTokenId, uint256 batchSize) internal override {
        require(from == address(0), "Identity nontransferable");
        super._beforeTokenTransfer(from, to, firstTokenId, batchSize);
    }
    function supportsInterface(bytes4 id) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(id);
    }
}
