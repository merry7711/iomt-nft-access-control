const fs=require('fs'),path=require('path'),{Wallet,encodeRlp,SigningKey}=require('ethers'),keys=require('./keyring.cjs');
const dir=path.resolve(process.argv[2]||'');if(!process.argv[2]||fs.existsSync(path.join(dir,'genesis.json')))throw Error('Fresh runtime required');
fs.mkdirSync(dir,{recursive:true});const wallets=[];
for(let i=0;i<4;i++){const file=path.join(dir,'keys',`validator${i}.dpapi`);keys.createWallet(file);const w=keys.loadWallet(file);wallets.push(w);fs.writeFileSync(path.join(dir,'keys',`validator${i}.key`),w.privateKey.slice(2),{flag:'wx'});}
keys.createWallet(path.join(dir,'keys/admin.dpapi'));const admin=keys.loadWallet(path.join(dir,'keys/admin.dpapi'));
const genesis={config:{chainId:20261207,berlinBlock:0,londonBlock:0,zeroBaseFee:true,qbft:{blockperiodseconds:2,epochlength:30000,requesttimeoutseconds:4}},nonce:'0x0',timestamp:'0x0',gasLimit:'0x1c9c380',difficulty:'0x1',mixHash:'0x'+'00'.repeat(32),coinbase:'0x'+'00'.repeat(20),extraData:encodeRlp(['0x'+'00'.repeat(32),wallets.map(w=>w.address).sort((a,b)=>a.toLowerCase().localeCompare(b.toLowerCase())),[],'0x',[]]),alloc:{[admin.address]:{balance:'0x3635c9adc5dea00000'}}};
fs.writeFileSync(path.join(dir,'genesis.json'),JSON.stringify(genesis,null,2));
const enodes=wallets.map((w,i)=>`enode://${SigningKey.computePublicKey(w.privateKey,false).slice(4)}@127.0.0.1:${30500+i}`);
for(let i=0;i<4;i++){const data=path.join(dir,`node${i}`);fs.mkdirSync(data);fs.writeFileSync(path.join(data,'static-nodes.json'),JSON.stringify(enodes.filter((_,j)=>i!==j)));}
fs.writeFileSync(path.join(dir,'public.json'),JSON.stringify({chainId:20261207,admin:admin.address,validators:wallets.map(w=>w.address),enodes},null,2));console.log('Four-validator isolated runtime generated');
