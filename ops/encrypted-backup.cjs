// Quiesce writers first. Local authenticated archive; not a cloud backup service.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const MAGIC=Buffer.from('IOMTBACKUP1');
function pack(entries,key){
 if(!Buffer.isBuffer(key)||key.length!==32)throw Error('32-byte recovery key required');
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(MAGIC);
 const plain=Buffer.from(JSON.stringify({version:1,entries}));
 try{const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);return Buffer.concat([MAGIC,iv,cipher.getAuthTag(),ciphertext]);}finally{plain.fill(0);}
}
function unpack(archive,key){
 if(archive.length>32*1024*1024||archive.length<38||!archive.subarray(0,MAGIC.length).equals(MAGIC))throw Error('Invalid archive');
 const offset=MAGIC.length,dec=crypto.createDecipheriv('aes-256-gcm',key,archive.subarray(offset,offset+12));dec.setAAD(MAGIC);dec.setAuthTag(archive.subarray(offset+12,offset+28));
 const plain=Buffer.concat([dec.update(archive.subarray(offset+28)),dec.final()]);let parsed;
 try{parsed=JSON.parse(plain.toString());}finally{plain.fill(0);}
 if(parsed.version!==1||!Array.isArray(parsed.entries)||parsed.entries.length>10000)throw Error('Invalid manifest');
 const seen=new Set();
 for(const e of parsed.entries){if(typeof e.name!=='string'||! /^(keys|records)\/[a-zA-Z0-9._/-]+$/.test(e.name)||e.name.split('/').some(p=>!p||p==='.'||p==='..')||seen.has(e.name.toLowerCase()))throw Error('Unsafe archive path');seen.add(e.name.toLowerCase());const bytes=Buffer.from(e.data,'base64');if(crypto.createHash('sha256').update(bytes).digest('hex')!==e.sha256)throw Error('Digest mismatch');}
 return parsed.entries;
}
function restore(archive,key,target){const entries=unpack(archive,key);if(fs.existsSync(target))throw Error('Restore target must not exist');fs.mkdirSync(target,{recursive:true});for(const e of entries){const file=path.join(target,...e.name.split('/'));fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,Buffer.from(e.data,'base64'),{flag:'wx',mode:0o600});}return entries.length;}
function entry(name,file){const b=fs.readFileSync(file);return {name,data:b.toString('base64'),sha256:crypto.createHash('sha256').update(b).digest('hex')};}
module.exports={pack,unpack,restore,entry};
