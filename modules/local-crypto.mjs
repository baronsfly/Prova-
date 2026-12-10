// The purpose is authenticated so ciphertext cannot be moved between storage roles.
const algorithm = 'AES-GCM';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const format = 'NexA encrypted data';
const rounds = 600000;
function toBase64(bytes) {
  let text = '';
  for (let i=0;i<bytes.length;i+=16384) text += String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(text);
}
export function fromBase64(text) {return Uint8Array.from(atob(text), ch=>ch.charCodeAt(0))}
export function isEncrypted(value) {return value?.format===format}
const random = size => crypto.getRandomValues(new Uint8Array(size));
async function webKey(create) {
  const db = await new Promise((resolve,reject)=>{
    const request=indexedDB.open('nexa-device-protection',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('keys');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  try {
    const candidate=create?await crypto.subtle.generateKey({name:algorithm,length:256},false,['encrypt','decrypt']):null;
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('keys',create?'readwrite':'readonly'), store=tx.objectStore('keys');
      const request=store.get('local-v1');
      let key;
      request.onsuccess=()=>{key=request.result;if(!key&&candidate){key=candidate;store.add(key,'local-v1')}};
      tx.oncomplete=()=>key?resolve(key):reject(Error('Device key unavailable.'));
      tx.onerror=tx.onabort=()=>reject(tx.error||Error('Device key storage failed.'));
    });
  } finally {db.close()}
}
let cached;
async function deviceKey(create) {
  if(!cached){
    const host=globalThis.window;
    const provider=host?.PilotLogNative?.isNative?host.PilotLogNative:host?.NexADesktop;
    cached=(provider?Promise.resolve().then(async()=>{
      const raw=fromBase64(await provider.localDataKey(create));
      try{return await crypto.subtle.importKey('raw',raw,algorithm,false,['encrypt','decrypt'])}
      finally{raw.fill(0)}
    }):webKey(create)).catch(error=>{cached=null;throw error});
  }
  return cached;
}
function parameters(purpose,iv) {
  return {name:algorithm,iv,additionalData:encoder.encode('NexA/v1/'+purpose),tagLength:128};
}
async function seal(value,key,purpose) {
  const iv=random(12), plain=encoder.encode(JSON.stringify(value));
  const bytes=await crypto.subtle.encrypt(parameters(purpose,iv),key,plain);
  return {format,version:1,iv:toBase64(iv),data:toBase64(new Uint8Array(bytes))};
}
async function openBytes(value,key,purpose) {
  if(!isEncrypted(value)||value.version!==1)throw Error('Unsupported protected format.');
  const iv=fromBase64(value.iv);
  if(iv.length!==12)throw Error('Invalid encryption parameters.');
  return crypto.subtle.decrypt(parameters(purpose,iv),key,fromBase64(value.data));
}
async function unseal(value,key,purpose) {
  return JSON.parse(decoder.decode(await openBytes(value,key,purpose)));
}
export async function protect(value,purpose) {
  const key=await deviceKey(true), envelope=await seal(value,key,purpose);
  // The AES-GCM tag is checked before the previous durable copy is replaced.
  await openBytes(envelope,key,purpose);
  return envelope;
}
export async function reveal(value,purpose) {
  return isEncrypted(value)?unseal(value,await deviceKey(false),purpose):value;
}
async function passwordKey(password,salt) {
  if(!password||salt.length!==16)throw Error('A backup password is required.');
  const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:rounds},material,{name:algorithm,length:256},false,['encrypt','decrypt']);
}
export async function protectBackup(value,password) {
  const salt=random(16), key=await passwordKey(password,salt);
  return {...await seal(value,key,'portable-backup'),salt:toBase64(salt),iterations:rounds};
}
export async function openBackup(value,password) {
  if(!isEncrypted(value))return value;
  if(value.iterations!==rounds)throw Error('Unsupported backup protection.');
  try{return await unseal(value,await passwordKey(password,fromBase64(value.salt)),'portable-backup')}
  catch{throw Error('Incorrect password or damaged backup.')}
}

