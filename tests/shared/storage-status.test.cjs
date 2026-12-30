const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const root=path.resolve(__dirname,'../..');
const context=vm.createContext({WorkoutStorage:{}});
for(const file of ['notice.js','status.js'])vm.runInContext(fs.readFileSync(path.join(root,'packages/storage-ui',file),'utf8'),context);
const summary=context.WorkoutStorage.storageSummary;
const verified={configured:true,revision:20,cloudRevision:20,cloudAt:100,status:'synced'};
test('storage summary requires matching saved and cloud revisions, not a successful connection check',()=>{
  assert.equal(summary({}).id,'local');
  assert.equal(summary({configured:true,status:'synced'}).id,'pending');
  assert.equal(summary({...verified,cloudAt:null}).id,'pending');
  assert.equal(summary({...verified,cloudRevision:19}).id,'pending');
  assert.equal(summary({...verified,revision:null,cloudRevision:0}).id,'pending');
  assert.equal(summary({...verified,pending:true}).id,'pending');
  assert.equal(summary({...verified,pending:true,mode:'conditional'}).actionLabel,'Sync now');
  assert.match(summary({...verified,pending:true,mode:'conditional'}).detail,/may replace local data/);
  assert.equal(summary(verified).id,'backed-up');
  assert.equal(summary({...verified,fileAt:200}).cloudAt,100);
  assert.equal(summary({}).configured,false);assert.equal(summary(verified).configured,true);
});
test('cloud buttons follow the backup mode and pause state with one vocabulary',()=>{
  const labels=(mode,paused)=>[...context.WorkoutStorage.cloudActions(mode,paused).map(item=>item.label)];
  assert.deepEqual(labels('immutable',false),['Back up now','Pause cloud backups']);
  assert.deepEqual(labels('immutable',true),['Resume backups…']);
  assert.deepEqual(labels(undefined,false),labels('immutable',false),'an unset mode means separate files');
  assert.deepEqual(labels('conditional',false),['Sync now','Pause cloud sync','Use cloud copy…']);
  assert.deepEqual(labels('conditional',true),['Keep local copy & update cloud…','Resume automatic sync…','Use cloud copy…']);
  for(const mode of ['immutable','conditional'])for(const paused of [false,true])assert.equal(context.WorkoutStorage.cloudActions(mode,paused).filter(item=>item.primary).length,1);
});
test('local saving failures override cloud success; conflicts and pauses never offer an upload',()=>{
  for(const flag of ['failed','blocked'])assert.equal(summary({...verified,[flag]:true}).action,'download');
  assert.equal(summary({...verified,localPending:true}).id,'saving');
  for(const input of [{paused:true,mode:'conditional'},{status:'conflict'}])assert.equal(summary({...verified,...input}).action,'review');
  // Separate backups resume through one confirmed upload; the button opens that confirmation.
  assert.equal(summary({...verified,paused:true}).action,'resume');
  assert.equal(summary({...verified,paused:true,online:false}).id,'paused');
});
test('pause summary names the recorded cause and uses the mode’s own term',()=>{
  const separate=summary({...verified,paused:true,pause:{code:'import',at:500}});
  assert.equal(separate.title,'Cloud backups paused');assert.equal(separate.actionLabel,'Resume backups…');assert.equal(separate.pausedAt,500);
  assert.match(separate.detail,/^Paused when you chose a backup file to restore\. Your data stays on this device\. Nothing uploads/);
  const sync=summary({...verified,mode:'conditional',paused:true,pause:{code:'manual',at:500}});
  assert.equal(sync.title,'Cloud sync paused');assert.equal(sync.actionLabel,'Choose a copy');
  assert.match(sync.detail,/^You paused cloud sync\. .*choose which copy to keep/);
  for(const mode of ['immutable','conditional'])assert.equal(summary({...verified,mode,paused:true,pause:{code:'credentials',at:500}}).action,'configure');
  for(const code of Object.keys(context.WorkoutStorage.pauseReasons))assert.match(summary({...verified,paused:true,pause:{code}}).detail,/^\S.+\. Your data stays on this device/);
  for(const pause of [undefined,null,{code:null},{code:'toString'},{code:'unknown',at:'later'}]){
    const model=summary({...verified,paused:true,pause});assert.match(model.detail,/^Your data stays on this device/);assert.equal(model.pausedAt,null);
  }
});
test('offline, retry and configuration errors offer distinct actions without exposing server details',()=>{
  assert.equal(summary({...verified,online:false}).id,'offline');
  assert.equal(summary({...verified,busy:true,status:'error'}).id,'checking');
  for(const category of ['credentials','permissions','bucket','region'])assert.equal(summary({...verified,status:'error',errorCategory:category}).action,'configure');
  for(const category of ['timeout','network-or-cors','unknown']){
    const model=summary({...verified,status:'error',errorCategory:category,errorMessage:'private response'});
    assert.equal(model.action,'retry');assert.doesNotMatch(JSON.stringify(model),/private response/);
  }
});
test('extracted Liftlog controllers use replacement state and UI objects after restore',()=>{
  const ctx=vm.createContext({});
  for(const file of ['workout','routines','exercises'])vm.runInContext(fs.readFileSync(path.join(root,'apps/liftlog/controllers',file+'.js'),'utf8'),ctx);
  vm.runInContext('globalThis.factories=[LiftlogWorkoutController,LiftlogRoutineController,LiftlogExerciseController]',ctx);
  let state={activeWorkout:{currentExerciseIndex:0,exercises:[{id:'before',sets:[]}]},routines:[{id:'before',items:[]}],exercises:[{id:'before'}]},ui={};
  let saves=0,renders=0;
  const deps={get state(){return state},get ui(){return ui},exerciseById:id=>state.exercises.find(ex=>ex.id===id),save:()=>saves++,render:()=>renders++,toast:()=>{}};
  const [workout,routines,exercises]=ctx.factories.map(factory=>factory.create(deps));
  assert.equal(workout.currentExercise().id,'before');assert.equal(routines.stableRoutines()[0].id,'before');
  const previous=state;
  state={activeWorkout:{currentExerciseIndex:0,exercises:[{id:'after',sets:[]}]},routines:[{id:'after',items:[]}],exercises:[{id:'after'}]};
  ui={exerciseDraft:{id:'after'}};
  assert.equal(workout.currentExercise().id,'after');assert.equal(routines.stableRoutines()[0].id,'after');
  exercises.setExerciseArchived('after',true);
  assert.equal(state.exercises[0].archived,true);assert.equal(ui.exerciseDraft,null);assert.equal(previous.exercises[0].archived,undefined);assert.equal(saves,1);assert.equal(renders,1);
});
test('notices outside Settings: pauses, failing uploads, browser storage and cloud files, most urgent first',()=>{
  const now=1e12,day=86400000,ids=input=>Array.from(context.WorkoutStorage.storageNotices({...verified,...input},now),item=>item.id.split(':')[0]);
  const paused=(code,at=now)=>({paused:true,pause:{code,at}});
  assert.deepEqual(ids({}),[]);
  for(const code of ['conflict','credentials','recovery-key','read-back','import','storage',null])assert.deepEqual(ids(paused(code)),['paused'],String(code));
  // A pause the person chose is mentioned after a week.
  assert.deepEqual(ids(paused('manual',now-6*day)),[]);assert.deepEqual(ids(paused('manual',now-7*day)),['paused']);
  assert.deepEqual(ids({pending:true,failedSince:now-day+1}),[]);assert.deepEqual(ids({pending:true,failedSince:now-day}),['failing']);assert.deepEqual(ids({failedSince:now-day}),[]);
  const everything={...paused('conflict'),space:()=>({low:true,full:true}),files:{many:true}};
  assert.deepEqual(ids(everything),['paused','space-full','files']);assert.deepEqual(ids({...everything,configured:false}),['space-full']);assert.deepEqual(ids({...everything,active:true}),[],'nothing during a workout');
  assert.deepEqual(ids({space:()=>({low:true}),files:{many:false}}),['space-low']);assert.deepEqual(ids({space:()=>null}),[]);
  const text=context.WorkoutStorage.storageNotices({...verified,...paused('conflict'),mode:'conditional'},now)[0].text;assert.match(text,/^Cloud sync is paused since .*saved only on this device/);
  assert.equal(summary({...verified,stale:true}).id,'stale');assert.equal(summary({...verified,stale:true,localPending:true}).id,'saving');
});
test('the cloud file warning protects the newest separate backup from an expiry rule',()=>{
  const warn=context.WorkoutStorage.cloudFilesWarning,files={many:true,files:12000,bytes:1.5*1024**3,folder:'app.json.snapshots/'};
  assert.equal(warn(null),'');assert.equal(warn({...files,many:false}),'');
  assert.match(warn(files,'immutable'),/1\.5 GB.*keep the newest.*can also delete the newest backup/);assert.match(warn(files,'conditional'),/current copy is outside/);
  assert.match(warn({...files,bytes:2e8},'immutable'),/191 MB/);
});
test('browser storage: a restore needs room for the data twice, and the last 5% warns every app',()=>{
  const storageContext=vm.createContext({TextEncoder,setTimeout,clearTimeout});vm.runInContext(fs.readFileSync(path.join(root,'packages/storage-engine/local.js'),'utf8'),storageContext);
  const space=values=>{const map=new Map(Object.entries(values).map(([key,size])=>[key,'x'.repeat(size)]));
    const storage={get length(){return map.size;},key:i=>[...map.keys()][i],getItem:key=>map.get(key)??null};
    const {low,full}=storageContext.WorkoutStorage.createLocal({storage,key:'own',recoveryKey:'recovery'}).space();return {low,full,text:context.WorkoutStorage.spaceWarning({low,full})};};
  const M=1024*1024;
  assert.deepEqual(space({own:M}),{low:false,full:false,text:''});
  const low=space({own:2.4*M});assert.deepEqual([low.low,low.full],[true,false]);assert.match(low.text,/may not fit/);
  // A recovery copy is replaced by a restore, but takes room from ordinary saves.
  const recovery=space({own:2*M,recovery:2.9*M});assert.deepEqual([recovery.low,recovery.full],[false,true]);
  assert.match(space({own:1000,other:4.9*M}).text,/almost full/,'a small app warns when another one fills the storage');
});
