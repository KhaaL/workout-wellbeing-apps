/* Check-in composition: screens, taps that save at once, and the shared Settings flows. */
(() => {
  'use strict';
  const C=CheckinCore,$=id=>document.getElementById(id);
  const el=(tag,props={},...children)=>{const node=Object.assign(document.createElement(tag),props);node.append(...children.filter(c=>c!=null&&c!==false));return node;};
  const newId=prefix=>prefix+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2));
  const plural=(n,word)=>n+' '+word+(n===1?'':'s');
  let storage=null,shell=null,updates=null,view='today',shownDay=null,toastTimer=0,cloudBusy=false,remoteStatus='',panel=null,notice=null,showArchived=false;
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
  // item that shows on Today while it is recorded or ongoing. An archived name
  // is restored under its old ID, so its history continues, and the toast says so.
  function quickAdd(name){
    const restored=C.archivedNamed(S(),name);
    change(now=>{
      const it=C.findActive(S(),'symptom',name)||C.addItem(S(),{kind:'symptom',name,pinned:false},newId('s-'));
      if(!valueOf(it))record(it,1)(now);
    },name.trim()+(restored?' restored from the archive and recorded as 1/5.':' recorded as 1/5.')+' Pick another score in its row if needed.');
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
        if(value>=1){button.setAttribute('aria-description','Long-press to set its time');onLongPress(button,()=>openTime(it,value));}
        group.append(button);
      }
      const name=el('button',{type:'button',className:'name-btn'},el('strong',{textContent:it.name}));
      // Tap: history across days. Long-press: this day's scores in time order.
      name.setAttribute('aria-label',it.name+' history');name.setAttribute('aria-description','Long-press for this day’s scores');
      name.addEventListener('click',()=>openHistory(it.id));onLongPress(name,()=>openTimeline(it));
      const head=el('div',{className:'ongoing-head'},name);
      // The time control, once the day holds a score: it opens the day's scores,
      // where each time can be changed. More than one score shows their count.
      if(o.count){
        const text=o.count>1?[o.start,o.count+' scores'].filter(Boolean).join(' · '):o.start?o.start+' · Edit time':'Set time';
        const chip=el('button',{type:'button',className:'start-btn',textContent:text});
        chip.setAttribute('aria-label',it.name+': '+text+'. Edit this day’s scores');chip.addEventListener('click',()=>openTimeline(it));head.append(chip);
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
    // The browser's own suggestions: archived symptoms and those not on Today.
    // A symptom already recorded on this day is left out: it has its row.
    const here=new Set(S().items.filter(i=>i.id in values).map(i=>i.name.toLowerCase()));
    $('otherSymptoms').replaceChildren(...C.otherNames(S()).filter(n=>!here.has(n.toLowerCase())).map(value=>el('option',{value})));
    add.addEventListener('click',()=>{$('quickAdd').hidden=false;add.setAttribute('aria-expanded','true');$('quickName').focus();});chips.append(add);
    if(document.activeElement!==$('note'))$('note').value=cur?.note||'';
    $('dayEmpty').hidden=!!cur;$('copyToday').hidden=!cur;
    $('copyToday').textContent=d===t?'Copy today’s state':'Copy this day’s state';
    if($('timelineDialog').open)renderTimeline();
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
  /* Long-press on a score: pick the time of that score. When the latest
     reading already has the score, its time moves; otherwise a new reading is
     added at the chosen time. Nothing is recorded until Save. */
  let timeItem=null,timeValue=0;
  function openTime(it,value){
    timeItem=it;timeValue=value;const d=day(),last=C.readingsOf(S(),it.id,d).at(-1);
    $('startTitle').textContent=it.name+' '+C.label(it,value)+' at';$('startDay').textContent=dayName(d);
    $('startTime').value=(last?.value===value&&last.time)||C.localTime(new Date());
    $('startDialog').showModal();if(!$('toast').hidden)$('startDialog').append($('toast'));$('startTime').focus();
  }
  $('startForm').addEventListener('submit',event=>{
    event.preventDefault();if(!$('startForm').reportValidity())return;
    const it=timeItem,value=timeValue,time=$('startTime').value,d=day();
    $('startDialog').close();change(now=>C.timeScore(S(),it.id,value,time,d,now,()=>newId('c-')),it.name+' '+C.label(it,value)+' at '+time+'.');
  });
  $('startCancel').addEventListener('click',()=>$('startDialog').close());

  /* Timeline: long-press on a symptom's name lists that day's scores in time
     order. Each time and score saves on change; × deletes a score; Add score
     takes a time and a score. */
  let timelineItem=null;
  const scoreSelect=(value,label)=>{
    const select=el('select',{},...C.LEVELS.map((text,v)=>el('option',{value:String(v),textContent:v===0?'Gone':v+'/'+C.SCORES,selected:v===value})));
    select.setAttribute('aria-label',label);return select;
  };
  function openTimeline(it){
    timelineItem=it;renderTimeline();
    if(!$('timelineDialog').open)$('timelineDialog').showModal();
  }
  function renderTimeline(){
    const it=timelineItem,d=day(),list=C.readingsOf(S(),it.id,d);
    $('timelineTitle').textContent=it.name+' · '+dayName(d);
    $('timelineEmpty').hidden=!!list.length;
    const context=workoutLines(d);$('timelineContext').hidden=!context.length;
    $('timelineContext').replaceChildren(...context.map(text=>el('li',{textContent:text})));
    $('timelineList').replaceChildren(...list.map((r,index)=>{
      const n=index+1,time=el('input',{type:'time',value:r.time||''});time.setAttribute('aria-label','Time of score '+n);
      time.addEventListener('change',()=>{if(time.value)change(now=>C.updateReading(S(),it.id,index,{time:time.value},d,now),it.name+': time changed to '+time.value+'.');});
      const score=toned(scoreSelect(r.value,'Score '+n),it,r.value);
      score.addEventListener('change',()=>{const v=+score.value;change(now=>C.updateReading(S(),it.id,index,{value:v},d,now),it.name+': score changed to '+C.label(it,v)+'.');});
      const remove=el('button',{type:'button',className:'remove-btn',textContent:'×'});remove.setAttribute('aria-label','Delete score '+n);
      remove.addEventListener('click',()=>change(now=>C.removeReading(S(),it.id,index,d,now),it.name+': score deleted.'));
      return el('li',{className:'timeline-row'},time,score,remove);
    }));
    $('timelineTime').value=d===today()?C.localTime(new Date()):'';
    $('timelineScore').replaceWith(Object.assign(scoreSelect(list.at(-1)?.value??1,'Score to add'),{id:'timelineScore'}));
  }
  $('timelineAdd').addEventListener('submit',event=>{
    event.preventDefault();if(!$('timelineAdd').reportValidity())return;
    const it=timelineItem,time=$('timelineTime').value,value=+$('timelineScore').value,d=day();
    change(now=>C.addReading(S(),it.id,{time,value},d,now,()=>newId('c-')),it.name+' '+C.label(it,value)+' at '+time+' added.');
  });
  $('timelineClose').addEventListener('click',()=>$('timelineDialog').close());

  /* Workouts and rides from Liftlog and Bike Cardio on this device, read
     through WorkoutActivity. A day shows the sessions on it and on the day
     before, as plain times: "Zone 2 ride 07:30", "Lift workout 18:10
     yesterday". No link between a session and a symptom is claimed. */
  function workoutLines(d,sessions=WorkoutActivity.sessions()){
    const before=C.shiftDate(d,-1),dayStart=S().settings.dayStart;
    return sessions.map(x=>({...x,day:C.dayFor(x.at,dayStart)})).filter(x=>x.day===d||x.day===before)
      .map(x=>x.label+' '+C.localTime(new Date(x.at))+(x.day===before?(d===today()?' yesterday':' the day before'):''));
  }

  /* Symptom history: a symptom's name opens its days; the Symptoms heading
     opens every symptom. A row opens its day on Today to edit. */
  function openHistory(itemId){
    const groups=C.symptomHistory(S(),itemId),dialog=$('historyDialog'),sessions=WorkoutActivity.sessions();
    $('symptomHistoryTitle').textContent=itemId?groups[0].item.name:'Symptom history';
    $('historyEmptyAll').hidden=!!groups.length;
    $('historyBody').replaceChildren(...groups.map(g=>{
      const count=g.days.length?plural(g.present,'day')+' with symptoms'+(g.days.length>g.present?' · '+plural(g.days.length-g.present,'day')+' marked gone':''):'No days recorded yet.';
      const list=el('ul',{className:'history-days'},...g.days.map(d=>{
        const score=toned(el('span',{className:'history-score',textContent:d.value===0?'Gone':d.value+'/'+C.SCORES}),g.item,d.value);
        const detail=[d.start?'from '+d.start:'',d.count>1?d.count+' scores':''].filter(Boolean).join(' · ');
        const context=workoutLines(d.day,sessions).join(' · ');
        const open=el('button',{type:'button',className:'history-day'},el('span',{className:'history-when'},el('span',{textContent:shortDate(d.day)+(detail?' · '+detail:'')}),
          context?el('span',{className:'history-context',textContent:context}):null),score);
        open.setAttribute('aria-label',g.item.name+(d.count>1?' peak ':' ')+C.label(g.item,d.value)+', '+longDate(d.day)+'. Open this day');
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
    const any=S().entries.length>0;$('historyEmpty').hidden=any;
    $('trendBox').hidden=!any;if(any)renderTrends();
  }

  /* Trends: the last 4 weeks as one row per item and one cell per day, and a
     month calendar per item. The grid shows which items moved together; the
     calendar shows one item over months. Both use the worst score of a day. */
  const TREND_DAYS=28;
  // A cell's look: a tone for a score, a ring for Gone, plain for no record.
  function paint(node,it,value){
    if(value===0)node.classList.add('gone');
    else{const t=C.tone(it,value);if(t)node.dataset.tone=String(t);}
    return node;
  }
  const cellRow=(cells,make)=>{const box=el('span',{className:'trend-cells'},...cells.map(make));box.style.setProperty('--days',String(cells.length));box.setAttribute('aria-hidden','true');return box;};
  function renderTrends(){
    const end=today(),{days,rows,archived}=C.grid(S(),end,TREND_DAYS,{archived:showArchived}),dayStart=S().settings.dayStart;
    $('trendArchivedBox').hidden=!archived;$('trendArchived').checked=showArchived;
    // Workouts and rides from Liftlog and Bike Cardio on this device, as a plain row on top.
    const active=new Set(WorkoutActivity.sessions().map(x=>C.dayFor(x.at,dayStart)));
    const workoutDays=days.filter(d=>active.has(d)).length,out=[];
    if(workoutDays){
      const row=el('div',{className:'trend-row trend-static'},el('span',{className:'trend-name',textContent:'Workouts'}),cellRow(days,d=>el('span',{className:'trend-cell'+(active.has(d)?' workout':'')})));
      row.setAttribute('role','img');row.setAttribute('aria-label','Workouts or rides on '+plural(workoutDays,'day')+' of the last '+TREND_DAYS);out.push(row);
    }
    for(const r of rows){
      const open=el('button',{type:'button',className:'trend-row'},el('span',{className:'trend-name',textContent:r.item.name}),cellRow(r.cells,(v,i)=>paint(el('span',{className:'trend-cell',title:shortDate(days[i])}),r.item,v)));
      if(r.item.archived)open.classList.add('archived');
      open.setAttribute('aria-label',r.item.name+(r.item.archived?' (archived)':'')+', recorded on '+plural(r.recorded,'day')+' of the last '+TREND_DAYS+'. Open its calendar');
      open.addEventListener('click',()=>openCalendar(r.item.id));out.push(open);
    }
    $('trendGrid').replaceChildren(...out);
    const recent=rows.some(r=>r.recorded);
    $('trendEmpty').hidden=recent;$('trendLegend').hidden=!rows.length;$('trendAxis').hidden=!rows.length;
    // Day of the month under each Monday.
    $('trendAxis').lastElementChild.replaceWith(cellRow(days,d=>el('span',{textContent:new Date(d+'T12:00:00').getDay()===1?String(+d.slice(8)):''})));
  }

  // A view choice for this visit only: archived items join the grid while checked.
  $('trendArchived').addEventListener('change',()=>{showArchived=$('trendArchived').checked;renderTrends();});

  let calendarItem=null,calendarMonths=3;
  const WEEKDAYS=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
  function monthText(it,m){
    if(it.kind==='symptom')return m.present?plural(m.present,'day')+' with it · worst '+m.peak+'/'+C.SCORES:m.recorded?'Marked gone only':'Not recorded';
    if(!m.recorded)return 'Not recorded';
    return plural(m.recorded,'day')+' · '+(m.most!=null?'most often '+C.label(it,m.most):'average '+m.mean+'/'+C.SCORES);
  }
  // The score printed in a calendar cell: Gone, an option such as 6-7, or the digit.
  const cellScore=(it,v)=>v==null?'':v===0?'Gone':C.option(it,v);
  function openCalendar(itemId){
    calendarItem=itemId;calendarMonths=3;renderCalendar();
    if(!$('calendarDialog').open)$('calendarDialog').showModal();
    $('calendarDialog').scrollTop=0;
  }
  function renderCalendar(){
    const end=today(),cal=C.calendar(S(),calendarItem,end,calendarMonths),it=cal.item;
    $('calendarTitle').textContent=it.name;
    $('calendarBody').replaceChildren(...cal.months.map(m=>{
      const name=new Date(m.month+'-15T12:00:00').toLocaleDateString(undefined,{month:'long',year:'numeric'});
      const grid=el('div',{className:'calendar-grid'},...WEEKDAYS.map(w=>el('span',{className:'weekday',textContent:w.slice(0,2)})),...Array.from({length:m.lead},()=>el('span')));
      grid.setAttribute('role','group');grid.setAttribute('aria-label',name);
      for(const d of m.days){
        const cell=paint(el('button',{type:'button',className:'calendar-day'+(d.day===end?' today':''),disabled:d.future},el('small',{textContent:String(+d.day.slice(8))}),el('strong',{textContent:cellScore(it,d.value)})),it,d.value);
        cell.setAttribute('aria-label',(d.value==null?'Not recorded':it.name+' '+C.label(it,d.value))+', '+longDate(d.day)+(d.future?'':'. Open this day'));
        if(!d.future)cell.addEventListener('click',()=>{$('calendarDialog').close();shownDay=null;navigate('today');showDay(d.day);});
        grid.append(cell);
      }
      return el('section',{className:'calendar-month'},el('h3',{textContent:name}),el('p',{className:'hint',textContent:monthText(it,m)}),grid);
    }));
    $('calendarEarlier').hidden=!cal.more;
  }
  $('calendarEarlier').addEventListener('click',()=>{calendarMonths+=3;renderCalendar();});
  $('calendarClose').addEventListener('click',()=>$('calendarDialog').close());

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
    const pinned=el('input',{type:'checkbox',className:'switch',checked:it.pinned});
    pinned.addEventListener('change',()=>editItems(()=>{it.pinned=pinned.checked;},it.name+(pinned.checked?' shows on Today.':' is hidden from Today.')));
    const archive=el('button',{type:'button',className:'btn archive',textContent:'Archive'});archive.setAttribute('aria-label','Archive '+it.name);
    archive.addEventListener('click',()=>editItems(()=>C.archiveItem(S(),it.id,true),it.name+' archived. Its history is kept.'));
    return el('li',{className:'item-row'},name,el('label',{className:'switch-row'},'On Today',pinned),archive);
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
  function exportBackup(){storage.local.flush();const payload=storage.backup(),problem=WorkoutStorage.exportProblem(payload,CheckinStorage.limits);downloadJSON(payload,'checkin-backup-'+new Date().toISOString().slice(0,10)+'.json');if(problem)toast(problem);else if(!WorkoutStorage.recordFileBackup('checkin.v1'))toast('Backup downloaded; its date could not be saved.');renderStorage();}
  function openStorage(target){
    $('storage-options').open=true;
    const node=panel.open(target)||$('storage-options').querySelector('summary');node.scrollIntoView({block:'nearest'});node.focus();
  }
  const storageInput=()=>WorkoutStorage.summaryInput({local:storage.local,remote:storage.remote,status:remoteStatus,busy:cloudBusy||panel?.saving,
    revision:S().updatedAt,fileAt:WorkoutStorage.fileBackupAt('checkin.v1')});
  function renderStatus(){
    if(!storage)return;
    notice?.refresh();
    WorkoutStorage.renderStorageSummary($('storage-summary'),storageInput(),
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
  notice=WorkoutStorage.createStorageNotice({namespace:'checkin.v1',input:storageInput,inSettings:()=>view==='settings',open:()=>navigate('settings')});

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
  document.addEventListener('visibilitychange',()=>{if(document.hidden){storage.local.flush();storage.remote.flushScheduled();return;}render();storage.remote.remoteStartupSync();});
  window.addEventListener('pagehide',()=>storage.local.flush());
  window.addEventListener('online',()=>storage.remote.remoteStartupSync());
  // Another app on this site saved or forgot the shared connection.
  window.addEventListener('storage',event=>{if(event.key===WorkoutStorage.SHARED_CONNECTION_KEY){panel.reload();renderStatus();}});
  fillSettings();localStatus();navigate('today');
  storage.remote.remoteStartupSync();
})();