export async function packLogTen(record){
  const pack=async blob=>({type:blob.type,base64:toBase64(new Uint8Array(await blob.arrayBuffer()))});
  const result={...record,database:await pack(record.database)};
  if(record.originalFiles)result.originalFiles=Object.fromEntries(await Promise.all(
    Object.entries(record.originalFiles).map(async ([name,blob])=>[name,await pack(blob)])));
  return result;
}
export function unpackLogTen(record){
  const unpack=item=>new Blob([fromBase64(item.base64)],{type:item.type});
  const result={...record,database:unpack(record.database)};
  if(record.originalFiles)result.originalFiles=Object.fromEntries(Object.entries(record.originalFiles).map(([name,item])=>[name,unpack(item)]));
  return result;
}
export async function migrateStore(db,storeName,purpose,pack=async value=>value){
  const requestResult=request=>new Promise((resolve,reject)=>{
    request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
  });
  const store=()=>db.transaction(storeName).objectStore(storeName);
  if(!db.objectStoreNames.contains(storeName))return;
  const keys=await requestResult(store().getAllKeys());
  for(const key of keys){
    const before=await requestResult(store().get(key));
    if(before===undefined||isEncrypted(before))continue;
    const plain=await pack(before);
    const envelope=await protect(plain,purpose(key));
    await new Promise((resolve,reject)=>{
      const tx=db.transaction(storeName,'readwrite'),target=tx.objectStore(storeName);
      const check=target.get(key);
      check.onsuccess=()=>{
        if(check.result===undefined||isEncrypted(check.result))return;
        // An updated archive written by the new application is always encrypted.
        if(JSON.stringify(before)!==JSON.stringify(check.result)){tx.abort();return}
        if(target.keyPath===null)target.put(envelope,key);
        else target.put({...envelope,[target.keyPath]:key});
      };
      tx.oncomplete=resolve;
      tx.onerror=tx.onabort=()=>reject(tx.error||Error('Concurrent local migration. Reopen to retry.'));
    });
  }
}

export function backupPassword(exporting) {
  return new Promise((resolve,reject)=>{
    const dialog=document.createElement('dialog'), form=document.createElement('form');
    form.method='dialog';
    const title=document.createElement('h3');
    title.textContent=exporting?'Export backup':'Open protected backup';
    form.append(title);
    function field(label,required){
      const wrapper=document.createElement('label'),input=document.createElement('input');
      wrapper.textContent=label;input.type='password';input.required=required;
      input.autocomplete=exporting?'new-password':'current-password';
      wrapper.append(input);form.append(wrapper);return input;
    }
    const password=field(exporting?'Backup password (optional)':'Backup password',!exporting);
    const confirm=exporting?field('Confirm backup password',false):null;
    if(exporting){
      const note=document.createElement('p');
      note.textContent='Leave both fields blank to export an unencrypted file. Includes Core, Expiry attachments and payslips assigned to this local account. The original LogTen archive has its own export.';
      form.append(note);
    }
    const ok=document.createElement('button'),cancel=document.createElement('button');
    ok.textContent=exporting?'Export':'Open';ok.value='ok';cancel.type='button';cancel.textContent='Cancel';
    cancel.onclick=()=>dialog.close();form.append(ok,cancel);
    form.onsubmit=event=>{
      if(confirm&&confirm.value!==password.value){
        event.preventDefault();confirm.setCustomValidity('Passwords must match.');confirm.reportValidity();
      }
    };
    form.oninput=()=>confirm?.setCustomValidity('');
    dialog.onclose=()=>{
      const secret=password.value;dialog.remove();
      if(dialog.returnValue==='ok')resolve(secret);
      else reject(new DOMException('Cancelled','AbortError'));
    };
    dialog.append(form);document.body.append(dialog);dialog.showModal();
  });
}
