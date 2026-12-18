const fs=require('fs'),path=require('path'),{ethers}=require('ethers'),{openVault}=require('../storage/open-vault.cjs');
function createVaultAPI({root,runtime}){
 const cfg=JSON.parse(fs.readFileSync(path.join(root,'deployment.json'))),provider=new ethers.JsonRpcProvider(cfg.rpcUrl,undefined,{cacheTimeout:-1});
 const contract=new ethers.Contract(cfg.address,JSON.parse(fs.readFileSync(path.join(root,'artifacts/NFTIoTFinalV2.json'))).abi,provider);
 const vault=openVault({runtime,contract,chainId:cfg.chainId,codeHash:cfg.codeHash});
 let requests=0,windowStart=Date.now(),inflight=0;
 const send=(res,status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));};
 function record(){
  const s=JSON.parse(fs.readFileSync(path.join(root,'browser-scenario.json')));
  if(s.contract.toLowerCase()!==cfg.address.toLowerCase()||s.chainId!==cfg.chainId)throw Error('Scenario mismatch');
  const file=path.join(root,'browser-record.json');
  if(!fs.existsSync(file))return {scenario:s,record:null};
  const r=JSON.parse(fs.readFileSync(file));
  if(r.contract!==s.contract||r.deviceId!==s.deviceId||r.doctor!==s.doctor||r.patient!==s.patient)throw Error('Record mismatch');
  vault.file(r.id);return {scenario:s,record:r};
 }
 async function body(req){let bytes=0,chunks=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>4096)throw Error('Body too large');chunks.push(chunk);}return JSON.parse(Buffer.concat(chunks).toString());}
 return async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:8787'||req.headers.origin!=='http://127.0.0.1:8787')return send(res,403,{error:'Origin denied'});
  if(req.method!=='POST'||req.headers['content-type']!=='application/json')return send(res,405,{error:'JSON POST required'});
  if(Date.now()-windowStart>60000){windowStart=Date.now();requests=0;}
  if(++requests>30||inflight>=4)return send(res,429,{error:'Too many requests'});
  inflight++;
  try{
   const input=await body(req),state=record();await vault.checkNetwork();
   const s=state.scenario,allowed=await contract.hasAccess(s.patient,s.deviceId,s.doctor);
   if(req.url==='/api/record')return send(res,200,{authorized:allowed,ready:!!state.record,record:state.record,doctor:s.doctor});
   if(!state.record) return send(res,409,{error:'رکورد آزمایشی هنوز آماده نیست؛ ابتدا رضایت بیمار و ثبت داده لازم است.'});
   if(req.url==='/api/challenge'){
    if(!allowed)return send(res,403,{error:'رضایت جاری بیمار معتبر نیست.'});
    return send(res,200,await vault.challenge(state.record.id));
   }
   if(req.url==='/api/read'){
    if(typeof input.nonce!=='string'||!/^[a-f0-9]{64}$/.test(input.nonce)||typeof input.signature!=='string'||!/^0x[0-9a-fA-F]{130}$/.test(input.signature))return send(res,400,{error:'Invalid signature format'});
    // read consumes the challenge and rechecks receipt and current consent.
    const plaintext=await vault.read(input);
    const event={date:new Date().toISOString(),recordId:state.record.id,doctor:s.doctor,contract:cfg.address,result:'authorized signed retrieval',plaintextLogged:false};
    fs.appendFileSync(path.join(runtime,'browser-retrieval-audit.jsonl'),JSON.stringify(event)+'\n');
    return send(res,200,{data:JSON.parse(plaintext.toString()),recordId:state.record.id});
   }
   return send(res,404,{error:'Unknown route'});
  }catch(e){return send(res,403,{error:'بازیابی رد شد؛ امضا، رسید، مجوز یا سرویس قابل تأیید نیست.'});}
  finally{inflight--;}
 };
}
module.exports={createVaultAPI};
