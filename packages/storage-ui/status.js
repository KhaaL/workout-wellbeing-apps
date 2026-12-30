/* Presentation state only: never performs a save, upload or reconciliation. */
/* One sentence per pause cause recorded by the storage engine. */
WorkoutStorage.pauseReasons = {
  manual:term=>'You paused '+term.toLowerCase()+'.',
  import:()=>'Paused when you chose a backup file to restore.',
  recovery:()=>'Paused when you restored the previous local copy.',
  clear:()=>'Paused when you cleared data on this device.',
  'history-import':()=>'Paused when you imported workout history from a file.',
  review:()=>'Paused when a choice between the local and cloud copies did not finish.',
  conflict:()=>'Paused because this device and the cloud hold different data. Choose which copy to keep.',
  snapshot:()=>'Paused when you chose a cloud backup to restore.',
  provider:()=>'Paused by the storage provider check. Its results are under Troubleshooting.',
  'recovery-key':()=>'Paused because the cloud backup is encrypted and this device does not have its recovery key. Add it under Recovery key.',
  encrypted:()=>'Paused because the cloud holds encrypted backups and Encrypt cloud backups is off in this app. Turn it on, or resume to save unencrypted ones.',
  'plain-copy':()=>'Paused because the cloud copy is no longer encrypted, although this app encrypts its backups. Choose which copy to keep.',
  'encrypted-unreadable':()=>'Paused because an encrypted cloud backup could not be opened. The cloud file is unchanged.',
  credentials:()=>'Paused because the storage service rejected the access key or its secret. Check them in the connection settings and save.',
  'read-back':()=>'Paused because the storage service did not return the last backup file unchanged. Run the provider check under Troubleshooting, then resume.',
  storage:()=>'Paused because this browser could not read or save the pause setting.'
};
WorkoutStorage.storageSummary = function(input){
  const cloudAt=Number(input.cloudAt)||null,fileAt=Number(input.fileAt)||null;
  const conditional=input.mode==='conditional',term=conditional?'Cloud sync':'Cloud backups';
  const base={cloudAt,fileAt,pausedAt:null,configured:!!input.configured,action:'download',actionLabel:'Download full backup',tone:'neutral',detail:'Your data is saved on this device.'};
  const state=(id,title,detail,action=base.action,actionLabel=base.actionLabel,tone=base.tone)=>({...base,id,title,detail,action,actionLabel,tone});
  if(input.failed||input.blocked)return state('attention','Needs attention','Changes may only be in memory. Keep this page open and download a backup.','download','Download full backup','danger');
  if(input.localPending)return state('saving','Saving on this device…','Keep this page open until saving finishes.',null,null);
  if(input.stale)return state('stale','Newer data in another tab','Another tab of this app saved newer data. Reload this page to continue here.',null,null,'warning');
  if(!input.configured)return state('local','Saved on this device','Cloud backup is not set up. Download a backup to keep a copy off this device.','configure','Set up cloud backup');
  if(input.status==='conflict')return state('attention','Needs attention','Local and cloud copies differ. Review them before choosing which copy to keep.','review','Review copies','warning');
  if(input.paused){
    // Separate backups never replace local data, so resuming is one upload the
    // person confirms. Conditional sync needs a choice between two copies.
    const code=input.pause?.code,reason=Object.prototype.hasOwnProperty.call(WorkoutStorage.pauseReasons,code)?WorkoutStorage.pauseReasons[code](term):null,pausedAt=Number(input.pause?.at)||null;
    const detail=(reason?reason+' ':'')+(conditional?'Your data stays on this device. Nothing syncs until you choose which copy to keep.':'Your data stays on this device. Nothing uploads until you resume backups.');
    if(code==='credentials')return {...state('paused',term+' paused',reason+' Your data stays on this device. '+term+' resume'+(conditional?'s':'')+' when a working connection is saved.','configure','Review connection','warning'),pausedAt};
    return {...state('paused',term+' paused',detail,conditional?'review':'resume',conditional?'Choose a copy':'Resume backups…','warning'),pausedAt};
  }
  if(input.online===false)return state('offline','Offline',input.pending?'Your changes are saved here. Uploads will retry when a connection is available.':'Your local data is available. Cloud storage cannot be checked while offline.','download','Download full backup','warning');
  if(input.busy||input.status==='checking')return state('checking','Checking cloud storage…','Your data remains on this device while the storage request completes.',null,null);
  if(input.status==='error'||input.status==='warning'){
    const hints={credentials:'Check the access key and matching secret in connection settings.',permissions:'Check that your storage key has permission for this operation.',bucket:'Check the bucket name in connection settings.',region:'Check the region and endpoint in connection settings.',clock:'Check this device’s date and time.',
      'network-or-cors':'Check your connection and the storage service’s browser access settings.',timeout:'The storage service did not respond in time. Check your connection and retry.'};
    const category=input.errorCategory,configuration=['credentials','permissions','bucket','region'].includes(category);
    return state('attention','Needs attention',hints[category]||'Cloud backup did not finish. Your local data is kept. Review the connection details and retry.',configuration?'configure':'retry',configuration?'Review connection':input.mode==='conditional'?'Retry sync':'Retry backup','danger');
  }
  const backed=cloudAt&&input.cloudRevision!=null&&input.revision!=null&&Number(input.cloudRevision)===Number(input.revision)&&!input.pending;
  if(backed)return state('backed-up','Backed up','The current saved data has a verified cloud backup.','download','Download full backup','success');
  return state('pending','Upload pending',conditional?(input.active?'Your workout is saved here. A cloud comparison may wait until the workout finishes.':'Your data is saved here. Sync compares both copies; a newer cloud copy may replace local data.'):'Your data is saved here. Changes are waiting for a verified cloud backup.','backup',conditional?'Sync now':'Back up now');
};
/* The cloud buttons every app shows, in order. Separate files never replace
   local data, so a paused app resumes with one confirmed upload. Conditional
   sync shares one file, so a paused app chooses which copy to keep. */
