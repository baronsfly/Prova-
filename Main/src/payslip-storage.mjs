// Independent document directory: never included in Core snapshots or cloud sync.
export function createPayslipStore(fs, directory, encoding) {
  const root='pilotlog-payslips';
  const validId=id=>/^[a-f0-9]{64}$/.test(id);
  const missing=e=>e.code==='OS-PLUG-FILE-0008'||/does not exist|not found|no such file/i.test(e.message||'');
  const path=id=>{if(!validId(id))throw Error('Invalid document ID');return `${root}/${id}`};
  let queue=Promise.resolve();
  const serial=fn=>{const job=queue.then(fn);queue=job.catch(()=>{});return job};
  async function metadata(id){
    const result=JSON.parse((await fs.readFile({path:`${path(id)}/metadata.json`,directory,encoding})).data);
    if(result.id!==id||!/^\d{4}-(0[1-9]|1[0-2])$/.test(result.month)||!['application/pdf','image/jpeg','image/png','image/webp'].includes(result.type))throw Error('Unreadable payslip metadata');
    return result;
  }
  async function list(){
    let entries;
    try{entries=(await fs.readdir({path:root,directory})).files}catch(e){if(missing(e))return [];throw e}
    return Promise.all(entries.filter(x=>validId(x.name)).map(x=>metadata(x.name)));
  }
  async function read(id){
    const meta=await metadata(id);
    const {data}=await fs.readFile({path:`${path(id)}/document`,directory});
    return {...meta,data};
  }
  function save(record){return serial(async()=>{
    if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(record.month)||!['application/pdf','image/jpeg','image/png','image/webp'].includes(record.type))throw Error('Invalid payslip metadata');
    const target=path(record.id),stage=`${root}/pending-${record.id}`;
    try{const previous=await metadata(record.id);return {duplicate:true,record:previous}}catch(e){if(!missing(e))throw e}
    const {data,...meta}=record;
    if(typeof data!=='string'||!data.length)throw Error('Empty document');
    try{
      await fs.writeFile({path:`${stage}/document`,directory,recursive:true,data});
      // Verify the document before exposing its metadata in the archive.
      if((await fs.readFile({path:`${stage}/document`,directory})).data!==data)throw Error('Document verification failed');
      await fs.writeFile({path:`${stage}/metadata.json`,directory,encoding,data:JSON.stringify(meta)});
      await fs.rename({from:stage,to:target,directory,toDirectory:directory});
      return {duplicate:false,record:meta};
    }catch(e){try{await fs.rmdir({path:stage,directory,recursive:true})}catch{}throw e}
  })}
  function remove(id){return serial(()=>fs.rmdir({path:path(id),directory,recursive:true}))}
  return {list,read,save,remove};
}
