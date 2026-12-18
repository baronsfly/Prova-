import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,readdirSync,existsSync,statSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {attachBrowser,comparePerformance} from './performance-compare.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const now=new Date().toISOString(),history=path.resolve('QualityReports',now.replace(/[:.]/g,'-')+'-'+process.pid);
mkdirSync(history,{recursive:true});
const results=[];
const read=file=>readFileSync(file,'utf8');
function walk(dir){
  return readdirSync(dir,{withFileTypes:true}).flatMap(item=>{
    const file=path.join(dir,item.name);
    if(['node_modules','.git','.gradle','build','DerivedData','xcuserdata','.DS_Store','.roster-portal.json'].includes(item.name)||item.isSymbolicLink())return [];
    return item.isDirectory()?walk(file):[file];
  });
}
function digest(files){
  const hash=createHash('sha256');
  for(const file of files.sort())hash.update(file+'\0').update(createHash('sha256').update(readFileSync(file)).digest());
  return hash.digest('hex');
}
const inputs=['Common','scripts','tests','quality','Web','Desktop','IOS','Android'].flatMap(walk).concat(
  ['package.json','package-lock.json','playwright.config.mjs','capacitor.config.json','THIRD_PARTY.md','AGENTS.md','NEXA_CONTROL.md','NexA Quality Control.command'].filter(existsSync));
const revision=digest(inputs);
const git=spawnSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).stdout?.trim();
const bin=name=>path.resolve('node_modules/.bin',name);
const codeRoots=['Common','scripts','quality','tests',...readdirSync('Desktop').filter(f=>f.endsWith('.js')).map(f=>'Desktop/'+f),'IOS/App/App/NexaNative.swift','IOS/App/App/AppDelegate.swift','IOS/App/App/SceneDelegate.swift','Android/app/src/main/java'];
function run(name,exe,args,{json,inspect,env,timeout=180000}={}){
  console.log(name);
  const proc=spawnSync(exe,args,{encoding:'utf8',maxBuffer:64*1024*1024,timeout,env:{...process.env,CI:'1',NO_COLOR:'1',...env}});
  const log=name+'.log';writeFileSync(path.join(history,log),(proc.stdout||'')+'\n'+(proc.stderr||'')+(proc.error?.message||''));
  let state=proc.status===0?'PASS':'FAIL',detail='exit '+proc.status;
  if(inspect)try{
    const parsed=json?JSON.parse(read(path.join(history,json))):proc.stdout;
    const info=inspect(parsed);
    if(info.state&&state==='PASS')state=info.state;
    detail=info.detail;
  }catch(e){state='FAIL';detail='Incomplete evidence: '+e.message}
  results.push({name,state,detail,log,json});
}
const node=process.execPath;
run('fast-check',node,['quality/properties.mjs'],{inspect:out=>({detail:out.trim()})});
run('dependency-cruiser',bin('depcruise'),['--config','quality/dependencies.cjs','--output-type','json','--output-to',path.join(history,'graph.json'),'Common','Desktop/main.js','Desktop/desktop-entry.js','Desktop/preload.js','scripts','quality'],{
  json:'graph.json',inspect:g=>{if(!g.modules.length)throw Error('empty graph');return {state:g.summary.error?'FAIL':'PASS',detail:g.modules.length+' nodes; '+g.summary.violations.length+' violations'}}});
run('vitest',bin('vitest'),['run','--config','quality/vitest.config.mjs','--reporter=json','--outputFile='+path.join(history,'vitest.json')],{
  json:'vitest.json',inspect:j=>({state:j.numTotalTests>0&&j.numPassedTests===j.numTotalTests?'PASS':'FAIL',detail:j.numPassedTests+'/'+j.numTotalTests+' passed'})});
