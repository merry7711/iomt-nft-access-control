const path=require('path'),fs=require('fs'),{ethers}=require('ethers'),keys=require('./keyring.cjs'),client=require('../client/client.cjs'),{openVault}=require('../storage/open-vault.cjs'),{measurement}=require('../device/simulator.cjs');
const runtime=process.argv[2];if(!runtime)throw Error('Runtime required');
async function main(){
 const p=new ethers.JsonRpcProvider('http://127.0.0.1:18545',undefined,{cacheTimeout:-1});p.pollingInterval=500;
 try{
 const cfg=require('../deployment.json'),abi=require('../artifacts/NFTIoTFinalV2.json').abi;
 const fog=keys.loadWallet(path.join(runtime,'keys/fog.dpapi'),p),device=keys.loadWallet(path.join(runtime,'keys/device.dpapi')),doctor=keys.loadWallet(path.join(runtime,'keys/doctor.dpapi'));
 const c=new ethers.Contract(cfg.address,abi,fog),v=openVault({runtime,contract:c,chainId:cfg.chainId,codeHash:cfg.codeHash});
 await v.checkNetwork();if(!await c.hasAccess(cfg.patient,cfg.deviceId,cfg.doctor))throw Error('Patient consent required');
 const plain=measurement(),r=v.stage({patient:cfg.patient,doctor:cfg.doctor,deviceId:cfg.deviceId,plaintext:plain}),b=await p.getBlock('latest');
 const d={patient:cfg.patient,doctor:cfg.doctor,deviceId:cfg.deviceId,dataHash:r.dataHash,nonce:(await c.devices(cfg.deviceId)).nonce,deadline:b.timestamp+300,grantVersion:(await c.grants(cfg.deviceId,cfg.doctor)).version};
 const sig=await client.signData(device,c,d),receipt=await(await c.verifyAndSubmitData(d.patient,d.deviceId,d.doctor,d.dataHash,d.nonce,d.deadline,sig)).wait();
 await v.commit(r.id,receipt.hash);const ch=await v.challenge(r.id),recovered=await v.read({nonce:ch.nonce,signature:await doctor.signMessage(ch.message)});if(!recovered.equals(plain))throw Error('Roundtrip mismatch');
 const report={date:new Date().toISOString(),sensor:'SIMULATED_SENSOR',recordId:r.id,txHash:receipt.hash,block:receipt.blockNumber,formatVersion:2,automaticRotationPolicyDays:30,retrievalVerified:true};
 fs.writeFileSync(path.join(__dirname,'../rotating-ingestion-results.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
 }finally{p.destroy();}
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
