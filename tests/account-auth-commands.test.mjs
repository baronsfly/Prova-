import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

const html=readFileSync('Common/index.html','utf8');
const main=readFileSync('Common/pilotlog-16.12.js','utf8');

test('Account shows Sign in, Sign up and Forgot password as separate commands',()=>{
  assert.match(html,/id="cloudSignInBtn"[^>]*>Sign in</);
  assert.match(html,/id="cloudSignUpBtn"[^>]*>Sign up</);
  assert.match(html,/id="cloudRecoverBtn"[^>]*>Forgot password</);
});

test('Sign in does not create accounts; Sign up calls cloudSignUp',()=>{
  assert.equal(main.includes("would you like to create an account with this email?"),false);
  assert.match(main,/\$\('cloudSignUpBtn'\)\.addEventListener\('click'/);
  assert.match(main,/try\{await cloudSignUp\(\)\}catch/);
  assert.doesNotMatch(main,/signUp\.classList\.toggle\('hidden',!!s\)/);
  assert.match(html,/id="secondAccountEmail"/);
});
