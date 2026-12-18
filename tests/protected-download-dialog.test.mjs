import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {reviewRecordConflict} from '../Common/modules/sync-ui.mjs';

const html=readFileSync('Common/index.html','utf8');
const main=readFileSync('Common/pilotlog-16.12.js','utf8');
const syncUi=readFileSync('Common/modules/sync-ui.mjs','utf8');

test('Sync Now asks for the protected-download password in a dialog, not prompt()',()=>{
  assert.match(html,/id="protectedDownloadDialog"/);
  assert.match(html,/id="protectedDownloadPassword"/);
  assert.match(main,/function requestProtectedDownloadPassword\(/);
  assert.match(main,/await requestProtectedDownloadPassword\(email,label\)/);
  assert.doesNotMatch(
    main.slice(main.indexOf('function requestProtectedDownloadPassword('),main.indexOf('async function publishLocalSnapshot(')),
    /\bprompt\(/
  );
  assert.doesNotMatch(syncUi,/\.prompt\(/);
});

test('conflict review without the HTML dialog does not call prompt()',async()=>{
  const called=[];
  const original=globalThis.window;
  globalThis.window={prompt:(...args)=>{called.push(args);return 'DEVICE';}};
  try{
    const choice=await reviewRecordConflict('activity','1',{date:'2026-01-01'},{date:'2026-01-02'},{
      $:()=>null,TRIPS_KEY:'trips',EXPIRY_KEY:'expiry',APP_SETTINGS_KEY:'app',PAY_SETTINGS_KEY:'pay',
      FX_KEY:'fx',PAY_MONTH_KEY:'pay-month',expiryTitle:()=>'',contentHash:value=>String(value)
    });
    assert.equal(choice,'later');
    assert.equal(called.length,0);
  }finally{
    if(original===undefined)delete globalThis.window;
    else globalThis.window=original;
  }
});
