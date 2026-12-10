// Check-in model and storage schema: validation, day keys, the merge window, severity steps, items and storage versions.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
// Day keys depend on local time, so the tests fix one zone with a DST change.
process.env.TZ='Europe/Stockholm';
const context=vm.createContext({TextEncoder});
for(const file of ['packages/storage-engine/local.js','apps/checkin/checkin-core.js','apps/checkin/storage-adapter.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
const C=vm.runInContext('CheckinCore',context),Store=vm.runInContext('CheckinStorage',context);
const plain=value=>JSON.parse(JSON.stringify(value));
const at=iso=>new Date(iso).getTime();
const fresh=()=>({settings:C.settings(),items:C.defaults(),entries:[]});
let n=0;const id=()=>'c'+(++n);
// Records a value on the day a time falls on, as a tap on that day would.
const put=(s,item,value,t)=>C.setValue(s,item,value,C.dayFor(t),t,id);
const backup=extra=>({app:'checkin',version:4,updatedAt:5,settings:{dayStart:'04:00'},items:C.defaults(),entries:[],...extra});

test('defaults hold five scales and four symptoms, all on Today',()=>{
  const items=C.defaults();
  assert.deepEqual(plain(items.map(i=>i.id)),['sleep-hours','sleep-quality','mood','soreness','fatigue','headache','anxiety','low-mood','nausea']);
  assert.deepEqual(plain(items.filter(i=>i.kind==='scale').map(i=>i.better)),['high','high','high','low','low']);
  assert.deepEqual(plain(items[0].options),['<4','4-5','5-6','6-7','>7']);
  assert.ok(items.every(i=>i.pinned&&!i.archived));
});

test('color tones run 1 worst to 5 best, whichever end an item calls good',()=>{
  const it=Object.fromEntries(C.defaults().map(i=>[i.id,i]));
  assert.deepEqual([1,2,3,4,5].map(v=>C.tone(it['sleep-quality'],v)),[1,2,3,4,5]);
  assert.deepEqual([1,2,3,4,5].map(v=>C.tone(it.soreness,v)),[5,4,3,2,1]);
  assert.deepEqual([0,1,5].map(v=>C.tone(it.headache,v)),[0,5,1],'gone has no tone, a mild symptom is green');
  assert.equal(C.tone(it.mood,6),0);
});

test('the day changes at the configured time, across a DST change',()=>{
  assert.equal(C.dayFor(at('2026-03-29T01:30:00+01:00')),'2026-03-28','before 04:00 counts toward the evening before');
  assert.equal(C.dayFor(at('2026-03-29T04:00:00+02:00')),'2026-03-29');
  assert.equal(C.dayFor(at('2026-03-29T03:30:00+02:00'),'03:00'),'2026-03-29');
  assert.equal(C.shiftDate('2026-03-29',-1),'2026-03-28');assert.equal(C.shiftDate('2026-10-25',1),'2026-10-26');
});

test('one check-in per day: every tap on a day edits it, earlier days included',()=>{
  const s=fresh(),t0=at('2026-01-20T09:00:00+01:00');
  C.setValue(s,'mood',3,'2026-01-20',t0,id);C.setValue(s,'headache',1,'2026-01-20',t0+5*3600000,id);
  assert.equal(s.entries.length,1);assert.deepEqual(plain(s.entries[0].values),{mood:3,headache:1});
  assert.equal(s.entries[0].at,t0+5*3600000,'at is the last edit');
  C.setValue(s,'mood',2,'2026-01-18',t0,id);C.setValue(s,'mood',4,'2026-01-19',t0,id);
  assert.deepEqual(plain(s.entries.map(e=>e.day)),['2026-01-18','2026-01-19','2026-01-20'],'an earlier day slots in by date');
  C.setValue(s,'nausea',2,'2026-01-18',t0,id);assert.deepEqual(plain(C.entryFor(s,'2026-01-18').values),{mood:2,nausea:2});
  assert.throws(()=>C.setValue(s,'mood',1,'18 Jan',t0,id),/Invalid check-in day/);
});

test('the day change time decides which day a late tap belongs to',()=>{
  const s=fresh(),t0=at('2026-01-20T03:50:00+01:00');
  put(s,'mood',2,t0);put(s,'mood',3,t0+15*60000);
  assert.deepEqual(plain(s.entries.map(e=>e.day)),['2026-01-19','2026-01-20']);
});

test('clearing the last value removes the day’s check-in, and clearing an empty day does nothing',()=>{
  const s=fresh(),t0=at('2026-01-20T09:00:00+01:00'),d='2026-01-20';
  C.setValue(s,'mood',3,d,t0,id);assert.equal(C.setValue(s,'mood',null,d,t0+1000,id),null);
  assert.equal(s.entries.length,0);
  assert.equal(C.setValue(s,'mood',null,d,t0+2000,id),null);assert.equal(s.entries.length,0);
  C.setNote(s,'  slept badly ',d,t0,id);assert.equal(s.entries[0].note,'slept badly');
  C.setNote(s,'',d,t0+1000,id);assert.equal(s.entries.length,0,'a note-only check-in goes with its note');
});

test('loading merges several check-ins on one day: later values win, notes join',()=>{
  const st=Store.prepare(backup({entries:[
    {id:'a',at:1000,day:'2026-01-20',values:{mood:2,headache:1},note:'morning'},
    {id:'b',at:3000,day:'2026-01-20',values:{mood:4},note:'evening'},
    {id:'c',at:2000,day:'2026-01-19',values:{mood:3}}]}));
  assert.deepEqual(plain(st.entries.map(e=>[e.id,e.day,e.values,e.note,e.at])),[['c','2026-01-19',{mood:3},'',2000],['a','2026-01-20',{mood:4,headache:1},'morning\nevening',3000]]);
});

test('symptom rows hold recorded and ongoing symptoms in list order, and only removal clears one',()=>{
  const s=fresh(),t0=at('2026-01-20T09:00:00+01:00'),d='2026-01-20',next='2026-01-21';
  assert.deepEqual(plain(C.symptomRows(s,d)),[]);
  put(s,'nausea',1,t0);put(s,'headache',3,t0);
  let rows=C.symptomRows(s,d);
  assert.deepEqual(plain(rows.map(r=>[r.item.id,r.value,r.ongoing])),[['headache',3,false],['nausea',1,false]],'new on this day');
  C.setValue(s,'anxiety',5,next,t0,id);
  rows=C.symptomRows(s,next);
  assert.deepEqual(plain(rows.map(r=>[r.item.id,r.value??null,r.ongoing])),[['headache',null,true],['anxiety',5,false],['nausea',null,true]],'ongoing rows carry no earlier record');
  assert.equal('last' in rows[0],false,'a row holds no reference to an earlier day');
  C.setValue(s,'anxiety',null,next,t0,id);
  assert.deepEqual(plain(C.symptomRows(s,next).map(r=>r.item.id)),['headache','nausea'],'a removed new symptom leaves the rows');
  assert.deepEqual(plain(C.symptomRows(s,d).map(r=>r.ongoing)),[false,false],'an earlier day sees only what came before it');
  assert.deepEqual(plain(C.LEVELS),['Gone','1','2','3','4','5']);
});

test('values outside each kind’s range are refused',()=>{
  const s=fresh(),t=at('2026-01-20T09:00:00+01:00');
  for(const [item,value] of [['mood',0],['mood',6],['mood',2.5],['sleep-hours',0],['soreness',6],['headache',6],['headache',-1],['headache',true]])
    assert.throws(()=>put(s,item,value,t),/Invalid value/,item+' '+value);
  assert.throws(()=>put(s,'nope',1,t),/Unknown tracked item/);
  assert.equal(s.entries.length,0);
});

test('items: add, rename, archive and restore keep names unique among active items',()=>{
  const s=fresh();
  const it=C.addItem(s,{kind:'symptom',name:' Dizziness '},'s-1');assert.equal(it.name,'Dizziness');
  assert.throws(()=>C.addItem(s,{kind:'symptom',name:'headache'}),/already tracked/);
  assert.throws(()=>C.renameItem(s,'s-1','Nausea'),/already tracked/);
  assert.throws(()=>C.addItem(s,{kind:'scale',name:'Stress'}),/Only symptoms/);
  C.archiveItem(s,'headache',true);assert.deepEqual(plain(C.visible(s,'symptom').map(i=>i.id)),['anxiety','low-mood','nausea','s-1']);
  const back=C.addItem(s,{kind:'symptom',name:'Headache'},'s-2');
  assert.equal(back.id,'headache','adding an archived name restores it, so history stays linked');assert.equal(back.archived,false);
  C.archiveItem(s,'s-1',true);C.addItem(s,{kind:'symptom',name:'Dizzy'},'s-3');C.renameItem(s,'s-3','Dizziness');
  assert.throws(()=>C.archiveItem(s,'s-1',false),/already tracked/,'restoring a name in use is refused');
});

test('descriptions list scales first, then symptoms by severity',()=>{
  const s=fresh(),t=at('2026-01-20T09:00:00+01:00');
  put(s,'nausea',1,t);put(s,'headache',4,t);put(s,'mood',2,t);put(s,'sleep-hours',4,t);
  assert.equal(C.describe(s,s.entries[0]),'Sleep hours 6-7 h, Mood 2/5 Low, Headache 4/5 from 09:00, Nausea 1/5 from 09:00','a tap on today is timed');
  C.renameItem(s,'headache','Migraine');assert.match(C.describe(s,s.entries[0]),/Migraine 4\/5/,'history follows a rename');
});

test('a day’s state copies the latest value of each item on that day',()=>{
  const s=fresh(),t=at('2026-01-20T08:00:00+01:00');
  assert.equal(C.dayText(s,'2026-01-20'),'2026-01-20','an empty day is the date only');
  put(s,'sleep-hours',3,t);put(s,'sleep-quality',4,t);put(s,'mood',3,t);put(s,'nausea',2,t);
  C.setNote(s,'Slept\nlate','2026-01-20',t,id);
  const later=t+4*3600000;put(s,'mood',4,later);put(s,'soreness',2,later);put(s,'headache',3,later);put(s,'nausea',0,later);
  put(s,'fatigue',5,at('2026-01-21T09:00:00+01:00'));
  assert.equal(C.dayText(s,'2026-01-20'),['2026-01-20','Sleep hours: 5-6 h','Sleep quality: 4/5 Good','Mood: 4/5 Good','Soreness: 2/5 Mild',
    'Symptoms: Headache 3/5 from 12:00; Nausea peak 2/5: 08:00 2, 12:00 gone','Note: Slept late'].join('\n'));
});

test('days list latest first',()=>{
  const s=fresh();
  for(const iso of ['2026-01-18T09:00:00+01:00','2026-01-20T09:00:00+01:00','2026-01-20T21:00:00+01:00','2026-01-19T09:00:00+01:00'])put(s,'mood',3,at(iso));
  assert.deepEqual(plain(C.days(s)),['2026-01-20','2026-01-19','2026-01-18']);
});

test('storage prepare rebuilds known fields only',()=>{
  const raw=backup({entries:[{id:'b',at:2000,day:'2026-01-20',values:{mood:4},note:'',extra:1},{id:'a',at:1000,day:'2026-01-19',values:{headache:2}}],stray:true});
  const s=Store.prepare(raw);
  assert.deepEqual(plain(s.entries.map(e=>e.id)),['a','b'],'sorted by day');
  assert.equal('extra' in s.entries[1],false);assert.equal('stray' in s,false);assert.equal(s.entries[0].note,'');
  const numberItem={id:'sleep',kind:'number',name:'Sleep',unit:'h',min:0,max:14,step:0.5},tag={id:'coffee',kind:'tag',name:'Coffee'};
  const later=Store.prepare(backup({items:[...C.defaults(),numberItem,tag],entries:[{id:'x',at:1,day:'2026-01-20',values:{sleep:7.5,coffee:true}}]}));
  assert.deepEqual(plain(later.entries[0].values),{sleep:7.5,coffee:true},'number and tag items already validate');
});

test('storage prepare refuses newer versions, other apps and broken rows',()=>{
  assert.throws(()=>Store.prepare(backup({version:5})),/newer Check-in version/);
  assert.equal(Store.prepare(backup({version:3})).version,4,'version 3 data loads as version 4');
  assert.throws(()=>Store.prepare(backup({version:2})),/Not a valid Check-in backup/,'earlier versions are refused');
  assert.equal(Store.prepare(backup({entries:[{id:'a',at:1,day:'2026-01-20',values:{headache:0}}]})).entries[0].values.headache,0,'gone is a recorded value');
  assert.throws(()=>Store.prepare(backup({app:'foodlog'})),/Not a valid Check-in backup/);
  const bad=[
    [{entries:[{id:'a',at:1,day:'2026-01-20',values:{ghost:1}}]},/unknown item/],
    [{entries:[{id:'a',at:1,day:'2026-01-20',values:{mood:9}}]},/Invalid value for Mood/],
    [{entries:[{id:'a',at:1,day:'2026-01-20',values:{}}]},/no values/],
    [{entries:[{id:'a',at:1,day:'20 Jan',values:{mood:1}}]},/Invalid check-in day/],
    [{entries:[{id:'a',at:1,day:'2026-01-20',values:{mood:1}},{id:'a',at:2,day:'2026-01-20',values:{mood:2}}]},/Duplicate check-in id/],
    [{items:[...C.defaults(),{id:'x',kind:'symptom',name:'headache'}]},/share the name/],
    [{items:[{id:'m',kind:'feeling',name:'Mood'}]},/Unknown tracked item kind/],
    [{items:[{id:'m',kind:'mood',name:'Mood'}]},/Unknown tracked item kind/],
    [{items:[{id:'q',kind:'scale',name:'Quality',better:'up'}]},/scale direction/],
    [{items:[{id:'q',kind:'scale',name:'Quality',options:['a','b']}]},/needs 5 options/],
    [{settings:{dayStart:'4am'}},/HH:MM/]];
  for(const [extra,message] of bad)assert.throws(()=>Store.prepare(backup(extra)),message,JSON.stringify(extra));
});

/* Ongoing symptoms. */
const day=(d,hh='09:00')=>at('2026-01-'+String(d).padStart(2,'0')+'T'+hh+':00+01:00');
const names=list=>plain(list.map(o=>o.item.name));

const dd=d=>'2026-01-'+String(d).padStart(2,'0');

test('a symptom recorded at 1 or worse stays ongoing for 7 days, until marked gone',()=>{
  const s=fresh();C.addItem(s,{kind:'symptom',name:'Runny nose',pinned:false},'s-runny');
  C.setValue(s,'s-runny',1,dd(10),day(10),id);
  assert.deepEqual(names(C.ongoing(s,dd(10))),[],'the day itself does not count');
  let row=C.ongoing(s,dd(11))[0];
  assert.equal(row.item.id,'s-runny');assert.equal(row.ongoing,true);assert.equal(row.value,undefined);
  C.setValue(s,'s-runny',2,dd(11),day(11),id);
  assert.equal(C.ongoing(s,dd(11))[0].value,2,'the day’s value shows as chosen');
  assert.equal(C.ongoing(s,dd(18)).length,1,'still ongoing 7 days after the last record');
  assert.deepEqual(names(C.ongoing(s,dd(19))),[],'gone from the rows after 8 days without a record');
  C.setValue(s,'s-runny',0,dd(12),day(12),id);
  assert.equal(C.ongoing(s,dd(12))[0].value,0,'gone shows on its own day');
  assert.deepEqual(names(C.ongoing(s,dd(13))),[],'gone ends it');
  assert.equal(C.ongoing(s,dd(12)).length,1,'an earlier day still sees the symptom it carried');
});

test('archived symptoms and scales are never ongoing; other symptoms in a check-in do not disturb the lookup',()=>{
  const s=fresh();put(s,'mood',2,day(10));put(s,'nausea',2,day(10));put(s,'anxiety',1,day(10));
  put(s,'mood',3,day(11));
  assert.deepEqual(names(C.ongoing(s,dd(11))),['Anxiety','Nausea'],'list order');
  C.archiveItem(s,'nausea',true);assert.deepEqual(names(C.ongoing(s,dd(12))),['Anxiety']);
});

test('symptom history lists recorded days latest first, per symptom or for all',()=>{
  const s=fresh();
  C.setValue(s,'headache',2,dd(10),day(10),id);C.setValue(s,'headache',0,dd(12),day(12),id);C.setValue(s,'headache',4,dd(11),day(11),id);C.setValue(s,'nausea',1,dd(11),day(11),id);
  const [one]=C.symptomHistory(s,'headache');
  assert.deepEqual(plain(one.days),[{day:dd(12),value:0,count:1,start:'09:00'},{day:dd(11),value:4,count:1,start:'09:00'},{day:dd(10),value:2,count:1,start:'09:00'}]);assert.equal(one.present,2,'gone days do not count');
  assert.deepEqual(names(C.symptomHistory(s)),['Headache','Nausea'],'all symptoms with a record, in list order');
  assert.deepEqual(plain(C.symptomHistory(s,'anxiety')[0].days),[],'a symptom with no record has an empty list');
  C.archiveItem(s,'nausea',true);assert.deepEqual(names(C.symptomHistory(s)),['Headache','Nausea'],'archived symptoms keep their history');
});

const clock=(d,hhmm)=>at('2026-01-'+String(d).padStart(2,'0')+'T'+hhmm+':00+01:00');

test('readings: taps on today add timed scores, a tap within 10 minutes corrects, the day reports its worst',()=>{
  const s=fresh(),d=dd(10),tap=(v,hhmm)=>C.setValue(s,'headache',v,d,clock(10,hhmm),id),list=()=>plain(C.readingsOf(s,'headache',d));
  tap(2,'08:10');tap(3,'08:15');
  assert.deepEqual(list(),[{time:'08:10',value:3}],'a tap within 10 minutes corrects the latest score');
  tap(3,'09:00');assert.equal(list().length,1,'the same score again adds nothing');
  tap(4,'14:30');tap(0,'20:00');
  assert.deepEqual(list(),[{time:'08:10',value:3},{time:'14:30',value:4},{time:'20:00',value:0}]);
  assert.equal(C.entryFor(s,d).values.headache,0,'the latest score drives Gone and carry-over');
  assert.equal(C.startOf(s,'headache',d),'08:10','the first score’s time is the start');
  assert.equal(C.describe(s,C.entryFor(s,d)),'Headache peak 4/5: 08:10 3, 14:30 4, 20:00 gone');
  assert.match(C.dayText(s,d),/^Symptoms: Headache peak 4\/5: 08:10 3, 14:30 4, 20:00 gone$/m);
  assert.deepEqual(plain(C.symptomHistory(s,'headache')[0].days),[{day:d,value:4,count:3,start:'08:10'}],'history shows the worst score');
  assert.deepEqual(names(C.ongoing(s,dd(11))),[],'gone at the end of the day ends it');
  C.setValue(s,'headache',null,d,clock(10,'21:00'),id);assert.equal(C.entryFor(s,d),null,'× clears every score that day');
});

test('readings: earlier days change the latest score; the list edits, adds, deletes and keeps time order',()=>{
  const s=fresh(),d=dd(10),now=clock(12,'09:00'),list=()=>plain(C.readingsOf(s,'nausea',d));
  C.setValue(s,'nausea',2,d,now,id);assert.deepEqual(list(),[{time:null,value:2}],'an earlier day gets an untimed score');
  C.setValue(s,'nausea',3,d,now,id);assert.deepEqual(list(),[{time:null,value:3}],'and a tap changes it');
  C.addReading(s,'nausea',{time:'15:00',value:4},d,now,id);C.addReading(s,'nausea',{time:'09:30',value:1},d,now,id);
  assert.deepEqual(list(),[{time:null,value:3},{time:'09:30',value:1},{time:'15:00',value:4}],'untimed first, then by time');
  C.addReading(s,'nausea',{time:'01:30',value:2},d,now,id);
  assert.equal(list().at(-1).time,'01:30','with the day starting at 04:00, 01:30 comes after 15:00');
  C.updateReading(s,'nausea',1,{time:'16:00'},d,now);assert.deepEqual(list().map(r=>r.time),[null,'15:00','16:00','01:30']);
  C.updateReading(s,'nausea',0,{time:'08:00'},d,now);assert.equal(C.startOf(s,'nausea',d),'08:00');
  assert.throws(()=>C.updateReading(s,'nausea',0,{value:9},d,now),/Invalid value/);
  assert.throws(()=>C.addReading(s,'nausea',{time:'2pm',value:1},d,now,id),/HH:MM/);
  for(let i=0;i<4;i++)C.removeReading(s,'nausea',0,d,now);
  assert.equal(C.entryFor(s,d),null,'deleting the last score removes the symptom and the empty day');
  assert.throws(()=>C.updateReading(s,'nausea',0,{value:1},d,now),/Record a score first/);
});

test('readings: a long-press time moves the latest score with that value, or adds one',()=>{
  const s=fresh(),d=dd(10),now=clock(10,'12:00'),list=()=>plain(C.readingsOf(s,'headache',d));
  C.setValue(s,'headache',3,d,now,id);
  C.timeScore(s,'headache',3,'08:00',d,now,id);assert.deepEqual(list(),[{time:'08:00',value:3}],'the same score moves its time');
  C.timeScore(s,'headache',5,'10:15',d,now,id);assert.deepEqual(list(),[{time:'08:00',value:3},{time:'10:15',value:5}],'another score is added at that time');
  C.timeScore(s,'anxiety',2,'07:00',dd(9),now,id);assert.deepEqual(plain(C.readingsOf(s,'anxiety',dd(9))),[{time:'07:00',value:2}],'it starts an empty day');
});

test('readings: version 3 values and start times load as single readings; bad readings are refused',()=>{
  const v3=Store.prepare(backup({version:3,entries:[{id:'a',at:1,day:dd(10),values:{headache:2,nausea:0,mood:3},times:{headache:'07:15'}}]}));
  assert.deepEqual(plain(v3.entries[0].readings),{headache:[{time:'07:15',value:2}],nausea:[{time:null,value:0}]});
  assert.equal('times' in v3.entries[0],false);
  const v4=Store.prepare(backup({entries:[{id:'a',at:1,day:dd(10),values:{headache:1},readings:{headache:[{time:'14:00',value:4},{time:'09:00',value:2}]}}]}));
  assert.deepEqual(plain(v4.entries[0].readings.headache),[{time:'09:00',value:2},{time:'14:00',value:4}],'sorted by time');
  assert.equal(v4.entries[0].values.headache,4,'the stored value is rebuilt from the latest reading');
  const day10=extra=>backup({entries:[{id:'a',at:1,day:dd(10),values:{mood:3},...extra}]});
  for(const [extra,message] of [[{readings:{mood:[{time:null,value:1}]}},/tracked symptom/],[{readings:{headache:[]}},/Invalid readings/],
    [{readings:{headache:[{time:'9am',value:1}]}},/HH:MM/],[{readings:{headache:[{time:null,value:6}]}},/Invalid value/],[{readings:[]},/Invalid symptom readings/]])
    assert.throws(()=>Store.prepare(day10(extra)),message,JSON.stringify(extra));
});

test('findActive matches names ignoring case; adding an archived name keeps the requested pin state',()=>{
  const s=fresh();assert.equal(C.findActive(s,'symptom',' headache ').id,'headache');assert.equal(C.findActive(s,'symptom','Runny nose'),null);
  C.archiveItem(s,'nausea',true);assert.equal(C.findActive(s,'symptom','Nausea'),null);
  const back=C.addItem(s,{kind:'symptom',name:'Nausea',pinned:false},'x');assert.equal(back.id,'nausea');assert.equal(back.pinned,false);
  assert.equal(C.describe(s,{values:{nausea:0}}),'Nausea gone');
});

test('+ Other suggests archived and off-Today symptoms once each; an archived name is reported as a restore',()=>{
  const s=fresh();assert.deepEqual(plain(C.otherNames(s)),[],'every default symptom is on Today');
  C.archiveItem(s,'nausea',true);C.addItem(s,{kind:'symptom',name:'Runny nose',pinned:false},'s-1');
  assert.deepEqual(plain(C.otherNames(s)),['Nausea','Runny nose']);
  assert.equal(C.archivedNamed(s,' nausea '),true);assert.equal(C.archivedNamed(s,'Runny nose'),false);assert.equal(C.archivedNamed(s,'Vertigo'),false);
  C.renameItem(s,'s-1','Nausea');
  assert.deepEqual(plain(C.otherNames(s)),['Nausea'],'one name when an active symptom shares an archived name');
  assert.equal(C.archivedNamed(s,'Nausea'),false,'the active one is recorded, nothing is restored');
});

test('the trend grid holds one row per recorded item and one cell per day, the worst score for a symptom',()=>{
  const s=fresh(),t=at('2026-01-20T09:00:00+01:00');
  C.setValue(s,'mood',4,'2026-01-20',t,id);C.setValue(s,'mood',2,'2025-12-23',t,id);
  C.addReading(s,'headache',{time:'08:00',value:2},'2026-01-18',t,id);C.addReading(s,'headache',{time:'14:00',value:4},'2026-01-18',t,id);C.addReading(s,'headache',{time:'20:00',value:0},'2026-01-18',t,id);
  C.setValue(s,'headache',0,'2026-01-19',t,id);
  C.setValue(s,'fatigue',3,'2025-12-01',t,id);
  const g=C.grid(s,'2026-01-20',28);
  assert.equal(g.days.length,28);assert.equal(g.days[0],'2025-12-24');assert.equal(g.days.at(-1),'2026-01-20');
  assert.deepEqual(plain(g.rows.map(r=>r.item.id)),['mood','fatigue','headache'],'every item with a record, in list order; never-recorded items have no row');
  assert.deepEqual(plain(g.rows[0].cells.slice(-3)),[null,null,4]);assert.equal(g.rows[0].recorded,1,'the 23 Dec mood is outside the window');
  assert.equal(g.rows[1].recorded,0);assert.ok(g.rows[1].cells.every(v=>v===null),'fatigue only before the window: a blank row that still reaches its calendar');
  g.rows.splice(1,1);
  assert.deepEqual(plain(g.rows[1].cells.slice(-3)),[4,0,null],'the worst reading of a day, Gone as 0, no record as null');
  assert.equal(C.grid(s,'2026-03-29',28).days.length,28,'a DST change keeps one cell per day');
  C.archiveItem(s,'headache',true);
  const hidden=C.grid(s,'2026-01-20',28),shown=C.grid(s,'2026-01-20',28,{archived:true});
  assert.deepEqual(plain(hidden.rows.map(r=>r.item.id)),['mood','fatigue'],'archived items are left out by default');assert.equal(hidden.archived,1);
  assert.deepEqual(plain(shown.rows.map(r=>r.item.id)),['mood','fatigue','headache'],'and join when asked for');
  C.archiveItem(s,'nausea',true);assert.equal(C.grid(s,'2026-01-20',28).archived,1,'an archived item without records is not counted');
});

test('month figures: days with a symptom and its worst, a scale average, the most common option',()=>{
  const it=Object.fromEntries(C.defaults().map(i=>[i.id,i]));
  assert.deepEqual(plain(C.monthStats(it.headache,[0,2,4,1])),{recorded:4,present:3,peak:4});
  assert.deepEqual(plain(C.monthStats(it.headache,[0])),{recorded:1,present:0,peak:null});
  assert.deepEqual(plain(C.monthStats(it.mood,[3,4,4])),{recorded:3,mean:3.7});
  assert.deepEqual(plain(C.monthStats(it['sleep-hours'],[4,5,5,4,3])),{recorded:5,most:4},'a tie goes to the lower option');
  assert.deepEqual(plain(C.monthStats(it.mood,[])),{recorded:0});
});

test('the calendar lists months latest first, Monday-first, and says when earlier months hold records',()=>{
  const s=fresh(),t=at('2026-01-20T09:00:00+01:00');
  C.setValue(s,'mood',4,'2026-01-20',t,id);C.setValue(s,'mood',2,'2026-01-05',t,id);C.setValue(s,'mood',5,'2025-09-30',t,id);
  const cal=C.calendar(s,'mood','2026-01-20',3);
  assert.deepEqual(plain(cal.months.map(m=>m.month)),['2026-01','2025-12','2025-11']);
  const jan=cal.months[0];
  assert.equal(jan.days.length,31);assert.equal(jan.lead,3,'1 January 2026 is a Thursday');
  assert.equal(jan.days[19].value,4);assert.equal(jan.days[18].value,null);assert.equal(jan.days[20].future,true);
  assert.equal(jan.mean,3);assert.equal(cal.months[1].recorded,0);
  assert.equal(cal.more,true,'September holds a record');
  assert.equal(C.calendar(s,'mood','2026-01-20',5).more,false);
  assert.equal(C.calendar(s,'mood','2026-03-01',1).months[0].lead,6,'1 March 2026 is a Sunday');
  assert.throws(()=>C.calendar(s,'nope','2026-01-20',1),/Unknown tracked item/);
});
