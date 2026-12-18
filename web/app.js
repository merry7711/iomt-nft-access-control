/* global ethers */
let config,abi,signer,connectionEpoch=0,observedWallet,writePending=false;
const $=id=>document.getElementById(id), set=(id,value)=>{$(id).textContent=value;if(id==='status'){$('feedback').textContent=value;$('connection-status').textContent=value;}};
const writes=['request','approve','revoke','confirm-device'];
function reset(){connectionEpoch++;signer=null;$("record-data").textContent="";writes.forEach(x=>$(x).disabled=true);set('wallet','متصل نیست؛ دوباره حساب و شبکه را تأیید کنید.');}
async function vaultPost(route,value={}){
 const response=await fetch(route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value),signal:AbortSignal.timeout(20000)});
 const result=await response.json();if(!response.ok)throw Error(result.error||'خطای سرویس بازیابی');return result;
}
$('record-status').onclick=()=>run(async()=>{const r=await vaultPost('/api/record');set('status',`رضایت بیمار: ${r.authorized?'معتبر':'نامعتبر'}؛ رکورد داده: ${r.ready?'آماده':'هنوز ثبت نشده'}`);});
$('read-record').onclick=()=>run(async()=>{
 if($('read-record').disabled)return;$('read-record').disabled=true;$('record-data').textContent='';
 try{
  if(!signer)throw Error('ابتدا حساب پزشک را متصل کنید.');
  const active=signer,epoch=connectionEpoch;await checked(active.provider);
  const state=await vaultPost('/api/record');
  if(!state.authorized)throw Error('بیمار باید دوباره مجوز بدهد.');if(!state.ready)throw Error('رکورد آزمایشی هنوز ثبت نشده است.');
  if((await active.getAddress()).toLowerCase()!==state.doctor.toLowerCase())throw Error('حساب پزشک (Admin آزمایشی) را انتخاب و دوباره متصل کنید.');
  const challenge=await vaultPost('/api/challenge'),m=JSON.parse(challenge.message);
  if(m.purpose!=='IoMT vault read'||m.contract.toLowerCase()!==config.address.toLowerCase()||BigInt(m.chainId)!==BigInt(config.chainId)||m.record!==state.record.id||m.nonce!==challenge.nonce||m.expires<=Date.now()||m.expires>Date.now()+65000)throw Error('چالش امضا با رکورد و شبکه تطبیق ندارد.');
  if(epoch!==connectionEpoch)throw Error('حساب تغییر کرد.');
  set('status','در متامسک پیام IoMT vault read را امضا کنید؛ این درخواست تراکنش یا انتقال وجه نیست.');
  const signature=await active.signMessage(challenge.message);
  if(epoch!==connectionEpoch)throw Error('حساب یا شبکه تغییر کرد.');await checked(active.provider);
  const result=await vaultPost('/api/read',{nonce:challenge.nonce,signature});
  if(epoch!==connectionEpoch)throw Error('حساب یا شبکه تغییر کرد.');
  $('record-data').textContent=JSON.stringify(result.data,null,2);set('status','دادهٔ ساختگی پس از بررسی امضا و مجوز جاری بازیابی شد.');
 }finally{$('read-record').disabled=false;}
});
async function checked(provider){
 const chain=BigInt(await provider.send('eth_chainId',[]));
 if(chain!==BigInt(config.chainId))throw Error('شبکه کیف پول با شبکه پژوهش یکسان نیست.');
 const code=await provider.getCode(config.address);
 if(code==='0x'||ethers.keccak256(code)!==config.codeHash)throw Error('کد قرارداد با نسخه تأییدشده یکسان نیست.');
}
async function load(){
 set('status','در حال بارگذاری دوبارهٔ اطلاعات استقرار…');
 reset();config=undefined;
 const r=await fetch('/deployment.json',{cache:'no-store'});if(!r.ok)throw Error('استقرار هنوز آماده نیست.');config=await r.json();
 abi=(await(await fetch('/abi.json')).json()).abi;
 const scenarioResponse=await fetch('/browser-scenario.json',{cache:'no-store'});
 if(scenarioResponse.ok){const scenario=await scenarioResponse.json();if(scenario.contract.toLowerCase()!==config.address.toLowerCase()||scenario.chainId!==config.chainId)throw Error('سناریوی مرورگر با قرارداد تطبیق ندارد.');config={...config,patient:scenario.patient,doctor:scenario.doctor,deviceId:scenario.deviceId};}
 set('deployment',`شبکه: ${config.networkLabel}\nشناسه شبکه: ${config.chainId}\nقرارداد: ${config.address}\nنوع حسگر: شبیه‌سازی‌شده`);
 $('patient').value=config.patient;$('doctor').value=config.doctor;$('device').value=config.deviceId;
 const rr=await fetch('/pilot-results.json',{cache:'no-store'});if(rr.ok)set('results',JSON.stringify(await rr.json(),null,2));
 set('status','اطلاعات استقرار بارگذاری شد. اکنون «اتصال کیف پول آزمایشی» را بزنید.');
}
function errorText(e){const code=e.code??e.info?.error?.code;
 if(code===4001||code==='ACTION_REJECTED')return 'درخواست اتصال یا امضا در متامسک رد شد. برای تلاش دوباره دکمهٔ اتصال را بزنید.';
 if(code===-32002||e.info?.error?.code===-32002)return 'یک درخواست در متامسک منتظر پاسخ است. پنجرهٔ افزونه را باز و همان درخواست را بررسی کنید.';
 return e.shortMessage||e.message;
}
async function run(fn){try{await fn();}catch(e){set('status',errorText(e));}}
async function connectionStep(label,fn){
 set('status',label+'…');let timer;
 try{return await Promise.race([Promise.resolve().then(fn),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('پاسخ دریافت نشد: '+label+'؛ اگر درخواست متامسک باز است، آن را بررسی کنید.')),20000);})]);}
 catch(e){throw Error(label+' — '+errorText(e));}finally{clearTimeout(timer);}
}
$('refresh').onclick=()=>run(load);
$('switch-network').onclick=()=>run(async()=>{
 if(!config)throw Error('ابتدا وضعیت استقرار را بارگذاری کنید.');
 if(!window.ethereum)throw Error('افزونه کیف پول آزمایشی در مرورگر موجود نیست.');
 reset();
 const chainId='0x'+BigInt(config.chainId).toString(16);
 await connectionStep('تغییر شبکهٔ همین سایت در متامسک',()=>window.ethereum.request({method:'wallet_switchEthereumChain',params:[{chainId}]}));
 const actual=await connectionStep('بررسی شبکهٔ انتخاب‌شده',()=>window.ethereum.request({method:'eth_chainId'}));
 if(BigInt(actual)!==BigInt(config.chainId))throw Error('شبکهٔ سایت هنوز تغییر نکرده است.');
 set('status','شبکهٔ پروژه برای این سایت انتخاب شد. اکنون «اتصال کیف پول آزمایشی» را بزنید.');
});
 $('connect').onclick=()=>run(async()=>{
 if($('connect').disabled)return;
 $('connect').disabled=true;
 try{
 reset();const epoch=connectionEpoch;
 if(!config)throw Error('ابتدا وضعیت استقرار را بارگذاری کنید.');if(!window.ethereum)throw Error('افزونه کیف پول آزمایشی در مرورگر موجود نیست.');
 if(observedWallet!==window.ethereum){
  if(observedWallet?.removeListener)for(const event of ['accountsChanged','chainChanged','disconnect'])observedWallet.removeListener(event,reset);
  observedWallet=window.ethereum;for(const event of ['accountsChanged','chainChanged','disconnect'])observedWallet.on(event,reset);
 }
 const provider=window.ethereum;
 await connectionStep('۱ از ۴: دریافت حساب از متامسک',()=>provider.request({method:'eth_requestAccounts'}));
 const chain=await connectionStep('۲ از ۴: خواندن شناسه شبکه',()=>provider.request({method:'eth_chainId'}));
 if(BigInt(chain)!==BigInt(config.chainId))throw Error(`شبکه کیف پول نادرست است: ${BigInt(chain)}؛ شبکه مورد انتظار: ${config.chainId}`);
 const code=await connectionStep('۳ از ۴: خواندن کد قرارداد از Besu',()=>provider.request({method:'eth_getCode',params:[config.address,'latest']}));
 if(code==='0x'||ethers.keccak256(code)!==config.codeHash)throw Error('کد قرارداد با نسخه تأییدشده یکسان نیست.');
 const p=new ethers.BrowserProvider(provider);
 const candidate=await connectionStep('۴ از ۴: آماده‌سازی حساب برای امضا',()=>p.getSigner()),address=await candidate.getAddress();
 if(epoch!==connectionEpoch)throw Error('حساب یا شبکه هنگام اتصال تغییر کرد؛ دوباره متصل شوید.');
 signer=candidate;set('wallet',address);writes.forEach(x=>$(x).disabled=false);
 set('status',`اتصال موفق است؛ شبکه و کد قرارداد بررسی شدند.\nحساب: ${address}`);
 }catch(e){reset();throw e;}finally{$('connect').disabled=false;}
});
$('query').onclick=()=>run(async()=>{
 if(!config)throw Error('استقرار آماده نیست.');const p=new ethers.JsonRpcProvider(config.rpcUrl);await checked(p);
 const c=new ethers.Contract(config.address,abi,p);set('status',await c.hasAccess($('patient').value,$('device').value,$('doctor').value)?'مجوز جاری معتبر است.':'مجوز جاری معتبر نیست.');
});
async function write(action){
 if(!signer)throw Error('کیف پول متصل نیست.');const activeSigner=signer,epoch=connectionEpoch;await checked(activeSigner.provider);
 const current=(await activeSigner.provider.send('eth_accounts',[]))[0];if(epoch!==connectionEpoch||!current||current.toLowerCase()!==(await activeSigner.getAddress()).toLowerCase()){reset();throw Error('حساب تغییر کرده است.');}
 const c=new ethers.Contract(config.address,abi,activeSigner);let tx;
 if(action==='confirm-device'){
  const d=await c.devices($('device').value);
  if(d.patient.toLowerCase()!==(await activeSigner.getAddress()).toLowerCase())throw Error('برای تأیید دستگاه، حساب Patient را در متامسک انتخاب و دوباره متصل کنید.');
  if(d.confirmed)throw Error('این دستگاه قبلاً تأیید شده است.');
  if(epoch!==connectionEpoch)throw Error('اتصال تغییر کرده است.');
  tx=await c.confirmDevice($('device').value);
 }
 else if(action==='request'){
  const existing=await c.grants($('device').value,await activeSigner.getAddress());
  if(existing.requested)throw Error('درخواست این پزشک قبلاً ثبت شده است؛ منتظر تصمیم بیمار بمانید.');
  if(epoch!==connectionEpoch)throw Error('اتصال تغییر کرده است.');
  tx=await c.requestAccess($('patient').value,$('device').value);
 }
 else{const approved=action==='approve',m=Number($('minutes').value);if(approved&&(!Number.isInteger(m)||m<1||m>43200))throw Error('مدت مجوز نامعتبر است.');const b=await activeSigner.provider.getBlock('latest');if(epoch!==connectionEpoch)throw Error('اتصال تغییر کرده است.');tx=await c.approveAccess($('doctor').value,$('device').value,approved,approved?b.timestamp+m*60:0);}
 set('status','تراکنش ارسال شد؛ در انتظار رسید…');const receipt=await tx.wait();
 if(!receipt||receipt.status!==1)throw Error('تراکنش تأیید نشد.');if(epoch!==connectionEpoch)throw Error('اتصال تغییر کرد؛ رسید تراکنش را دوباره بررسی کنید.');await checked(activeSigner.provider);
 const expected=action==='confirm-device'?'DeviceConfirmed':action==='request'?'AccessRequested':'AccessChanged';
 if(!receipt.logs.some(l=>{try{return l.address.toLowerCase()===config.address.toLowerCase()&&c.interface.parseLog(l)?.name===expected;}catch{return false;}}))throw Error('رویداد مورد انتظار پیدا نشد.');
 set('status',`عملیات با رسید موفق ثبت شد.\n${receipt.hash}`);
}
async function guardedWrite(action){
 if(writePending)return;
 writePending=true;writes.forEach(x=>$(x).disabled=true);
 try{set('status','در حال بررسی درخواست؛ فقط یک درخواست را در متامسک بررسی کنید.');await write(action);}
 finally{writePending=false;writes.forEach(x=>$(x).disabled=!signer);}
}
writes.forEach(x=>$(x).onclick=()=>run(()=>guardedWrite(x)));run(load);
