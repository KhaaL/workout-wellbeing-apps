/* Liftlog's schema remains in the app; this adapter supplies storage policy. */
/* exported LiftlogStorage */
const LiftlogStorage = (() => {
  const limits={workouts:10000,exercises:5000,routines:2000,bodyweights:20000};
  function revision(obj){
    const n=Number(obj?.settings?.lastModifiedAt);
    return Number.isSafeInteger(n)&&n>0?n:0;
  }
  function dataKey(obj,prepare){
    const candidate=prepare(obj);
    delete candidate.version;
    ['lastModifiedAt','lastFileBackupAt','seededAt'].forEach(key=>delete candidate.settings[key]);
    return WorkoutStorage.stableStringify(candidate);
  }
  function createLocal(options){
    WorkoutStorage.clearRetiredHandoff('liftlog.v1',options.storage);
    // The check-in reminder no longer has a × to remember.
    try{(options.storage||globalThis.localStorage)?.removeItem('liftlog.v1.checkin-reminder-dismissed');}catch{}
    return WorkoutStorage.createLocal({...options,cacheKeys:['workouts'],touch:()=>{
      const state=options.getState(),n=Number(state.settings.lastModifiedAt);
      state.settings.lastModifiedAt=Math.max(Date.now(),(Number.isFinite(n)?n:0)+1);
    }});
  }
  function createRemote(options){
    return WorkoutStorage.createRemote({
      namespace:'liftlog.v1',objectKey:'liftlog-backup.json',recoveryKey:options.recoveryKey,
      local:options.local,limits,
      get state(){return options.getState();},prepare:options.prepare,validate:options.validate,
      backup:options.backup,revision,dataKey:obj=>dataKey(obj,options.prepare),
      summarizeBackup:obj=>({records:obj.workouts.length,recordLabel:'workouts',hasActive:!!obj.activeWorkout}),
      // An unedited sample seed: seeding never sets a revision, and any edit does.
      isPristine:state=>!!(state.settings.seededAt&&!revision(state)&&!state.activeWorkout),
      setRevision:(obj,value)=>{obj.settings.lastModifiedAt=value;},isActive:()=>!!options.getState().activeWorkout,
      onStatus:options.onStatus,toast:options.toast,confirm:options.confirm,choose:options.choose,
      onBusy:options.onBusy,onRefresh:options.onRefresh,onToolsChange:options.onToolsChange,onRestore:options.onRestore,onBrowse:options.onBrowse
    });
  }
  return {createLocal,createRemote,revision,dataKey,limits};
})();
