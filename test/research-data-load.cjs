const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{ethers}=require('ethers'),keys=require('../ops/keyring.cjs'),client=require('../client/client.cjs');
const root=path.join(__dirname,'..'),report={date:new Date().toISOString(),scope:'Four colocated QBFT validators; signed synthetic digests, no sensor IO or encrypted file storage in timed path; one benchmark account holds patient/doctor/fog roles for repeatability, not production role separation',runs:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function main(){const p=new ethers.JsonRpcProvider('http://127.0.0.1:18600',undefined,{cacheTimeout:-1});p.pollingInterval=400;try{
 const end=Date.now()+120000;while(true){try{assert.equal((await p.getNetwork()).chainId,20261118n);if(await p.getBlockNumber()>0)break;}catch{}if(Date.now()>end)throw Error('Not ready');await sleep(1500);}
 const w=keys.loadWallet('C:/Users/merry/tmp/iomt-four-validator/keys/admin.dpapi',p),c=new ethers.Contract(require('../research-besu-results.json').contract,require('../artifacts/NFTIoTFinalV2.json').abi,w),device=ethers.Wallet.createRandom(),did=ethers.hexlify(crypto.randomBytes(32)),fid=ethers.hexlify(crypto.randomBytes(32)),tx=async x=>assert.equal((await(await x).wait()).status,1),now=async()=>Number((await p.getBlock('latest')).timestamp);
 if((await c.patients(w.address)).tokenId===0n)await tx(c.registerPatient(w.address,client.newOpaqueId(),{gasPrice:0}));
 await tx(c.registerFog(fid,w.address,{gasPrice:0}));await tx(c.grantRole(await c.DOCTOR_ROLE(),w.address,{gasPrice:0}));
 const e={deviceId:did,fogId:fid,patient:w.address,wallet:device.address,deadline:await now()+300};await tx(c.registerDevice(did,fid,e.wallet,e.patient,e.deadline,await client.signEnrollment(device,c,e),{gasPrice:0}));await tx(c.confirmDevice(did,{gasPrice:0}));await tx(c.requestAccess(w.address,did,{gasPrice:0}));await tx(c.approveAccess(w.address,did,true,await now()+3600,{gasPrice:0}));
 let nonce=await p.getTransactionCount(w.address,'pending'),dn=0;const version=(await c.grants(did,w.address)).version,domain=await client.domain(c);
 for(const concurrency of [1,4,8])for(let repeat=1;repeat<=3;repeat++){
  const records=[],errors=[],start=performance.now();let index=0;const deadline=await now()+300;
  await Promise.all(Array.from({length:concurrency},async()=>{while(index++<16){const n=nonce++,deviceNonce=dn++,t=performance.now();try{
   const v={deviceId:did,patient:w.address,doctor:w.address,dataHash:ethers.keccak256(crypto.randomBytes(128)),nonce:deviceNonce,deadline,grantVersion:version},sig=await device.signTypedData(domain,client.dataTypes,v);
   const transaction=await c.verifyAndSubmitData(v.patient,v.deviceId,v.doctor,v.dataHash,v.nonce,v.deadline,sig,{gasPrice:0,gasLimit:180000,nonce:n});const limit=Date.now()+90000;let r;while(!(r=await p.getTransactionReceipt(transaction.hash))){if(Date.now()>limit)throw Error('Receipt timeout');await sleep(400);}assert.equal(r.status,1);records.push({hash:r.hash,block:r.blockNumber,gas:r.gasUsed.toString(),ms:performance.now()-t});
  }catch(e){errors.push(e.shortMessage||e.message);}}}));
  const wallMs=performance.now()-start,sorted=records.map(x=>x.ms).sort((a,b)=>a-b);report.runs.push({concurrency,repeat,count:16,success:records.length,errors,wallMs,confirmedTxPerSecond:records.length/(wallMs/1000),medianMs:sorted[Math.ceil(sorted.length*.5)-1],p95Ms:sorted[Math.ceil(sorted.length*.95)-1],records});fs.writeFileSync(path.join(root,'research-data-load-results.json'),JSON.stringify(report,null,2));console.log(`DATA ${concurrency}/${repeat}: ${records.length}/16`);assert.equal(errors.length,0);
 }
 report.finalDeviceNonce=(await c.devices(did)).nonce.toString();assert.equal(report.finalDeviceNonce,'144');report.finished=new Date().toISOString();fs.writeFileSync(path.join(root,'research-data-load-results.json'),JSON.stringify(report,null,2));
 }finally{p.destroy();}}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
