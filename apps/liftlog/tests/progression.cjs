// What seeds and steps the next load: bodyweight drift, sessions left out of progression, dumbbell pairs. node tests/progression.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, unit = 'kg', extra = {}) => ({ id, name, category:'Other', unit, loadMode:unit === 'bw' ? 'bodyweight_added' : 'total',
  equipmentKey:'', movementFamily:'other', archived:false, notes:'', url:'', ...extra });

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, progressionStatus, clearStatsCache, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');

    /* 1. Five equal sessions of pull-ups stall the same with or without weigh-ins that drift by 0.3 kg. */
    const stall = await page.evaluate(p => {
      const t = window.testAPI, day = 86400000, now = Date.now();
      t.state.exercises = [p]; t.state.activeWorkout = null; t.state.routines = [];
      const mk = i => { const at = now - (10 - 2 * i) * day; return { id:'w' + i, routineName:'R', startedAt:at, finishedAt:at + 3600000, notes:'', exercises:[
        { exerciseId:'p', name:'Pull-up', category:'Other', unit:'bw', loadMode:'bodyweight_added', equipmentKey:'', movementFamily:'other',
          plannedSets:3, targetRepsMin:8, targetRepsMax:10, targetRir:null, notes:'',
          sets:[0, 1, 2].map(k => ({ id:'s' + i + k, weight:null, addedWeight:null, addedWeightUnit:'kg', reps:6, completed:true, completedAt:at, unit:'bw' })) }] }; };
      const out = [];
      for (const bws of [[], [80, 80.2, 79.9, 80.1, 80.3]]){
        t.state.workouts = [0, 1, 2, 3, 4].map(mk).reverse();
        t.state.bodyweights = bws.map((w, i) => ({ id:'b' + i, loggedAt:now - (10 - 2 * i) * day - 3600000, weight:w, unit:'kg' })).reverse();
        t.clearStatsCache();
        const st = t.progressionStatus('p'); out.push([st.streak, st.flagged]);
      }
      return out;
    }, def('p', 'Pull-up', 'bw'));
    assert.deepEqual(stall[1], stall[0], 'a drifting bodyweight does not restart the stall count');
    assert.deepEqual(stall[0], [4, true]);

    /* 2. A session left out of progression does not seed the next one's loads. */
    const seeded = await page.evaluate(b => {
      const t = window.testAPI, day = 86400000, now = Date.now();
      t.state.exercises = [b]; t.state.bodyweights = [];
      const mk = (id, at, weight, excluded) => ({ id, routineName:'R', startedAt:at, finishedAt:at + 3600000, notes:'', exercises:[
        { exerciseId:'b', name:'Bench', category:'Other', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'other',
          plannedSets:2, targetRepsMin:5, targetRepsMax:8, targetRir:null, notes:'', ...(excluded ? { excludeFromProgression:{ reason:'sleep' } } : {}),
          sets:[0, 1].map(k => ({ id:id + k, weight, reps:5, completed:true, completedAt:at, unit:'kg' })) }] });
      t.state.workouts = [mk('late', now - day, 60, true), mk('early', now - 3 * day, 100, false)];
      t.state.routines = [{ id:'r', name:'R', items:[{ id:'i', exerciseId:'b', sets:2, repsMin:5, repsMax:8, targetRir:null, weight:null }] }];
      t.clearStatsCache(); t.startRoutine('r');
      const w = t.state.activeWorkout.exercises[0].sets.map(s => s.weight);
      t.state.activeWorkout = null;
      return w;
    }, def('b', 'Bench'));
    assert.deepEqual(seeded, [100, 100], 'the last counted session seeds the loads');

    /* 3. Two dumbbells step by one load step each. */
    const pair = await page.evaluate(d => {
      const t = window.testAPI, day = 86400000, now = Date.now();
      t.state.exercises = [d]; t.state.settings.unit = 'kg'; t.state.settings.loadStep = 2.5;
      t.state.workouts = [{ id:'w1', routineId:'r', routineName:'R', startedAt:now - 2 * day, finishedAt:now - 2 * day + 3600000, notes:'', exercises:[
        { exerciseId:'d', name:'DB Bench', category:'Other', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'other', plannedSets:2,
          targetRepsMin:8, targetRepsMax:10, targetRir:2, implementCount:2, notes:'',
          sets:[0, 1].map(k => ({ id:'s' + k, weight:45, reps:10, rir:2, completed:true, completedAt:now - 2 * day, unit:'kg' })) }] }];
      t.state.routines = [{ id:'r', name:'R', items:[{ id:'i0', exerciseId:'d', sets:2, repsMin:8, repsMax:10, targetRir:2, weight:null, implementCount:2 }] }];
      t.clearStatsCache(); t.startRoutine('r'); t.navigate('today'); t.render();
      return { stored:t.state.activeWorkout.exercises[0].sets.map(s => s.weight), shown:document.querySelector('#main input[data-field="weight"]').value };
    }, def('d', 'DB Bench'));
    assert.deepEqual(pair, { stored:[50, 50], shown:'25' }, '22.5 each steps to 25 each');

    assert.deepEqual(errors, []);
    console.log('progression: 4 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
