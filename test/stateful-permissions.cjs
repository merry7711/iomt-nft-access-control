const fs=require('fs'),path=require('path'),assert=require('assert/strict'),ganache=require('ganache'),{ethers}=require('ethers'),client=require('../client/client.cjs');
const root=path.join(__dirname,'..'),a=require('../artifacts/NFTIoTFinalV2.json'),results=[];
async function main(){for(const seed of [101,202,303]){
 const g=ganache.provider({logging:{quiet:true},wallet:{totalAccounts:6},chain:{hardfork:'shanghai'}}),p=new ethers.BrowserProvider(g,undefined,{cacheTimeout:-1});p.pollingInterval=10;
 try{
 const s=await Promise.all([0,1,2,3].map(i=>p.getSigner(i))),addresses=await Promise.all(s.map(x=>x.getAddress()));
 const device=ethers.Wallet.createRandom(),c=await new ethers.ContractFactory(a.abi,a.bytecode,s[0]).deploy(addresses[0]);await c.waitForDeployment();const tx=async promise=>assert.equal((await(await promise).wait()).status,1),now=async()=>Number((await p.send('eth_getBlockByNumber',['latest',false])).timestamp),did=ethers.id('stateful-device'),fid=ethers.id('stateful-fog');
 await tx(c.registerPatient(addresses[1],client.newOpaqueId()));await tx(c.registerFog(fid,addresses[2]));const dr=await c.DOCTOR_ROLE(),fr=await c.FOG_ROLE();await tx(c.grantRole(dr,addresses[3]));
 const e={deviceId:did,fogId:fid,patient:addresses[1],wallet:device.address,deadline:await now()+300};await tx(c.connect(s[2]).registerDevice(did,fid,e.wallet,e.patient,e.deadline,await client.signEnrollment(device,c,e)));await tx(c.connect(s[1]).confirmDevice(did));await tx(c.connect(s[3]).requestAccess(addresses[1],did));
 const model={doctor:true,fog:true,de:0,fe:0,approved:false,gde:0,gfe:0,end:0};let state=seed;const trace=[];
 for(let step=0;step<40;step++){
  state=(Math.imul(state,1664525)+1013904223)>>>0;const op=(state>>>16)%8;
  if(op===0){await tx(c.revokeRole(dr,addresses[3]));if(model.doctor)model.de++;model.doctor=false;}
  if(op===1){await tx(c.grantRole(dr,addresses[3]));model.doctor=true;}
  if(op===2){await tx(c.revokeRole(fr,addresses[2]));if(model.fog)model.fe++;model.fog=false;}
  if(op===3){await tx(c.grantRole(fr,addresses[2]));model.fog=true;}
  if(op===4||op===5){if(model.doctor&&model.fog){model.end=await now()+20;await tx(c.connect(s[1]).approveAccess(addresses[3],did,true,model.end));model.approved=true;model.gde=model.de;model.gfe=model.fe;}else{await assert.rejects(()=>c.connect(s[1]).approveAccess.staticCall(addresses[3],did,true,2000000000),e=>e.code==='CALL_EXCEPTION'&&/Not doctor|Inactive fog/.test(e.reason||e.message));}}
  if(op===6){await tx(c.connect(s[1]).approveAccess(addresses[3],did,false,0));model.approved=false;model.end=0;model.gde=model.de;model.gfe=model.fe;}
  if(op===7){await p.send('evm_increaseTime',[21]);await p.send('evm_mine',[]);}
  const expected=model.doctor&&model.fog&&model.approved&&model.gde===model.de&&model.gfe===model.fe&&model.end>await now();assert.equal(await c.hasAccess(addresses[1],did,addresses[3]),expected,`seed ${seed} step ${step}`);trace.push({step,op,expected});
 }
 results.push({seed,steps:40,pass:true,trace});console.log('PASS seed '+seed);
 }finally{await g.disconnect();p.destroy();}}
 fs.writeFileSync(path.join(root,'stateful-permissions-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Seeded state-transition model checks on Ganache; not formal verification or exhaustive fuzzing',results},null,2));
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
