const fs=require('fs'),path=require('path');
const {Wallet,encodeRlp}=require('ethers');
const keyring=require('./keyring.cjs');
const dir=path.resolve(process.argv[2]||'');
if(!process.argv[2]||fs.existsSync(path.join(dir,'genesis.json')))throw Error('Provide a fresh dedicated runtime directory');
fs.mkdirSync(dir,{recursive:true});
const accounts={};
for(const name of ['admin','patient','fog','doctor','device','validator']){
 const file=path.join(dir,'keys',name+'.dpapi');
 accounts[name]=fs.existsSync(file)?{address:keyring.loadWallet(file).address}:keyring.createWallet(file);
}
const validator=keyring.loadWallet(path.join(dir,'keys/validator.dpapi'));
// Besu requires its validator key on disk. Parent directory inherits restricted ACL.
fs.writeFileSync(path.join(dir,'keys/validator.key'),validator.privateKey.slice(2),{flag:'wx'});
const alloc={};for(const a of Object.values(accounts))alloc[a.address]={balance:'0x3635c9adc5dea00000'};
const genesis={config:{chainId:20261117,berlinBlock:0,londonBlock:0,zeroBaseFee:true,qbft:{blockperiodseconds:1,epochlength:30000,requesttimeoutseconds:4}},nonce:'0x0',timestamp:'0x0',gasLimit:'0x1c9c380',difficulty:'0x1',mixHash:'0x0000000000000000000000000000000000000000000000000000000000000000',coinbase:'0x0000000000000000000000000000000000000000',extraData:encodeRlp(['0x'+'00'.repeat(32),[validator.address],[],'0x',[]]),alloc};
fs.writeFileSync(path.join(dir,'genesis.json'),JSON.stringify(genesis,null,2));
fs.writeFileSync(path.join(dir,'accounts.json'),JSON.stringify(accounts,null,2));
console.log(JSON.stringify({runtime:dir,accounts,network:'QBFT single-validator research network'}));
