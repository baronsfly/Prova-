import test from 'node:test';
import assert from 'node:assert/strict';
import fc from 'fast-check';
import {canonicalJsonStringify,sectionDigest,stableHash128} from '../Common/modules/record-digest.mjs';

// Independent, frozen pre-optimization reference: wire digests must not change.
function reference(value){
  if(Array.isArray(value))return value.map(reference);
  if(value&&typeof value==='object'){
    const output=Object.create(null);
    for(const key of Object.keys(value).sort())output[key]=reference(value[key]);
    return output;
  }
  return value;
}
const oldJson=value=>JSON.stringify(reference(value??null));

test('canonical wire bytes and digests remain identical for arbitrary JSON',()=>{
  fc.assert(fc.property(fc.jsonValue(),value=>{
    assert.equal(canonicalJsonStringify(value),oldJson(value));
    assert.equal(sectionDigest(value),stableHash128(oldJson(value)));
  }),{seed:20261211,numRuns:1000});
});

test('canonical JSON preserves numeric keys, prototype keys, mutation and special values',()=>{
  const cases=[JSON.parse('{"__proto__":{"x":1},"constructor":3,"10":1,"2":2,"01":4}'),
    {z:[undefined,NaN,Infinity,-0],a:undefined},Object.assign(Object.create(null),{z:1,a:2}),
    {toJSON(){return Object.getPrototypeOf(this)===null?'null-prototype':'changed';}}];
  for(const value of cases)assert.equal(canonicalJsonStringify(value),oldJson(value));
  const mutable={credit:0,nested:{a:1}};
  const before=sectionDigest(mutable);
  mutable.credit=90;mutable.nested.b=2;
  assert.notEqual(sectionDigest(mutable),before);
  assert.equal(sectionDigest(mutable),stableHash128(oldJson(mutable)));
  assert.equal({}.x,undefined);
});
