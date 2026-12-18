// Fresh V3 contract, separate role accounts, four colocated QBFT validators.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {ethers}=require('ethers'),keys=require('../ops/keyring.cjs'),client=require('../client/registry-v3.cjs');
const root=path.join(__dirname,'..'),out=path.join(root,'revision-load-results.json');
const report={started:new Date().toISOString(),protocol:'V3; 2 operations x 3 repeats x 3 concurrency levels x 16 transactions. Rotated order [1,4,8],[4,8,1],[8,1,4]. Separate patient, doctor, fog, admin. Eight synthetic devices. No encrypted storage in timed ledger path.',runs:[]};
const save=()=>fs.writeFileSync(out,JSON.stringify(report,null,2));const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){
 const p=new ethers.JsonRpcProvider('http://127.0.0.1:18700',undefined,{cacheTimeout:-1});p.pollingInterval=400;
 try{
  assert.equal((await p.getNetwork()).chainId,20261207n);report.network=await p.send('web3_clientVersion',[]);report.validators=await p.send('qbft_getValidatorsByBlockNumber',['latest']);assert.equal(report.validators.length,4);
  const admin=keys.loadWallet('C:/Users/merry/tmp/iomt-v3-20261207/keys/admin.dpapi',p),patient=ethers.Wallet.createRandom().connect(p),doctor=ethers.Wallet.createRandom().connect(p),fog=ethers.Wallet.createRandom().connect(p);
  const a=require('../artifacts/NFTIoTRegistryV3.json'); const c=await new ethers.ContractFactory(a.abi,a.bytecode,admin).deploy(admin.address,{gasPrice:0});await c.waitForDeployment();
  report.contract=await c.getAddress();report.sourceSHA256=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'contracts/NFTIoTRegistryV3.sol'))).digest('hex');
  report.roles={admin:admin.address,patient:patient.address,doctor:doctor.address,fog:fog.address};
  const tx=async promise=>assert.equal((await(await promise).wait()).status,1),now=async()=>Number((await p.getBlock('latest')).timestamp),zero={gasPrice:0},fid=client.newOpaqueId();
  await tx(c.registerPatient(patient.address,client.newOpaqueId(),zero));await tx(c.registerFog(fid,fog.address,zero));await tx(c.grantRole(await c.DOCTOR_ROLE(),doctor.address,zero));
  const devices=[];
  for(let i=0;i<8;i++){
   const wallet=ethers.Wallet.createRandom(),deviceId=client.newOpaqueId(),v={deviceId,fogId:fid,patient:patient.address,wallet:wallet.address,deadline:await now()+300};
   await tx(c.connect(fog).registerDevice(deviceId,fid,wallet.address,patient.address,v.deadline,await client.signEnrollment(wallet,c,v),zero));
   await tx(c.connect(patient).confirmDevice(deviceId,zero));await tx(c.connect(doctor).requestAccess(patient.address,deviceId,zero));await tx(c.connect(patient).approveAccess(doctor.address,deviceId,true,await now()+3600,zero));
   devices.push({wallet,deviceId,nonce:0,grantVersion:(await c.grants(deviceId,doctor.address)).version});
  }
  report.deviceIds=devices.map(d=>d.deviceId);save();console.log('V3 setup ready');
  const domain=await client.domain(c);
  for(const operation of ['identity','signed_digest']){
   const sender=operation==='identity'?admin:fog;let nonce=await p.getTransactionCount(sender.address,'pending');
   for(let repeat=1;repeat<=3;repeat++)for(const concurrency of [[1,4,8],[4,8,1],[8,1,4]][repeat-1]){
    const records=[],errors=[],addresses=Array.from({length:16},()=>({address:ethers.getAddress(ethers.hexlify(crypto.randomBytes(20))),id:client.newOpaqueId()}));
    const deadline=await now()+300;let index=0;const start=performance.now();
    await Promise.all(Array.from({length:concurrency},async(_,worker)=>{while(true){const i=index++;if(i>=16)break;const n=nonce++,t=performance.now();try{
     let sent;
     if(operation==='identity')sent=await c.registerPatient(addresses[i].address,addresses[i].id,{gasPrice:0,gasLimit:250000,nonce:n});
     else {const d=devices[worker],v={deviceId:d.deviceId,patient:patient.address,doctor:doctor.address,dataHash:ethers.keccak256(crypto.randomBytes(128)),nonce:d.nonce++,deadline,grantVersion:d.grantVersion},sig=await d.wallet.signTypedData(domain,client.dataTypes,v);
      sent=await c.connect(fog).verifyAndSubmitData(v.patient,v.deviceId,v.doctor,v.dataHash,v.nonce,v.deadline,sig,{gasPrice:0,gasLimit:200000,nonce:n});}
     const end=Date.now()+90000;let r;while(!(r=await p.getTransactionReceipt(sent.hash))){if(Date.now()>end)throw Error('receipt timeout');await sleep(400);}assert.equal(r.status,1);
     records.push({hash:r.hash,block:r.blockNumber,gas:r.gasUsed.toString(),ms:performance.now()-t,worker});
    }catch(e){errors.push(e.shortMessage||e.message);}}}));
    const wallMs=performance.now()-start;report.runs.push({operation,concurrency,repeat,count:16,success:records.length,wallMs,txPerSecond:records.length*1000/wallMs,errors,records});save();console.log(operation,concurrency,repeat,records.length+'/16');assert.equal(errors.length,0);
   }
  }
  report.finalDeviceNonces=[];for(const d of devices){const v=(await c.devices(d.deviceId)).nonce;assert.equal(v,BigInt(d.nonce));report.finalDeviceNonces.push(Number(v));}
  report.finished=new Date().toISOString();save();
 }finally{p.destroy();}
}
main().catch(e=>{report.error=e.shortMessage||e.message;save();console.error(report.error);process.exitCode=1;});
