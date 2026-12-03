import {protect,reveal,isEncrypted} from '../modules/local-crypto.mjs';

const missing = e => e.code==='OS-PLUG-FILE-0008'||/does not exist|not found|no such file/i.test(e.message||'');
export function protectedFiles(fs,encoding) {
  const suffix='.nexa';
  // Staging files and final files authenticate under the same stable purpose.
  function purpose(path){
    return 'file/'+path.replace(/pending-([a-f0-9]{64})/g,'$1').replace(/\.pending$/,'');
  }
  async function readProtected(options) {
    const {data}=await fs.readFile({...options,path:options.path+suffix,encoding});
    const envelope=JSON.parse(data);
    if(!isEncrypted(envelope))throw Error('Invalid protected file.');
    return {data:await reveal(envelope,purpose(options.path))};
  }
  async function writeFile(options){
    const envelope=await protect(options.data,purpose(options.path));
    await fs.writeFile({...options,path:options.path+suffix,encoding,data:JSON.stringify(envelope)});
    if((await readProtected(options)).data!==options.data)throw Error('Protected file verification failed.');
  }
  async function migrate(options){
    let original;
    try{original=await fs.readFile(options)}catch(error){if(missing(error))return;throw error}
    let verified;
    try{verified=await readProtected(options)}catch(error){if(!missing(error))throw error}
    if(!verified)await writeFile({...options,data:original.data});
    else if(verified.data!==original.data)throw Error('Conflicting local file copies.');
    await fs.deleteFile(options);
  }
  return {
    readFile:readProtected,writeFile,migrate,
    deleteFile:async options=>{await fs.deleteFile({...options,path:options.path+suffix})},
    rename:options=>fs.rename(options.from.endsWith('.pending')?
      {...options,from:options.from+suffix,to:options.to+suffix}:options),
    readdir:options=>fs.readdir(options),rmdir:options=>fs.rmdir(options)
  };
}
