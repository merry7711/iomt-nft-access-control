// Component microbenchmark. Not a sustained live gateway or maximum-capacity test.
// Actual Vault.stage encrypt/hash/write path; local signature verification measured
// separately. Device signing and chain RPC/receipt are outside measured components.
const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),os=require('os');
const {ethers}=require('ethers'),{Vault}=require('../storage/vault.cjs'),client=require('../client/registry-v3.cjs');
const root=path.join(__dirname,'..'),out=path.join(root,'fog-components-results.json');
const report={started:new Date().toISOString(),protocol:'Serial local component microbenchmark; actual Vault.stage AES-256-GCM+Keccak+JSON file write and verifyTypedData separately; 1 KiB synthetic plaintext; 32 records/device/repeat; device count 1,8,32; 3 rotated repeats. Signing, RPC, transport, queue waiting, commit fsync and chain consensus excluded. No capacity or live gateway throughput claim.',environment:{node:process.version,platform:process.platform,cpu:os.cpus()[0].model,logicalCPUs:os.cpus().length,totalMemoryBytes:os.totalmem()},runs:[],checks:[]};
const save=()=>fs.writeFileSync(out,JSON.stringify(report,null,2));
async function main(){
 const runtime=fs.mkdtempSync('C:/Users/merry/tmp/iomt-fog-components-');
 const patient=ethers.Wallet.createRandom().address,doctor=ethers.Wallet.createRandom().address,domain={name:'NFTIoTRegistryV3',version:'3',chainId:20261207,verifyingContract:ethers.Wallet.createRandom().address};
 const plain=Buffer.alloc(1024,65),devices=Array.from({length:32},()=>({wallet:ethers.Wallet.createRandom(),id:client.newOpaqueId()}));
 const vault=new Vault({directory:runtime,key:crypto.randomBytes(32),contract:{},chainId:20261207,codeHash:ethers.ZeroHash});
 const verify=(d,v,s)=>{if(ethers.verifyTypedData(domain,client.dataTypes,v,s).toLowerCase()!==d.wallet.address.toLowerCase())throw Error('Invalid device signature');};
 const one=async(d,nonce)=>{const rec=vault.stage({patient,deviceId:d.id,doctor,plaintext:plain}),v={deviceId:d.id,patient,doctor,dataHash:rec.dataHash,nonce,deadline:2000000000,grantVersion:1};return {v,s:await d.wallet.signTypedData(domain,client.dataTypes,v)};};
 const fixture=await one(devices[0],0);verify(devices[0],fixture.v,fixture.s);report.checks.push('valid signature accepted');
 assert.throws(()=>verify(devices[1],fixture.v,fixture.s));report.checks.push('wrong device key rejected');
 assert.throws(()=>verify(devices[0],{...fixture.v,dataHash:ethers.ZeroHash},fixture.s));report.checks.push('modified hash rejected');
 for(let i=0;i<20;i++){const x=await one(devices[0],i);verify(devices[0],x.v,x.s);}
 for(let repeat=1;repeat<=3;repeat++)for(const count of [[1,8,32],[8,32,1],[32,1,8]][repeat-1]){
  const records=[],rssStart=process.memoryUsage().rss;let rssMax=rssStart;
  const stageCpuStart=process.cpuUsage(),stageStart=performance.now();
  for(let i=0;i<count*32;i++){
   const d=devices[i%count],t=performance.now(),rec=vault.stage({patient,deviceId:d.id,doctor,plaintext:plain});
   const stageMs=performance.now()-t;records.push({device:i%count,stageMs,v:{deviceId:d.id,patient,doctor,dataHash:rec.dataHash,nonce:i,deadline:2000000000,grantVersion:1}});rssMax=Math.max(rssMax,process.memoryUsage().rss);
  }
  const stageWallMs=performance.now()-stageStart,stageCpu=process.cpuUsage(stageCpuStart);
  for(const r of records)r.s=await devices[r.device].wallet.signTypedData(domain,client.dataTypes,r.v);
  const verifyCpuStart=process.cpuUsage(),verifyStart=performance.now();
  for(const r of records){const t=performance.now();verify(devices[r.device],r.v,r.s);r.verifyMs=performance.now()-t;rssMax=Math.max(rssMax,process.memoryUsage().rss);delete r.s;delete r.v;}
  const verifyWallMs=performance.now()-verifyStart,verifyCpu=process.cpuUsage(verifyCpuStart);
  report.runs.push({devices:count,repeat,count:records.length,stageWallMs,verifyWallMs,stageCpuMs:(stageCpu.user+stageCpu.system)/1000,verifyCpuMs:(verifyCpu.user+verifyCpu.system)/1000,rssStartBytes:rssStart,rssMaxBytes:rssMax,records});save();console.log('FOG components',count,repeat,records.length);
 }
 report.finished=new Date().toISOString();save();
}
main().catch(e=>{report.error=e.message;save();console.error(e);process.exitCode=1;});