WorkoutStorage.cloudActions = function(mode,paused){
  if(mode!=='conditional')return paused
    ?[{id:'publish-local',label:'Resume backups…',primary:true}]
    :[{id:'backup',label:'Back up now',primary:true},{id:'pause',label:'Pause cloud backups'}];
  return (paused
    ?[{id:'publish-local',label:'Keep local copy & update cloud…',primary:true},{id:'resume',label:'Resume automatic sync…'}]
    :[{id:'backup',label:'Sync now',primary:true},{id:'pause',label:'Pause cloud sync'}]
  ).concat({id:'restore',label:'Use cloud copy…'});
};
/* Shows the cloudActions buttons by id ({backup:element,…}) and hides the rest. */
WorkoutStorage.applyCloudActions = function(buttons,mode,paused){
  const shown=new Map(WorkoutStorage.cloudActions(mode,paused).map(item=>[item.id,item]));
  for(const [id,node] of Object.entries(buttons)){
    if(!node)continue;const item=shown.get(id);node.hidden=!item;
    if(item){const label=node.querySelector('span')||node;label.textContent=item.label;}
  }
};
/* The status card's input from the shared engine. Apps pass what only they
   know: the remote status, busy flag and saved revision. */
WorkoutStorage.summaryInput = function({local,remote,status,busy,revision,fileAt,active}){
  const cfg=remote.loadRemoteConfig(),work=remote.readRemoteWork();
  return {space:()=>local.space?.(),stale:!!local.stale,files:cfg?remote.cloudFiles?.():null,failedSince:Number(work?.failedSince)||null,failed:local.failed,blocked:local.blocked,localPending:local.pending,configured:!!cfg,paused:remote.remoteSyncPaused(),pause:remote.remotePauseInfo(),
    online:navigator.onLine,status,errorCategory:remote.diagnosticsPayload().lastError?.category,busy:!!busy,pending:!!work?.pending,
    revision,cloudAt:cfg?.lastBackupAt,cloudRevision:cfg?.lastUploadedModifiedAt,fileAt,active:!!active,mode:remote.syncMode(cfg)};
};
/* When a full backup file was last downloaded on this device. Device-only:
   it never changes the data revision or enters a backup. */
WorkoutStorage.fileBackupAt = function(namespace){try{return Number(localStorage.getItem(namespace+'.last-file-backup'))||null;}catch(e){return null;}};
WorkoutStorage.recordFileBackup = function(namespace){try{localStorage.setItem(namespace+'.last-file-backup',String(Date.now()));return true;}catch(e){return false;}};
WorkoutStorage.renderStorageSummary = function(container,input,actions){
  if(!container)return;
  // Read only while the card is on screen: it measures everything stored.
  const model={...WorkoutStorage.storageSummary(input),space:WorkoutStorage.spaceWarning(input.space?.()),files:WorkoutStorage.cloudFilesWarning(input.files,input.mode)},signature=JSON.stringify(model);
  if(container.dataset.summary===signature)return;
  container.dataset.summary=signature;container.dataset.state=model.id;container.className='storage-summary';
  if(!container.querySelector('.storage-summary-live')){const live=document.createElement('div');live.className='storage-summary-live';live.setAttribute('role','status');live.setAttribute('aria-live','polite');container.append(live);const buttons=document.createElement('div');buttons.className='shared-actions';container.append(buttons);}
  const live=container.querySelector('.storage-summary-live');live.replaceChildren();
  // One heading names the section and its state.
  const title=document.createElement('h2'),state=document.createElement('span');title.textContent='Storage: ';state.className='storage-summary-title';state.dataset.tone=model.tone;state.textContent=model.title;title.append(state);
  const detail=document.createElement('p');detail.textContent=model.detail;
  const date=value=>new Date(value).toLocaleString();const backup=document.createElement('p');backup.className='hint';backup.textContent=(model.pausedAt?'Paused '+date(model.pausedAt)+'. ':'')+(model.cloudAt?'Last verified cloud backup: '+date(model.cloudAt)+'.':model.configured?'No verified cloud backup yet.':'');
  if(model.fileAt){const file=document.createElement('span');file.textContent=' Last backup download: '+date(model.fileAt)+'.';backup.append(file);}
  live.append(title,detail);if(backup.textContent)live.append(backup);
  for(const [name,text] of [['storage-space',model.space],['storage-files',model.files]])if(text){const note=document.createElement('p');note.className=name;note.textContent=text;live.append(note);}
  const buttons=container.querySelector('.shared-actions'),focused=document.activeElement?.closest('.storage-summary')===container?document.activeElement.dataset.storageAction:null;buttons.replaceChildren();
  function button(id,label,primary){const b=document.createElement('button');b.type='button';b.className='btn'+(primary?' btn-primary':'');b.dataset.storageAction=id;b.textContent=label;b.addEventListener('click',()=>Promise.resolve().then(()=>actions[id]?.()).catch(error=>actions.error?.(error)));buttons.append(b);}
  // Only a state that needs attention gets a highlighted button.
  if(model.action)button(model.action,model.actionLabel,['warning','danger'].includes(model.tone));
  if(model.action&&model.action!=='download')button('download','Download full backup',false);
  // Setting up or reviewing the connection already opens the same section.
  if(model.action!=='configure')button('details','Backup settings',false);
  if(focused)(buttons.querySelector('[data-storage-action="'+focused+'"]')||buttons.lastElementChild)?.focus();
};
