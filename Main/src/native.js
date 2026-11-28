import { Capacitor } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Network } from '@capacitor/network';
import { createDatabaseStore } from './storage.mjs';
import { createPayslipStore } from './payslip-storage.mjs';
const native=Capacitor.isNativePlatform();
const store=createDatabaseStore(Filesystem,Directory.Data,Encoding.UTF8);
window.PilotLogNative={
  isNative:native,
  ...store,
  payslips:createPayslipStore(Filesystem,Directory.Data,Encoding.UTF8),
  async exportFile(name,content,type='text/plain'){
    const safeName=String(name).replace(/[^\w.\-]/g,'_');
    const blob=content instanceof Blob?content:new Blob([content],{type});
    const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=()=>reject(reader.error);reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.readAsDataURL(blob)});
    const path=`pilotlog-export/${Date.now()}-${safeName}`;
    await Filesystem.writeFile({path,directory:Directory.Cache,recursive:true,data:base64});
    const {uri}=await Filesystem.getUri({path,directory:Directory.Cache});
    await Share.share({title:safeName,files:[uri],dialogTitle:'Salva o condividi il file'});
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
