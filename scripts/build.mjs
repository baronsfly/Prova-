import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {cp,lstat,mkdir,mkdtemp,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=path.join(root,'Common');
const destinations=[
  path.join(root,'Web'),
  path.join(root,'IOS/App/App/public'),
  path.join(root,'Android/app/src/main/assets/public')
];
const target = process.argv[2] || 'all';
// Serialize publishers and cleaners. The OS releases the lock even on SIGKILL.
if (process.argv[3] !== '--locked') {
  const lock = [
    'import fcntl, os, sys',
    'fd = os.open(sys.argv[1], os.O_RDONLY)',
    'fcntl.flock(fd, fcntl.LOCK_EX)',
    'os.set_inheritable(fd, True)',
    'os.execv(sys.argv[2], sys.argv[2:])',
  ].join('\n');
  execFileSync('python3', ['-c', lock, root, process.execPath, process.argv[1], target, '--locked'], {stdio:'inherit'});
  process.exit(0);
}
const names = ['web', 'ios', 'android'];
if (target !== 'clean' && target !== 'all' && !names.includes(target)) throw new Error('Unknown build target: ' + target);
// A killed publisher cannot run finally. Recover before any target can succeed.
const pending = path.join(root, '.nexa-build-pending');
let recovering = false;
try {
  await readFile(pending);
  recovering = true;
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const outputs = recovering || target === 'all' ? destinations : [destinations[names.indexOf(target)]];
const nativeOnly=new Set(['cordova.js','cordova_plugins.js']);

const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8'));
const APP_VERSION=String(pkg.version||'').trim();
if(!/^\d+\.\d+$/.test(APP_VERSION))throw new Error(`package.json version must be like 18.0 (got ${APP_VERSION||'empty'})`);
let shortHash='';
try{shortHash=execFileSync('git',['rev-parse','--short','HEAD'],{cwd:root,encoding:'utf8'}).trim()}catch{}
if(!shortHash)shortHash='local';
const stage=await mkdtemp(path.join(tmpdir(),'nexa-common-'));
try{
  await copySource(source,stage);
  await build({
    absWorkingDir:root,
    entryPoints:[path.join(source,'src/native.js')],
    bundle:true,
    format:'iife',
    target:['safari15','chrome100'],
    outfile:path.join(stage,'native.js'),
    minify:false
  });

  const inputs = createHash('sha256');
  for (const file of (await relativeFiles(stage)).sort()) {
    inputs.update(file + '\0').update(await digest(path.join(stage, file)));
  }
  for (const file of ['THIRD_PARTY.md', 'scripts/build.mjs', 'package-lock.json']) {
    inputs.update(await digest(path.join(root, file)));
  }
  const BUILD_ID = inputs.digest('hex').slice(0, 16) + '-' + shortHash;
  const sequenceFile=path.join(root,'build-sequence.json');
  let previousSequence=null;
  try{previousSequence=JSON.parse(await readFile(sequenceFile,'utf8'))}catch(error){if(error.code!=='ENOENT')throw error}
  const previousNumber=Number(previousSequence?.number||0);
  if(!Number.isInteger(previousNumber)||previousNumber<0||previousNumber>9999)throw new Error('Invalid build sequence');
  const buildNumber=previousSequence?.buildId===BUILD_ID?previousNumber:previousNumber+1;
  if(buildNumber<1||buildNumber>9999)throw new Error('Four-digit build sequence exhausted');
  const badge = APP_VERSION + ' · ' + String(buildNumber).padStart(4,'0');
  const cacheName = 'pilotlog-' + APP_VERSION + '-' + BUILD_ID;

  let indexHtml=await readFile(path.join(stage,'index.html'),'utf8');
  indexHtml=indexHtml.replace(/<span class="version-badge">[^<]*<\/span>/,`<span class="version-badge">${badge}</span>`);
  const register = await readFile(path.join(root, 'THIRD_PARTY.md'), 'utf8');
  const creditsHtml = await renderCredits(register);
  indexHtml = indexHtml.replace('<!-- build:acknowledgements -->', () => creditsHtml);
  await writeFile(path.join(stage,'index.html'),indexHtml);

  let appJs=await readFile(path.join(stage,'pilotlog-16.12.js'),'utf8');
  if(!/const BUILD_ID=/.test(appJs)){
    appJs=appJs.replace(/(const APP_VERSION='[^']*';)/,`$1\nconst BUILD_ID=''; // stamped by scripts/build.mjs`);
  }
  if(!/APP_VERSION\+\(BUILD_ID\?' · '\+BUILD_ID:''\)/.test(appJs)&&/console\.log\('NexA '\+APP_VERSION\+' loaded'\)/.test(appJs)){
    appJs=appJs.replace(/console\.log\('NexA '\+APP_VERSION\+' loaded'\);/,"console.log('NexA '+APP_VERSION+(BUILD_ID?' · '+BUILD_ID:'')+' loaded');");
  }
  appJs=appJs
    .replace(/const APP_VERSION='[^']*';/,`const APP_VERSION='${APP_VERSION}';`)
    .replace(/const BUILD_ID='[^']*';/,`const BUILD_ID='${String(buildNumber).padStart(4,'0')}';`);
  await writeFile(path.join(stage,'pilotlog-16.12.js'),appJs);

  let sw=await readFile(path.join(stage,'sw-16.12.js'),'utf8');
  sw=sw.replace(/^const CACHE='[^']*';/m,`const CACHE='${cacheName}';`);
  await writeFile(path.join(stage,'sw-16.12.js'),sw);

  const moduleAssets=(await files(path.join(stage,'modules'))).sort().map(item=>'./'+path.relative(stage,item).split(path.sep).join('/'));
  const vendorAssets=(await files(path.join(stage,'vendor'))).filter(item=>!/license/i.test(path.basename(item))).map(item=>'./'+path.relative(stage,item).split(path.sep).join('/'));
  const assets=['./','./index.html','./native.js','./pilotlog-16.12.js','./pilotlog-16.12.css','./payslips.mjs?v=16.12','./payslip-cloud.mjs?v=16.12','./payslip-compare.mjs?v=16.12','./document-pdf.mjs',...moduleAssets,'./manifest.webmanifest','./nexa-wordmark.png','./nexa-splash-phone.svg','./nexa-splash-ipad.svg','./nexa-icon-192.png','./nexa-icon-512.png','./nexa-apple-touch-icon-180.png',...vendorAssets];
  const essential=['./index.html','./native.js','./pilotlog-16.12.js','./pilotlog-16.12.css','./nexa-wordmark.png','./nexa-splash-phone.svg','./nexa-splash-ipad.svg','./payslips.mjs?v=16.12','./payslip-cloud.mjs?v=16.12','./payslip-compare.mjs?v=16.12','./document-pdf.mjs',...moduleAssets,'./vendor/pdfjs/pdf.min.js','./vendor/pdfjs/pdf.worker.min.js'];
  sw=await readFile(path.join(stage,'sw-16.12.js'),'utf8');
  await writeFile(path.join(stage,'sw-16.12.js'),sw.replace(/^const ESSENTIAL=.*;$/m,`const ESSENTIAL=${JSON.stringify(essential)};`).replace(/^const ASSETS=.*;$/m,`const ASSETS=${JSON.stringify(assets)};`));

  const manifest = {};
  for (const name of (await relativeFiles(stage)).sort()) {
    manifest[name] = await digest(path.join(stage, name));
  }
  await writeFile(path.join(stage, 'nexa-build.json'), JSON.stringify({build: badge, files: manifest}));
  // Never replace an output containing local work or an unexpected file.
  for (const dir of target === 'clean' ? destinations : outputs) {
    let current = root;
    for (const part of path.relative(root, dir).split(path.sep)) {
      current = path.join(current, part);
      if ((await lstat(current).catch(e => {if(e.code !== 'ENOENT') throw e}))?.isSymbolicLink())
        throw new Error('Refusing linked output: ' + current);
    }
    const entries = await relativeFiles(dir);
    const previous = entries.includes('nexa-build.json')
      ? JSON.parse(await readFile(path.join(dir,'nexa-build.json'),'utf8')).files : {};
    for (const name of entries) {
      const file = path.join(dir, name);
      if (!(await lstat(file)).isFile()) throw new Error('Unexpected output: ' + file);
      if (nativeOnly.has(name) || name === 'nexa-build.json') continue;
      const hash = await digest(file);
      if (hash !== manifest[name] && hash !== previous[name])
        throw new Error('Local changes detected, publication stopped: ' + file);
    }
  }
  if (target === 'clean') {
    if (recovering) throw new Error('Interrupted build: run npm run build before cleaning');
    const approved = [];
    for (const dir of destinations) {
      const entries = await relativeFiles(dir);
      for (const name of entries) {
        if (nativeOnly.has(name)) continue;
        const file = path.join(dir, name);
        if (!(await lstat(file)).isFile() ||
            (name !== 'nexa-build.json' && !Object.hasOwn(manifest, name)) ||
            await digest(file) !== await digest(path.join(stage, name)))
          throw new Error('Unverified output, cleanup cancelled: ' + file);
        approved.push(file);
      }
    }
    for (const file of approved) await rm(file);
    console.log('Verified generated files removed:', approved.length);
  } else {
    if(previousSequence?.buildId!==BUILD_ID)
      await writeFile(sequenceFile,JSON.stringify({number:buildNumber,buildId:BUILD_ID})+'\n');
    if (outputs === destinations) await writeFile(pending, badge);
    for (const destination of outputs) await publish(stage, destination);
    const mismatch=await compareOutputs([stage,...outputs]);
    if(mismatch.length){
      console.error('Shared output differs between platforms:');
      for(const line of mismatch)console.error(line);
      process.exitCode=1;
    }else{
      if (outputs === destinations) await rm(pending);
      console.log(`NexA ${badge} → Common → ${target} (${outputs.length} verified)`);
    }
  }
}finally{
  await rm(stage,{recursive:true,force:true});
}

async function copySource(from,to){
  await mkdir(to,{recursive:true});
  for(const name of await relativeFiles(from)){
    if(name==='native.js'||name==='src'||name.startsWith(`src${path.sep}`))continue;
    const dest=path.join(to,name);
    await mkdir(path.dirname(dest),{recursive:true});
    await cp(path.join(from,name),dest);
  }
}
async function files(dir){
  const out=[];
  for(const entry of await readdir(dir,{withFileTypes:true})){
    if(entry.name==='.DS_Store')continue;
    const item=path.join(dir,entry.name);
    out.push(...(entry.isDirectory()?await files(item):[item]));
  }
  return out;
}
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
async function publish(from, target) {
  const parent = path.dirname(target);
  await mkdir(parent, {recursive:true});
  const next = await mkdtemp(path.join(parent, '.nexa-stage-'));
  try {
    await cp(from, next, {recursive:true});
    for (const name of nativeOnly) {
      try {
        await cp(path.join(target, name), path.join(next, name));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    const mismatch = await compareOutputs([from, next]);
    if (mismatch.length) throw new Error(mismatch.join('\n'));
    try {
      await rename(next, target);
    } catch (error) {
      if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
      // Exchange complete directories in one filesystem operation.
      const swap = [
        'import ctypes, os, sys',
        'lib = ctypes.CDLL(None, use_errno=True)',
        'a, b = map(os.fsencode, sys.argv[1:])',
        'if sys.platform == "darwin": result = lib.renamex_np(a, b, 2)',
        'elif sys.platform.startswith("linux"): result = lib.renameat2(-100, a, -100, b, 2)',
        'else: raise RuntimeError("Atomic directory exchange unavailable")',
        'if result: raise OSError(ctypes.get_errno(), os.strerror(ctypes.get_errno()))',
      ].join('\n');
      execFileSync('python3', ['-c', swap, next, target]);
    }
  } finally {
    await rm(next, {recursive:true, force:true});
  }
}
async function digest(file){
  const hash=createHash('sha256');
  hash.update(await readFile(file));
  return hash.digest('hex');
}
async function compareOutputs(dirs){
  const maps=new Map();
  for(const dir of dirs){
    try{await readdir(dir)}catch{return [`missing platform output: ${path.relative(root,dir)}`]}
    const listed=new Map();
    for(const name of await relativeFiles(dir)){
      if(nativeOnly.has(path.basename(name)))continue;
      listed.set(name,await digest(path.join(dir,name)));
    }
    maps.set(dir,listed);
  }
  const [first,...rest]=dirs;
  const base=maps.get(first);
  const lines=[];
  for(const dir of rest){
    const other=maps.get(dir);
    for(const name of new Set([...base.keys(),...other.keys()])){
      if(base.get(name)!==other.get(name))lines.push(`${name}: ${path.relative(root,first)} ≠ ${path.relative(root,dir)}`);
    }
  }
  return lines;
}

async function renderCredits(register) {
  const sections = register.split(/^#{2,3} /m);
  function section(title) {
    const body = sections.find(text => text.split('\n')[0] === title);
    if (!body) throw new Error('Missing credits section: ' + title);
    return body.slice(body.indexOf('\n')).trim();
  }
  function rows(title) {
    const lines = section(title).split('\n').filter(line => line.startsWith('|')).slice(2);
    if (!lines.length) throw new Error('Empty credits table: ' + title);
    return lines.map(line => line.slice(1, -1).split('|').map(cell => cell.trim()));
  }
  const escape = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const terms = new Map(rows('Upstream license verification — 2026-12-02').map(row => [row[0], row[1]]));
  function credits(title) {
    return rows(title).map(([name, author, role]) =>
      '<p><strong>' + escape(name) + '</strong> — ' + escape([role, author, terms.get(name)].filter(Boolean).join(' · ')) + '</p>'
    ).join('');
  }
  const tools = rows('Installed development and quality tools').map(([name, version, file, license, author]) =>
    '<p><strong>' + escape(name + ' ' + version) + '</strong> — ' + escape(license + ' · ' + author)
    + (' · ' + escape(file.replaceAll('`', ''))) + '</p>'
  ).join('');
  const notices = await Promise.all(rows('Bundled license texts').map(async ([label, asset]) => {
    const text = await readFile(path.join(source, asset), 'utf8');
    return '<details><summary>' + escape(label) + '</summary><pre style="white-space:pre-wrap;overflow-wrap:anywhere">' + escape(text) + '</pre></details>';
  }));
  return section('Acknowledgements text').split(/\n\s*\n/).map(text => '<p>' + escape(text) + '</p>').join('')
    + '<h3>Application Libraries &amp; Technologies</h3>' + credits('Application libraries, services and technologies') + notices.join('')
    + '<h3>Development &amp; Quality Tools</h3>' + credits('Development tools and assistance') + tools;
}
