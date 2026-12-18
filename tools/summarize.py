from pathlib import Path
import json,statistics,math
root=Path(__file__).resolve().parent.parent;pilot=root
def pct(xs,p):return sorted(xs)[math.ceil(len(xs)*p)-1]
d=json.loads((pilot/'revision-load-results.json').read_text());assert d.get('finished') and not d.get('error')
rows=[]
for op in ['identity','signed_digest']:
 for c in [1,4,8]:
  runs=[r for r in d['runs'] if r['operation']==op and r['concurrency']==c];assert len(runs)==3
  records=[v for r in runs for v in r['records']];assert len(records)==48
  rates=[r['txPerSecond'] for r in runs];lat=[r['ms'] for r in records];gas=[int(r['gas']) for r in records]
  rows.append({'operation':op,'concurrency':c,'success':len(records),'rateMean':statistics.mean(rates),'rateSD':statistics.stdev(rates),'latencyMedian':pct(lat,.5),'latencyP95':pct(lat,.95),'gasMean':statistics.mean(gas),'gasMin':min(gas),'gasMax':max(gas)})
f=json.loads((pilot/'fog-components-results.json').read_text());assert f.get('finished') and not f.get('error')
fog=[]
for count in [1,8,32]:
 runs=[r for r in f['runs'] if r['devices']==count];records=[v for r in runs for v in r['records']]
 combined=[r['stageMs']+r['verifyMs'] for r in records]
 fog.append({'devices':count,'records':len(records),'stageMedian':pct([r['stageMs'] for r in records],.5),'verifyMedian':pct([r['verifyMs'] for r in records],.5),'sumMedian':pct(combined,.5),'sumP95':pct(combined,.95),'cpuMsPerRecordMean':statistics.mean((r['stageCpuMs']+r['verifyCpuMs'])/r['count'] for r in runs),'cpuMsPerRecordSD':statistics.stdev((r['stageCpuMs']+r['verifyCpuMs'])/r['count'] for r in runs),'maxRSSMiB':max(r['rssMaxBytes'] for r in runs)/1048576,'rssStartMiBMin':min(r['rssStartBytes'] for r in runs)/1048576})
s={'ledger':rows,'fog':fog,'ledgerTotal':sum(r['success'] for r in rows),'fogTotal':sum(r['records'] for r in fog),'sourceSHA256':d['sourceSHA256'],'node':f['environment']['node']}
(root/'new-summary.json').write_text(json.dumps(s,indent=2));print(json.dumps(s,indent=2))
