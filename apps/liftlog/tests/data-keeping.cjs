// Data that must survive: kg/lb on set plans, bodyweight history, Undo for a removed exercise, a second tab on a fresh install. node tests/data-keeping.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const API = `{ navigate, render, startRoutine, openWorkoutEditor, setUnit, exSessions, clearStatsCache, recentChanges, flushSave, localStore,
  get ui(){return ui}, get state(){return state} }`;

(async () => {
  const browser = await launchBrowser();
  try {
    const html = appWithTestAPI(API);
    const ctx = await browser.newContext({ serviceWorkers:'block', viewport:{ width:390, height:844 } });
    await ctx.route('**/*', route => route.request().url().startsWith('https://liftlog.test/')
      ? route.fulfill({ contentType:'text/html', body:html }) : route.abort());
    const errors = [];
    const open = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message)); await p.goto('https://liftlog.test/'); return p; };

    /* 1. Fresh install: a second tab leaves the stored data alone, so the first tab keeps saving. */
    const a = await open();
    await a.evaluate(() => { const t = window.testAPI; t.startRoutine(t.state.routines[0].id); t.flushSave(); });
    const stored = () => a.evaluate(() => localStorage.getItem('liftlog.v1'));
    const before = await stored();
    const b = await open();
    await b.waitForTimeout(2000);
    assert.equal(await stored(), before, 'opening a second tab rewrites nothing');
    await b.close();
    await a.evaluate(() => { document.querySelector('[data-action="toggle-set"]').click(); window.testAPI.flushSave(); });
    assert.equal(await a.evaluate(() => window.testAPI.localStore.failed), false, 'the first tab saves its next set');
    assert.equal(await a.evaluate(() => JSON.parse(localStorage.getItem('liftlog.v1')).activeWorkout.exercises.flatMap(e => e.sets).filter(s => s.completed).length), 1);

    /* 2. kg to lb converts each set-plan load with the item's load. */
    const plan = await a.evaluate(() => {
      const t = window.testAPI;
      t.state.activeWorkout = null;
      const it = t.state.routines[0].items[0];
      it.weight = 100; it.sets = 2;
      it.setPlan = [{ type:'warmup', weight:40, reps:8 }, { type:'working', weight:100, repsMin:5, repsMax:5 }, { type:'backoff', weight:80, repsMin:8, repsMax:8 }];
      t.setUnit('lb');
      return { item:it.weight, plan:it.setPlan.map(e => e.weight) };
    });
    assert.deepEqual(plan, { item:220.5, plan:[88, 220.5, 176.5] }, 'set-plan loads are converted');

    /* 3. One bodyweight entry keeps the sessions logged before it. */
    const best = await a.evaluate(() => {
      const t = window.testAPI, day = 86400000, now = Date.now();
      const ex = { id:'pull', name:'Pull-up', category:'Back', unit:'bw', loadMode:'bodyweight_added', equipmentKey:'', movementFamily:'vertical_pull', archived:false, notes:'', url:'' };
      t.state.settings.unit = 'kg'; t.state.exercises.push(ex);
      const mk = (i, at, reps) => ({ id:'pw' + i, routineName:'R', startedAt:at, finishedAt:at + 3600000, notes:'', exercises:[
        { exerciseId:'pull', name:'Pull-up', category:'Back', unit:'bw', loadMode:'bodyweight_added', equipmentKey:'', movementFamily:'vertical_pull',
          plannedSets:1, targetRepsMin:8, targetRepsMax:10, targetRir:null, notes:'',
          sets:[{ id:'ps' + i, weight:null, addedWeight:null, addedWeightUnit:'kg', reps, completed:true, completedAt:at, unit:'bw' }] }] });
      t.state.workouts = [mk(3, now - day, 8), mk(2, now - 20 * day, 12), mk(1, now - 40 * day, 10)];
      t.state.bodyweights = [{ id:'b1', loggedAt:now - 2 * day, weight:80, unit:'kg' }];
      t.clearStatsCache();
      return t.exSessions(ex).map(s => Math.round(s.best));
    });
    assert.equal(best.length, 3, 'all three sessions stay on the chart');
    assert.equal(Math.max(...best), best[1], 'the 12-rep session stays the best');

    /* 4. Removing an exercise from a finished session waits for Save, which offers Undo. */
    await a.evaluate(() => { const t = window.testAPI; t.state.workouts = t.state.workouts.slice(0, 1); t.state.workouts[0].exercises.push(
      { ...t.state.workouts[0].exercises[0], exerciseId:'other', name:'Dip', sets:[{ id:'d1', weight:null, reps:9, completed:true, completedAt:Date.now(), unit:'bw' }] });
      t.flushSave(); t.navigate('history'); t.openWorkoutEditor(t.state.workouts[0].id); });
    const names = () => a.evaluate(() => window.testAPI.state.workouts[0].exercises.map(e => e.name).join(','));
    await a.locator('[data-action="hex-del"]').last().click();
    await a.getByRole('button', { name:'Remove', exact:true }).click();
    assert.equal(await names(), 'Pull-up,Dip', 'History is unchanged until Save');
    await a.getByRole('button', { name:'Save session', exact:true }).click();
    assert.equal(await names(), 'Pull-up');
    await a.locator('#toast-region button', { hasText:'Undo' }).click();
    assert.equal(await names(), 'Pull-up,Dip', 'Undo puts the exercise and its sets back');

    assert.deepEqual(errors, []);
    console.log('data-keeping: 8 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
