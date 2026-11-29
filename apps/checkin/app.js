/* Check-in composition: screens, taps that save at once, and the shared Settings flows. */
(() => {
  'use strict';
  const C=CheckinCore,$=id=>document.getElementById(id);
  const el=(tag,props={},...children)=>{const node=Object.assign(document.createElement(tag),props);node.append(...children.filter(c=>c!=null&&c!==false));return node;};
  const newId=prefix=>prefix+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  const plural=(n,word)=>n+' '+word+(n===1?'':'s');
  let storage=null,shell=null,updates=null,view='today',shownDay=null,toastTimer=0,cloudBusy=false,remoteStatus='',panel=null,historyLimit=30;
  const S=()=>storage.state;

  // A modal dialog covers the page, so the toast moves into the open one to stay visible.
  function toast(message,action){
    const box=$('toast'),host=[...document.querySelectorAll('dialog[open]')].at(-1)||document.body;if(box.parentElement!==host)host.append(box);
    $('toastText').textContent=message;const button=$('toastAction');button.hidden=!action;
    if(action){button.textContent=action.label;button.onclick=()=>{$('toast').hidden=true;action.run();};}
    $('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$('toast').hidden=true;},action?8000:5000);
  }
  function localStatus(){
    if(!storage)return;
    $('storageWarning').hidden=!(storage.local.failed||storage.local.warning);
    $('storageWarning').textContent=storage.local.warning||(storage.local.failed?'Changes are in memory only. Download a backup before closing.':'');
  }
  function save(){const ok=storage.save();localStatus();return ok;}
  function downloadJSON(payload,name){
    const blob=new Blob([typeof payload==='string'?payload:JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }

  storage=CheckinStorage.create({toast,confirm:WorkoutUI.confirm,onLocalStatus:localStatus,
    onRemoteStatus:status=>{remoteStatus=status;renderStorage();},
    onBusy:busy=>{cloudBusy=busy;panel?.setBusy(busy);renderStatus();},onRefresh:()=>renderStorage(),
    onBrowse:()=>{navigate('settings');openStorage('snapshots');},
    onRestore:()=>{fillSettings();render();renderStorage();localStatus();}});

  /* Days and times. */
  const today=()=>C.dayFor(Date.now(),S().settings.dayStart);
  // The day on screen. Null follows today, so the screen moves on at the day change.
  const day=()=>shownDay&&shownDay<today()?shownDay:today();
  function showDay(target){shownDay=target>=today()?null:target;$('quickAdd').hidden=true;renderToday();}
  const longDate=date=>new Date(date+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'long',year:'numeric'});
  // "Wed 25 Nov", with the year only when it differs from this year.
  const shortDate=date=>new Date(date+'T12:00:00').toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',...(date.slice(0,4)===today().slice(0,4)?{}:{year:'numeric'})});
  function dayName(date){
    const t=today();if(date===t)return 'Today';if(date===C.shiftDate(t,-1))return 'Yesterday';
    return new Date(date+'T12:00:00').toLocaleDateString(undefined,{weekday:'long',day:'numeric',month:'short'});
  }

  /* Every tap saves at once. Undo restores the check-ins and tracked items as
     they were before the tap, unless something changed them since. */
  function change(apply,message){
    const snapshot=()=>JSON.stringify({entries:S().entries,items:S().items}),before=snapshot();
    try{apply(Date.now());}catch(error){Object.assign(S(),JSON.parse(before));toast(error.message);renderToday();return;}
    const ok=save(),after=snapshot();renderToday();
    toast((ok?'':'In memory only: ')+message,{label:'Undo',run:()=>{
      if(snapshot()!==after){toast('Newer changes were kept, so this cannot be undone.');return;}
      Object.assign(S(),JSON.parse(before));save();renderToday();toast('Undone.');
    }});
  }
  const record=(it,value)=>now=>C.setValue(S(),it.id,value,day(),now,()=>newId('c-'));
  const valueOf=it=>C.entryFor(S(),day())?.values[it.id];
  // Tapping the chosen score again clears it.
  function setScale(it,value){
    const next=valueOf(it)===value?null:value;
    change(record(it,next),next==null?it.name+' cleared.':it.name+' '+C.label(it,next)+' saved.');
  }
  // A chip records 1, and the symptom moves to its row of scores.
  function startSymptom(it){change(record(it,1),it.name+': 1/5. Pick another score in its row if needed.');}
  // Row scores only set a score. Tapping the chosen score does nothing, so
  // trying scores never removes a symptom; × does that.
  function setLevel(it,value){
    if(valueOf(it)===value)return;
    change(record(it,value),value===0?it.name+' marked gone.':it.name+': '+C.label(it,value)+'.');
  }
  function removeSymptom(it){change(record(it,null),it.name+' removed from this day.');}
  // A symptom typed on Today is recorded as 1 at once. A new name becomes an
  // item that shows on Today while it is recorded or ongoing.
  function quickAdd(name){
    change(now=>{
      const it=C.findActive(S(),'symptom',name)||C.addItem(S(),{kind:'symptom',name,pinned:false},newId('s-'));
      if(!valueOf(it))record(it,1)(now);
    },name.trim()+' recorded as 1/5. Pick another score in its row if needed.');
  }

  /* Today: one check-in per day, browsed with the day pager. */
  // Every score button carries its color tone (1 worst, 5 best) for the CSS.
  const toned=(button,it,value)=>{const t=C.tone(it,value);if(t)button.dataset.tone=String(t);return button;};
  function renderRows(rows){
    $('symptomRows').replaceChildren(...rows.map(o=>{
      // An ongoing symptom adds Gone to its scores, so it can be ended.
      const it=o.item,levels=o.ongoing?C.LEVELS.map((label,value)=>[label,value]):C.SEVERITY.map((label,index)=>[label,index+1]);
      const group=el('div',{className:'levels'+(o.ongoing?'':' five')});group.setAttribute('role','group');group.setAttribute('aria-label',it.name+' score');
      for(const [label,value] of levels){
        const button=toned(el('button',{type:'button',className:'level-btn',textContent:label}),it,value);button.dataset.value=String(value);
        button.setAttribute('aria-pressed',String(o.value===value));
        button.setAttribute('aria-label',it.name+' '+label.toLowerCase());
        button.addEventListener('click',()=>setLevel(it,value));
        if(value>=1){button.setAttribute('aria-description','Long-press to set when it started');onLongPress(button,()=>openStart(it,value));}
        group.append(button);
      }
      const name=el('button',{type:'button',className:'name-btn'},el('strong',{textContent:it.name}));
      name.setAttribute('aria-label',it.name+' history');name.addEventListener('click',()=>openHistory(it.id));
      const head=el('div',{className:'ongoing-head'},name),start=C.startOf(S(),it.id,day());
      if(start){
        const edit=el('button',{type:'button',className:'start-btn',textContent:'from '+start});
        edit.setAttribute('aria-label',it.name+' started at '+start+'. Change start time');edit.addEventListener('click',()=>openStart(it,o.value));head.append(edit);
      }
      if(o.value!=null){
        const remove=el('button',{type:'button',className:'remove-btn',textContent:'×'});remove.setAttribute('aria-label','Remove '+it.name+' from this day');
        remove.addEventListener('click',()=>removeSymptom(it));head.append(remove);
      }
      return el('li',{className:'ongoing'},head,group);
    }));
  }
  function renderToday(){
    const d=day(),t=today(),cur=C.entryFor(S(),d),values=cur?.values||{};
    $('todayTitle').textContent=dayName(d);$('todayDate').textContent=longDate(d);
    $('nextDay').disabled=d>=t;$('backToToday').hidden=d===t;
    // Items with a value on this day stay visible, so a value can always be cleared.
    const shown=kind=>S().items.filter(i=>i.kind===kind&&((i.pinned&&!i.archived)||i.id in values));
    // One row of 5 score buttons per scale item: sleep, mood, soreness, fatigue.
    $('scaleBox').replaceChildren(...shown('scale').map(it=>{
      const row=el('div',{className:'scores'});
      for(let value=1;value<=C.SCORES;value++){
        const word=it.words?.[value-1],button=toned(el('button',{type:'button',className:'score'},el('strong',{textContent:C.option(it,value)}),word?el('span',{textContent:word}):null),it,value);
        button.setAttribute('aria-pressed',String(values[it.id]===value));
        button.setAttribute('aria-label',it.name+' '+C.option(it,value)+(it.unit?' '+it.unit:'')+(word?', '+word:''));
        button.addEventListener('click',()=>setScale(it,value));row.append(button);
      }
      return el('fieldset',{},el('legend',{textContent:it.name+(it.unit?' ('+it.unit+')':'')}),row);
    }));
    // Recorded and ongoing symptoms get a row of levels and leave the chips.
    const rows=C.symptomRows(S(),d),inRow=new Set(rows.map(o=>o.item.id));renderRows(rows);
    const chips=$('symptomChips');chips.replaceChildren();
    for(const it of shown('symptom').filter(i=>!inRow.has(i.id))){
      const button=el('button',{type:'button',className:'symptom'},it.name);button.setAttribute('aria-label','Record '+it.name+' as 1 of 5');
      button.addEventListener('click',()=>startSymptom(it));chips.append(button);
    }
    const add=el('button',{type:'button',className:'symptom add-symptom',textContent:'+ Other'});add.setAttribute('aria-label','Record another symptom');add.setAttribute('aria-expanded',String(!$('quickAdd').hidden));
    add.addEventListener('click',()=>{$('quickAdd').hidden=false;add.setAttribute('aria-expanded','true');$('quickName').focus();});chips.append(add);
    if(document.activeElement!==$('note'))$('note').value=cur?.note||'';
    $('dayEmpty').hidden=!!cur;$('copyToday').hidden=!cur;
    $('copyToday').textContent=d===t?'Copy today’s state':'Copy this day’s state';
  }
  /* Long-press: a 500 ms touch or mouse hold, or the context menu (right-click,
     Android long-press, the keyboard menu key). The click that ends a hold is
     swallowed, so a long-press never also changes the score twice. */
  function onLongPress(node,run){
    let timer=0,fired=false;
    const fire=()=>{if(fired)return;fired=true;clearTimeout(timer);run();};
    const cancel=()=>clearTimeout(timer);
    node.addEventListener('pointerdown',event=>{if(event.button>0)return;fired=false;clearTimeout(timer);timer=setTimeout(fire,500);});
    for(const type of ['pointerup','pointerleave','pointercancel'])node.addEventListener(type,cancel);
    node.addEventListener('contextmenu',event=>{event.preventDefault();fire();setTimeout(()=>{fired=false;},0);});
    node.addEventListener('click',event=>{if(fired){event.stopImmediatePropagation();event.preventDefault();fired=false;}},true);
  }
  /* Start time: a long-press on a score records that score, then asks when the
     symptom started on the day on screen. Save validates the time; Remove clears it. */
  let startItem=null;
  function openStart(it,value){
    if(value>=1&&valueOf(it)!==value)change(record(it,value),it.name+': '+C.label(it,value)+'.');
    if(!(valueOf(it)>=1))return;
    startItem=it;const d=day(),current=C.startOf(S(),it.id,d);
    $('startTitle').textContent=it.name+' started at';$('startDay').textContent=dayName(d)+' · '+C.label(it,valueOf(it));
    $('startTime').value=current||C.localTime(new Date());$('startRemove').hidden=!current;$('startStatus').textContent='';
    // The score's Undo toast moves into the dialog, so it stays visible above the backdrop.
    $('startDialog').showModal();if(!$('toast').hidden)$('startDialog').append($('toast'));$('startTime').focus();
  }
  $('startForm').addEventListener('submit',event=>{
    event.preventDefault();if(!$('startForm').reportValidity())return;
    const it=startItem,time=$('startTime').value,d=day();
    $('startDialog').close();change(now=>C.setStart(S(),it.id,time,d,now),it.name+' started at '+time+'.');
  });
  $('startRemove').addEventListener('click',()=>{
    const it=startItem,d=day();$('startDialog').close();
    change(now=>C.setStart(S(),it.id,null,d,now),it.name+' start time removed.');
  });
  $('startCancel').addEventListener('click',()=>$('startDialog').close());

  /* Symptom history: a symptom's name opens its days; the Symptoms heading
     opens every symptom. A row opens its day on Today to edit. */
  function openHistory(itemId){
    const groups=C.symptomHistory(S(),itemId),dialog=$('historyDialog');
    $('historyTitle').textContent=itemId?groups[0].item.name:'Symptom history';
    $('historyEmptyAll').hidden=!!groups.length;
    $('historyBody').replaceChildren(...groups.map(g=>{
      const count=g.days.length?plural(g.present,'day')+' with symptoms'+(g.days.length>g.present?' · '+plural(g.days.length-g.present,'day')+' marked gone':''):'No days recorded yet.';
      const list=el('ul',{className:'history-days'},...g.days.map(d=>{
        const score=toned(el('span',{className:'history-score',textContent:d.value===0?'Gone':d.value+'/'+C.SCORES}),g.item,d.value);
        const open=el('button',{type:'button',className:'history-day'},el('span',{textContent:shortDate(d.day)+(d.start?' · from '+d.start:'')}),score);
        open.setAttribute('aria-label',g.item.name+' '+C.label(g.item,d.value)+', '+longDate(d.day)+'. Open this day');
        open.addEventListener('click',()=>{dialog.close();showDay(d.day);});
        return el('li',{},open);
      }));
      return el('section',{className:'history-group'},itemId?null:el('h3',{textContent:g.item.name+(g.item.archived?' (archived)':'')}),el('p',{className:'hint',textContent:count}),list);
    }));
    if(!dialog.open)dialog.showModal();
  }
  $('historyAll').addEventListener('click',()=>openHistory(null));
  $('historyClose').addEventListener('click',()=>$('historyDialog').close());
  $('prevDay').addEventListener('click',()=>showDay(C.shiftDate(day(),-1)));
  $('nextDay').addEventListener('click',()=>showDay(C.shiftDate(day(),1)));
  $('backToToday').addEventListener('click',()=>showDay(today()));
  $('quickAdd').addEventListener('submit',event=>{
    event.preventDefault();if(!$('quickAdd').reportValidity())return;
    const name=$('quickName').value;$('quickName').value='';$('quickAdd').hidden=true;quickAdd(name);
  });
  $('quickCancel').addEventListener('click',()=>{$('quickName').value='';$('quickAdd').hidden=true;renderToday();});
  // Copies every item recorded on the day on screen as plain text.
  $('copyToday').addEventListener('click',async()=>{
    const d=day(),text=C.dayText(S(),d);
    try{await navigator.clipboard.writeText(text);toast((d===today()?'Today’s':dayName(d)+'’s')+' state copied.');}
    catch{toast('Copy failed. This browser blocked the clipboard.');}
  });
  $('note').addEventListener('change',()=>{
    const text=$('note').value,d=day();
    change(now=>C.setNote(S(),text,d,now,()=>newId('c-')),text.trim()?'Note saved.':'Note removed.');
  });

  /* History. */
  function renderHistory(){
    const days=C.days(S());$('historyEmpty').hidden=!!days.length;
    // One row per day. Tapping a day opens it on Today to edit.
    $('dayList').replaceChildren(...days.slice(0,historyLimit).map(d=>{
      const e=C.entryFor(S(),d),open=el('button',{type:'button',className:'day-open'},el('strong',{textContent:dayName(d)}),
        el('span',{textContent:C.describe(S(),e)||'Note only'}),e.note?el('span',{className:'note',textContent:e.note}):null);
      open.setAttribute('aria-label','Open '+longDate(d));open.addEventListener('click',()=>{shownDay=null;navigate('today');showDay(d);});
      return el('li',{},open);
    }));
    $('olderDays').hidden=days.length<=historyLimit;
  }
  $('olderDays').addEventListener('click',()=>{historyLimit+=30;renderHistory();});

  /* Settings: tracked items and timing. Each control holds one value and saves on change. */
  function itemsStatus(message){$('itemsStatus').textContent=message;}
  function editItems(apply,message){
    const before=JSON.stringify(S().items);
    try{apply();}catch(error){S().items=JSON.parse(before);itemsStatus(error.message);fillItems();return false;}
    itemsStatus(save()?message:'Saved in memory only. Download a backup before closing.');fillItems();render();return true;
  }
  function itemRow(it){
    const name=el('input',{type:'text',value:it.name,maxLength:60,required:true,autocomplete:'off'});name.setAttribute('aria-label','Name of '+it.name);
    name.addEventListener('change',()=>editItems(()=>C.renameItem(S(),it.id,name.value),'Renamed to '+name.value.trim()+'. History uses the new name.'));
    const pinned=el('input',{type:'checkbox',checked:it.pinned});
    pinned.addEventListener('change',()=>editItems(()=>{it.pinned=pinned.checked;},it.name+(pinned.checked?' shows on Today.':' is hidden from Today.')));
    const archive=el('button',{type:'button',className:'btn archive',textContent:'Archive'});archive.setAttribute('aria-label','Archive '+it.name);
    archive.addEventListener('click',()=>editItems(()=>C.archiveItem(S(),it.id,true),it.name+' archived. Its history is kept.'));
    return el('li',{className:'item-row'},name,el('label',{className:'check'},pinned,'On Today'),archive);
  }
  function archivedRow(it){
    const restore=el('button',{type:'button',className:'btn',textContent:'Restore'});restore.setAttribute('aria-label','Restore '+it.name);
    restore.addEventListener('click',()=>editItems(()=>C.archiveItem(S(),it.id,false),it.name+' restored.'));
    return el('li',{className:'item-row'},el('span',{textContent:it.name+(it.kind==='scale'?' (scale)':'')}),restore);
  }
  function fillItems(){
    $('itemRows').replaceChildren(...S().items.filter(i=>!i.archived&&['scale','symptom'].includes(i.kind)).map(itemRow));
    const archived=S().items.filter(i=>i.archived&&['scale','symptom'].includes(i.kind));
    $('archivedBox').hidden=!archived.length;$('archivedRows').replaceChildren(...archived.map(archivedRow));
  }
  $('addItemForm').addEventListener('submit',event=>{
    event.preventDefault();if(!$('addItemForm').reportValidity())return;
    const name=$('newItemName').value;
    if(editItems(()=>C.addItem(S(),{kind:'symptom',name},newId('s-')),name.trim()+' added to Today.'))$('newItemName').value='';
  });
  function fillSettings(){
    fillItems();$('dayStart').value=S().settings.dayStart;
  }
  function saveSetting(input,key,value){
    if(!input.reportValidity())return;
    try{S().settings=C.settings({...S().settings,[key]:value});if(!save())toast('Saved in memory only. Download a backup before closing.');render();}
    catch(error){toast(error.message);fillSettings();}
  }
  $('dayStart').addEventListener('change',()=>saveSetting($('dayStart'),'dayStart',$('dayStart').value));
  $('deleteAll').addEventListener('click',async()=>{
    try{if(await storage.clearEntries()){render();renderStorage();toast('Check-ins deleted on this device. A recovery copy is saved and cloud backups are paused.');}}
    catch(error){toast(error.message);}
  });

  /* Settings: the shared status card and Backups & cloud storage panel. */
  function exportBackup(){storage.local.flush();downloadJSON(storage.backup(),'checkin-backup-'+new Date().toISOString().slice(0,10)+'.json');if(!WorkoutStorage.recordFileBackup('checkin.v1'))toast('Backup downloaded; its date could not be saved.');renderStorage();}
  function openStorage(target){
    $('storage-options').open=true;
    const node=panel.open(target)||$('storage-options').querySelector('summary');node.scrollIntoView({block:'nearest'});node.focus();
  }
  function renderStatus(){
    if(!storage)return;
    WorkoutStorage.renderStorageSummary($('storage-summary'),WorkoutStorage.summaryInput({local:storage.local,remote:storage.remote,status:remoteStatus,busy:cloudBusy||panel?.saving,
      revision:S().updatedAt,fileAt:WorkoutStorage.fileBackupAt('checkin.v1')}),
    {download:exportBackup,details:()=>openStorage(),configure:()=>openStorage('configure'),backup:()=>storage.remote.remoteBackup(),retry:()=>storage.remote.remoteBackup(),
      review:()=>openStorage('review'),resume:async()=>{await storage.remote.remotePublishLocal();renderStorage();},error:error=>toast(error.message)});
  }
  function renderStorage(){if(!storage||!panel)return;panel.refresh();renderStatus();}
  const persistence=WorkoutStorage.createPersistence({askedKey:'checkin.v1.persist-asked',onChange:()=>panel?.refresh()});
  panel=WorkoutStorage.createStoragePanel({appName:'Check-in',namespace:'checkin.v1',remote:storage.remote,persistence,confirm:WorkoutUI.confirm,toast,download:downloadJSON,onChange:renderStatus,
    backup:{contents:'check-ins, tracked items and settings',size:()=>new Blob([JSON.stringify(S())]).size,download:exportBackup,restore:raw=>storage.restore(raw),
      fileAt:()=>WorkoutStorage.fileBackupAt('checkin.v1'),hasData:()=>S().entries.length>0},
    recovery:{restore:raw=>storage.restore(raw),describe:raw=>Array.isArray(raw.entries)?'It holds '+plural(raw.entries.length,'check-in')+'.':''}});
  panel.mount($('storagePanel'));persistence.refresh();

  /* Navigation. */
  function render(){if(view==='today')renderToday();else if(view==='history')renderHistory();}
  function navigate(target){
    view=target;for(const id of ['today','history','settings'])$(id).hidden=id!==target;
    shell.update(target,false,false);
    if(target==='settings')renderStorage();render();updates?.refresh();window.scrollTo(0,0);
  }
  shell=WorkoutUI.createShell({name:'Check-in',items:[{id:'today',label:'Today',icon:'today'},{id:'history',label:'History',icon:'history'},{id:'settings',label:'Settings',icon:'settings'}],onNavigate:navigate});
  const themeSelect=$('themeChoice');
  for(const theme of WorkoutUI.themes)themeSelect.append(el('option',{value:theme.id,textContent:theme.label}));
  let theme='system';try{theme=localStorage.getItem('checkin.ui.theme')||theme;}catch{}
  themeSelect.value=WorkoutUI.applyTheme(theme);
  themeSelect.addEventListener('change',()=>{WorkoutUI.applyTheme(themeSelect.value);try{localStorage.setItem('checkin.ui.theme',themeSelect.value);}catch{toast('Theme changed for this visit. Device storage is unavailable.');}});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',()=>WorkoutUI.applyTheme(themeSelect.value));
  WorkoutUI.attachSteppers($('settings'));

  updates=WorkoutUpdates.create({workerUrl:'service-worker.js',isActive:()=>false,flush:()=>storage.save(false),onChange:state=>{if(updates)WorkoutUpdates.render($('updatesPanel'),updates,state);}});
  WorkoutUpdates.render($('updatesPanel'),updates);
  // Today follows the day change while it is in view.
  setInterval(()=>{if(view==='today'&&!document.hidden)renderToday();},30000);
  document.addEventListener('visibilitychange',()=>{if(document.hidden){storage.local.flush();return;}render();storage.remote.remoteStartupSync();});
  window.addEventListener('pagehide',()=>storage.local.flush());
  window.addEventListener('online',()=>storage.remote.remoteStartupSync());
  // Another app on this site saved or forgot the shared connection.
  window.addEventListener('storage',event=>{if(event.key===WorkoutStorage.SHARED_CONNECTION_KEY){panel.reload();renderStatus();}});
  fillSettings();localStatus();navigate('today');
  storage.remote.remoteStartupSync();
})();
