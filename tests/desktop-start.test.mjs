import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

// Execute the actual selection expression, without launching or touching a profile.
test('Desktop start selects the built Web by default and preserves explicit fixture overrides',()=>{
  const script=readFileSync('Desktop/scripts/start.mjs','utf8');
  const expression=script.match(/const source = ([\s\S]*?);/)[1].replace('import.meta.dirname','scriptDirectory');
  const scriptDirectory=fileURLToPath(new URL('../Desktop/scripts/',import.meta.url));
  const select=(arg,env)=>vm.runInNewContext(expression,{join,scriptDirectory,
    process:{argv:['node','start.mjs',arg],env:{NEXA_DESKTOP_SNAPSHOT:env}}});
  assert.equal(select(undefined,undefined),fileURLToPath(new URL('../Web',import.meta.url)));
  assert.equal(select('/fixture/explicit','/fixture/environment'),'/fixture/explicit');
  assert.equal(select(undefined,'/fixture/environment'),'/fixture/environment');
});
