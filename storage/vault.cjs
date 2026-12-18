// Local prototype only: no HTTP listener. Trusted ingestion API; see STORAGE.md.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {verifyMessage,getAddress,keccak256}=require('ethers');
class Vault {
 constructor({directory,key,keyStore,contract,chainId,codeHash,clock=()=>Date.now()}) {
  if(!keyStore&&(!Buffer.isBuffer(key)||key.length!==32))throw Error('32-byte key required');
  this.dir=directory;this.key=keyStore?null:Buffer.from(key);this.keyStore=keyStore;this.contract=contract;
  this.chainId=BigInt(chainId);this.codeHash=codeHash;this.clock=clock;this.challenges=new Map();
  fs.mkdirSync(directory,{recursive:true,mode:0o700});
 }
 file(id){if(!/^[a-f0-9]{64}$/.test(id))throw Error('Invalid record');return path.join(this.dir,id+'.json');}
 provider(){return this.contract.runner.provider||this.contract.runner;}
 async checkNetwork(){
  const p=this.provider();
  if(BigInt(await p.send('eth_chainId',[]))!==this.chainId)throw Error('Wrong network');
  const code=await p.getCode(await this.contract.getAddress());
  if(code==='0x'||keccak256(code)!==this.codeHash)throw Error('Wrong contract code');
 }
 // Trusted local ingest: plaintext exists here. Device must independently check
 // the digest before signing it; this does NOT prove sensor origin by itself.
 stage({patient,deviceId,doctor,plaintext}){
  if(!Buffer.isBuffer(plaintext)||plaintext.length>1024*1024)throw Error('Invalid payload size');
  if(!/^0x[0-9a-fA-F]{64}$/.test(deviceId))throw Error('Invalid device');
  const id=crypto.randomBytes(32).toString('hex');
  const selected=this.keyStore?this.keyStore.current():{key:Buffer.from(this.key)};
  const meta={version:this.keyStore?2:1,id,patient:getAddress(patient),deviceId,doctor:getAddress(doctor)};
  if(this.keyStore)meta.keyId=selected.id;
  const iv=crypto.randomBytes(12);let cipher;
  try{cipher=crypto.createCipheriv('aes-256-gcm',selected.key,iv);}finally{selected.key.fill(0);}
  cipher.setAAD(Buffer.from(JSON.stringify(meta)));
  const ciphertext=Buffer.concat([cipher.update(plaintext),cipher.final()]);
  const envelope={meta,iv:iv.toString('hex'),tag:cipher.getAuthTag().toString('hex'),ciphertext:ciphertext.toString('base64')};
  const dataHash=keccak256(Buffer.from(JSON.stringify(envelope)));
  fs.writeFileSync(this.file(id),JSON.stringify({envelope,txHash:null}),{flag:'wx',mode:0o600});
  return {id,dataHash};
 }
 async verifyReceipt(record){
  await this.checkNetwork();
  if(!/^0x[0-9a-fA-F]{64}$/.test(record.txHash||''))throw Error('Uncommitted record');
  const p=this.provider(),receipt=await p.getTransactionReceipt(record.txHash);
  if(!receipt||receipt.status!==1)throw Error('Unconfirmed transaction');
  const block=await p.getBlock(receipt.blockNumber);
  if(!block||block.hash!==receipt.blockHash)throw Error('Noncanonical receipt');
  const address=(await this.contract.getAddress()).toLowerCase();
  const hash=keccak256(Buffer.from(JSON.stringify(record.envelope)));
  const m=record.envelope.meta;
  const match=receipt.logs.some(log=>{
   if(log.address.toLowerCase()!==address)return false;
   try{const e=this.contract.interface.parseLog(log);return e?.name==='DeviceDataSubmitted'&&e.args.deviceId===m.deviceId&&e.args.doctor.toLowerCase()===m.doctor.toLowerCase()&&e.args.dataHash===hash;}catch{return false;}
  });
  if(!match)throw Error('No matching data event');
  const d=await this.contract.devices(m.deviceId);
  if(d.patient.toLowerCase()!==m.patient.toLowerCase())throw Error('Wrong patient');
 }
 async commit(id,txHash){
  const r=JSON.parse(fs.readFileSync(this.file(id),'utf8'));
  if(r.txHash)throw Error('Already committed');
  r.txHash=txHash;await this.verifyReceipt(r);
  // Replace only after the complete committed record is flushed. On failure,
  // the prior staged record remains readable and can be committed again.
  const target=this.file(id),temp=target+'.'+crypto.randomBytes(12).toString('hex')+'.tmp';
  let fd;
  try {
   fd=fs.openSync(temp,'wx',0o600);
   fs.writeFileSync(fd,JSON.stringify(r));fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
   fs.renameSync(temp,target);
  } finally {
   if(fd!==undefined)fs.closeSync(fd);
   if(fs.existsSync(temp))fs.unlinkSync(temp);
  }
 }
 async challenge(id){
  this.file(id); // validate path; do not disclose record contents
  const now=this.clock();for(const [k,v] of this.challenges)if(v.expires<=now)this.challenges.delete(k);
  if(this.challenges.size>=1000)throw Error('Too many challenges');
  const nonce=crypto.randomBytes(32).toString('hex'),expires=now+60000;
  const message=JSON.stringify({purpose:'IoMT vault read',contract:await this.contract.getAddress(),chainId:this.chainId.toString(),record:id,nonce,expires});
  this.challenges.set(nonce,{id,message,expires});return {nonce,message};
 }
 async read({nonce,signature}){
  const ch=this.challenges.get(nonce);this.challenges.delete(nonce); // single-use, including failed requests
  if(!ch||ch.expires<=this.clock())throw Error('Invalid challenge');
  const signer=verifyMessage(ch.message,signature);
  const r=JSON.parse(fs.readFileSync(this.file(ch.id),'utf8')),m=r.envelope.meta;
  if(m.id!==ch.id||signer.toLowerCase()!==m.doctor.toLowerCase())throw Error('Wrong reader');
  await this.verifyReceipt(r);
  // Fail closed on RPC error, current role revocation, expiry or retirement.
  if(!await this.contract.hasAccess(m.patient,m.deviceId,signer))throw Error('Access denied');
  if(m.version!==1&&m.version!==2)throw Error('Unsupported record version');
  if(m.version===2&&!this.keyStore)throw Error('Versioned key store required');
  const key=this.keyStore?this.keyStore.get(m.version===1?null:m.keyId):Buffer.from(this.key);
  const e=r.envelope;let dec;
  try{dec=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'hex'));}finally{key.fill(0);}
  dec.setAAD(Buffer.from(JSON.stringify(m)));dec.setAuthTag(Buffer.from(e.tag,'hex'));
  return Buffer.concat([dec.update(Buffer.from(e.ciphertext,'base64')),dec.final()]);
 }
}
module.exports={Vault};
