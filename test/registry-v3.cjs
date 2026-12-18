const fs=require('fs'),path=require('path'),crypto=require('crypto');
const solc=require('solc'),ganache=require('ganache'),{ethers}=require('ethers');
const client=require('../client/registry-v3.cjs');
const base=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(base,'contracts/NFTIoTRegistryV3.sol'),'utf8');
const settings={optimizer:{enabled:true,runs:1000},evmVersion:'paris',outputSelection:{'*':{'*':['abi','evm.bytecode','evm.deployedBytecode']}}};
const compiled=JSON.parse(solc.compile(JSON.stringify({language:'Solidity',sources:{'NFTIoTRegistryV3.sol':{content:source}},settings}),{import:n=>({contents:fs.readFileSync(require.resolve(n),'utf8')})}));
if(compiled.errors?.some(e=>e.severity==='error'))throw Error(JSON.stringify(compiled.errors));
const artifact=compiled.contracts['NFTIoTRegistryV3.sol'].NFTIoTRegistryV3;
fs.mkdirSync(path.join(base,'artifacts'),{recursive:true});
fs.writeFileSync(path.join(base,'artifacts/NFTIoTRegistryV3.json'),JSON.stringify({contractName:'NFTIoTRegistryV3',abi:artifact.abi,bytecode:'0x'+artifact.evm.bytecode.object},null,2));
const results=[];const id=x=>ethers.id(x), zero=ethers.ZeroHash;
const check=(x,m='Assertion failed')=>{if(!x)throw Error(m);};
async function main(){
 const chain=ganache.provider({logging:{quiet:true},wallet:{totalAccounts:10},chain:{hardfork:'shanghai'}});
 const p=new ethers.BrowserProvider(chain, undefined, {cacheTimeout: -1});p.pollingInterval=10;
 const s=await Promise.all(Array.from({length:9},(_,i)=>p.getSigner(i)));
 const a=await Promise.all(s.map(v=>v.getAddress()));
 const device=new ethers.Wallet(chain.getInitialAccounts()[a[6].toLowerCase()].secretKey);
 const rogue=new ethers.Wallet(chain.getInitialAccounts()[a[8].toLowerCase()].secretKey);
 const c=await new ethers.ContractFactory(artifact.abi,artifact.evm.bytecode.object,s[0]).deploy(a[0]);await c.waitForDeployment();
 const tx=client.waitForSuccess;
 const now=async()=>Number((await p.send('eth_getBlockByNumber',['latest',false])).timestamp);
 async function deny(call,reason){let failed=false;try{await call();}catch(e){if(e.code!=='CALL_EXCEPTION')throw e;const msg=JSON.stringify(e,(_,v)=>typeof v==='bigint'?v.toString():v);check(msg.includes(reason),'Wrong revert: '+msg);failed=true;}check(failed,'Expected rejection '+reason);}
 await tx(c.registerPatient(a[1],id('opaque1')));await tx(c.registerPatient(a[2],id('opaque2')));
 await tx(c.registerFog(id('F1'),a[3]));await tx(c.registerFog(id('F2'),a[4]));
 await tx(c.grantRole(await c.DOCTOR_ROLE(),a[5]));
 const enrollment={deviceId:id('D1'),fogId:id('F1'),wallet:a[6],patient:a[1],deadline:await now()+300};
 const sig=await client.signEnrollment(device,c,enrollment);
 const reg=(v,signature,who=3)=>c.connect(s[who]).registerDevice(v.deviceId,v.fogId,v.wallet,v.patient,v.deadline,signature);
 await tx(reg(enrollment,sig));
 async function test(name,f){const snap=await p.send('evm_snapshot',[]);try{await f();results.push({name,pass:true});console.log('PASS '+name);}catch(e){results.push({name,pass:false,error:e.shortMessage||e.message});console.log('FAIL '+name+' '+(e.shortMessage||e.message));}finally{await p.send('evm_revert',[snap]);}}
 const confirm=()=>tx(c.connect(s[1]).confirmDevice(id('D1')));
 async function grant(){await confirm();await tx(c.connect(s[5]).requestAccess(a[1],id('D1')));await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),true,await now()+3600));}
 async function data(patch={}){return {deviceId:id('D1'),patient:a[1],doctor:a[5],dataHash:id('encrypted record'),nonce:(await c.devices(id('D1'))).nonce,deadline:await now()+300,grantVersion:(await c.grants(id('D1'),a[5])).version,...patch};}
 const args=(v,signature)=>[v.patient,v.deviceId,v.doctor,v.dataHash,v.nonce,v.deadline,signature];
 const send=(v,signature,who=3)=>c.connect(s[who]).verifyAndSubmitData(...args(v,signature));
 const badSend=(v,signature,reason,who=3)=>deny(()=>c.connect(s[who]).verifyAndSubmitData.staticCall(...args(v,signature)),reason);
 await test('valid confirmed enrollment and signed submission',async()=>{await grant();const v=await data();await tx(send(v,await client.signData(device,c,v)));check((await c.devices(id('D1'))).nonce===1n);});
 await test('roleless registration rejected',async()=>{await deny(()=>reg({...enrollment,deviceId:id('new')},sig,5),'missing role');});
 await test('zero device wallet rejected',async()=>{await deny(()=>reg({...enrollment,deviceId:id('new'),wallet:ethers.ZeroAddress},sig),'Invalid device');});
 await test('duplicate ID cannot overwrite',async()=>{await deny(()=>reg(enrollment,sig),'Device exists');});
 await test('device wallet cannot be reused',async()=>{await deny(()=>reg({...enrollment,deviceId:id('new')},sig),'Device exists');});
 await test('foreign fog cannot register',async()=>{const v={...enrollment,deviceId:id('new'),wallet:a[8]};await deny(async()=>reg(v,await client.signEnrollment(rogue,c,v),4),'Wrong fog');});
 await test('forged enrollment signature rejected',async()=>{const v={...enrollment,deviceId:id('new'),wallet:a[8]};await deny(()=>reg(v,sig),'Invalid device signature');});
 await test('wrong patient cannot confirm',async()=>{await deny(()=>c.connect(s[2]).confirmDevice(id('D1')),'Invalid confirmation');});
 await test('unconfirmed device cannot request',async()=>{await deny(()=>c.connect(s[5]).requestAccess(a[1],id('D1')),'Invalid patient device');});
 await test('wrong patient request rejected',async()=>{await confirm();await deny(()=>c.connect(s[5]).requestAccess(a[2],id('D1')),'Invalid patient device');});
 await test('wrong patient cannot approve',async()=>{await grant();await deny(()=>c.connect(s[2]).approveAccess.staticCall(a[5],id('D1'),true,3600),'Not device patient');});
 await test('doctor role required',async()=>{await confirm();await deny(()=>c.connect(s[8]).requestAccess(a[1],id('D1')),'missing role');});
 await test('duplicate requests rejected',async()=>{await grant();await deny(()=>c.connect(s[5]).requestAccess.staticCall(a[1],id('D1')),'Already requested');});
 await test('unapproved submission rejected',async()=>{await confirm();const v=await data();await badSend(v,await client.signData(device,c,v),'Access denied');});
 await test('wrong fog submission rejected',async()=>{await grant();const v=await data();await badSend(v,await client.signData(device,c,v),'Wrong fog',4);});
 await test('forged data signature rejected',async()=>{await grant();const v=await data();await badSend(v,await client.signData(rogue,c,v),'Invalid device signature');});
 await test('tampered hash rejected',async()=>{await grant();const v=await data();await badSend({...v,dataHash:id('tamper')},await client.signData(device,c,v),'Invalid device signature');});
 await test('zero digest rejected',async()=>{await grant();const v=await data({dataHash:zero});await badSend(v,await client.signData(device,c,v),'Invalid hash or nonce');});
 await test('replayed signed record rejected',async()=>{await grant();const v=await data(),signature=await client.signData(device,c,v);await tx(send(v,signature));await badSend(v,signature,'Invalid hash or nonce');});
 await test('signature from different contract rejected',async()=>{await grant();const v=await data();const signature=await device.signTypedData({...await client.domain(c),verifyingContract:a[8]},client.dataTypes,v);await badSend(v,signature,'Invalid device signature');});
 await test('signature from different chain rejected',async()=>{await grant();const v=await data();const signature=await device.signTypedData({...await client.domain(c),chainId:999999},client.dataTypes,v);await badSend(v,signature,'Invalid device signature');});
 await test('expired message rejected',async()=>{await grant();const v=await data({deadline:await now()-1});await badSend(v,await client.signData(device,c,v),'Invalid deadline');});
 await test('unbounded message lifetime rejected',async()=>{await grant();const v=await data({deadline:await now()+10000});await badSend(v,await client.signData(device,c,v),'Invalid deadline');});
 await test('grant expiry enforced at exact boundary',async()=>{await grant();const end=Number((await c.grants(id('D1'),a[5])).expiresAt);await p.send('evm_setTime',[end*1000]);await p.send('evm_mine',[]);check(!(await c.hasAccess(a[1],id('D1'),a[5])));const v=await data();await badSend(v,await client.signData(device,c,v),'Access denied');});
 await test('revocation enforced',async()=>{await grant();await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),false,0));const v=await data();await badSend(v,await client.signData(device,c,v),'Access denied');});
 await test('reapproval cannot revive old signatures',async()=>{await grant();const v=await data(),signature=await client.signData(device,c,v);await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),false,0));await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),true,await now()+3600));await badSend(v,signature,'Invalid device signature');});
 await test('doctor role revocation enforced',async()=>{await grant();await tx(c.revokeRole(await c.DOCTOR_ROLE(),a[5]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));});
 await test('fog role revocation enforced',async()=>{await grant();await tx(c.revokeRole(await c.FOG_ROLE(),a[3]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));});
 await test('retired device cannot submit or reactivate',async()=>{await grant();await tx(c.connect(s[1]).retireDevice(id('D1')));const v=await data();await badSend(v,await client.signData(device,c,v),'Access denied');await deny(()=>reg(enrollment,sig),'Device exists');});
 await test('NFT transfer rejected',async()=>{await deny(()=>c.connect(s[1]).transferFrom(a[1],a[7],1),'Identity nontransferable');});
 await test('NFT operator approval rejected',async()=>{await deny(()=>c.connect(s[1]).setApprovalForAll(a[7],true),'Identity nontransferable');});
 await test('duplicate patient opaque ID rejected',async()=>{await deny(()=>c.registerPatient(a[7],id('opaque1')),'Patient exists');});
 await test('zero fog rejected',async()=>{await deny(()=>c.registerFog(id('F3'),ethers.ZeroAddress),'Invalid fog');});
 await test('grant maximum duration enforced',async()=>{await grant();await deny(async()=>c.connect(s[1]).approveAccess(a[5],id('D1'),true,await now()+31*86400),'Invalid expiry');});
 await test('client successful request approve submit revoke; no local success fallback',async()=>{await confirm();const doc=client.createClient(await c.getAddress(),artifact.abi,s[5]);const patient=client.createClient(await c.getAddress(),artifact.abi,s[1]);const fog=client.createClient(await c.getAddress(),artifact.abi,s[3]);await doc.request(a[1],id('D1'));await patient.approve(a[5],id('D1'),await now()+3600);const v=await data();await fog.submit(v,await client.signData(device,c,v));await patient.revoke(a[5],id('D1'));check(!(await fog.hasAccess(a[1],id('D1'),a[5])));});
 await test('doctor regrant does not revive consent or old signature',async()=>{await grant();const v=await data(),signature=await client.signData(device,c,v);await tx(c.revokeRole(await c.DOCTOR_ROLE(),a[5]));await tx(c.grantRole(await c.DOCTOR_ROLE(),a[5]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));await badSend(v,signature,'Access denied');await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),true,await now()+3600));await badSend(v,signature,'Invalid device signature');const fresh=await data();await tx(send(fresh,await client.signData(device,c,fresh)));});
 await test('fog regrant requires new patient approval',async()=>{await grant();await tx(c.revokeRole(await c.FOG_ROLE(),a[3]));await tx(c.grantRole(await c.FOG_ROLE(),a[3]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),true,await now()+3600));check(await c.hasAccess(a[1],id('D1'),a[5]));});
 await test('new fog ID cannot restore retired account role',async()=>{await grant();await tx(c.revokeRole(await c.FOG_ROLE(),a[3]));await deny(()=>c.registerFog(id('F3'),a[3]),'Fog exists');check(!(await c.hasRole(await c.FOG_ROLE(),a[3])));});
 await test('doctor renounce also invalidates consent on regrant',async()=>{await grant();await tx(c.connect(s[5]).renounceRole(await c.DOCTOR_ROLE(),a[5]));await tx(c.grantRole(await c.DOCTOR_ROLE(),a[5]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));});
 await test('fog renounce also invalidates consent on regrant',async()=>{await grant();await tx(c.connect(s[3]).renounceRole(await c.FOG_ROLE(),a[3]));await tx(c.grantRole(await c.FOG_ROLE(),a[3]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));});
 await test('redundant role grant does not invalidate good consent',async()=>{await grant();await tx(c.grantRole(await c.DOCTOR_ROLE(),a[5]));check(await c.hasAccess(a[1],id('D1'),a[5]));});
 const {Vault}=require('../storage/vault.cjs');
 const os=require('os');
 const doctorWallet=new ethers.Wallet(chain.getInitialAccounts()[a[5].toLowerCase()].secretKey);
 async function rejectsAny(fn,match){try{await fn();}catch(e){if(match)check(e.message.includes(match),'Unexpected error '+e.message);return;}throw Error('Expected rejection');}
 async function vaultFixture(fn){
  await grant();const directory=fs.mkdtempSync(path.join(os.tmpdir(),'iomt-vault-test-'));
  const key=crypto.randomBytes(32),codeHash=ethers.keccak256(await p.getCode(await c.getAddress()));
  const opts={directory,key,contract:c,chainId:(await p.getNetwork()).chainId,codeHash};
  const vault=new Vault(opts),plaintext=Buffer.from('SYNTHETIC medical record - no real patient');
  const r=vault.stage({patient:a[1],deviceId:id('D1'),doctor:a[5],plaintext});
  const v=await data({dataHash:r.dataHash});const receipt=await tx(send(v,await client.signData(device,c,v)));await vault.commit(r.id,receipt.hash);
  const read=async(instance=vault,wallet=doctorWallet)=>{const challenge=await instance.challenge(r.id);return instance.read({nonce:challenge.nonce,signature:await wallet.signMessage(challenge.message)});};
  try{await fn({vault,opts,r,plaintext,read,directory});}finally{if(path.dirname(path.resolve(directory))!==path.resolve(os.tmpdir()) || !path.basename(directory).startsWith('iomt-vault-test-')) throw Error('Unsafe cleanup path'); fs.rmSync(directory,{recursive:true,force:true});}
 }
 await test('vault ciphertext at rest and authorized retrieval',()=>vaultFixture(async({r,vault,plaintext,read})=>{check(!fs.readFileSync(vault.file(r.id),'utf8').includes(plaintext.toString()));check((await read()).equals(plaintext));}));
 await test('vault wrong doctor rejected',()=>vaultFixture(async({read,vault})=>{await rejectsAny(()=>read(vault,rogue),'Wrong reader');}));
 await test('vault challenge cannot be replayed',()=>vaultFixture(async({vault,r})=>{const ch=await vault.challenge(r.id),signature=await doctorWallet.signMessage(ch.message);await vault.read({nonce:ch.nonce,signature});await rejectsAny(()=>vault.read({nonce:ch.nonce,signature}),'Invalid challenge');}));
 await test('vault revoked access denied at retrieval',()=>vaultFixture(async({read})=>{await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),false,0));await rejectsAny(()=>read(),'Access denied');}));
 await test('vault role regrant still denied without renewed consent',()=>vaultFixture(async({read})=>{await tx(c.revokeRole(await c.DOCTOR_ROLE(),a[5]));await tx(c.grantRole(await c.DOCTOR_ROLE(),a[5]));await rejectsAny(()=>read(),'Access denied');}));
 await test('vault expiry denied at retrieval',()=>vaultFixture(async({read})=>{await p.send('evm_increaseTime',[3601]);await p.send('evm_mine',[]);await rejectsAny(()=>read(),'Access denied');}));
 await test('vault tampered ciphertext rejected against chain event',()=>vaultFixture(async({vault,r,read})=>{const f=vault.file(r.id),j=JSON.parse(fs.readFileSync(f));j.envelope.ciphertext=Buffer.from('tamper').toString('base64');fs.writeFileSync(f,JSON.stringify(j));await rejectsAny(()=>read(),'No matching data event');}));
 await test('vault wrong encryption key cannot decrypt',()=>vaultFixture(async({opts,read})=>{await rejectsAny(()=>read(new Vault({...opts,key:crypto.randomBytes(32)})));}));
 await test('vault wrong network denied',()=>vaultFixture(async({opts,read})=>{await rejectsAny(()=>read(new Vault({...opts,chainId:99999})),'Wrong network');}));
 await test('vault wrong code hash denied',()=>vaultFixture(async({opts,read})=>{await rejectsAny(()=>read(new Vault({...opts,codeHash:zero})),'Wrong contract code');}));
 await test('vault RPC failure fails closed',()=>vaultFixture(async({vault,read})=>{vault.checkNetwork=async()=>{throw Error('RPC unavailable');};await rejectsAny(()=>read(),'RPC unavailable');}));
 await test('vault expired challenge rejected',()=>vaultFixture(async({vault,r})=>{const ch=await vault.challenge(r.id),signature=await doctorWallet.signMessage(ch.message);vault.clock=()=>Date.now()+61000;await rejectsAny(()=>vault.read({nonce:ch.nonce,signature}),'Invalid challenge');}));
 await test('vault uncommitted record unavailable',()=>vaultFixture(async({vault,plaintext})=>{const r=vault.stage({patient:a[1],deviceId:id('D1'),doctor:a[5],plaintext});const ch=await vault.challenge(r.id);await rejectsAny(async()=>vault.read({nonce:ch.nonce,signature:await doctorWallet.signMessage(ch.message)}),'Uncommitted record');}));

 await test('compromised admin cannot approve as another patient',async()=>{await grant();await deny(()=>c.approveAccess.staticCall(a[5],id('D1'),true,2000000000),'Not device patient');});
 await test('admin granting itself doctor role does not create patient consent',async()=>{await confirm();await tx(c.grantRole(await c.DOCTOR_ROLE(),a[0]));await tx(c.requestAccess(a[1],id('D1')));check(!(await c.hasAccess(a[1],id('D1'),a[0])));await deny(()=>c.approveAccess.staticCall(a[0],id('D1'),true,2000000000),'Not device patient');});
 await test('registry cannot retire patient device',async()=>{await grant();await deny(()=>c.retireDevice.staticCall(id('D1')),'Only patient may retire');check(await c.hasAccess(a[1],id('D1'),a[5]));check((await c.devices(id('D1'))).active);});
 await test('role mutation emits auditable role event',async()=>{const role=await c.DOCTOR_ROLE(),r=await tx(c.grantRole(role,a[7]));check(r.logs.some(l=>{try{const e=c.interface.parseLog(l);return e?.name==='RoleGranted'&&e.args.role===role&&e.args.account.toLowerCase()===a[7].toLowerCase();}catch{return false;}}));});

 await test('registry cannot confirm patient device',async()=>{await deny(()=>c.confirmDevice.staticCall(id('D1')),'Invalid confirmation');check(!(await c.devices(id('D1'))).confirmed);});
 await test('registry cannot overwrite registered patient identity',async()=>{await deny(()=>c.registerPatient.staticCall(a[1],id('new identity')),'Patient exists');check((await c.patients(a[1])).opaqueId===id('opaque1'));});
 await test('registry with fog role cannot reassign existing device',async()=>{await tx(c.registerFog(id('ADMIN_FOG'),a[0]));await deny(()=>c.registerDevice.staticCall(id('D1'),id('ADMIN_FOG'),a[8],a[2],enrollment.deadline,sig),'Device exists');check((await c.devices(id('D1'))).patient===a[1]);});
 await test('registry can suspend physician but regrant requires patient renewal',async()=>{await grant();await tx(c.revokeRole(await c.DOCTOR_ROLE(),a[5]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));await tx(c.grantRole(await c.DOCTOR_ROLE(),a[5]));check(!(await c.hasAccess(a[1],id('D1'),a[5])));await tx(c.connect(s[1]).approveAccess(a[5],id('D1'),true,await now()+3600));check(await c.hasAccess(a[1],id('D1'),a[5]));});

 await test('V2 enrollment domain rejected by V3',async()=>{const v={...enrollment,deviceId:id('V2-domain-enrollment'),wallet:a[8]};const old=require('../client/client.cjs');await deny(async()=>reg(v,await old.signEnrollment(rogue,c,v)),'Invalid device signature');});
 await test('V2 data domain rejected by V3',async()=>{await grant();const v=await data();await badSend(v,await require('../client/client.cjs').signData(device,c,v),'Invalid device signature');});
 fs.writeFileSync(path.join(base,'registry-v3-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Fresh local Ganache; not Besu/Sepolia or clinical testing',sourceSHA256:crypto.createHash('sha256').update(source).digest('hex'),compiler:solc.version(),settings,tests:results},null,2));
 await chain.disconnect();check(results.every(r=>r.pass),'Some tests failed');
 console.log('ALL '+results.length+' TESTS PASSED');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
