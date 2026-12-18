const fs=require('fs'),os=require('os'),path=require('path'),http=require('http'),assert=require('assert/strict'),{ethers}=require('ethers'),keys=require('../ops/keyring.cjs'),{createVaultAPI}=require('../web/vault-api.cjs');
const root=path.join(__dirname,'..'),runtime=process.argv[2],results=[];if(!runtime)throw Error('Runtime required');
async function main(){
 const cfg=require('../deployment.json'),p=new ethers.JsonRpcProvider(cfg.rpcUrl,undefined,{cacheTimeout:-1});p.pollingInterval=500;
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'iomt-http-test-'));let server,c,approved=false;
 try{
 assert.equal((await p.getNetwork()).chainId,20261117n);assert.equal(ethers.keccak256(await p.getCode(cfg.address)),cfg.codeHash);
 const patient=keys.loadWallet(path.join(runtime,'keys/patient.dpapi'),p),doctor=keys.loadWallet(path.join(runtime,'keys/doctor.dpapi'));
 c=new ethers.Contract(cfg.address,require('../artifacts/NFTIoTFinalV2.json').abi,patient);
 const txHash=require('../pilot-results.json').transactions.find(x=>x.label==='signed simulated record').hash;
 const filename=fs.readdirSync(path.join(runtime,'records')).find(n=>n.endsWith('.json')&&JSON.parse(fs.readFileSync(path.join(runtime,'records',n))).txHash===txHash);assert.ok(filename);
 fs.mkdirSync(path.join(temp,'artifacts'));fs.copyFileSync(path.join(root,'artifacts/NFTIoTFinalV2.json'),path.join(temp,'artifacts/NFTIoTFinalV2.json'));
 fs.writeFileSync(path.join(temp,'deployment.json'),JSON.stringify(cfg));const scenario={patient:cfg.patient,doctor:cfg.doctor,deviceId:cfg.deviceId,contract:cfg.address,chainId:cfg.chainId};
 fs.writeFileSync(path.join(temp,'browser-scenario.json'),JSON.stringify(scenario));fs.writeFileSync(path.join(temp,'browser-record.json'),JSON.stringify({...scenario,id:filename.slice(0,-5)}));
 const api=createVaultAPI({root:temp,runtime});server=http.createServer((req,res)=>void api(req,res));await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const call=(route,data={},origin='http://127.0.0.1:8787')=>new Promise((resolve,reject)=>{const req=http.request({host:'127.0.0.1',port:server.address().port,path:route,method:'POST',headers:{Host:'127.0.0.1:8787',Origin:origin,'Content-Type':'application/json'}},res=>{let s='';res.on('data',b=>s+=b);res.on('end',()=>resolve({status:res.statusCode,body:JSON.parse(s)}));});req.on('error',reject);req.end(JSON.stringify(data));});
 async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
 const tx=async x=>assert.equal((await(await x).wait()).status,1);
 await test('foreign origin blocked',async()=>assert.equal((await call('/api/record',{},'https://example.com')).status,403));
 await tx(c.approveAccess(cfg.doctor,cfg.deviceId,true,(await p.getBlock('latest')).timestamp+300));approved=true;
 const ch=(await call('/api/challenge')).body,sig=await doctor.signMessage(ch.message);
 await test('signed authorized HTTP retrieval returns synthetic data',async()=>{const r=await call('/api/read',{nonce:ch.nonce,signature:sig});assert.equal(r.status,200);assert.equal(r.body.data.source,'SIMULATED_SENSOR');});
 await test('HTTP signature replay denied',async()=>assert.equal((await call('/api/read',{nonce:ch.nonce,signature:sig})).status,403));
 await test('wrong signer denied over HTTP',async()=>{const ch=(await call('/api/challenge')).body;assert.equal((await call('/api/read',{nonce:ch.nonce,signature:await patient.signMessage(ch.message)})).status,403);});
 const pending=(await call('/api/challenge')).body,pendingSig=await doctor.signMessage(pending.message);
 await tx(c.approveAccess(cfg.doctor,cfg.deviceId,false,0));approved=false;
 await test('revocation between challenge and read blocks HTTP data',async()=>assert.equal((await call('/api/read',{nonce:pending.nonce,signature:pendingSig})).status,403));
 await test('revoked consent blocks new challenges',async()=>assert.equal((await call('/api/challenge')).status,403));
 await test('invalid signature body rejected',async()=>assert.equal((await call('/api/read',{nonce:'bad',signature:'bad'})).status,400));
 }finally{
  if(approved&&c)await(await c.approveAccess(cfg.doctor,cfg.deviceId,false,0)).wait();
  if(server)await new Promise(r=>server.close(r));p.destroy();
  fs.writeFileSync(path.join(root,'vault-http-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Isolated loopback HTTP fixture, actual Besu and DPAPI test doctor; not browser MetaMask retrieval',tests:results},null,2));
  // Retain small public fixture for diagnostics; no private keys copied.
 }
}
main().then(()=>process.exit(0)).catch(e=>{console.error(e.shortMessage||e.message);process.exit(1);});
