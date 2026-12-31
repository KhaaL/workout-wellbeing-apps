// WorkoutPlanImport's text reading and matching, and Liftlog's templates file check.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {test}=require('node:test');
const root=path.resolve(__dirname,'../..');
const context=vm.createContext({});
for(const file of ['packages/app-ui/plan-import.js','apps/liftlog/routine-file.js'])vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'),context);
const I=vm.runInContext('WorkoutPlanImport',context),F=vm.runInContext('LiftlogRoutineFile',context);
const plain=value=>JSON.parse(JSON.stringify(value));

test('JSON is read bare or from a code block with text around it',()=>{
  assert.deepEqual(plain(I.read('{"steps":[]}','bike-cardio')),{steps:[]});
  assert.deepEqual(plain(I.read('Here you go:\n```json\n{"steps":[]}\n```\nHave a good ride.','bike-cardio')),{steps:[]});
  assert.equal(I.read('{"steps":[],"notes":"a ```b``` c"}','bike-cardio').notes,'a ```b``` c','a fence inside a text value is left alone');
  for(const text of ['{"name": "x",','hello','```json\n{\n```'])assert.throws(()=>I.read(text,'liftlog'),/not valid JSON/);
});
test('a file from the other app is named, by its marker or by its shape',()=>{
  for(const file of [{app:'liftlog',kind:'history',workouts:[]},{routines:[]},[{name:'A',items:[]}]])
    assert.throws(()=>I.read(JSON.stringify(file),'bike-cardio'),/This is a Liftlog file\. Open Liftlog/);
  for(const file of [{app:'bike-cardio',history:[]},{plans:[]},{plan:{steps:[]}},{name:'A',steps:[]},[{name:'A',steps:[]}]])
    assert.throws(()=>I.read(JSON.stringify(file),'liftlog'),/This is a Bike Cardio file\. Open Bike Cardio/);
  assert.equal(I.sourceApp({name:'x'}),null);assert.equal(I.sourceApp(null),null);
});
test('a plan pairs with the saved one of its id first, then of its name and day, once each',()=>{
  const key=plan=>plan.name+'|'+(plan.day||'');
  const saved=[{id:'a',name:'Easy',day:'1'},{id:'b',name:'Hard',day:'2'}];
  const found=I.pair([{name:'Easy',day:'1'},{id:'a',name:'Renamed'},{name:'Hard',day:'2'},{name:'Hard',day:'2'},{name:'Hard',day:'3'}],saved,key);
  assert.deepEqual(plain(found.map(match=>match&&[match.row.id,match.by])),[null,['a','id'],['b','name'],null,null]);
});
test('a kept copy gets the first free name within the length limit',()=>{
  const names=new Set(['Easy','Easy (copy)']);
  assert.equal(I.freeName('Hard',name=>names.has(name)),'Hard');
  assert.equal(I.freeName('Easy',name=>names.has(name)),'Easy (copy 2)');
  assert.equal(I.freeName('x'.repeat(80),name=>name.length===80&&!name.includes('copy'),80),'x'.repeat(73)+' (copy)');
});

const rules={limits:{sets:[1,12],reps:[0,999]},setTypes:['warmup','working','top','backoff'],setPlanMax:24,rest:[15,600],units:['kg','lb','bw','time'],
  groups:['press','back','none'],instructionsMax:100,validId:id=>typeof id==='string'&&!!id.trim(),validDay:day=>/^\d{4}-\d\d-\d\d$/.test(day),
  fitLoadMode:(mode,unit)=>unit==='time'?'duration':unit==='bw'?'bodyweight_added':['total','per_hand','machine_stack'].includes(mode)?mode:'total'};
const file=()=>({exercises:[{id:'s',name:'Squat',unit:'kg',loadMode:'total'},{id:'p',name:'Plank',unit:'time'}],
  routines:[{id:'r',name:'Legs',items:[{id:'i',exerciseId:'s',sets:3,repsMin:5,repsMax:8,targetRir:2,weight:62.5},{exerciseId:'p'}]}]});
test('a Liftlog file passes with optional fields missing, null or in the older form',()=>{
  const F1=file();F.check(F1,rules);F.check(F1.routines,rules);
  Object.assign(F1.routines[0].items[1],{reps:45,targetRir:null,weight:null,setPlan:null,eitherOf:null});
  F1.routines[0].items[0].setPlan=[{type:'warmup',reps:5,restSec:60},{type:'cluster',reps:'?'},{type:'top',weight:60,repsMin:3,repsMax:5,targetRir:1}];
  F.check(F1,rules);
});
test('an invalid value refuses the file and names the template, exercise and field',()=>{
  const bad=(change,message)=>{const raw=file();change(raw,raw.routines[0],raw.routines[0].items[0]);assert.throws(()=>F.check(raw,rules),error=>{assert.equal(error.message,message);return true;});};
  bad((f,r,it)=>{it.sets=99;},'“Legs”, exercise 1: sets must be a whole number from 1 to 12.');
  bad((f,r,it)=>{it.repsMin='abc';},'“Legs”, exercise 1: repsMin must be a whole number from 0 to 999.');
  bad((f,r,it)=>{it.repsMin=9;},'“Legs”, exercise 1: repsMax must not be below repsMin.');
  bad((f,r,it)=>{it.weight=-5;},'“Legs”, exercise 1: weight must be a number, 0 or higher.');
  bad((f,r,it)=>{it.targetRir=11;},'“Legs”, exercise 1: targetRir must be a whole number from 0 to 10.');
  bad((f,r,it)=>{delete it.exerciseId;},'“Legs”, exercise 1: exerciseId is required.');
  bad((f,r,it)=>{it.supersetOf='a';},'“Legs”: supersetOf “a” must be on exactly two different exercises.');
  bad((f,r,it)=>{it.supersetOf='a';it.eitherOf='b';},'“Legs”, exercise 1: use eitherOf or supersetOf, not both.');
  bad((f,r,it)=>{it.setPlan=[{type:'warmup',reps:5}];},'“Legs”, exercise 1: setPlan must have 1 to 12 sets that are not warm-ups.');
  bad((f,r,it)=>{it.setPlan=[{type:'top',weight:'60'}];},'“Legs”, exercise 1: setPlan set 1 weight must be a number, 0 or higher.');
  bad((f,r,it)=>{it.setPlan=[{type:'warmup',restSec:5},{type:'top'}];},'“Legs”, exercise 1: setPlan set 1 restSec must be a whole number from 15 to 600.');
  bad((f,r)=>{r.plan=true;r.plannedFor='soon';},'“Legs”: plannedFor must be a date such as 2030-01-15.');
  bad((f,r)=>{r.plannedFor='2030-01-15';},'“Legs”: plannedFor needs "plan": true.');
  bad((f,r)=>{r.items=[];},'“Legs”: items must list at least one exercise.');
  bad((f,r)=>{r.name=' ';},'Template or plan 1: name is required.');
  bad(f=>{f.routines.push(structuredClone(f.routines[0]));},'“Legs”: id “r” is used twice.');
  bad(f=>{f.routines=[];},'There are no templates or plans in this file.');
  bad(f=>{f.exercises[0].unit='stone';},'Exercise “Squat”: unit must be one of kg, lb, bw, time.');
  bad(f=>{f.exercises[1].loadMode='total';},'Exercise “Plank”: loadMode “total” does not fit unit “time”.');
  bad(f=>{f.exercises[0].url='javascript:alert(1)';},'Exercise “Squat”: url must start with http:// or https://.');
});
