import {build} from 'esbuild';
import {cp,mkdir,readFile,readdir,rm,writeFile} from 'node:fs/promises';
import path from 'node:path';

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
const sw=await readFile('Web/sw-16.12.js','utf8');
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