const exceptions=existsSync('quality/exceptions.json')?JSON.parse(read('quality/exceptions.json')):{};
run('jscpd',bin('jscpd'),['--fail-on-empty','-r','json','-o',history,'-i','**/vendor/**,**/node_modules/**,**/public/**',...codeRoots],{
  json:'jscpd-report.json',inspect:j=>{
    const t=j.statistics.total;if(!t.sources)throw Error('empty scan');
    const detail=t.clones+' matches, '+t.duplicatedLines+'/'+t.lines+' lines ('+t.percentage.toFixed(2)+'%)';
    const allowed=exceptions.jscpd;
    if(!t.clones)return {state:'PASS',detail};
    if(allowed&&t.clones<=allowed.maxClones&&t.duplicatedLines<=allowed.maxDuplicatedLines)
      return {state:'PASS',detail:detail+' · approved '+allowed.approved};
    return {state:'WARNING',detail};
  }});
run('knip',bin('knip'),['--config','quality/knip.json','--reporter','json','--output-file',path.join(history,'knip.json')],{json:'knip.json',inspect:j=>({state:j.issues.length?'WARNING':'PASS',detail:[j.issues.length+' files with findings', ...j.issues.flatMap(issue =>
    Object.entries(issue).filter(([,items])=>Array.isArray(items)).flatMap(([category,items])=>
      items.map(item=>issue.file+(item.line?':'+item.line:'')+' — '+category+' — '+item.name)))].join('\n')})});
run('nqg',node,['quality/nqg.mjs'],{inspect:out=>{
  const parsed=JSON.parse(out.trim().split('\n').at(-1));
  return {state:parsed.state==='PASS'?'PASS':'FAIL',detail:parsed.detail};
}});
const tests=readdirSync('tests').filter(f=>f.endsWith('.test.mjs')).map(f=>'tests/'+f);
run('node-regressions',node,['--test','--experimental-test-coverage','--test-coverage-include=Common/**/*.mjs',...tests],{inspect:out=>({detail:out.split('\n').filter(l=>/tests |pass |fail |skipped |all files/.test(l)).slice(-9).join('\n')})});
for(const file of ['credit-hours-night','trip-hourly-rate'])run(file,node,['tests/'+file+'.mjs']);
// A diagnostic run must never certify a release without browser evidence.
const browserPerformance=path.join(history,'browser-performance.json');
const nodePerformance=path.join(history,'performance.json');
if (process.argv.includes('--diagnostic-no-chrome')) {
  results.push({name:'browser', state:'FAIL', detail:'NOT RUN: Chrome launch prohibited in this environment. Full validation required.'});
} else {
  run('browser',bin('playwright'),['test','--output',path.join(history,'browser-results')],{timeout:300000,env:{NEXA_PERFORMANCE_BROWSER:browserPerformance}});
}
run('performance',bin('vitest'),['bench','--config','quality/vitest.bench.config.mjs'],{timeout:300000,
  env:{NEXA_PERFORMANCE_OUT:nodePerformance,NODE_OPTIONS:[process.env.NODE_OPTIONS,'--expose-gc'].filter(Boolean).join(' ')},
  json:'performance.json',
  inspect:current=>{
    let browser=null;
    if(existsSync(browserPerformance))browser=JSON.parse(read(browserPerformance));
    const baseline=JSON.parse(read(path.join('quality','performance-baseline.json')));
    return comparePerformance(baseline,attachBrowser(current,browser));
  }});
