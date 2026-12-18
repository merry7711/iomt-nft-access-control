const fs=require('fs'),path=require('path'),assert=require('assert/strict'),{ethers}=require('ethers'),keys=require('./keyring.cjs'),client=require('../client/client.cjs');
const runtime=process.argv[2];if(!runtime)throw Error('Runtime required');
async function main(){
 const root=path.join(__dirname,'..'),cfg=require('../deployment.json'),p=new ethers.JsonRpcProvider(cfg.rpcUrl,undefined,{cacheTimeout:-1});p.pollingInterval=500;
 try{
 assert.equal((await p.getNetwork()).chainId,20261117n);assert.equal(ethers.keccak256(await p.getCode(cfg.address)),cfg.codeHash);
 const patient=ethers.getAddress('0x3d779cd09de5b2307880afadda781e4f31b5d7b2'),doctor=require('../browser-wallet-setup.json').address;
 const admin=keys.loadWallet(path.join(runtime,'keys/admin.dpapi'),p),fog=keys.loadWallet(path.join(runtime,'keys/fog.dpapi'),p);
 const keyfile=path.join(runtime,'keys/browser-patient-device.dpapi');if(!fs.existsSync(keyfile))keys.createWallet(keyfile);
 const device=keys.loadWallet(keyfile),c=new ethers.Contract(cfg.address,require('../artifacts/NFTIoTFinalV2.json').abi,admin),did=ethers.id('BROWSER_PATIENT_SYNTHETIC:'+cfg.address+':'+patient),fid=(await c.devices(cfg.deviceId)).fogId,receipts=[];
 async function tx(label,promise){const r=await(await promise).wait();assert.equal(r.status,1);receipts.push({label,hash:r.hash,block:r.blockNumber});}
 if((await c.patients(patient)).tokenId===0n)await tx('register synthetic browser patient',c.registerPatient(patient,client.newOpaqueId(),{gasPrice:0}));
 if(await p.getBalance(patient)===0n)await tx('local test credit only',admin.sendTransaction({to:patient,value:ethers.parseEther('1'),gasPrice:0}));
 if((await c.devices(did)).wallet===ethers.ZeroAddress){const e={deviceId:did,fogId:fid,wallet:device.address,patient,deadline:(await p.getBlock('latest')).timestamp+300};await tx('enroll new simulated device',c.connect(fog).registerDevice(did,fid,device.address,patient,e.deadline,await client.signEnrollment(device,c,e)));}
 const d=await c.devices(did);assert.equal(d.patient,patient);assert.equal(d.wallet,device.address);
 const scenario={patient,doctor,deviceId:did,contract:cfg.address,chainId:cfg.chainId,sensor:'SIMULATED_SENSOR'};
 fs.writeFileSync(path.join(root,'browser-scenario.json'),JSON.stringify(scenario,null,2));
 const report={...scenario,date:new Date().toISOString(),confirmed:d.confirmed,hasAccess:await c.hasAccess(patient,did,doctor),receipts};fs.writeFileSync(path.join(root,'browser-patient-setup.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{p.destroy();}
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
