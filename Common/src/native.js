import { Capacitor, registerPlugin } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Network } from '@capacitor/network';
import { createDatabaseStore } from './storage.mjs';
import { createPayslipStore } from './payslip-storage.mjs';
import {protectedFiles} from './protected-files.mjs';
const native=Capacitor.isNativePlatform();
const secureFiles=protectedFiles(Filesystem,Encoding.UTF8);
const keyPlugin=registerPlugin(Capacitor.getPlatform()==='ios'?'NexaNative':'NexaLocalProtection');
async function migrateProtectedFiles(){
  const directory=Directory.Data,encoding=Encoding.UTF8;
  for(const name of ['database-0.json','database-1.json','journal.json','account-vault.json','account-vault.json.previous']){
    for(const ending of ['', '.pending'])await secureFiles.migrate({path:'pilotlog/'+name+ending,directory,encoding});
  }
  let folders;
  try{folders=(await Filesystem.readdir({path:'pilotlog-payslips',directory})).files}
  catch(e){if(e.code==='OS-PLUG-FILE-0008'||/does not exist|not found|no such file/i.test(e.message||''))return;throw e}
  for(const {name} of folders.filter(item=>/^(pending-)?[a-f0-9]{64}$/.test(item.name))){
    const root='pilotlog-payslips/'+name+'/';
    await secureFiles.migrate({path:root+'metadata.json',directory,encoding});
    await secureFiles.migrate({path:root+'document',directory});
  }
}
const store=createDatabaseStore(secureFiles,Directory.Data,Encoding.UTF8);
window.PilotLogNative={
  isNative:native,
  ...store,migrateProtectedFiles,
  localDataKey:async create=>(await keyPlugin.localDataKey({create})).key,
  payslips:createPayslipStore(secureFiles,Directory.Data,Encoding.UTF8),
  async exportFile(name,content,type='text/plain'){
    const safeName=String(name).replace(/[^\w.\-]/g,'_');
    const blob=content instanceof Blob?content:new Blob([content],{type});
    const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(reader.error);reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(blob)});
    const path=`pilotlog-export/${Date.now()}-${safeName}`;
    await Filesystem.writeFile({path,directory:Directory.Cache,recursive:true,data:base64});
    const {uri}=await Filesystem.getUri({path,directory:Directory.Cache});
    try{await Share.share({title:safeName,files:[uri],dialogTitle:'Salva o condividi il file'})}
    finally{await Filesystem.deleteFile({path,directory:Directory.Cache})}
  }
};
if(native){
  document.documentElement.classList.add('native-app');
  App.addListener('appStateChange',({isActive})=>{
    window.dispatchEvent(new Event(isActive?'pilotlog-native-resume':'pilotlog-native-pause'));
  });
  Network.addListener('networkStatusChange',({connected})=>window.dispatchEvent(new Event(connected?'online':'offline')));
  if(Capacitor.getPlatform()==='android')App.addListener('backButton',()=>{
    const payslipViewer=document.getElementById('payslipViewer');if(payslipViewer&&!payslipViewer.classList.contains('hidden')){window.dispatchEvent(new Event('pilotlog-close-payslip'));return}
    const dialog=document.querySelector('dialog[open]');if(dialog){dialog.close();return}
    const roster=document.getElementById('rosterView');
    if(roster?.classList.contains('hidden'))document.querySelector('.nav button[data-view="rosterView"]')?.click();
    else App.minimizeApp();
  });
}