results.push({name:'instruments',state:'SKIP',detail:'Periodic iPhone check, including WebContent. Run quality/instruments.sh while the phone is connected. This run does not use it.'});
const modules=['core-records','operational-persist','activity-engine','account-isolation','roster-planning','logbook-search','layover-engine','layover-quantities','layover-settings','layover-contracts','layover-views','universal-payroll','activity-types','statistics','expiry-presentation','aeroline-roster','logten-migration','duty-sessions','ftl-limits','weekly-rest','acars-flt-log','calendar-import','easa-export','night-route','crew-directory','roster-alarm-plan','today-briefing'];
const graph=JSON.parse(existsSync(path.join(history,'graph.json'))?read(path.join(history,'graph.json')):'{"modules":[]}');
const moduleScope=modules.map((name,i)=>({id:'M'+String(i+1).padStart(2,'0'),source:name,analyzed:graph.modules.some(m=>m.source==='Common/modules/'+name+'.mjs')}));
const outputs=['Web','IOS/App/App/public','Android/app/src/main/assets/public'];
function outputDigest(dir){
  const files=walk(dir).filter(f=>!['cordova.js','cordova_plugins.js'].includes(path.basename(f))).sort();
  const h=createHash('sha256');for(const file of files)h.update(path.relative(dir,file)+'\0').update(createHash('sha256').update(readFileSync(file)).digest());return {dir,files:files.length,hash:h.digest('hex')};
}
let builds=[];
try{builds=outputs.map(outputDigest);results.push({name:'shared-assets',state:builds[0].files&&builds.every(b=>b.hash===builds[0].hash)?'PASS':'FAIL',detail:JSON.stringify(builds)})}catch(e){results.push({name:'shared-assets',state:'FAIL',detail:e.message})}
const gaps=['Critical rules across M01–M22 and native/dynamic entry points require review. M09 has shared classification code, not a standalone training engine.','Beta packages, offline restart on devices, startup time and end-to-end import/sync timings require evidence on the current revision.','Compare package sizes, memory and repeated timings after authorized cleanup. Local digest and parser timings are component measurements.','Node coverage records executed lines, branches and functions of the measured suite. Full application statement coverage and operational rule coverage are incomplete.'];
const state=results.some(r=>r.state==='FAIL')?'FAIL':results.some(r=>r.state==='WARNING')||gaps.length?'WARNING':'PASS';
const summary={now,git,revision,state,results,moduleScope,gaps,sourceBytes:walk('Common').reduce((n,f)=>n+statSync(f).size,0),builds};
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const rows=results.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+r.state+'</td><td><pre>'+esc(r.detail)+'</pre></td><td>'+[r.log,r.json].filter(Boolean).map(f=>'<a href="'+esc(f)+'">'+esc(f)+'</a>').join(' ')+'</td></tr>').join('');
const html='<!doctype html><meta charset=utf-8><title>NexA Quality Control</title><style>body{font:16px system-ui;max-width:1100px;margin:3rem auto;padding:1rem}td,th{border-bottom:1px solid #aaa;text-align:left;padding:.6rem}pre{white-space:pre-wrap;overflow-wrap:anywhere}</style><h1>NexA Quality Control · '+state+'</h1><p>'+now+' · Git '+git+' · SHA-256 '+revision+'</p><table><tr><th>Check</th><th>Status</th><th>Result</th><th>Evidence</th></tr>'+rows+'</table><h2>Module scope</h2><p>'+moduleScope.map(m=>esc(m.id+' '+m.source+' ['+(m.analyzed?'static':'missing')+']')).join(' · ')+'</p><h2>Open validation items</h2><ul>'+gaps.map(g=>'<li>'+esc(g)+'</li>').join('')+'</ul><p>Common source and assets: '+summary.sourceBytes+' bytes.</p>';
writeFileSync(path.join(history,'report.json'),JSON.stringify(summary,null,2));
writeFileSync(path.join(history,'index.html'),html);
const all=readdirSync('QualityReports',{withFileTypes:true}).filter(e=>e.isDirectory()&&existsSync(path.join('QualityReports',e.name,'index.html'))).map(e=>e.name).sort().reverse();
writeFileSync('QualityReports/index.html','<!doctype html><meta charset=utf-8><title>NexA Quality Control</title><h1>NexA Quality Control</h1><ul>'+all.map(d=>'<li><a href="'+esc(d)+'/index.html">'+esc(d)+'</a></li>').join('')+'</ul>');
console.log(state,history);if(state!=='PASS')process.exitCode=1;
