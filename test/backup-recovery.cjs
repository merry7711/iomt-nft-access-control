const fs=require('fs'),path=require('path'),crypto=require('crypto'),assert=require('assert/strict'),{spawnSync}=require('child_process'),{ethers}=require('ethers');
const backup=require('../ops/encrypted-backup.cjs'),dpapi=require('../ops/keyring.cjs'),{openVault}=require('../storage/open-vault.cjs');
const root=path.join(__dirname,'..'),runtime='C:/Users/merry/tmp/iomt-besu-pilot',dir='C:/Users/merry/tmp/iomt-backup-validation-'+Date.now(),tests=[];
async function main(){
 fs.mkdirSync(dir,{recursive:true});const acl=spawnSync('powershell.exe',['-NoProfile','-Command',`$s=[Security.Principal.WindowsIdentity]::GetCurrent().User.Value; & icacls.exe '${dir}' '/inheritance:r' '/grant:r' "*$($s):(OI)(CI)F"`],{windowsHide:true,encoding:'utf8'});assert.equal(acl.status,0);
 const recoveryKey=crypto.randomBytes(32),recoveryFile=path.join(dir,'recovery.dpapi');dpapi.seal(recoveryFile,recoveryKey);
 const cfg=require('../deployment.json'),r=require('../browser-record.json'),entries=[backup.entry('records/'+r.id+'.json',path.join(runtime,'records',r.id+'.json'))];
 entries.push(backup.entry('keys/storage-versions/manifest.json',path.join(runtime,'keys/storage-versions/manifest.json')));
 const m=JSON.parse(fs.readFileSync(path.join(runtime,'keys/storage-versions/manifest.json')));for(const k of m.keys)entries.push(backup.entry('keys/storage-versions/'+k.id+'.dpapi',path.join(runtime,'keys/storage-versions',k.id+'.dpapi')));
 const p=new ethers.JsonRpcProvider(cfg.rpcUrl),c=new ethers.Contract(cfg.address,require('../artifacts/NFTIoTFinalV2.json').abi,p);
 async function test(name,fn){await fn();tests.push({name,pass:true});console.log('PASS '+name);}
 try{
 const start=performance.now(),archive=backup.pack(entries,recoveryKey);fs.writeFileSync(path.join(dir,'snapshot.enc'),archive,{flag:'wx'});const backupMs=performance.now()-start;
 await test('authenticated backup contains no unencrypted record identifier',()=>assert.ok(!archive.includes(Buffer.from(r.id))));
 await test('wrong recovery key rejected',()=>assert.throws(()=>backup.unpack(archive,crypto.randomBytes(32))));
 await test('modified backup rejected before restore creates files',()=>{const b=Buffer.from(archive);b[b.length-1]^=1;const target=path.join(dir,'tampered-restore');assert.throws(()=>backup.restore(b,recoveryKey,target));assert.ok(!fs.existsSync(target));});
 await test('authenticated traversal entry rejected',()=>{const evil=backup.pack([{...entries[0],name:'keys/../../escape'}],recoveryKey);assert.throws(()=>backup.unpack(evil,recoveryKey),/Unsafe archive path/);});
 const restored=path.join(dir,'restored'),restoreStart=performance.now();const count=backup.restore(fs.readFileSync(path.join(dir,'snapshot.enc')),dpapi.open(recoveryFile),restored),restoreMs=performance.now()-restoreStart;
 await test('all restored files match SHA256',()=>{assert.equal(count,entries.length);for(const e of entries)assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(restored,e.name))).digest('hex'),e.sha256);});
 await test('restore never overwrites an existing destination',()=>assert.throws(()=>backup.restore(archive,recoveryKey,restored),/must not exist/));
 const vault=openVault({runtime:restored,contract:c,chainId:cfg.chainId,codeHash:cfg.codeHash}),record=JSON.parse(fs.readFileSync(vault.file(r.id)));
 await test('restored envelope still matches original on-chain receipt',()=>vault.verifyReceipt(record));
 await test('restored DPAPI key authenticates and decrypts synthetic payload',()=>{const e=record.envelope,key=vault.keyStore.get(e.meta.keyId),dec=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(e.iv,'hex'));key.fill(0);dec.setAAD(Buffer.from(JSON.stringify(e.meta)));dec.setAuthTag(Buffer.from(e.tag,'hex'));const plain=Buffer.concat([dec.update(Buffer.from(e.ciphertext,'base64')),dec.final()]);assert.equal(JSON.parse(plain).source,'SIMULATED_SENSOR');plain.fill(0);});
 fs.writeFileSync(path.join(root,'backup-recovery-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Encrypted snapshot restore into separate local directory, same Windows user and host; offline administrative decryption test, NOT physician-authorized retrieval or independent disaster recovery',files:count,archiveBytes:archive.length,backupMs,restoreMs,tests,limitations:['DPAPI recovery still requires original Windows account','Generated recovery secret retained only in protected local DPAPI file, not off-site','No power failure tested','Source writers must be quiesced for snapshot']},null,2));
 }finally{recoveryKey.fill(0);p.destroy();}
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
