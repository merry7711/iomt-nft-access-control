const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..'),read=n=>JSON.parse(fs.readFileSync(path.join(root,n),'utf8'));
const rows=[];
for(const [operation,runs] of [['identity',read('research-besu-results.json').load],['signed_digest',read('research-data-load-results.json').runs]])for(const concurrency of [1,4,8]){
 const selected=runs.filter(x=>x.concurrency===concurrency),times=selected.flatMap(x=>(x.transactions||x.records).map(t=>t.ms)).sort((a,b)=>a-b),rates=selected.map(x=>x.confirmedTxPerSecond);
 if(selected.length!==3||selected.some(x=>x.success!==16||x.errors.length))throw Error('Incomplete benchmark');
 rows.push({operation,concurrency,repeats:3,success:times.length,meanRunTxPerSecond:rates.reduce((a,b)=>a+b,0)/3,minRunTxPerSecond:Math.min(...rates),maxRunTxPerSecond:Math.max(...rates),medianMs:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1]});
}
fs.writeFileSync(path.join(root,'benchmark-summary.json'),JSON.stringify({method:'Arithmetic mean of 3 run throughputs; pooled nearest-rank percentiles over 48 receipts per operation/concurrency. Four colocated validators. Not saturation or clinical latency.',rows},null,2));
fs.writeFileSync(path.join(root,'benchmark-summary.csv'),Object.keys(rows[0]).join(',')+'\n'+rows.map(r=>Object.values(r).join(',')).join('\n'));
const max=Math.max(...rows.map(x=>x.meanRunTxPerSecond)),bars=rows.map((r,i)=>`<text x="15" y="${50+i*48}" font-size="13">${r.operation} / c=${r.concurrency}</text><rect x="180" y="${34+i*48}" width="${r.meanRunTxPerSecond/max*390}" height="24" fill="${r.operation==='identity'?'#2563eb':'#0d9488'}"/><text x="${188+r.meanRunTxPerSecond/max*390}" y="${51+i*48}" font-size="13">${r.meanRunTxPerSecond.toFixed(3)}</text>`).join('');
fs.writeFileSync(path.join(root,'benchmark-throughput.svg'),`<svg xmlns="http://www.w3.org/2000/svg" width="680" height="355" viewBox="0 0 680 355"><rect width="680" height="355" fill="white"/><g font-family="Arial" fill="#172033"><text x="15" y="20" font-size="15">Confirmed transactions/s — mean of 3 runs, 16 transactions/run</text>${bars}<text x="15" y="342" font-size="12">4 QBFT validators on ONE host; controlled sample, not maximum capacity.</text></g></svg>`);
console.log(rows);
