// Executes the actual web/app.js in a simulated DOM and EIP-1193 wallet.
// Transactions are real on local Besu. This is NOT a browser/extension UI test.
const fs=require('fs'),path=require('path'),vm=require('vm'),assert=require('assert/strict'),{EventEmitter}=require('events');
const {ethers}=require('ethers'),keys=require('../ops/keyring.cjs');
const root=path.join(__dirname,'..'),runtime=process.argv[2],results=[];if(!runtime)throw Error('Runtime required');
async function main(){
 const rpc=new ethers.JsonRpcProvider('http://127.0.0.1:18545',undefined,{cacheTimeout:-1});rpc.pollingInterval=300;
 const cfg=require('../deployment.json'),abi=require('../artifacts/NFTIoTFinalV2.json').abi;
 const wallet=keys.loadWallet(path.join(runtime,'keys/patient.dpapi'),rpc),contract=new ethers.Contract(cfg.address,abi,rpc);
 assert.equal((await rpc.getNetwork()).chainId,BigInt(cfg.chainId));assert.equal(ethers.keccak256(await rpc.getCode(cfg.address)),cfg.codeHash);
 const adapter=new EventEmitter();let reject=false,wrongNetwork=false,changeDuringConnect=false;const providers=[];
 adapter.request=async({method,params=[]})=>{
  if(method==='eth_requestAccounts'){if(reject)throw Object.assign(Error('User rejected connection'),{code:4001});if(changeDuringConnect)adapter.emit('accountsChanged',[]);return [wallet.address];}
  if(method==='eth_accounts')return [wallet.address];
  if(method==='eth_chainId'&&wrongNetwork)return '0x123';
  if(method==='eth_sendTransaction'){const {from,gas,...data}=params[0];assert.equal(from.toLowerCase(),wallet.address.toLowerCase());const tx=await wallet.sendTransaction({...data,gasLimit:gas});return tx.hash;}
  return rpc.send(method,params);
 };
 class BrowserProvider extends ethers.BrowserProvider{constructor(...a){super(...a);this.pollingInterval=300;providers.push(this);}}
 const elements=new Map();const element=id=>{if(!elements.has(id))elements.set(id,{value:id==='minutes'?'60':'',textContent:'',disabled:['request','approve','revoke'].includes(id)});return elements.get(id);};
 const context=vm.createContext({ethers:{...ethers,BrowserProvider},window:{ethereum:adapter},document:{getElementById:element},fetch:async url=>{const file={'/deployment.json':'deployment.json','/abi.json':'artifacts/NFTIoTFinalV2.json','/pilot-results.json':'pilot-results.json'}[url];return {ok:!!file,json:async()=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'))};},console,setTimeout,clearTimeout});
 const source=fs.readFileSync(path.join(root,'web/app.js'),'utf8').replace('writes.forEach(x=>$(x).onclick=()=>run(()=>guardedWrite(x)));run(load);','writes.forEach(x=>$(x).onclick=()=>run(()=>guardedWrite(x)));');
 vm.runInContext(source,context);const disabled=()=>['request','approve','revoke'].every(id=>element(id).disabled);
 async function test(name,fn){await fn();results.push({name,pass:true});console.log('PASS '+name);}
 try{
 await element('refresh').onclick();
 await test('missing extension fails closed',async()=>{context.window.ethereum=undefined;await element('connect').onclick();assert.ok(disabled());assert.match(element('status').textContent,/موجود نیست/);context.window.ethereum=adapter;});
 await test('user rejects connection',async()=>{reject=true;await element('connect').onclick();assert.ok(disabled());reject=false;});
 await test('wrong chain cannot enable writes',async()=>{wrongNetwork=true;await element('connect').onclick();assert.ok(disabled());assert.match(element('status').textContent,/شبکه/);wrongNetwork=false;});
 await test('account event during async connection cannot revive signer',async()=>{changeDuringConnect=true;await element('connect').onclick();assert.ok(disabled());changeDuringConnect=false;});
 await test('valid simulated wallet connects',async()=>{await element('connect').onclick();assert.ok(!disabled());assert.equal(element('wallet').textContent,wallet.address);});
 await test('reconnection does not duplicate event listeners',async()=>{await element('connect').onclick();assert.equal(adapter.listenerCount('accountsChanged'),1);});
 await test('disconnect disables writes',async()=>{adapter.emit('disconnect');assert.ok(disabled());await element('connect').onclick();});
 await test('patient revoke through web handler has real Besu receipt',async()=>{await element('revoke').onclick();assert.match(element('status').textContent,/عملیات با رسید موفق/);assert.equal(await contract.hasAccess(cfg.patient,cfg.deviceId,cfg.doctor),false);});
 await test('patient approve through web handler has real Besu receipt',async()=>{await element('approve').onclick();assert.match(element('status').textContent,/عملیات با رسید موفق/);assert.equal(await contract.hasAccess(cfg.patient,cfg.deviceId,cfg.doctor),true);});
 await test('deployment refresh invalidates previous signer',async()=>{await element('refresh').onclick();assert.ok(disabled());});
 }finally{for(const p of providers)p.destroy();rpc.destroy();fs.writeFileSync(path.join(root,'wallet-adapter-results.json'),JSON.stringify({date:new Date().toISOString(),scope:'Simulated DOM and wallet adapter, actual ethers BrowserProvider and Besu transactions; no real browser extension',tests:results},null,2));}
}
main().catch(e=>{console.error(e.shortMessage||e.message);process.exitCode=1;});
