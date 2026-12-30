/* One line above the page in every app when stored data needs attention, so the
   person does not have to open Settings to find out. Settings explains the
   cause and holds the buttons that resolve it. */
WorkoutStorage.spaceWarning = function(space){
  if(space?.full)return 'This browser’s storage is almost full, and every app on this site shares it. New changes may soon fail to save. Download a full backup from each app.';
  if(space?.low)return 'Your data is getting large for this browser’s storage. Replacing it from a backup on this device may not fit; a device without data has room. Keep a recent backup off this device.';
  return '';
};
/* A rule that deletes by age is safe for conditional sync, whose current copy
   sits outside the folder. Separate files include the newest backup. */
WorkoutStorage.cloudFilesWarning = function(files,mode){
  if(!files?.many)return '';
  const size=files.bytes>=1024**3?(files.bytes/1024**3).toFixed(1)+' GB':Math.ceil(files.bytes/1024**2)+' MB';
  return `This app has ${files.files.toLocaleString()} backup files in the cloud, ${size} in total. The app never deletes them. `+(mode==='conditional'
    ?`Delete old files in ${files.folder} in your storage service, or add a rule there that deletes them by age. The current copy is outside that folder.`
    :`Delete old files in ${files.folder} in your storage service and keep the newest. A rule that deletes by age can also delete the newest backup if this app is not used for that long.`);
};
/* What needs attention, most urgent first. Each entry has an id for Later: a
   new pause is a new entry. A pause the person chose is mentioned after a week,
   and failing uploads after a day, since most recover by themselves. */
WorkoutStorage.storageNotices = function(input,now=Date.now()){
  const day=86400000,conditional=input.mode==='conditional',list=[],date=value=>new Date(value).toLocaleDateString();
  if(input.active)return list;
  if(input.configured){
    const at=Number(input.pause?.at)||null,code=input.pause?.code;
    if(input.paused&&!(['manual','review','provider'].includes(code)&&at&&now-at<7*day))
      list.push({id:'paused:'+(code||'')+':'+(at||''),text:(conditional?'Cloud sync is paused':'Cloud backups are paused')+(at?' since '+date(at):'')+'. New changes are saved only on this device.'});
    else if(!input.paused&&input.pending&&input.failedSince&&now-input.failedSince>=day)
      list.push({id:'failing:'+input.failedSince,text:(conditional?'Cloud sync has':'Cloud backups have')+' failed since '+date(input.failedSince)+'. New changes are saved only on this device.'});
  }
  const space=input.space?.();
  if(space?.full)list.push({id:'space-full',text:'This browser’s storage is almost full. New changes may soon fail to save.'});
  else if(space?.low)list.push({id:'space-low',text:'Your data is getting large for this browser’s storage. Keep a recent backup off this device.'});
  if(input.configured&&input.files?.many)list.push({id:'files',text:'Old cloud backup files are adding up. The app never deletes them.',days:30});
  return list;
};
/* namespace: where Later is remembered. input: () => summaryInput result.
   inSettings: whether Settings, which shows the same in its status card, is on
   screen. open: goes to Settings. */
WorkoutStorage.createStorageNotice = function({namespace,input,inSettings,open}){
  const key=namespace+'.storage-notice',main=document.querySelector('main');
  let node=null,shown=null,timer=0,space=null,spaceAt=0;
  const later=()=>{try{return JSON.parse(localStorage.getItem(key))||{};}catch(e){return {};}},hidden={};
  // Measuring reads everything stored, so it runs at most once a minute.
  function measured(read){const now=Date.now();if(!spaceAt||Math.abs(now-spaceAt)>60000){spaceAt=now;space=read?.()||null;}return space;}
  function build(){
    node=document.createElement('div');node.className='storage-notice';node.setAttribute('role','region');node.setAttribute('aria-label','Storage notice');
    const text=document.createElement('p'),dismiss=document.createElement('button'),review=document.createElement('button');
    text.setAttribute('role','status');dismiss.type=review.type='button';dismiss.textContent='Later';review.textContent='Review';dismiss.className='btn';review.className='btn btn-primary';
    dismiss.addEventListener('click',()=>{
      const now=Date.now(),until=now+(shown.days||7)*86400000;hidden[shown.id]=until;
      // Expired entries go, so the record stays small.
      const kept=Object.fromEntries(Object.entries({...later(),...hidden}).filter(([,value])=>value>now));
      try{localStorage.setItem(key,JSON.stringify(kept));}catch(e){}
      update();
    });
    review.addEventListener('click',()=>{open();update();document.querySelector('#storage-summary button')?.focus({preventScroll:true});});
    node.append(text,dismiss,review);main.before(node);
  }
  function update(){
    clearTimeout(timer);timer=0;
    const now=Date.now(),current=input(),until={...later(),...hidden};
    shown=inSettings()?null:WorkoutStorage.storageNotices({...current,space:()=>measured(current.space)},now).find(item=>!(until[item.id]>now))||null;
    if(!shown){if(node)node.hidden=true;return;}
    if(!node)build();
    const text=node.querySelector('p');if(text.textContent!==shown.text)text.textContent=shown.text;
    node.hidden=false;
  }
  const refresh=()=>{timer||=setTimeout(update,0);};
  // Navigation, a finished workout and another tab's pause are not reported here.
  // Capture: the navigation buttons stop their clicks from bubbling.
  for(const name of ['click','keyup','visibilitychange'])document.addEventListener(name,refresh,true);
  window.addEventListener('storage',refresh);
  refresh();
  return {refresh};
};
