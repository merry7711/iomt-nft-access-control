const { Contract, keccak256, hexlify, randomBytes } = require('ethers');
const enrollmentTypes = { Enrollment: [
  {name:'deviceId',type:'bytes32'}, {name:'fogId',type:'bytes32'},
  {name:'patient',type:'address'}, {name:'wallet',type:'address'}, {name:'deadline',type:'uint256'}
]};
const dataTypes = { DeviceData: [
  {name:'deviceId',type:'bytes32'}, {name:'patient',type:'address'}, {name:'doctor',type:'address'},
  {name:'dataHash',type:'bytes32'}, {name:'nonce',type:'uint256'},
  {name:'deadline',type:'uint256'}, {name:'grantVersion',type:'uint256'}
]};
async function domain(contract) {
  const runner = contract.runner;
  const provider = runner.provider || runner;
  const network = await provider.getNetwork();
  return {name:'NFTIoTRegistryV3',version:'3',chainId:network.chainId,verifyingContract:await contract.getAddress()};
}
// Call this on the device, not in the fog or browser with an exported device key.
async function signEnrollment(deviceSigner, contract, values) {
  return deviceSigner.signTypedData(await domain(contract), enrollmentTypes, values);
}
async function signData(deviceSigner, contract, values) {
  return deviceSigner.signTypedData(await domain(contract), dataTypes, values);
}
async function waitForSuccess(txPromise) {
  const receipt = await (await txPromise).wait();
  if (!receipt || receipt.status !== 1) throw new Error('Transaction not confirmed');
  return receipt;
}
// No localStorage fallback: errors must reach the UI and must not display success.
function createClient(address, abi, signer) {
  const contract = new Contract(address, abi, signer);
  return {
    contract,
    request: (patient,id) => waitForSuccess(contract.requestAccess(patient,id)),
    approve: (doctor,id,expiry) => waitForSuccess(contract.approveAccess(doctor,id,true,expiry)),
    revoke: (doctor,id) => waitForSuccess(contract.approveAccess(doctor,id,false,0)),
    confirm: id => waitForSuccess(contract.confirmDevice(id)),
    retire: id => waitForSuccess(contract.retireDevice(id)),
    submit: (v,signature) => waitForSuccess(contract.verifyAndSubmitData(v.patient,v.deviceId,v.doctor,v.dataHash,v.nonce,v.deadline,signature)),
    hasAccess: (patient,id,doctor) => contract.hasAccess(patient,id,doctor)
  };
}
module.exports = {enrollmentTypes,dataTypes,domain,signEnrollment,signData,createClient,waitForSuccess,
  newOpaqueId:()=>hexlify(randomBytes(32)), hashCiphertext:bytes=>keccak256(bytes)};
