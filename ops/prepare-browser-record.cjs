const fs=require('fs'),path=require('path'),{ethers}=require('ethers'),keys=require('./keyring.cjs'),client=require('../client/client.cjs'),{openVault}=require('../storage/open-vault.cjs'),{measurement}=require('../device/simulator.cjs');
const runtime=process.argv[2];if(!runtime)throw Error('Runtime required');
async function main(){const cfg=require('../deployment.json'),s=require('../browser-scenario.json'),p=new ethers.JsonRpcProvider(cfg.rpcUrl,undefined,{cacheTimeout:-1});p.pollingInterval=500;
 try{
 if(s.contract!==cfg.address||s.chainId!==cfg.chainId)throw Error('Scenario mismatch');
 const fog=keys.loadWallet(path.join(runtime,'keys/fog.dpapi'),p),device=keys.loadWallet(path.join(runtime,'keys/browser-patient-device.dpapi'));
 const c=new ethers.Contract(cfg.address,require('../artifacts/NFTIoTFinalV2.json').abi,fog),vault=openVault({runtime,contract:c,chainId:cfg.chainId,codeHash:cfg.codeHash});
 await vault.checkNetwork();if(!await c.hasAccess(s.patient,s.deviceId,s.doctor))throw Error('Patient must approve in MetaMask first; consent was not changed');
 const r=vault.stage({patient:s.patient,deviceId:s.deviceId,doctor:s.doctor,plaintext:measurement()}),d={patient:s.patient,deviceId:s.deviceId,doctor:s.doctor,dataHash:r.dataHash,nonce:(await c.devices(s.deviceId)).nonce,grantVersion:(await c.grants(s.deviceId,s.doctor)).version,deadline:(await p.getBlock('latest')).timestamp+300};
 const sig=await client.signData(device,c,d),receipt=await(await c.verifyAndSubmitData(d.patient,d.deviceId,d.doctor,d.dataHash,d.nonce,d.deadline,sig)).wait();await vault.commit(r.id,receipt.hash);
 const out={...s,id:r.id,dataHash:r.dataHash,txHash:receipt.hash,block:receipt.blockNumber,clinicalUse:false};fs.writeFileSync(path.join(__dirname,'../browser-record.json'),JSON.stringify(out,null,2));console.log(JSON.stringify(out));
 }finally{p.destroy();}}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
