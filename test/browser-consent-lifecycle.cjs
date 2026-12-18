// Browser doctor request precedes this test. Patient signs in Node, not MetaMask.
const fs=require('fs'),path=require('path'),assert=require('assert/strict');
const {ethers}=require('ethers'),keys=require('../ops/keyring.cjs'),client=require('../client/client.cjs'),{openVault}=require('../storage/open-vault.cjs'),{measurement}=require('../device/simulator.cjs');
const runtime=process.argv[2];if(!runtime)throw Error('Runtime required');
const root=path.join(__dirname,'..'),tests=[],transactions=[];
async function main(){
 const cfg=require('../deployment.json'),setup=require('../browser-wallet-setup.json'),doctor=setup.address;
 const p=new ethers.JsonRpcProvider(cfg.rpcUrl,undefined,{cacheTimeout:-1});p.pollingInterval=500;
 let c,patient,approved=false;
 async function tx(label,promise){const r=await(await promise).wait();assert.equal(r.status,1);transactions.push({label,hash:r.hash,block:r.blockNumber});return r;}
 async function test(name,fn){await fn();tests.push({name,pass:true});console.log('PASS '+name);}
 try{
 assert.equal((await p.getNetwork()).chainId,20261117n);assert.equal(ethers.keccak256(await p.getCode(cfg.address)),cfg.codeHash);
 patient=keys.loadWallet(path.join(runtime,'keys/patient.dpapi'),p);assert.equal(patient.address.toLowerCase(),cfg.patient.toLowerCase());
 const fog=keys.loadWallet(path.join(runtime,'keys/fog.dpapi'),p),device=keys.loadWallet(path.join(runtime,'keys/device.dpapi'));
 c=new ethers.Contract(cfg.address,require('../artifacts/NFTIoTFinalV2.json').abi,patient);
 await test('browser doctor request exists on chain',async()=>assert.equal((await c.grants(cfg.deviceId,doctor)).requested,true));
 await test('request alone does not authorize data',async()=>assert.equal(await c.hasAccess(cfg.patient,cfg.deviceId,doctor),false));
 const now=async()=>Number((await p.getBlock('latest')).timestamp);
 await tx('synthetic patient approves browser doctor',c.approveAccess(doctor,cfg.deviceId,true,await now()+600));approved=true;
 await test('patient approval enables access',async()=>assert.equal(await c.hasAccess(cfg.patient,cfg.deviceId,doctor),true));
 const vault=openVault({runtime,contract:c,chainId:cfg.chainId,codeHash:cfg.codeHash});
 const record=vault.stage({patient:cfg.patient,doctor,deviceId:cfg.deviceId,plaintext:measurement()});
 const data={patient:cfg.patient,doctor,deviceId:cfg.deviceId,dataHash:record.dataHash,nonce:(await c.devices(cfg.deviceId)).nonce,deadline:await now()+300,grantVersion:(await c.grants(cfg.deviceId,doctor)).version};
 const signature=await client.signData(device,c,data);
 const receipt=await tx('device signed synthetic record for browser doctor',c.connect(fog).verifyAndSubmitData(data.patient,data.deviceId,data.doctor,data.dataHash,data.nonce,data.deadline,signature));
 await test('encrypted record commits against actual Besu receipt',()=>vault.commit(record.id,receipt.hash));
 await tx('synthetic patient revokes browser doctor',c.approveAccess(doctor,cfg.deviceId,false,0));approved=false;
 await test('revocation disables access',async()=>assert.equal(await c.hasAccess(cfg.patient,cfg.deviceId,doctor),false));
 await test('fog cannot submit after patient revocation',async()=>{
  try{await c.connect(fog).verifyAndSubmitData.staticCall(data.patient,data.deviceId,data.doctor,data.dataHash,data.nonce,data.deadline,signature);}catch(e){assert.equal(e.code,'CALL_EXCEPTION');assert.match(e.reason||e.message,/Access denied/);return;}throw Error('Unexpected access');
 });
 }finally{
  try{if(approved&&c)await tx('cleanup: revoke consent',c.approveAccess(doctor,cfg.deviceId,false,0));}
  finally{fs.writeFileSync(path.join(root,'browser-consent-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Actual MetaMask doctor request verified earlier; patient approval/revocation and device signing executed by Node on Besu; synthetic data only',doctor,tests,transactions,doctorFileRetrievalTested:false,patientBrowserSigningTested:false,cleanupRequired:approved},null,2));p.destroy();}
 }
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
