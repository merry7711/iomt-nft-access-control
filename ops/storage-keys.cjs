const fs=require('fs'),path=require('path'),crypto=require('crypto');
const dpapi=require('./keyring.cjs');
class StorageKeys {
 constructor({directory,legacyFile,rotationMs=30*86400000,clock=()=>Date.now()}){
  if(!Number.isSafeInteger(rotationMs)||rotationMs<1000)throw Error('Invalid rotation interval');
  this.dir=directory;this.legacyFile=legacyFile;this.rotationMs=rotationMs;this.clock=clock;
  fs.mkdirSync(directory,{recursive:true});this.manifest=path.join(directory,'manifest.json');
 }
 file(id){if(!/^[a-f0-9]{32}$/.test(id))throw Error('Invalid key ID');return path.join(this.dir,id+'.dpapi');}
 state(){
  const m=JSON.parse(fs.readFileSync(this.manifest,'utf8'));
  if(m.version!==1||!Array.isArray(m.keys)||!m.keys.length||!m.keys.some(k=>k.id===m.active))throw Error('Invalid key manifest');
  for(const k of m.keys){this.file(k.id);if(!Number.isSafeInteger(k.createdAt)||k.createdAt<0)throw Error('Invalid key timestamp');}
  if(new Set(m.keys.map(k=>k.id)).size!==m.keys.length)throw Error('Duplicate key IDs');return m;
 }
 current(){
  const lock=path.join(this.dir,'rotation.lock');let fd;
  try{fd=fs.openSync(lock,'wx',0o600);}catch(e){throw Error('Key rotation locked; inspect previous process before recovery');}
  try{
   let m;
   if(fs.existsSync(this.manifest))m=this.state();
   else {if(fs.readdirSync(this.dir).some(f=>f.endsWith('.dpapi')))throw Error('Missing manifest with existing keys; recovery required');m={version:1,active:null,keys:[]};}
   const now=this.clock(),active=m.keys.find(k=>k.id===m.active);
   if(active&&now<active.createdAt)throw Error('Clock rollback detected');
   if(!active||now-active.createdAt>=this.rotationMs){
    const id=crypto.randomBytes(16).toString('hex'),key=crypto.randomBytes(32);
    try{dpapi.seal(this.file(id),key);}finally{key.fill(0);}
    m.active=id;m.keys.push({id,createdAt:now});
    const temp=this.manifest+'.'+crypto.randomBytes(8).toString('hex')+'.tmp';let out;
    try{out=fs.openSync(temp,'wx',0o600);fs.writeFileSync(out,JSON.stringify(m,null,2));fs.fsyncSync(out);fs.closeSync(out);out=undefined;fs.renameSync(temp,this.manifest);}
    finally{if(out!==undefined)fs.closeSync(out);if(fs.existsSync(temp))fs.unlinkSync(temp);}
   }
   return {id:m.active,key:this.get(m.active)};
  }finally{fs.closeSync(fd);fs.unlinkSync(lock);}
 }
 get(id){
  if(id===null){if(!this.legacyFile)throw Error('Legacy key unavailable');return dpapi.open(this.legacyFile);}
  const m=this.state();if(!m.keys.some(k=>k.id===id))throw Error('Unknown storage key');
  const key=dpapi.open(this.file(id));if(key.length!==32){key.fill(0);throw Error('Invalid storage key');}return key;
 }
}
module.exports={StorageKeys};
