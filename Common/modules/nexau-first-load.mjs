import {isolateDatabase} from './account-isolation.mjs';

export const NEXAU_LEGACY_SYNC_CLEARED_KEY='nexau_legacy_sync_cleared_v1';
export const NEXAU_FIRST_PUBLISHER_KEY='nexau_first_publisher_v1';
export const NEXAU_FIRST_LOAD_PENDING_KEY='nexau_first_load_pending_v1';
const NEXAU_FIRST_PUBLISHER_RUNTIME='electron';
// Set only after the selected Desktop and its local archive have been verified.
// Legacy boolean flags never authorize the first publication.
const NEXAU_FIRST_PUBLISHER_DEVICE_ID='';
const SYNC_DEVICE_KEY='pilotlog7_device_v1';

const LEGACY_CLOUD_SYNC_STORAGE_KEYS=Object.freeze([
  'pilotlog7_cloud_session_v1',
  'pilotlog7_sync_owner_16',
  'pilotlog7_sync_activation_16',
  'pilotlog7_cloud_base_revision_v1',
  'pilotlog7_sync_block_16',
  'pilotlog7_sync_log_16',
  'pilotlog7_last_cloud_sync',
  'pilotlog7_sync_failure_16',
  'pilotlog7_cloud_dirty_v1',
  'pilotlog7_sync_local_revision_16',
  'pilotlog7_cloud_pending_import_v1',
  'pilotlog7_sync_protected_download_confirm_v1',
  'pilotlog7_auto_sync_v1'
]);

export const PRESERVED_FIRST_LOAD_STORAGE_KEYS=Object.freeze([
  'pilotlog7_db_owner_v1',
  'pilotlog7_device_v1',
  'pilotlog7_last_email_v1',
  'pilotlog_payslip_owners_v1'
]);

function clearedSyncSnapshot(){
  return {owner:'',baseRev:'0',dirty:'0',localRev:'0',block:'',failure:'',receipt:''};
}

export function stripLegacyCloudSyncMetadata(database){
  if(!database||typeof database!=='object')return database;
  const next={...database};
  delete next.replica162;
  delete next.preSync162;
  return next;
}

export function stripLegacyCloudSyncStorage(storage){
  const removed=[];
  for(const key of LEGACY_CLOUD_SYNC_STORAGE_KEYS){
    if(storage.getItem(key)!=null){
      storage.removeItem(key);
      removed.push(key);
    }
  }
  storage.setItem('pilotlog7_cloud_base_revision_v1','0');
  storage.setItem('pilotlog7_cloud_dirty_v1','0');
  storage.setItem('pilotlog7_sync_local_revision_16','0');
  storage.setItem('pilotlog7_auto_sync_v1','no');
  return removed;
}

function isDesignatedFirstPublisher({runtime,deviceId,approvedDeviceId=NEXAU_FIRST_PUBLISHER_DEVICE_ID}={}){
  return runtime===NEXAU_FIRST_PUBLISHER_RUNTIME&&
    typeof approvedDeviceId==='string'&&approvedDeviceId.trim().length>0&&
    deviceId===approvedDeviceId;
}

export function prepareLegacyCloudReset({database,storage,runtime,approvedDeviceId=NEXAU_FIRST_PUBLISHER_DEVICE_ID}){
  if(storage.getItem(NEXAU_LEGACY_SYNC_CLEARED_KEY)==='1'){
    return {
      changed:false,
      persist:false,
      database,
      designated:isDesignatedFirstPublisher({runtime,deviceId:storage.getItem(SYNC_DEVICE_KEY),approvedDeviceId})
    };
  }
  return {
    changed:true,
    persist:!!database?.replica162||!!database?.preSync162,
    database:stripLegacyCloudSyncMetadata(database),
    designated:isDesignatedFirstPublisher({runtime,deviceId:storage.getItem(SYNC_DEVICE_KEY),approvedDeviceId})
  };
}

export function commitLegacyCloudReset(storage){
  stripLegacyCloudSyncStorage(storage);
  storage.removeItem(NEXAU_FIRST_PUBLISHER_KEY);
  storage.setItem(NEXAU_FIRST_LOAD_PENDING_KEY,'yes');
  storage.setItem(NEXAU_LEGACY_SYNC_CLEARED_KEY,'1');
}

export function canPublishFirstCentralCopy({hasActiveCloud,hasMeaningfulData,operationalSync}={}){
  if(operationalSync!==true)return {ok:false,reason:'locked'};
  if(hasActiveCloud)return {ok:false,reason:'exists'};
  if(!hasMeaningfulData)return {ok:false,reason:'empty'};
  return {ok:true,reason:''};
}

function shouldRebindFirstNexauAccount({hasData,nextUserId,openOwner}={}){
  return !!hasData&&!!nextUserId&&String(openOwner||'')!==String(nextUserId||'');
}

export function firstLoadIsolation({vault,openOwner,openDatabase,openSync,nextUserId,hasData,designated,firstLoadPending}){
  if(shouldRebindFirstNexauAccount({designated,firstLoadPending,hasData,nextUserId,openOwner})){
    return {
      action:'rebind',
      vault:{accounts:{...(vault?.accounts||{})}},
      database:stripLegacyCloudSyncMetadata(openDatabase),
      sync:clearedSyncSnapshot(),
      owner:String(nextUserId)
    };
  }
  return isolateDatabase({vault,openOwner,openDatabase,openSync,nextUserId,hasData});
}

export function rebindPayslipOwners(owners,fromOwner,toOwner){
  if(!owners||typeof owners!=='object'||!toOwner)return owners||{};
  const next={};
  for(const [id,owner] of Object.entries(owners)){
    next[id]=!fromOwner||owner===fromOwner||owner==='__disconnected__'?toOwner:owner;
  }
  return next;
}
