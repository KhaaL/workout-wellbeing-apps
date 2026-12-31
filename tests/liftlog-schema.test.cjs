// Liftlog's saved data rules without a browser: old files are upgraded, bad ones are refused by name. node tests/liftlog-schema.test.cjs
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const read=(...parts)=>fs.readFileSync(path.join(__dirname,'..',...parts),'utf8');
// The real modules, joined as the build joins them. Only the sample library is a stand-in.
const ctx=vm.createContext({URL,TextEncoder,structuredClone,console});
vm.runInContext([read('packages/app-ui/markdown.js'),read('packages/storage-engine/local.js'),'const WorkoutUI={themes:[{id:"system"},{id:"dark"}]};',
  read('apps/liftlog/schema.js'),read('apps/liftlog/controllers/routines.js'),read('apps/liftlog/controllers/workout.js'),`
  const routines=LiftlogRoutineController.create({...LiftlogSchema}),workout=LiftlogWorkoutController.create({...LiftlogSchema});
  globalThis.rules=LiftlogSchema;
  globalThis.schema=LiftlogSchema.create({routines:()=>routines,workout:()=>workout,
    sampleExercises:()=>[{id:'sample',name:'Squat',category:'Legs',unit:'kg'}],sampleRoutines:list=>[{id:'sr',name:'A',items:[{id:'si',exerciseId:list[0].id,sets:3,reps:8}]}],
    enforceLimits:obj=>WorkoutStorage.enforceLimits(obj,{workouts:3})});`].join('\n'),ctx);
const {schema,rules}=ctx,plain=value=>JSON.parse(JSON.stringify(value));
const prepare=(raw,options)=>plain(schema.prepareBackup(raw,options));
const at=Date.UTC(2026,0,5,10);
const file=(version,more={})=>({version,exercises:[{id:'bench',name:'Bench Press',category:'Chest',unit:'kg'},{id:'row',name:'Row',category:'Back',unit:'kg'}],routines:[],workouts:[],...more});
const session=(id,exercises,more={})=>({id,startedAt:at,finishedAt:at+3600000,exercises,...more});
const one=(set,block={})=>[{exerciseId:'bench',name:'Bench Press',unit:'kg',...block,sets:[{id:'s1',completed:true,...set}]}];
const test=(name,run)=>{run();console.log('PASS '+name);};

