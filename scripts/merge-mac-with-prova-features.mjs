#!/usr/bin/env node
/**
 * Restore Mac Web from 71668eb, then apply only the requested Prova- features.
 * Runs inside Progetto NexA on the Mac.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = '/Users/andreabarone/Documents/Progetto NexA';
const WEB = path.join(ROOT, 'Web');
const MAC = '71668eb';
const PROVA_BRANCH = 'prova/cursor/layover-hourly-rate-d4a7';
const PROVA_BASE = '053af89'; // Prova- main tip before feature commits
const MODULES = [
  'activity-engine.mjs',
  'roster-planning.mjs',
  'payroll-projection.mjs',
  'trip-projection.mjs',
];

function sh(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: ROOT, encoding: 'utf8', ...opts });
}
function exists(p) {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
}
function read(p) {
  return fs.readFileSync(p, 'utf8');
}
function write(p, s) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, s);
}
function gitShow(refPath) {
  return sh('git', ['show', refPath]);
}
function ensureRemote() {
  try {
    sh('git', ['remote', 'get-url', 'prova']);
    sh('git', ['remote', 'set-url', 'prova', 'https://github.com/baronsfly/Prova-.git']);
  } catch {
    sh('git', ['remote', 'add', 'prova', 'https://github.com/baronsfly/Prova-.git']);
  }
  sh('git', ['fetch', '--depth', '50', 'prova', 'cursor/layover-hourly-rate-d4a7']);
  // shallow may miss 053af89; deepen if needed
  try {
    sh('git', ['cat-file', '-e', `${PROVA_BASE}^{commit}`]);
  } catch {
    sh('git', ['fetch', '--deepen', '200', 'prova']);
  }
}

function threeWayModule(name) {
  const oursPath = path.join(WEB, 'modules', name);
  if (!exists(oursPath)) {
    console.log(`SKIP module missing locally: ${name}`);
    return;
  }
  const tmp = fs.mkdtempSync('/tmp/nexa-merge-');
  const ours = path.join(tmp, 'ours.mjs');
  const base = path.join(tmp, 'base.mjs');
  const theirs = path.join(tmp, 'theirs.mjs');
  write(ours, read(oursPath));
  try {
    write(base, gitShow(`${PROVA_BASE}:modules/${name}`));
  } catch {
    // If base unavailable, take theirs only when feature markers absent
    const local = read(oursPath);
    const tip = gitShow(`${PROVA_BRANCH}:modules/${name}`);
    if (
      name === 'trip-projection.mjs' &&
      !local.includes('rateForTrip') &&
      tip.includes('rateForTrip')
    ) {
      write(oursPath, tip);
      console.log(`COPIED tip module (no base): ${name}`);
      return;
    }
    if (
      name === 'activity-engine.mjs' &&
      !local.includes('sortFlightsForNightPremium') &&
      tip.includes('sortFlightsForNightPremium')
    ) {
      write(oursPath, tip);
      console.log(`COPIED tip module (no base): ${name}`);
      return;
    }
    if (
      name === 'roster-planning.mjs' &&
      !local.includes('monthCreditEntries') &&
      tip.includes('monthCreditEntries')
    ) {
      write(oursPath, tip);
      console.log(`COPIED tip module (no base): ${name}`);
      return;
    }
    if (
      name === 'payroll-projection.mjs' &&
      !local.includes('creditFs') &&
      tip.includes('creditFs')
    ) {
      write(oursPath, tip);
      console.log(`COPIED tip module (no base): ${name}`);
      return;
    }
    console.log(`KEEP local module (no base merge): ${name}`);
    return;
  }
  write(theirs, gitShow(`${PROVA_BRANCH}:modules/${name}`));
  try {
    const out = sh('git', ['merge-file', '-p', ours, base, theirs], { stdio: ['ignore', 'pipe', 'pipe'] });
    if (out.includes('<<<<<<<')) {
      write(oursPath, gitShow(`${PROVA_BRANCH}:modules/${name}`));
      console.log(`CONFLICT module ${name} — using Prova tip`);
      return;
    }
    write(oursPath, out);
    console.log(`MERGED module: ${name}`);
  } catch (e) {
    const out = String(e.stdout || '');
    if (out && !out.includes('<<<<<<<')) {
      write(oursPath, out);
      console.log(`MERGED module (exit): ${name}`);
    } else {
      write(oursPath, gitShow(`${PROVA_BRANCH}:modules/${name}`));
      console.log(`CONFLICT/FAIL module ${name} — using Prova tip`);
    }
  }
}

function patchIndex(html) {
  let s = html;
  if (!s.includes('id="tripHourlyRate"')) {
    const hourly =
      '<div><label for="tripHourlyRate">Hourly rate (DHM/h)</label><input id="tripHourlyRate" type="number" min="0" step="0.01" inputmode="decimal" placeholder="25"></div>';
    if (/id="tripLayover"/.test(s)) {
      s = s.replace(
        /(<input[^>]*id="tripLayover"[^>]*>\s*<\/div>)/i,
        `$1\n    ${hourly}`
      );
    } else if (/id="tripAllowance"/.test(s)) {
      s = s.replace(/(<div[^>]*>\s*<label[^>]*>[^<]*Allowance[^<]*<\/label>)/i, `${hourly}\n    $1`);
    } else if (/id="tripForm"/.test(s)) {
      s = s.replace(
        /(<form[^>]*id="tripForm"[^>]*>[\s\S]*?<div class="form-grid">)/i,
        `$1\n    ${hourly}`
      );
    }
  }
  // Prefer Amount label if Total Layover Allowance still present
  s = s.replace(
    /<label id="tripAllowanceLabel"[^>]*>Total Layover Allowance \(DHM\)<\/label>/,
    '<label id="tripAllowanceLabel" for="tripAllowance">Amount (DHM)</label>'
  );
  s = s.replace(
    /(<label id="tripAllowanceLabel"[^>]*>)(?!Amount)([^<]*)(<\/label>)/,
    '$1Amount (DHM)$3'
  );
  if (!s.includes('for="tripAllowance"') && s.includes('id="tripAllowanceLabel"')) {
    s = s.replace(
      /<label id="tripAllowanceLabel">([^<]*)<\/label>/,
      '<label id="tripAllowanceLabel" for="tripAllowance">$1</label>'
    );
  }
  if (!s.includes('id="expiryPhotoRotateBtn"')) {
    s = s.replace(
      /<div class="expiry-photo-dialog-head">\s*<b>EXPIRY DOCUMENT<\/b>\s*<button class="secondary" id="expiryPhotoCloseBtn"[^>]*>CLOSE<\/button>\s*<\/div>/s,
      `<div class="expiry-photo-dialog-head">
        <b>EXPIRY DOCUMENT</b>
        <div class="expiry-photo-toolbar">
          <button class="secondary" id="expiryPhotoRotateBtn" type="button">Rotate</button>
          <button class="secondary" id="expiryPhotoShareBtn" type="button">Share</button>
          <button class="secondary" id="expiryPhotoPrintBtn" type="button">Print</button>
          <button class="secondary" id="expiryPhotoCloseBtn" type="button">CLOSE</button>
        </div>
      </div>`
    );
  }
  if (!s.includes('expiry-photo-stage') && s.includes('id="expiryPhotoViewerImg"')) {
    s = s.replace(
      /<img id="expiryPhotoViewerImg"([^>]*)>/,
      '<div class="expiry-photo-stage"><img id="expiryPhotoViewerImg"$1></div>'
    );
  }
  return s;
}

function patchCss(css) {
  if (css.includes('.expiry-photo-toolbar')) return css;
  return (
    css +
    `
.expiry-photo-dialog-head{flex-wrap:wrap}
.expiry-photo-toolbar{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:flex-end}
.expiry-photo-toolbar .secondary{min-height:40px;padding:0 12px}
.expiry-pdf-nav{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px}
.expiry-photo-stage{display:flex;align-items:center;justify-content:center;min-height:180px;overflow:auto;background:#f4f7fb;border-radius:10px}
.expiry-photo-dialog img{transform-origin:center center;transition:transform .15s ease}
.expiry-photo-dialog img.rotated-side{width:auto;max-width:74vh;max-height:min(74vh,100%)}
#expiryPdfCanvas{display:flex;justify-content:center;overflow:auto}
#expiryPdfCanvas canvas{max-width:100%;height:auto;background:#f4f7fb;border-radius:10px}
`
  );
}

function patchJs(js) {
  let s = js;

  // --- hourly rate ---
  if (!s.includes('function tripHourlyRateValue')) {
    s = s.replace(
      /let tripFormOverrides=\{\};/,
      `let tripFormOverrides={};
function tripHourlyRateValue(t=null){
  if(t){
    const saved=Number(t.hourlyRate);
    if(Number.isFinite(saved)&&saved>=0)return saved;
    return Number(paySettings().layoverRate||0);
  }
  const fromForm=$('tripHourlyRate')?Number($('tripHourlyRate').value):NaN;
  if(Number.isFinite(fromForm)&&fromForm>=0)return fromForm;
  return Number(paySettings().layoverRate||0);
}`
    );
  }
  // Replace tripCalc body rate usage if still on paySettings().layoverRate only inside layover override
  if (s.includes('function tripCalc()') && !s.includes('rate=tripHourlyRateValue()')) {
    s = s.replace(
      /function tripCalc\(\)\{[\s\S]*?return result\n\}/,
      `function tripCalc(){
  const cashAmount=Number($('tripCashAmount')?.value||0),rate=tripHourlyRateValue(),result=PilotLogEngine.trip($('tripStart').value,$('tripEnd').value,cashAmount);if(!result){$('tripLayover').value='0:00';$('tripAllowance').value='0.00';return null}
  if(tripFormOverrides.layover!=null){result.layover=tripFormOverrides.layover;result.allowance=cashAmount>0?0:result.layover/60*rate}
  else result.allowance=cashAmount>0?0:result.layover/60*rate;
  if(cashAmount<=0&&tripFormOverrides.allowance!=null)result.allowance=tripFormOverrides.allowance;
  result.hourlyRate=rate;
  $('tripLayover').value=fmt(result.layover);$('tripAllowance').value=cashAmount>0?moneyCurrency(0,'MAD'):moneyCurrency(result.allowance,'MAD');return result
}`
    );
  }
  if (!s.includes("$('tripHourlyRate').value=Number(paySettings().layoverRate")) {
    s = s.replace(
      /function resetTrip\(\)\{tripFormOverrides=\{\};\$\('tripForm'\)\.reset\(\);\$\('tripEditId'\)\.value='';\$\('tripLayover'\)\.value='0:00';\$\('tripAllowance'\)\.value=moneyCurrency\(0\);/,
      `function resetTrip(){tripFormOverrides={};$('tripForm').reset();$('tripEditId').value='';$('tripLayover').value='0:00';$('tripAllowance').value=moneyCurrency(0);if($('tripHourlyRate'))$('tripHourlyRate').value=Number(paySettings().layoverRate||0);`
    );
  }
  s = s.replace(
    /if\(\$\('tripAllowanceLabel'\)\)\$\('tripAllowanceLabel'\)\.textContent='Total Layover Allowance \(DHM\)'/,
    `if($('tripAllowanceLabel'))$('tripAllowanceLabel').textContent='Amount (DHM)'`
  );
  if (!s.includes("$('tripHourlyRate')?.addEventListener('input'")) {
    s = s.replace(
      /\$\('tripLayover'\)\.addEventListener\('change',\(\)=>\{tripFormOverrides\.layover=optionalDuration\(\$\('tripLayover'\)\.value\);tripCalc\(\)\}\);/,
      `$('tripLayover').addEventListener('change',()=>{tripFormOverrides.layover=optionalDuration($('tripLayover').value);tripFormOverrides.allowance=null;tripCalc()});
  $('tripHourlyRate')?.addEventListener('input',()=>{tripFormOverrides.allowance=null;tripCalc()});`
    );
  }
  if (!s.includes("hourlyRate:calculation.hourlyRate") && s.includes('layover:calculation.layover,allowance:calculation.allowance')) {
    s = s.replace(
      'layover:calculation.layover,allowance:calculation.allowance',
      'layover:calculation.layover,hourlyRate:calculation.hourlyRate??tripHourlyRateValue(),allowance:calculation.allowance'
    );
  }
  if (!s.includes("if($('tripHourlyRate'))$('tripHourlyRate').value=tripHourlyRateValue(t)")) {
    s = s.replace(
      /\$\('tripLayover'\)\.value=fmt\(t\.layover\|\|0\);\$\('tripAllowance'\)\.value=tripDisplayMoney\(t\)\.allowanceText;/,
      `$('tripLayover').value=fmt(t.layover||0);if($('tripHourlyRate'))$('tripHourlyRate').value=tripHourlyRateValue(t);$('tripAllowance').value=tripDisplayMoney(t).allowanceText;`
    );
  }
  // tripDisplayMoney: use per-trip rate for payable money
  if (s.includes('function tripDisplayMoney') && !s.includes('tripHourlyRateValue(t)')) {
    s = s.replace(
      /const payableMins=Number\(t\.layover\)\|\|0;\s*(?:\/\/[^\n]*\n\s*)?const payableMoney=\(payableMins\/60\)\*Number\(paySettings\(\)\.layoverRate\|\|0\);/,
      `const payableMins=Number(t.layover)||0;\n  const rate=tripHourlyRateValue(t);\n  const payableMoney=(payableMins/60)*rate;`
    );
  }
  // --- cash received once ---
  if (!s.includes('function sanitizeTripCashHtml')) {
    s = s.replace(
      /function renderTripCashPayment\(month\)\{/,
      `function sanitizeTripCashHtml(html){
  const wrap=document.createElement('div');wrap.innerHTML=String(html||'');
  let drop=false;
  [...wrap.childNodes].forEach(node=>{
    if(node.nodeType===1&&node.tagName==='H3'){
      const title=String(node.textContent||'').trim().toLowerCase();
      drop=/outside payslip|layover/.test(title)&&!/cash received|trip cash/.test(title);
      if(/trip cash/.test(title))node.textContent='Cash received (separate from Layover Allowance)';
      if(drop)node.remove();
      return;
    }
    if(drop)node.remove();
  });
  return wrap.innerHTML;
}
function renderTripCashPayment(month){`
    );
  }
  if (s.includes("heading)heading.textContent='Trip cash") || s.includes('Layovers paid outside')) {
    s = s.replace(/Trip cash[^'`]*/g, 'Cash received (separate from Layover Allowance)');
  }

  // --- roster dismiss ---
  if (!s.includes('function dismissRosterSideEditor')) {
    s = s.replace(
      /function openRosterDutyModule\(id\)\{[\s\S]*?return true;\n\}/,
      (m) =>
        m +
        `
function dismissRosterSideEditor(){
  const open=!$('addView')?.classList.contains('hidden');
  if(!open)return false;
  if(flightOwner!=='rosterView'&&entryReturnContext?.view!=='rosterView')return false;
  if(formUserEdited)saveEntryDraft();
  setEntryReturnContext(null);
  clearEntryRosterActivityContext();
  closeFlightPanel();
  return true;
}
async function selectRosterCalendarDate(date,{toggleSame=true}={}){
  dismissRosterSideEditor();
  if(toggleSame&&rosterSelectedDate===date)rosterSelectedDate='';
  else rosterSelectedDate=date||'';
  if(rosterSelectedDate)rosterCalendarMonth=rosterSelectedDate.slice(0,7);
  await renderRoster();
  if(rosterSelectedDate)scrollRosterAgendaIntoView();
}`
    );
  }
  // wire calendar handlers if still inline
  if (s.includes("[data-roster-today]") && !s.includes('selectRosterCalendarDate(today()')) {
    s = s.replace(
      /let b=e\.target\.closest\('\[data-roster-today\]'\);if\(b\)\{rosterSelectedDate=today\(\);rosterCalendarMonth=rosterSelectedDate\.slice\(0,7\);await renderRoster\(\);scrollRosterAgendaIntoView\(\);return\}/,
      `let b=e.target.closest('[data-roster-today]');if(b){await selectRosterCalendarDate(today(),{toggleSame:false});return}`
    );
    s = s.replace(
      /b=e\.target\.closest\('\[data-roster-date\]'\);if\(b\)\{if\(Date\.now\(\)<suppressRosterCalendarClickUntil\)return;const date=b\.dataset\.rosterDate;rosterSelectedDate=rosterSelectedDate===date\?'':date;if\(rosterSelectedDate\)rosterCalendarMonth=date\.slice\(0,7\);await renderRoster\(\);if\(rosterSelectedDate\)scrollRosterAgendaIntoView\(\);return\}/,
      `b=e.target.closest('[data-roster-date]');if(b){if(Date.now()<suppressRosterCalendarClickUntil)return;await selectRosterCalendarDate(b.dataset.rosterDate);return}`
    );
  }
  if (!s.includes('dismissRosterSideEditor();rosterCalendarMonth=rosterShiftMonth')) {
    s = s.replace(
      /if\(commit\)setTimeout\(\(\)=>\{rosterCalendarMonth=rosterShiftMonth\(rosterCalendarMonth,direction\);rosterSelectedDate='';renderRoster\(\)\},240\);/,
      `if(commit)setTimeout(()=>{dismissRosterSideEditor();rosterCalendarMonth=rosterShiftMonth(rosterCalendarMonth,direction);rosterSelectedDate='';renderRoster()},240);`
    );
  }
  if (!s.includes("dismissRosterSideEditor();rosterCalendarMonth=e.target.value")) {
    s = s.replace(
      /if\(\/\^\\d\{4\}-\\d\{2\}\$\/\.test\(e\.target\.value\)\)\{rosterCalendarMonth=e\.target\.value;rosterSelectedDate='';renderRoster\(\)\}return;/,
      `if(/^\\d{4}-\\d{2}$/.test(e.target.value)){dismissRosterSideEditor();rosterCalendarMonth=e.target.value;rosterSelectedDate='';renderRoster()}return;`
    );
  }

  // --- payroll creditFs wiring ---
  if (!s.includes('monthCreditEntries') && s.includes('createRosterPlanning')) {
    s = s.replace(
      /const \{rosterMonthAvailable,operationalEntriesForMonth,operationalEntriesForTrips\}=createRosterPlanning\(\{/,
      `const {rosterMonthAvailable,monthCreditEntries,monthCreditMins,operationalEntriesForMonth,operationalEntriesForTrips}=createRosterPlanning({`
    );
    if (!s.includes('canonicalDutyType,creditMinsForEntry')) {
      s = s.replace(
        /createRosterPlanning\(\{([^}]*)\}\);/,
        (full, inner) => {
          if (inner.includes('canonicalDutyType')) return full;
          return `createRosterPlanning({${inner},canonicalDutyType,creditMinsForEntry});`;
        }
      );
    }
  }
  if (s.includes('monthCreditEntries') && !s.includes('creditFs=monthCreditEntries')) {
    s = s.replace(
      /return projectPayroll\(\{st,rosterPrimary,fs,tripResults,/,
      `creditFs=monthCreditEntries(month),\n  return projectPayroll({st,rosterPrimary,fs,creditFs,tripResults,`
    );
  }

  // --- expiry rotate/share/print ---
  if (!s.includes('function rotateExpiryPhoto')) {
    // Insert after profile photo updater / before expiry pdf vars if needed
    if (s.includes('let expiryPdfDocument=null')) {
      s = s.replace(
        /let expiryPdfDocument=null, expiryPdfPage=1, expiryViewRevision=0;/,
        `let expiryPdfDocument=null, expiryPdfPage=1, expiryViewRevision=0;
let expiryViewSourceData='', expiryViewMime='', expiryPhotoRotation=0, expiryShareBlob=null, expiryShareReady=null;
function expiryViewIsPdf(){
  return expiryViewMime==='application/pdf'||String(expiryViewSourceData||'').startsWith('data:application/pdf;')||!!$('expiryPdfViewer')&&!$('expiryPdfViewer').classList.contains('hidden');
}
function applyExpiryPhotoRotation(){
  const img=$('expiryPhotoViewerImg');
  if(!img)return;
  img.style.transform=expiryPhotoRotation?\`rotate(\${expiryPhotoRotation}deg)\`:'';
  img.classList.toggle('rotated-side',expiryPhotoRotation%180===90);
}
async function rotateExpiryPhoto(){
  expiryPhotoRotation=(expiryPhotoRotation+90)%360;
  applyExpiryPhotoRotation();
  if(expiryPdfDocument)await renderExpiryPdfPage(expiryPdfPage);
}
async function expiryAttachmentBlob(data,type=''){
  if(!data)throw new Error('No document loaded.');
  if(data instanceof Blob)return data.type||type?new Blob([data],{type:data.type||type}):data;
  if(typeof data==='string'){
    const response=await fetch(data);
    const blob=await response.blob();
    if(type&&(!blob.type||blob.type==='application/octet-stream'))return new Blob([blob],{type});
    return blob;
  }
  throw new Error('Unsupported document.');
}
function expiryAttachmentFileName(mime=''){
  return /pdf/i.test(mime||'')?'expiry-document.pdf':/png/i.test(mime||'')?'expiry-document.png':'expiry-document.jpg';
}
function prepareExpiryShareBlob(){
  const revision=expiryViewRevision;
  expiryShareBlob=null;
  expiryShareReady=expiryAttachmentBlob(expiryViewSourceData,expiryViewMime).then(blob=>{
    if(revision!==expiryViewRevision)return null;
    expiryShareBlob=blob;
    return blob;
  }).catch(()=>null);
  return expiryShareReady;
}
async function shareExpiryPhoto(){
  try{
    const blob=expiryShareBlob||await (expiryShareReady||prepareExpiryShareBlob())||await expiryAttachmentBlob(expiryViewSourceData,expiryViewMime);
    if(!blob)throw new Error('Document not ready to share.');
    const mime=blob.type||expiryViewMime||'application/octet-stream';
    const name=expiryAttachmentFileName(mime);
    if(window.PilotLogNative?.isNative&&window.PilotLogNative.exportFile){
      await window.PilotLogNative.exportFile(name,blob,mime);
      return;
    }
    const file=new File([blob],name,{type:mime});
    if(navigator.canShare?.({files:[file]})){
      await navigator.share({files:[file],title:name});
      return;
    }
    const url=URL.createObjectURL(blob);
    const a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();
    setTimeout(()=>{URL.revokeObjectURL(url);a.remove()},800);
  }catch(error){
    if(error?.name==='AbortError'||error?.name==='InvalidStateError')return;
    alert(error?.message||'Share failed.');
  }
}
async function printExpiryPhoto(){
  try{
    const win=window.open('','_blank','noopener,noreferrer');
    if(!win){alert('Allow pop-ups to print this document.');return}
    let src='';
    if(expiryViewIsPdf()){
      const canvas=$('expiryPdfCanvas')?.querySelector('canvas');
      if(!canvas)throw new Error('PDF page is not ready.');
      src=canvas.toDataURL('image/png');
    }else{
      const img=$('expiryPhotoViewerImg');
      if(!img?.src)throw new Error('Image is not ready.');
      if(!expiryPhotoRotation)src=img.src;
      else{
        const bitmap=await createImageBitmap(img);
        try{
          const turn=expiryPhotoRotation%180===90;
          const canvas=document.createElement('canvas');
          canvas.width=turn?bitmap.height:bitmap.width;
          canvas.height=turn?bitmap.width:bitmap.height;
          const ctx=canvas.getContext('2d');
          ctx.translate(canvas.width/2,canvas.height/2);
          ctx.rotate(expiryPhotoRotation*Math.PI/180);
          ctx.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2);
          src=canvas.toDataURL('image/jpeg',.92);
        }finally{bitmap.close?.()}
      }
    }
    win.document.write(\`<!doctype html><html><head><title>Expiry document</title><style>html,body{margin:0;background:#fff}img{display:block;max-width:100%;margin:0 auto}@media print{img{max-width:100%;page-break-inside:avoid}}</style></head><body><img src="\${src}" alt="Expiry document"></body></html>\`);
    win.document.close();
    const trigger=()=>{try{win.focus();win.print()}catch{}};
    win.onload=trigger;
    setTimeout(trigger,250);
  }catch(error){alert(error?.message||'Print failed.')}
}`
      );
    }
  }
  // renderExpiryPdfPage rotation
  if (s.includes('async function renderExpiryPdfPage') && !s.includes('expiryPhotoRotation)%360')) {
    s = s.replace(
      /const size=page\.getViewport\(\{scale:1\}\);\s*const viewport=page\.getViewport\(\{scale:Math\.min\(2,1800\/Math\.max\(size\.width,size\.height\)\)\}\);/,
      `const rotation=((Number(page.rotate)||0)+expiryPhotoRotation)%360;\n    const size=page.getViewport({scale:1,rotation});\n    const viewport=page.getViewport({scale:Math.min(2,1800/Math.max(size.width,size.height)),rotation});`
    );
  }
  // wire buttons
  if (!s.includes("$('expiryPhotoRotateBtn')")) {
    s = s.replace(
      /\$\('expiryPhotoCloseBtn'\)\.addEventListener\('click',hideExpiryPhoto\);/,
      `$('expiryPhotoRotateBtn')?.addEventListener('click',()=>{rotateExpiryPhoto().catch(err=>alert(err.message||'Rotate failed.'))});
  $('expiryPhotoShareBtn')?.addEventListener('click',()=>{shareExpiryPhoto()});
  $('expiryPhotoPrintBtn')?.addEventListener('click',()=>{printExpiryPhoto()});
  $('expiryPhotoCloseBtn').addEventListener('click',hideExpiryPhoto);`
    );
  }
  // showExpiryPhoto should track source for share
  if (s.includes('async function showExpiryPhoto') && !s.includes('expiryViewSourceData=data')) {
    s = s.replace(
      /async function showExpiryPhoto\(data,type=''\)\{\s*if\(!data\)return;/,
      `async function showExpiryPhoto(data,type=''){\n  if(!data)return;\n  expiryViewSourceData=data;\n  expiryViewMime=type||(String(data).startsWith('data:application/pdf;')?'application/pdf':'');\n  expiryPhotoRotation=0;applyExpiryPhotoRotation();prepareExpiryShareBlob();`
    );
  }

  // list card simplification: payable hours + money only
  if (
    s.includes("summaryAttrs('trip'") &&
    s.includes('tripDisplayMoney') &&
    !s.includes('<br><span class="small">${esc(m.payableMoneyText)}</span>')
  ) {
    // Mac may already have different card HTML — leave it if markers of complex third row absent
  } else if (s.includes('Total Duty') && s.includes('trip-summary') && s.includes('payableMins')) {
    // no-op
  }
  // Force simplified card when old 3-metric layout present
  if (s.includes('function renderTrips') && /Total[\s\S]{0,80}Payable/.test(s)) {
    s = s.replace(
      /\$\('tripList'\)\.innerHTML=ts\.length\?ts\.map\(t=>\{[\s\S]*?\}\)\.join\(''\):'<div class="empty">[^<]*<\/div>';/,
      `$('tripList').innerHTML=ts.length?ts.map(t=>{
    const m=tripDisplayMoney(t);
    return \`<div class="rowitem trip-summary" \${summaryAttrs('trip',t.id)}><div><b>\${esc(tripDisplayName(t,sourceEntries,sourceLookup)||'LAYOVER')}</b><div class="small">\${esc(displayDateTime(t.start))} → \${esc(displayDateTime(t.end))}</div></div><div class="meta"><b>\${fmt(m.payableMins)}</b><br><span class="small">\${esc(m.payableMoneyText)}</span></div></div>\`;
  }).join(''):'<div class="empty">No layovers yet.</div>';`
    );
  }

  return s;
}

function main() {
  if (!exists(ROOT)) throw new Error('Missing Progetto NexA');
  process.chdir(ROOT);
  console.log('ROOT=' + ROOT);
  ensureRemote();

  console.log('Restoring Mac Web from ' + MAC);
  sh('git', ['checkout', MAC, '--', 'Web']);

  for (const m of MODULES) threeWayModule(m);

  const indexPath = path.join(WEB, 'index.html');
  const jsPath = path.join(WEB, 'pilotlog-16.12.js');
  const cssPath = path.join(WEB, 'pilotlog-16.12.css');
  write(indexPath, patchIndex(read(indexPath)));
  write(cssPath, patchCss(read(cssPath)));
  write(jsPath, patchJs(read(jsPath)));

  // Keep Mac version badge/APP_VERSION — do not force 17.0.0-dev.10
  const version =
    (read(indexPath).match(/version-badge">([^<]+)/) || [])[1] ||
    (read(jsPath).match(/APP_VERSION='([^']+)'/) || [])[1] ||
    '?';
  console.log('MAC_VERSION_KEPT=' + version);

  const checks = [
    ['tripHourlyRate', read(indexPath).includes('tripHourlyRate')],
    ['expiryPhotoRotateBtn', read(indexPath).includes('expiryPhotoRotateBtn')],
    ['tripHourlyRateValue', read(jsPath).includes('tripHourlyRateValue')],
    ['dismissRosterSideEditor', read(jsPath).includes('dismissRosterSideEditor')],
    ['rotateExpiryPhoto', read(jsPath).includes('rotateExpiryPhoto')],
    ['shareExpiryPhoto', read(jsPath).includes('shareExpiryPhoto')],
  ];
  for (const [k, ok] of checks) console.log(`CHECK ${k}=${ok ? 'yes' : 'NO'}`);

  try {
    fs.unlinkSync(path.join(ROOT, '.git', 'index.lock'));
    console.log('REMOVED stale .git/index.lock');
  } catch {}
  sh('git', ['add', '-A', 'Web']);
  try {
    sh('git', ['diff', '--cached', '--quiet']);
    console.log('NO_CHANGES_STAGED');
  } catch {
    sh('git', [
      'commit',
      '-m',
      'Merge requested Prova- features onto restored Mac Web (71668eb)',
    ]);
  }

  try {
    sh('npx', ['--yes', 'cap', 'copy', 'ios'], { stdio: 'inherit' });
    sh('npx', ['--yes', 'cap', 'copy', 'android'], { stdio: 'inherit' });
  } catch (e) {
    console.log('CAP_COPY_WARN ' + e.message);
  }

  console.log('AFTER=' + sh('git', ['rev-parse', '--short', 'HEAD']).trim());
  console.log('DONE');
}

main();
