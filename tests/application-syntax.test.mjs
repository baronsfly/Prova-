import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
const {adaptAppModule}=require('../Desktop/live-archive.js');

test('the complete application parses on every platform, including the Desktop adapter',()=>{
  for(const root of ['Common','Web','IOS/App/App/public','Android/app/src/main/assets/public','Desktop']){
    const source=readFileSync(`${root==='Desktop'?'Web':root}/pilotlog-16.12.js`,'utf8');
    const result=spawnSync(process.execPath,['--input-type=module','--check'],{
      input:root==='Desktop'?adaptAppModule(source):source,encoding:'utf8'
    });
    assert.equal(result.status,0,`${root}: ${result.error?.message||result.stderr}`);
  }
});