test('every version from 1 to the current one loads, a second pass changes nothing, and the input is left alone',()=>{
  for(let version=1;version<=rules.SCHEMA_VERSION;version++){
    const raw=file(version,{workouts:[session('w1',one({weight:60,reps:5}))]}),before=JSON.stringify(raw),done=prepare(raw);
    assert.equal(done.version,rules.SCHEMA_VERSION,'version '+version);
    assert.deepEqual([done.workouts[0].exercises[0].sets[0].weight,done.workouts[0].exercises[0].sets[0].reps],[60,5],'version '+version+' keeps the logged set');
    assert.deepEqual(prepare(done),done,'version '+version+' settles in one pass');assert.equal(JSON.stringify(raw),before);
  }
});
test('each upgrade step converts what its version changed',()=>{
  const v1=prepare(file(1,{workouts:[session('w1',one({weight:60,reps:5}))]}));
  assert.deepEqual([v1.exercises[0].id,v1.routines[0].items[0].repsMin,v1.workouts.length],['sample',8,1],'1: sample library replaced, history kept');
  const v2=prepare(file(2,{workouts:[session('w1',one({reps:45},{unit:'time'}))]})).workouts[0].exercises[0].sets[0];
  assert.deepEqual([v2.durationSeconds,v2.reps,v2.unit],[45,null,'time'],'2: seconds leave the reps field');
  assert.equal(prepare(file(3,{workouts:[session('w1',one({reps:5,rpe:8}))]})).settings.effortMetric,'rpe','3: logged RPE keeps its column');
  assert.equal(prepare(file(3)).settings.effortMetric,'none');
  const v5=prepare(file(5,{routines:[{id:'r',name:'A',items:[{id:'i',exerciseId:'bench',sets:3,reps:8,rest:45}]}]})).routines[0].items[0];
  assert.deepEqual(['rest' in v5,'reps' in v5,v5.repsMin,v5.repsMax],[false,false,8,8],'5 and 7: item rest goes, one target becomes a range');
  const v9=prepare(file(9,{settings:{unit:'lb'},workouts:[session('w1',one({weight:20,reps:5,unit:'bw'},{unit:'bw'}))]})).workouts[0].exercises[0].sets[0];
  assert.deepEqual([v9.weight,v9.addedWeight,v9.addedWeightUnit],[null,20,'lb'],'9: load on a bodyweight set is added load');
  const v10=prepare(file(10)).exercises[0];
  assert.deepEqual([v10.category,v10.movementFamily,v10.loadMode,v10.archived],['Push','horizontal_push','total',false],'10: definitions get a family and load convention');
  const v18=prepare(file(18,{exercises:[{id:'bench',name:'Split squat',unit:'kg',sideRestSeconds:60}],activeWorkout:session('a',one({completed:false,leftDoneAt:at}),{finishedAt:null})}));
  const set=v18.activeWorkout.exercises[0].sets[0];
  assert.deepEqual([v18.exercises[0].unilateral,'sideRestSeconds' in v18.exercises[0],set.firstSide,set.firstSideAt,'leftDoneAt' in set],[true,false,'left',at,false],'18: rest between sides becomes unilateral');
});
test('values out of range are brought to a known value',()=>{
  const {settings}=prepare(file(19,{settings:{theme:'neon',unit:'stone',defaultRest:9999,loadStep:-3,effortMetric:'x',unilateralStart:'up',warmupSteps:[{percent:60,rest:60},{percent:40,rest:60}]}}));
  assert.deepEqual([settings.theme,settings.unit,settings.defaultRest,settings.loadStep,settings.effortMetric,settings.unilateralStart,settings.warmupSteps],['system','kg',600,2.5,'none','left',[{percent:60,rest:60}]]);
  assert.deepEqual([undefined,true,false].map(valuePicker=>prepare(file(19,{settings:{valuePicker}})).settings.valuePicker),[true,true,false],'the value picker is on unless turned off');
  const done=prepare(file(19,{workouts:[session('w1',one({weight:-5,reps:7.6,rpe:14,rir:-2})),session('w2',[],{startedAt:at+1,finishedAt:at-1})]}));
  assert.deepEqual(done.workouts.map(w=>w.id),['w2','w1'],'newest first');assert.equal(done.workouts[0].finishedAt,at+1,'never finished before it started');
  const set=done.workouts[1].exercises[0].sets[0];assert.deepEqual([set.weight,set.reps,set.rpe,set.rir],[null,8,10,0]);
  for(const [raw,url] of [['example.com/how','https://example.com/how'],['javascript:alert(1)',''],['not a url','']])assert.equal(prepare(file(19,{exercises:[{id:'e',name:'E',url:raw}]})).exercises[0].url,url,raw);
});
test('supersets: pairs of two stay in a template, and only a running workout keeps its own',()=>{
  const item=(id,exerciseId,supersetOf)=>({id,exerciseId,sets:3,repsMin:8,repsMax:8,supersetOf});
  const done=prepare(file(19,{routines:[{id:'r',name:'A',items:[item('1','bench','x'),item('2','other','alone'),item('3','row','x')]}],
    workouts:[session('w',[{name:'A',supersetOf:'x',sets:[]},{name:'B',supersetOf:'x',sets:[]}],{skipRestWarning:true})],
    activeWorkout:session('a',[{name:'A',supersetOf:'x',sets:[]},{name:'B',supersetOf:'x',sets:[]}],{finishedAt:null,currentExerciseIndex:1,supersetSide:1,skipRestWarning:true})}));
  assert.deepEqual(done.routines[0].items.map(it=>[it.id,it.supersetOf||null]),[['1','x'],['3','x'],['2',null]]);
  assert.ok(done.workouts[0].exercises.every(ex=>!('supersetOf' in ex)));
  assert.deepEqual([done.activeWorkout.skipRestWarning,'skipRestWarning' in done.workouts[0]],[true,false],'the rest warning choice ends with the session');
  assert.deepEqual([done.activeWorkout.currentExerciseIndex,done.activeWorkout.supersetSide,done.activeWorkout.exercises[1].supersetOf],[0,1,'x']);
});
test('history links need a known exercise and the same way of measuring load',()=>{
  const old=(id,loadMode)=>({exerciseId:id,name:'Old',unit:'kg',category:'Push',loadMode,sets:[]});
  const done=prepare(file(19,{workouts:[session('w',[old('a','total'),old('b','per_hand')])],exerciseLinks:[{sourceId:'a',targetId:'bench'},{sourceId:'b',targetId:'bench'},{sourceId:'c',targetId:'gone'}],
    progressionPreferences:[{exerciseId:'a',loadCuesOff:true}]}));
  assert.deepEqual(done.exerciseLinks,[{sourceId:'a',targetId:'bench'}]);assert.deepEqual(done.progressionPreferences.map(p=>p.exerciseId),['bench'],'the preference follows the link');
});
test('a bad file is refused with the place that is wrong',()=>{
  const cases=[[null,/backup: expected an object/],[file(20),/version: expected an integer from 1 to 19/],[file(0),/version/],[{version:19,exercises:[],routines:[]},/workouts: expected an array/],
    [file(19,{app:'other'}),/app: expected liftlog/],[file(19,{exercises:[{id:'a',name:'A'},{id:'a',name:'B'}]}),/exercises\[1\]\.id: expected a unique ID/],
    [file(19,{exercises:[{id:'a\u0000',name:'A'}]}),/exercises\[0\]\.id/],[file(19,{workouts:[session('w',one({weight:'60'}))]}),/workouts\[0\]\.exercises\[0\]\.sets\[0\]\.weight: expected a finite number/],
    [file(19,{routines:[{id:'r',name:'R',plan:true,plannedFor:'2026-02-30',items:[]}]}),/routines\[0\]\.plannedFor/],
    [file(19,{routines:[{id:'r',name:'R',items:[{id:'i',exerciseId:'bench',setPlan:[{type:'odd'}]}]}]}),/setPlan\[0\]\.type: expected one of warmup/]];
  for(const [raw,message] of cases)assert.throws(()=>schema.prepareBackup(raw),error=>message.test(error.message),String(message));
});
test('size limits hold for a file, and never lock out data already on the device',()=>{
  const raw=file(19,{workouts:['1','2','3','4'].map(id=>session(id,[]))});
  assert.throws(()=>schema.prepareBackup(raw),/count limit/);assert.equal(prepare(raw,{local:true}).workouts.length,4);
});
