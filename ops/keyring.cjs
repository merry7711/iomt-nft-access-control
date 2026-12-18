const {spawnSync}=require('child_process'),path=require('path'),fs=require('fs');
const {Wallet}=require('ethers');
function call(operation,file,input){
 const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-File',path.join(__dirname,'key-vault.ps1'),'-Operation',operation,'-Path',file],{input,encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});
 if(r.status!==0)throw Error('DPAPI key operation failed: '+(r.stderr||'').slice(0,500));
 return r.stdout.trim();
}
function seal(file,bytes){call('seal',file,Buffer.from(bytes).toString('base64'));}
function open(file){return Buffer.from(call('open',file),'base64');}
function createWallet(file){const w=Wallet.createRandom();seal(file,Buffer.from(w.privateKey.slice(2),'hex'));return {address:w.address};}
function loadWallet(file,provider){const bytes=open(file);try{return new Wallet('0x'+bytes.toString('hex'),provider);}finally{bytes.fill(0);}}
module.exports={seal,open,createWallet,loadWallet};
