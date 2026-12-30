/* Shared browser storage primitives. App schemas and presentation are adapters. */
globalThis.WorkoutStorage = (() => {
  'use strict';
  const copy = value => JSON.parse(JSON.stringify(value));
  function stableStringify(value){
    const ordered=entry=>Array.isArray(entry)?entry.map(ordered):entry&&typeof entry==='object'
      ?Object.fromEntries(Object.keys(entry).sort().map(key=>[key,ordered(entry[key])])):entry;
    return JSON.stringify(ordered(value));
  }
  /* The size limit is the content's, written without indentation. There is no
     limit on the number of values: 200,000 of them, the earlier limit, was
     about 770 workouts, so a valid backup could not be restored. */
  const BACKUP_MAX_BYTES = 8 * 1024 * 1024;
  /* A downloaded file is indented, which nearly doubles it, so the file itself
     may be larger than its content is allowed to be. */
  const FILE_MAX_BYTES = 32 * 1024 * 1024;
  function enforceLimits(obj, counts = {}, maxBytes = BACKUP_MAX_BYTES) {
    const visit = (value, depth) => {
      if (depth > 40) throw new Error('Backup exceeds the depth limit');
      if (value && typeof value === 'object') Object.values(value).forEach(v => visit(v, depth + 1));
    };
    visit(obj, 0);
    for (const [key, max] of Object.entries(counts))
      if (Array.isArray(obj?.[key]) && obj[key].length > max) throw new Error('Backup exceeds ' + key + ' count limit (' + max + ')');
    if (new TextEncoder().encode(JSON.stringify(obj)).length > maxBytes) throw new Error('Backup exceeds 8 MiB limit');
  }
  /* What to say after downloading a backup this app would refuse to restore, or ''. */
  function exportProblem(payload, counts) {
    try { enforceLimits(payload, counts); return ''; }
    catch (error) { return 'Backup downloaded, but this app cannot restore it: ' + error.message + '.'; }
  }
  /* Browsers give a site about 5 million characters of localStorage, shared by
     every app on it. No API reports the exact figure. */
  const LOCAL_CAPACITY = 5 * 1024 * 1024;
  function createLocal(options) {
    const storage = options.storage || globalThis.localStorage;
    let timer = 0, pending = false, failed = false, blocked = false, conflict = false, existing = false, warning = '', baseline, observed;
    const cached=new Map(),cacheKeys=new Set(options.cacheKeys||[]);
    function invalidate(changed){for(const key of changed||cacheKeys)cached.delete(key);}
    function serialize(state){
      if(!cacheKeys.size)return JSON.stringify(state);
      return '{'+Object.keys(state).filter(key=>state[key]!==undefined).map(key=>{
        const value=state[key];let part=cached.get(key);
        if(!cacheKeys.has(key)||!part||part.value!==value){part={value,json:JSON.stringify(value)};if(cacheKeys.has(key))cached.set(key,part);}
        return JSON.stringify(key)+':'+part.json;
      }).join(',')+'}';
    }
    const remember=state=>{cached.clear();observed=serialize(state);return state;};
    const notify = () => options.onStatus?.({failed, blocked, warning});
    function rescue(raw, why) {
      try {
        const previous = storage.getItem(options.rescueKey);
        if (previous != null && previous !== raw) throw new Error('A previous recovery copy already exists');
        storage.setItem(options.rescueKey, raw);
        if (storage.getItem(options.rescueKey) !== raw) throw new Error('Recovery copy was not saved');
        warning = why + ' The original was set aside; starting fresh.';
      } catch (error) {
        blocked = true;
        warning = why + ' The original is still stored. Saving is disabled until you restore a valid backup or clear this site\'s storage in your browser settings.';
      }
    }
    function load() {
      let raw;
      try { raw = storage.getItem(options.key); baseline = raw; }
      catch (error) { failed = true; warning = 'Browser storage is unavailable. Export a backup before closing.'; return remember(options.seed()); }
      if (!raw) {
        if (options.legacy) {
          try { const migrated = options.legacy(); if (migrated) { existing = true; return remember(options.prepare(migrated, {local:true})); } }
          catch (error) { blocked = true; warning = 'Existing data could not be migrated: ' + error.message + '. Original data retained; saving is disabled.'; }
        }
        return remember(options.seed());
      }
      try { const candidate = options.prepare(JSON.parse(raw), {local:true}); existing = true; return remember(candidate); }
      catch (error) { rescue(raw, 'Saved data could not be loaded: ' + error.message); return remember(options.seed()); }
    }
    function flush() {
      clearTimeout(timer); timer = 0;
      if (!pending) return !failed;
      pending = false;
      if (blocked) { failed = true; notify(); return false; }
      try {
        const serialized=serialize(options.getState()),current=storage.getItem(options.key);
        if(baseline!==undefined&&current!==baseline&&current!==serialized){pending=true;failed=true;conflict=true;warning='Another tab changed this app’s data. Download a backup of this tab’s changes, then reload to review the saved copy.';notify();return false;}
        if(current!==serialized)storage.setItem(options.key,serialized);baseline=serialized;observed=serialized;failed=false;conflict=false;notify();return true;
      }
      catch (error) { pending = true; failed = true; notify(); return false; }
    }
    function save(opts = {}) {
      invalidate(opts.changed);
      const before=serialize(options.getState()),changed=before!==observed;
      if(!changed&&!blocked&&!failed&&(pending||before===baseline))return opts.immediate?flush():true;
      if (changed&&opts.touch !== false) options.touch?.();
      observed=serialize(options.getState());
      pending = true; clearTimeout(timer);
      if (changed&&opts.remote !== false) options.onChange?.();
      if (opts.immediate) return flush();
      timer = setTimeout(flush, options.delay ?? 300);
    }
    // Persist before replacing live state. Each key write is atomic; preserve the
    // previous state first, so a failed replacement remains recoverable.
    function commit(candidate, recovery) {
      try {
        const serialized=JSON.stringify(candidate),current=storage.getItem(options.key);
        if(baseline!==undefined&&current!==baseline&&current!==serialized){failed=true;conflict=true;warning='Another tab changed this app’s data. Download a backup of this tab’s changes, then reload before replacing it.';notify();return false;}
        if (recovery) storage.setItem(recovery.key, JSON.stringify(recovery.payload));
        storage.setItem(options.key,serialized);baseline=serialized;observed=serialized;cached.clear();
      } catch (error) { failed = true; notify(); return false; }
      clearTimeout(timer); timer = 0; pending = false; failed = false; blocked = false; conflict = false; existing = true; warning = '';
      options.setState(candidate); notify(); return true;
    }
    /* A restore keeps the replaced data as a recovery copy, so it needs room
       for the data twice. low: that room is running out. An earlier recovery
       copy is replaced, so its room counts as free. full: under 5% is left for
       every app on the site, so an ordinary save may soon fail. */
    function space() {
      try {
        let used = 0, recovery = 0;
        for (let i = 0; i < storage.length; i++) { const key = storage.key(i), size = key.length + (storage.getItem(key) || '').length; if (key === options.recoveryKey) recovery = size; else used += size; }
        const own = (storage.getItem(options.key) || '').length, free = LOCAL_CAPACITY - used;
        return {own, free, low:free < own * 1.25, full:free - recovery < LOCAL_CAPACITY * .05};
      } catch (error) { return null; }
    }
    // conflict: another tab saved over this tab's baseline. This tab's memory
    // is then stale, so it must not reach the cloud, where it would replace
    // the newer copy on the next sync.
    return {load, save, flush, commit, rescue, space, get failed(){return failed;}, get blocked(){return blocked;}, get conflict(){return conflict;},
      // stale: another tab saved, and this tab has no change of its own.
      get stale(){ try { return !blocked && baseline !== undefined && storage.getItem(options.key) !== baseline; } catch (error) { return false; } },
      get pending(){return pending;}, get warning(){return warning;}, get existing(){return existing;}, set existing(value){existing = value;}};
  }
  /* Upgrade cleanup. Earlier versions could hold a paused workout for
     a "Move workout to another device" handoff. That feature is gone. A device
     upgraded mid-handoff drops the hold and its receipts, and the cloud pause
     the handoff set is cleared, so startup sync runs as usual: separate files
     upload a new copy, conditional sync compares copies and pauses on a
     conflict. Other pauses stay. Returns whether anything was removed. */
  function clearRetiredHandoff(namespace, storage = globalThis.localStorage) {
    let changed = false;
    try {
      for (const key of [namespace + '.handoff-source', namespace + '.handoff-receipts'])
        if (storage.getItem(key) != null) { storage.removeItem(key); changed = true; }
      const pauseKey = namespace + '.remote-paused', raw = storage.getItem(pauseKey);
      let code = null;
      try { code = JSON.parse(raw)?.code; } catch (error) {}
      if (raw != null && typeof code === 'string' && /^handoff(-received|-cancelled)?$/.test(code)) { storage.removeItem(pauseKey); changed = true; }
    } catch (error) {}
    return changed;
  }
  /* An old handoff file nests a paused workout under `backup`, with finished
     history emptied. Restoring it would replace this device's history, so
     Restore from file refuses it. */
  function rejectRetiredHandoff(raw) {
    if (raw?.kind === 'workout-handoff')
      throw new Error('This file moved a paused workout between devices, which this version no longer does. Restore a full backup file instead.');
  }
  // One cloud connection for every app on the site; see remote.js.
  return {SHARED_CONNECTION_KEY:'wellbeing.connection.v1', copy, stableStringify, BACKUP_MAX_BYTES, FILE_MAX_BYTES, enforceLimits, exportProblem, createLocal, clearRetiredHandoff, rejectRetiredHandoff};
})();
