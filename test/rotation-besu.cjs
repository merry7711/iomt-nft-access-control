const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict');
const {ethers}=require('ethers'),{StorageKeys}=require('../ops/storage-keys.cjs'),{Vault}=require('../storage/vault.cjs'),keys=require('../ops/keyring.cjs'),client=require('../client/client.cjs');
const root=path.join(__dirname,'..'),runtime=process.argv[2];if(!runtime)throw Error('Runtime required');
const results=[],receipts=[];
async function main(){
 const p=new ethers.JsonRpcProvider('http://127.0.0.1:18545',undefined,{cacheTimeout:-1});p.pollingInterval=500;
 try{
 const cfg=require('../deployment.json'),abi=require('../artifacts/NFTIoTFinalV2.json').abi;
 assert.equal((await p.getNetwork()).chainId,BigInt(cfg.chainId));assert.equal(ethers.keccak256(await p.getCode(cfg.address)),cfg.codeHash);
 const w={};for(const n of ['patient','doctor','device','fog'])w[n]=keys.loadWallet(path.join(runtime,'keys',n+'.dpapi'),p);
 const c=new ethers.Contract(cfg.address,abi,w.patient),now=async()=>Number((await p.send('eth_getBlockByNumber',['latest',false])).timestamp);
 async function tx(promise){const r=await(await promise).wait();assert.equal(r.status,1);receipts.push({hash:r.hash,block:r.blockNumber});return r;}
 await tx(c.approveAccess(w.doctor.address,cfg.deviceId,true,await now()+3600));
 let clock=Date.now();const directory=path.join(runtime,'keys','rotation-test-'+crypto.randomBytes(6).toString('hex'));
 const options={directory,legacyFile:path.join(runtime,'keys/storage-v1.dpapi'),rotationMs:1000,clock:()=>clock};
 const store=new StorageKeys(options),vaultOptions={directory:path.join(runtime,'records'),keyStore:store,contract:c,chainId:cfg.chainId,codeHash:cfg.codeHash};
 const vault=new Vault(vaultOptions),plain=Buffer.from('SIMULATED_SENSOR; rotation test; no clinical data');
 const read=async(r,v=vault)=>{const ch=await v.challenge(r.id);return v.read({nonce:ch.nonce,signature:await w.doctor.signMessage(ch.message)});};
 async function record(){const r=vault.stage({patient:cfg.patient,deviceId:cfg.deviceId,doctor:cfg.doctor,plaintext:plain});const d={deviceId:cfg.deviceId,patient:cfg.patient,doctor:cfg.doctor,dataHash:r.dataHash,nonce:(await c.devices(cfg.deviceId)).nonce,deadline:await now()+300,grantVersion:(await c.grants(cfg.deviceId,cfg.doctor)).version};const sig=await client.signData(w.device,c,d);const receipt=await tx(c.connect(w.fog).verifyAndSubmitData(d.patient,d.deviceId,d.doctor,d.dataHash,d.nonce,d.deadline,sig));await vault.commit(r.id,receipt.hash);return r;}
 async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
 const first=await record(),firstBytes=fs.readFileSync(vault.file(first.id)),id1=store.state().active;
 await test('version 2 record decrypts after chain commit',async()=>assert.deepEqual(await read(first),plain));
 await test('rotation not due retains current key',()=>{const k=store.current();assert.equal(k.id,id1);k.key.fill(0);});
 clock+=1001;const second=await record(),id2=store.state().active;
 await test('due rotation generates distinct key for next write',()=>assert.notEqual(id1,id2));
 await test('old ciphertext and on-chain digest stay unchanged',()=>assert.deepEqual(fs.readFileSync(vault.file(first.id)),firstBytes));
 await test('old and new records decrypt after DPAPI reload',async()=>{const v=new Vault({...vaultOptions,keyStore:new StorageKeys(options)});assert.deepEqual(await read(first,v),plain);assert.deepEqual(await read(second,v),plain);});
 const pilot=require('../pilot-results.json'),legacyTx=pilot.transactions.find(t=>t.label==='signed simulated record').hash;
 const legacyFile=fs.readdirSync(vault.dir).find(f=>f.endsWith('.json')&&JSON.parse(fs.readFileSync(path.join(vault.dir,f))).txHash===legacyTx);
 await test('legacy version 1 record remains readable',async()=>{assert.ok(legacyFile);const data=await read({id:legacyFile.slice(0,-5)});assert.equal(JSON.parse(data).source,'SIMULATED_SENSOR');});
 await test('unknown key rejected',()=>assert.throws(()=>store.get('0'.repeat(32)),/Unknown storage key/));
 await test('key rotation lock prevents second writer',()=>{const f=path.join(directory,'rotation.lock');fs.writeFileSync(f,'',{flag:'wx'});try{assert.throws(()=>store.current(),/rotation locked/);}finally{fs.unlinkSync(f);}});
 await test('clock rollback refuses new writes',()=>{clock-=2000;try{assert.throws(()=>store.current(),/Clock rollback/);}finally{clock+=2000;}});
 await test('missing historical key fails closed',async()=>{const f=store.file(id1),backup=f+'.test-backup';fs.renameSync(f,backup);try{await assert.rejects(()=>read(first),/DPAPI key operation failed/);}finally{fs.renameSync(backup,f);}});
 await test('modified key ID fails chain integrity verification',async()=>{const file=vault.file(first.id),r=JSON.parse(firstBytes);r.envelope.meta.keyId=id2;fs.writeFileSync(file,JSON.stringify(r));try{await assert.rejects(()=>read(first),/No matching data event/);}finally{fs.writeFileSync(file,firstBytes);}});
 // Initialize the real 30-day, rotate-on-write store separately from the injected-clock test store.
 const live=new StorageKeys({directory:path.join(runtime,'keys/storage-versions'),legacyFile:options.legacyFile});const k=live.current();k.key.fill(0);
 }finally{fs.writeFileSync(path.join(root,'rotation-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Actual Besu receipts; synthetic data; rotation clock injected, not 30 days elapsed',tests:results,receipts},null,2));p.destroy();}
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
