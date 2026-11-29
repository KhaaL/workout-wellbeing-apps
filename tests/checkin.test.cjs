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
const backup=extra=>({app:'checkin',version:3,updatedAt:5,settings:{dayStart:'04:00'},items:C.defaults(),entries:[],...extra});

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
  assert.equal(C.describe(s,s.entries[0]),'Sleep hours 6-7 h, Mood 2/5 Low, Headache 4/5, Nausea 1/5');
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
    'Symptoms: Headache 3/5, Nausea gone','Note: Slept late'].join('\n'));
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
  assert.throws(()=>Store.prepare(backup({version:4})),/newer Check-in version/);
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
  assert.deepEqual(plain(one.days),[{day:dd(12),value:0,start:null},{day:dd(11),value:4,start:null},{day:dd(10),value:2,start:null}]);assert.equal(one.present,2,'gone days do not count');
  assert.deepEqual(names(C.symptomHistory(s)),['Headache','Nausea'],'all symptoms with a record, in list order');
  assert.deepEqual(plain(C.symptomHistory(s,'anxiety')[0].days),[],'a symptom with no record has an empty list');
  C.archiveItem(s,'nausea',true);assert.deepEqual(names(C.symptomHistory(s)),['Headache','Nausea'],'archived symptoms keep their history');
});

test('start times: set on a symptom recorded that day, cleared with its score, shown in text',()=>{
  const s=fresh(),d=dd(10),t=day(10);
  assert.throws(()=>C.setStart(s,'headache','14:30',d,t),/Record a score first/);
  C.setValue(s,'headache',3,d,t,id);C.setStart(s,'headache','14:30',d,t);
  assert.equal(C.startOf(s,'headache',d),'14:30');
  assert.throws(()=>C.setStart(s,'headache','2pm',d,t),/HH:MM/);
  assert.equal(C.describe(s,C.entryFor(s,d)),'Headache 3/5 from 14:30');
  assert.match(C.dayText(s,d),/^Symptoms: Headache 3\/5 from 14:30$/m);
  assert.equal(C.symptomHistory(s,'headache')[0].days[0].start,'14:30');
  C.setValue(s,'headache',4,d,t,id);assert.equal(C.startOf(s,'headache',d),'14:30','a new score keeps the time');
  C.setValue(s,'headache',0,d,t,id);assert.equal(C.startOf(s,'headache',d),null,'gone clears it');
  C.setValue(s,'headache',2,d,t,id);C.setStart(s,'headache','08:00',d,t);C.setStart(s,'headache',null,d,t);assert.equal(C.startOf(s,'headache',d),null);
  C.setStart(s,'headache','08:00',d,t);C.setValue(s,'headache',null,d,t,id);assert.deepEqual(plain(C.entryFor(s,d)?.times||{}),{},'removing the symptom clears it');
  const st=Store.prepare(backup({entries:[{id:'a',at:1,day:d,values:{headache:2},times:{headache:'07:15'}}]}));
  assert.deepEqual(plain(st.entries[0].times),{headache:'07:15'});
  assert.throws(()=>Store.prepare(backup({entries:[{id:'a',at:1,day:d,values:{headache:0},times:{headache:'07:15'}}]})),/needs a symptom recorded/);
  assert.throws(()=>Store.prepare(backup({entries:[{id:'a',at:1,day:d,values:{mood:2},times:{mood:'07:15'}}]})),/needs a symptom recorded/);
  assert.throws(()=>Store.prepare(backup({entries:[{id:'a',at:1,day:d,values:{headache:2},times:{headache:'7am'}}]})),/HH:MM/);
});

test('findActive matches names ignoring case; adding an archived name keeps the requested pin state',()=>{
  const s=fresh();assert.equal(C.findActive(s,'symptom',' headache ').id,'headache');assert.equal(C.findActive(s,'symptom','Runny nose'),null);
  C.archiveItem(s,'nausea',true);assert.equal(C.findActive(s,'symptom','Nausea'),null);
  const back=C.addItem(s,{kind:'symptom',name:'Nausea',pinned:false},'x');assert.equal(back.id,'nausea');assert.equal(back.pinned,false);
  assert.equal(C.describe(s,{values:{nausea:0}}),'Nausea gone');
});
