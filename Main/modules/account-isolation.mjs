// ONE USER — ONE USER ID — ONE ISOLATED DATABASE.
// A pure decision: the open database is parked under its owner and the next
// user receives only the database already stored for that user id.
export function isolateDatabase({vault,openOwner,openDatabase,openSync,nextUserId,hasData}){
  const accounts={...(vault?.accounts||{})};
  const owner=String(openOwner||'');
  const next=String(nextUserId||'');
  if(next&&owner===next)return {action:'keep',vault:{accounts},database:openDatabase,sync:openSync||null,owner};
  if(owner)accounts[owner]={database:openDatabase,sync:openSync||null};
  else if(hasData)accounts['__disconnected__']={database:openDatabase,sync:openSync||null};
  if(!next)return {action:'disconnect',vault:{accounts},database:null,sync:null,owner:''};
  const saved=accounts[next];
  if(saved?.database)return {action:'restore',vault:{accounts},database:saved.database,sync:saved.sync||null,owner:next};
  return {action:'empty',vault:{accounts},database:null,sync:null,owner:next};
}
export function syncIdentityAllowed(dbOwner,sessionUserId){
  return typeof dbOwner==='string'&&dbOwner.length>0&&dbOwner===sessionUserId;
}
