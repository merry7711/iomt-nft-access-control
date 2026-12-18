const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{spawnSync}=require('child_process'),{ethers}=require('ethers'),keys=require('../ops/keyring.cjs');
const root=path.join(__dirname,'..'),runtime='C:/Users/merry/tmp/iomt-four-validator',report={started:new Date().toISOString(),environment:'4 Besu 25.7 validators on ONE Windows host; QBFT 2s; 384MiB heap each; not independent machines',tests:[],load:[],transactions:[]};
const output=path.join(root,'research-besu-results.json'),save=()=>fs.writeFileSync(output,JSON.stringify(report,null,2)),sleep=ms=>new Promise(r=>setTimeout(r,ms));
const providers=Array.from({length:4},(_,i)=>new ethers.JsonRpcProvider(`http://127.0.0.1:${18600+i}`,undefined,{cacheTimeout:-1}));providers.forEach(p=>p.pollingInterval=400);
async function until(fn,timeout=120000){const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await fn();if(v)return v;}catch(e){last=e.shortMessage||e.message;}await sleep(1000);}throw Error('Timeout '+(last||''));}
function node(action,index){const r=spawnSync('powershell.exe',['-NoProfile','-File',path.join(root,'ops/research-node.ps1'),'-Action',action,'-Index',String(index)],{stdio:'ignore',windowsHide:true,timeout:30000});if(r.status!==0)throw Error('Node lifecycle command failed');console.log(`Node ${index}: ${action}`);}
async function test(name,fn){try{const evidence=await fn();report.tests.push({name,pass:true,evidence});console.log('PASS '+name);save();}catch(e){report.tests.push({name,pass:false,error:e.shortMessage||e.message});save();throw e;}}
async function main(){const p=providers[0];await until(async()=>await p.getBlockNumber()>2);report.version=await p.send('web3_clientVersion',[]);assert.equal((await p.getNetwork()).chainId,20261118n);
 await test('four validators and connected peers',async()=>{const validators=await p.send('qbft_getValidatorsByBlockNumber',['latest']);assert.equal(validators.length,4);await until(async()=>Number(await p.send('net_peerCount',[]))===3);return {validators,peerCount:await p.send('net_peerCount',[])};});
 const admin=keys.loadWallet(path.join(runtime,'keys/admin.dpapi'),p),a=require('../artifacts/NFTIoTFinalV2.json'),source=fs.readFileSync(path.join(root,'contracts/NFTIoTFinalV2.sol'));
 report.sourceSHA256=crypto.createHash('sha256').update(source).digest('hex');
 const c=await new ethers.ContractFactory(a.abi,a.bytecode,admin).deploy(admin.address,{gasPrice:0,gasLimit:6000000});await c.waitForDeployment();report.contract=await c.getAddress();save();
 let nonce=await p.getTransactionCount(admin.address,'pending');
 async function submit(){const patient=ethers.Wallet.createRandom().address,opaque=ethers.hexlify(crypto.randomBytes(32)),n=nonce++,start=performance.now();const tx=await c.registerPatient(patient,opaque,{nonce:n,gasLimit:250000,gasPrice:0});const receipt=await until(()=>p.getTransactionReceipt(tx.hash),90000);assert.equal(receipt.status,1);return {hash:tx.hash,block:receipt.blockNumber,ms:performance.now()-start,gas:receipt.gasUsed.toString()};}
 await test('contract state mutation succeeds on four nodes',async()=>{const r=await submit();report.transactions.push(r);return r;});
 for(const concurrency of [1,4,8])for(let repeat=1;repeat<=3;repeat++){
  const count=16,items=[],errors=[],start=performance.now();let index=0;
  await Promise.all(Array.from({length:concurrency},async()=>{while(index++<count){try{items.push(await submit());}catch(e){errors.push(e.shortMessage||e.message);}}}));
  const elapsed=performance.now()-start,sorted=items.map(x=>x.ms).sort((a,b)=>a-b),q=f=>sorted[Math.max(0,Math.ceil(sorted.length*f)-1)];
  report.load.push({operation:'registerPatient',concurrency,repeat,count,success:items.length,errors,wallMs:elapsed,confirmedTxPerSecond:items.length/(elapsed/1000),medianMs:q(.5),p95Ms:q(.95),maxMs:sorted.at(-1),transactions:items});save();console.log(`LOAD c=${concurrency} repeat=${repeat} ${items.length}/${count}`);assert.equal(errors.length,0);
 }
 await test('one stopped validator preserves progress and transaction inclusion',async()=>{node('stop',3);const before=await p.getBlockNumber(),r=await submit();assert.ok(r.block>before);return {before,receipt:r};});
 await test('two stopped validators halt new commits in observation window',async()=>{node('stop',2);await sleep(8000);const before=await p.getBlockNumber();await sleep(14000);const after=await p.getBlockNumber();assert.equal(after,before);return {before,after,settleMs:8000,observationMs:14000};});
 await test('quorum restoration resumes commits',async()=>{const before=await p.getBlockNumber();node('start',2);await until(async()=>await p.getBlockNumber()>before,180000);return {before,after:await p.getBlockNumber(),transaction:await submit()};});
 await test('fourth validator rejoins and agrees on block hash',async()=>{node('start',3);const height=await p.getBlockNumber();await until(async()=>await providers[3].getBlockNumber()>=height,180000);const blocks=await Promise.all(providers.map(x=>x.getBlock(height)));assert.equal(new Set(blocks.map(b=>b.hash)).size,1);return {height,hash:blocks[0].hash};});
 report.finished=new Date().toISOString();save();
}
main().catch(e=>{report.fatal=e.shortMessage||e.message;save();console.error(report.fatal);process.exitCode=1;}).finally(()=>providers.forEach(p=>p.destroy()));
