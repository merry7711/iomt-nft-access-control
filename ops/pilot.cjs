const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {ethers}=require('ethers'),solc=require('solc');
const keyring=require('./keyring.cjs'),client=require('../client/client.cjs'),{Vault}=require('../storage/vault.cjs'),{measurement}=require('../device/simulator.cjs');
const root=path.join(__dirname,'..'),runtime=path.resolve(process.argv[2]||'');
if(!process.argv[2])throw Error('Runtime directory required');
const results=[],transactions=[];
function check(value,reason){if(!value)throw Error(reason);}
async function main(){
 const p=new ethers.JsonRpcProvider('http://127.0.0.1:18545',undefined,{cacheTimeout:-1});p.pollingInterval=500;
 const version=await p.send('web3_clientVersion',[]);check(version.includes('besu/v25.7.0'),'Not expected Besu');
 const chainId=(await p.getNetwork()).chainId;check(chainId===20261117n,'Wrong network');
 const validators=await p.send('qbft_getValidatorsByBlockNumber',['latest']);check(validators.length===1,'Expected single validator pilot');
 const w={};for(const n of ['admin','patient','doctor','fog','device'])w[n]=keyring.loadWallet(path.join(runtime,'keys',n+'.dpapi'),p);
 const source=fs.readFileSync(path.join(root,'contracts/NFTIoTFinalV2.sol'),'utf8');
 const input={language:'Solidity',sources:{'NFTIoTFinalV2.sol':{content:source}},settings:{optimizer:{enabled:true,runs:1000},evmVersion:'paris',outputSelection:{'*':{'*':['abi','evm.bytecode']}}}};
 const compiled=JSON.parse(solc.compile(JSON.stringify(input),{import:n=>({contents:fs.readFileSync(require.resolve(n),'utf8')})}));
 check(!compiled.errors?.some(e=>e.severity==='error'),JSON.stringify(compiled.errors));
 const a=compiled.contracts['NFTIoTFinalV2.sol'].NFTIoTFinalV2;
 fs.writeFileSync(path.join(root,'artifacts/NFTIoTFinalV2.json'),JSON.stringify({abi:a.abi,bytecode:'0x'+a.evm.bytecode.object},null,2));
 async function tx(label,promise){const t0=performance.now();const t=await promise,r=await t.wait();check(r.status===1,'Transaction failed '+label);transactions.push({label,hash:r.hash,block:r.blockNumber,gasUsed:r.gasUsed.toString(),receiptWaitMs:Math.round(performance.now()-t0)});console.log(label);return r;}
 const c=await new ethers.ContractFactory(a.abi,a.evm.bytecode.object,w.admin).deploy(w.admin.address,{gasPrice:0});
 await tx('deploy',Promise.resolve(c.deploymentTransaction()));await c.waitForDeployment();
 const fid=ethers.id('PILOT_FOG'),did=ethers.id('PILOT_SYNTHETIC_SENSOR');
 const now=async()=>Number((await p.send('eth_getBlockByNumber',['latest',false])).timestamp);
 await tx('register patient',c.registerPatient(w.patient.address,client.newOpaqueId()));
 await tx('register fog',c.registerFog(fid,w.fog.address));
 await tx('grant doctor',c.grantRole(await c.DOCTOR_ROLE(),w.doctor.address));
 const e={deviceId:did,fogId:fid,wallet:w.device.address,patient:w.patient.address,deadline:await now()+300};
 await tx('device signed enrollment',c.connect(w.fog).registerDevice(did,fid,e.wallet,e.patient,e.deadline,await client.signEnrollment(w.device,c,e)));
 await tx('patient confirms device',c.connect(w.patient).confirmDevice(did));
 await tx('doctor requests',c.connect(w.doctor).requestAccess(w.patient.address,did));
 const approve=()=>c.connect(w.patient).approveAccess(w.doctor.address,did,true,Math.floor(Date.now()/1000)+3600);
 await tx('patient approves',approve());
 const keyFile=path.join(runtime,'keys/storage-v1.dpapi');if(!fs.existsSync(keyFile))keyring.seal(keyFile,crypto.randomBytes(32));
 const key=keyring.open(keyFile),codeHash=ethers.keccak256(await p.getCode(await c.getAddress()));
 const vault=new Vault({directory:path.join(runtime,'records'),key,contract:c,chainId,codeHash});key.fill(0);
 const plaintext=measurement(),record=vault.stage({patient:w.patient.address,deviceId:did,doctor:w.doctor.address,plaintext});
 const d={deviceId:did,patient:w.patient.address,doctor:w.doctor.address,dataHash:record.dataHash,nonce:(await c.devices(did)).nonce,deadline:await now()+300,grantVersion:(await c.grants(did,w.doctor.address)).version};
 const signature=await client.signData(w.device,c,d);
 const submit=(data,sig)=>c.connect(w.fog).verifyAndSubmitData(data.patient,data.deviceId,data.doctor,data.dataHash,data.nonce,data.deadline,sig);
 const receipt=await tx('signed simulated record',submit(d,signature));await vault.commit(record.id,receipt.hash);
 const read=async(wallet=w.doctor,instance=vault)=>{const ch=await instance.challenge(record.id);return instance.read({nonce:ch.nonce,signature:await wallet.signMessage(ch.message)});};
 async function test(name,fn){try{await fn();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,error:e.shortMessage||e.message});console.log('FAIL '+name);}}
 async function denied(fn,expected='Access denied'){let failed=false;try{await fn();}catch(e){check((e.reason||e.message).includes(expected),'Unexpected error: '+(e.reason||e.message));failed=true;}check(failed,'Expected denial');}
 await test('authorized encrypted record recovered',async()=>check((await read()).equals(plaintext),'Mismatch'));
 await test('wrong account denied',()=>denied(()=>read(w.patient),'Wrong reader'));
 await test('ciphertext contains no plaintext',async()=>check(!fs.readFileSync(vault.file(record.id),'utf8').includes(plaintext.toString()),'Plaintext on disk'));
 await test('DPAPI reopen after process context reload',async()=>{const reopened=new Vault({directory:path.join(runtime,'records'),key:keyring.open(keyFile),contract:c,chainId,codeHash});check((await read(w.doctor,reopened)).equals(plaintext),'Reload mismatch');});
 const options={directory:path.join(runtime,'records'),key:vault.key,contract:c,chainId,codeHash};
 const currentData=async(patch={})=>({...d,nonce:(await c.devices(did)).nonce,deadline:await now()+300,grantVersion:(await c.grants(did,w.doctor.address)).version,...patch});
 const staticSubmit=(v,sig)=>c.connect(w.fog).verifyAndSubmitData.staticCall(v.patient,v.deviceId,v.doctor,v.dataHash,v.nonce,v.deadline,sig);
 await test('forged device signature rejected',async()=>{const v=await currentData(),sig=await client.signData(w.doctor,c,v);await denied(()=>staticSubmit(v,sig),'Invalid device signature');});
 await test('changed signed hash rejected',async()=>{const v=await currentData(),sig=await client.signData(w.device,c,v);await denied(()=>staticSubmit({...v,dataHash:ethers.id('tampered')},sig),'Invalid device signature');});
 await test('signature for different chain rejected',async()=>{const v=await currentData(),sig=await w.device.signTypedData({...await client.domain(c),chainId:999999},client.dataTypes,v);await denied(()=>staticSubmit(v,sig),'Invalid device signature');});
 await test('expired device message rejected',async()=>{const v=await currentData({deadline:await now()-1}),sig=await client.signData(w.device,c,v);await denied(()=>staticSubmit(v,sig),'Invalid deadline');});
 await test('single use doctor challenge enforced',async()=>{const ch=await vault.challenge(record.id),sig=await w.doctor.signMessage(ch.message);await vault.read({nonce:ch.nonce,signature:sig});await denied(()=>vault.read({nonce:ch.nonce,signature:sig}),'Invalid challenge');});
 await test('expired doctor challenge denied using injected clock',async()=>{let clock=Date.now();const v=new Vault({...options,clock:()=>clock}),ch=await v.challenge(record.id),sig=await w.doctor.signMessage(ch.message);clock+=61000;await denied(()=>v.read({nonce:ch.nonce,signature:sig}),'Invalid challenge');});
 await test('tampered encrypted file rejected',async()=>{const file=vault.file(record.id),original=fs.readFileSync(file);try{const r=JSON.parse(original);r.envelope.ciphertext=Buffer.from('tampered').toString('base64');fs.writeFileSync(file,JSON.stringify(r));await denied(()=>read(),'No matching data event');}finally{fs.writeFileSync(file,original);}});
 await test('wrong storage key rejected by authenticated encryption',async()=>{await denied(()=>read(w.doctor,new Vault({...options,key:crypto.randomBytes(32)})),'authenticate');});
 await test('wrong chain rejected by vault',()=>denied(()=>read(w.doctor,new Vault({...options,chainId:999999})),'Wrong network'));
 await test('wrong code hash rejected by vault',()=>denied(()=>read(w.doctor,new Vault({...options,codeHash:ethers.ZeroHash})),'Wrong contract code'));
 await test('RPC error fails closed with injected transport failure',async()=>{const v=new Vault(options);v.provider=()=>({send:async()=>{throw Error('Injected RPC unavailable');}});await denied(()=>read(w.doctor,v),'Injected RPC unavailable');});
 await test('DPAPI modified key copy rejected',async()=>{const copy=path.join(runtime,'keys/tamper-test.dpapi'),bytes=fs.readFileSync(keyFile);bytes[Math.floor(bytes.length/2)]^=1;try{fs.writeFileSync(copy,bytes,{flag:'wx'});await denied(async()=>keyring.open(copy),'DPAPI key operation failed');}finally{if(fs.existsSync(copy))fs.unlinkSync(copy);}});
 await test('failed commit rename preserves staged record',async()=>{const r=vault.stage({patient:w.patient.address,deviceId:did,doctor:w.doctor.address,plaintext}),v=await currentData({dataHash:r.dataHash}),sig=await client.signData(w.device,c,v),receipt=await tx('record for commit recovery',submit(v,sig));const originalRename=fs.renameSync;try{fs.renameSync=()=>{throw Error('Injected rename failure');};await denied(()=>vault.commit(r.id,receipt.hash),'Injected rename failure');}finally{fs.renameSync=originalRename;}check(JSON.parse(fs.readFileSync(vault.file(r.id))).txHash===null,'Staged file changed');await vault.commit(r.id,receipt.hash);check(JSON.parse(fs.readFileSync(vault.file(r.id))).txHash===receipt.hash,'Recovery failed');check(!fs.readdirSync(vault.dir).some(n=>n.startsWith(r.id)&&n.endsWith('.tmp')),'Temporary file leaked');});
 await tx('revoke doctor role',c.revokeRole(await c.DOCTOR_ROLE(),w.doctor.address));
 await test('role revocation blocks file',()=>denied(()=>read()));
 await tx('regrant doctor role',c.grantRole(await c.DOCTOR_ROLE(),w.doctor.address));
 await test('role regrant does not restore file access',()=>denied(()=>read()));
 await tx('patient renews consent',approve());
 await test('renewed patient consent restores file',async()=>check((await read()).equals(plaintext),'Recovery failed'));
 await test('replayed device message rejected on Besu',()=>denied(()=>c.connect(w.fog).verifyAndSubmitData.staticCall(d.patient,d.deviceId,d.doctor,d.dataHash,d.nonce,d.deadline,signature),'Invalid hash or nonce'));
 await tx('patient revokes consent',c.connect(w.patient).approveAccess(w.doctor.address,did,false,0));
 await test('patient revoke blocks file',()=>denied(()=>read()));
 // Leave valid test consent for read-only browser verification, not a real patient.
 await tx('restore synthetic demo consent',approve());
 await tx('short consent for real clock expiry',c.connect(w.patient).approveAccess(w.doctor.address,did,true,await now()+8));
 const expiry=Number((await c.grants(did,w.doctor.address)).expiresAt),waitLimit=Date.now()+30000;
 while(await now()<expiry){check(Date.now()<waitLimit,'Blocks stopped before expiry');await new Promise(resolve=>setTimeout(resolve,500));}
 await test('real Besu block time expiry blocks stored record',()=>denied(()=>read()));
 await tx('restore consent after expiry test',approve());
 const deployment={networkLabel:'Besu 25.7.0 / QBFT / 1 validator / SYNTHETIC',chainId:chainId.toString(),rpcUrl:'http://127.0.0.1:18545',address:await c.getAddress(),codeHash,patient:w.patient.address,doctor:w.doctor.address,deviceId:did,sensor:'SIMULATED_SENSOR'};
 fs.writeFileSync(path.join(root,'deployment.json'),JSON.stringify(deployment,null,2));
 const report={date:new Date().toISOString(),network:version,consensus:'QBFT',validators:validators.length,sensor:'SIMULATED_SENSOR',clinicalUse:false,sourceSHA256:crypto.createHash('sha256').update(source).digest('hex'),tests:results,transactions,limitation:'Single-node smoke test, not load benchmark, BFT test or real sensor test. Timings start after promise construction and are not full end-to-end latency.'};
 fs.writeFileSync(path.join(root,'pilot-results.json'),JSON.stringify(report,null,2));check(results.every(r=>r.pass),'Pilot failures');p.destroy();
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
