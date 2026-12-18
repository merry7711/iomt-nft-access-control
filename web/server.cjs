const http=require('http'),fs=require('fs'),path=require('path');
const base=path.join(__dirname,'..');
const {createVaultAPI}=require('./vault-api.cjs');
let vaultAPI;
const ethersRoot=path.dirname(path.dirname(require.resolve('ethers')));
const routes={
 '/':['index.html','text/html; charset=utf-8'], '/app.js':['app.js','text/javascript'], '/style.css':['style.css','text/css'],
 '/ethers.js':[path.join(ethersRoot,'dist/ethers.umd.min.js'),'text/javascript'],
 '/deployment.json':[path.join(base,'deployment.json'),'application/json'],
 '/browser-scenario.json':[path.join(base,'browser-scenario.json'),'application/json'],
 '/abi.json':[path.join(base,'artifacts/NFTIoTFinalV2.json'),'application/json'],
 '/pilot-results.json':[path.join(base,'pilot-results.json'),'application/json']
};
const server=http.createServer((req,res)=>{
 if(req.headers.host!=='127.0.0.1:8787'){res.writeHead(403);return res.end('Host denied');}
 if(['/api/record','/api/challenge','/api/read'].includes(req.url)){
  try{vaultAPI ||= createVaultAPI({root:base,runtime:process.env.IOMT_RUNTIME||'C:/Users/merry/tmp/iomt-besu-pilot'});void vaultAPI(req,res).catch(()=>{if(!res.headersSent)res.writeHead(503);res.end();});}
  catch{res.writeHead(503);res.end('Vault unavailable');}return;
 }
 if(req.method!=='GET'){res.writeHead(405);return res.end();}
 const route=routes[req.url];if(!route){res.writeHead(404);return res.end();}
 res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self' http://127.0.0.1:18545; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
 res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');res.setHeader('Referrer-Policy','no-referrer');
 const file=path.isAbsolute(route[0])?route[0]:path.join(__dirname,route[0]);
 if(!fs.existsSync(file)){res.writeHead(503);return res.end('Deployment not ready');}
 res.setHeader('Content-Type',route[1]);res.end(fs.readFileSync(file));
});
server.listen(8787,'127.0.0.1',()=>console.log('UI http://127.0.0.1:8787'));
server.requestTimeout=10000;
