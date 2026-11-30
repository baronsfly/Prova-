import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';
import {cp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';

const pkg=JSON.parse(await readFile('package.json','utf8'));
const APP_VERSION=String(pkg.version||'').trim();
if(!/^\d+\.\d+$/.test(APP_VERSION))throw new Error(`package.json version must be like 18.0 (got ${APP_VERSION||'empty'})`);
let shortHash='';
try{shortHash=execFileSync('git',['rev-parse','--short','HEAD'],{encoding:'utf8'}).trim()}catch{}
if(!shortHash)shortHash='local';
// Compact UTC stamp + short hash for rollback identity (Africa/Casablanca = UTC).
const stamp=new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d+Z$/,'Z');
const BUILD_ID=`${stamp}-${shortHash}`;

const badge=`${APP_VERSION} · ${BUILD_ID}`;
const cacheName=`pilotlog-${APP_VERSION}-${BUILD_ID}`;

let indexHtml=await readFile('Web/index.html','utf8');
indexHtml=indexHtml.replace(/<span class="version-badge">[^<]*<\/span>/,`<span class="version-badge">${badge}</span>`);
await writeFile('Web/index.html',indexHtml);

let appJs=await readFile('Web/pilotlog-16.12.js','utf8');
if(!/const BUILD_ID=/.test(appJs)){
  appJs=appJs.replace(/(const APP_VERSION='[^']*';)/,`$1\nconst BUILD_ID=''; // stamped by scripts/build.mjs`);
}
if(!/APP_VERSION\+\(BUILD_ID\?' · '\+BUILD_ID:''\)/.test(appJs)&&/console\.log\('NexA '\+APP_VERSION\+' loaded'\)/.test(appJs)){
  appJs=appJs.replace(/console\.log\('NexA '\+APP_VERSION\+' loaded'\);/,"console.log('NexA '+APP_VERSION+(BUILD_ID?' · '+BUILD_ID:'')+' loaded');");
}
appJs=appJs
  .replace(/const APP_VERSION='[^']*';/,`const APP_VERSION='${APP_VERSION}';`)
  .replace(/const BUILD_ID='[^']*';/,`const BUILD_ID='${BUILD_ID}';`);
await writeFile('Web/pilotlog-16.12.js',appJs);

let sw=await readFile('Web/sw-16.12.js','utf8');
sw=sw.replace(/^const CACHE='[^']*';/m,`const CACHE='${cacheName}';`);
await writeFile('Web/sw-16.12.js',sw);

await rm('Web/modules',{recursive:true,force:true});
await cp('Main/modules','Web/modules',{recursive:true});
await build({entryPoints:['Main/src/native.js'],bundle:true,format:'iife',target:['safari15','chrome100'],outfile:'Web/native.js',minify:false});

async function files(dir){
  const out=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    if(entry.name==='.DS_Store')continue;
    const item=path.join(dir,entry.name);
    out.push(...(entry.isDirectory()?await files(item):[item]));
  }
  return out;
}
const moduleAssets=(await files('Web/modules')).sort().map(item=>'./'+item.slice(4));
const assets=['./','./index.html','./native.js','./pilotlog-16.12.js','./pilotlog-16.12.css','./payslips.mjs?v=16.12','./payslip-cloud.mjs?v=16.12','./payslip-compare.mjs?v=16.12','./document-pdf.mjs',...moduleAssets,'./manifest.webmanifest','./nexa-wordmark.png','./nexa-icon-192.png','./nexa-icon-512.png','./nexa-apple-touch-icon-180.png',...(await files('Web/vendor')).filter(item=>!/license/i.test(path.basename(item))).map(item=>'./'+item.slice(4))];
sw=await readFile('Web/sw-16.12.js','utf8');
const essential=['./index.html','./native.js','./pilotlog-16.12.js','./pilotlog-16.12.css','./nexa-wordmark.png','./payslips.mjs?v=16.12','./payslip-cloud.mjs?v=16.12','./payslip-compare.mjs?v=16.12','./document-pdf.mjs',...moduleAssets,'./vendor/pdfjs/pdf.min.js','./vendor/pdfjs/pdf.worker.min.js'];
await writeFile('Web/sw-16.12.js',sw.replace(/^const ESSENTIAL=.*;$/m,`const ESSENTIAL=${JSON.stringify(essential)};`).replace(/^const ASSETS=.*;$/m,`const ASSETS=${JSON.stringify(assets)};`));

const nativeOnly=new Set(['cordova.js','cordova_plugins.js']);
async function relativeFiles(dir){
  const out=[];
  let entries=[];
  try{entries=await readdir(dir,{withFileTypes:true})}catch{return out}
  for(const entry of entries){
    if(entry.name==='.DS_Store')continue;
    const abs=path.join(dir,entry.name);
    if(entry.isDirectory())out.push(...(await relativeFiles(abs)).map(name=>path.join(entry.name,name)));
    else out.push(entry.name);
  }
  return out;
}
async function mirrorWeb(target){
  await mkdir(target,{recursive:true});
  const source=new Set(await relativeFiles('Web'));
  for(const name of source){
    const dest=path.join(target,name);
    await mkdir(path.dirname(dest),{recursive:true});
    await cp(path.join('Web',name),dest);
  }
  for(const name of await relativeFiles(target)){
    if(!source.has(name)&&!nativeOnly.has(name))await rm(path.join(target,name));
  }
}
await mirrorWeb('IOS/App/App/public');
await mirrorWeb('Android/app/src/main/assets/public');

console.log(`NexA ${badge} → Web + iOS public + Android public (SW ${cacheName})`);
