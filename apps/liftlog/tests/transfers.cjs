// Moving data in: a restore sets the workout in progress aside, newer files are refused, and a handoff finds exercises by name. node tests/transfers.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const html = appWithTestAPI(`{ navigate, render, startRoutine, toggleSet, currentExercise, backupPayload, applyFullBackup, importRoutines, importHistory,
      seedState, workoutHandoff, flushSave, get state(){return state} }`);
    const ctx = await browser.newContext({ serviceWorkers:'block', viewport:{ width:390, height:844 } });
    await ctx.route('**/*', route => route.request().url().startsWith('https://liftlog.test/')
      ? route.fulfill({ contentType:'text/html', body:html }) : route.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://liftlog.test/');
    const dlg = page.locator('dialog[open]'), toastText = () => page.locator('#toast-region').textContent();
    const loggedNow = () => page.evaluate(() => { const w = window.testAPI.state.activeWorkout; return w ? w.exercises[0].sets.filter(s => s.completed).length : null; });

    /* 1. A restore names the workout in progress and sets it aside; the toast brings it back. */
    const old = await page.evaluate(() => window.testAPI.backupPayload());
    await page.evaluate(() => { const t = window.testAPI; t.startRoutine(t.state.routines[0].id); t.toggleSet(t.currentExercise().sets[0].id, false); t.flushSave(); });
    await page.evaluate(b => { window.testAPI.applyFullBackup(b); }, old);
    assert.match(await dlg.textContent(), /The workout in progress \(.+ · 1 set logged\) moves to Recently deleted/, 'the dialog names it');
    await dlg.getByRole('button', { name:'Import & replace' }).click();
    await page.waitForFunction(() => !window.testAPI.state.activeWorkout);
    await page.locator('#toast-region button', { hasText:'Restore workout' }).click();
    assert.equal(await loggedNow(), 1, 'the set-aside workout comes back with its set');

    /* 2. Routine and history files from a newer version are refused; nothing is imported. */
    await page.evaluate(() => { window.testAPI.state.activeWorkout = null; window.testAPI.navigate('settings'); });
    const routines = () => page.evaluate(() => window.testAPI.state.routines.length);
    const before = await routines();
    const newer = { app:'liftlog', kind:'routines', schemaVersion:'1.99.0', version:99, exercises:[{ id:'fx', name:'Future Lift', unit:'kg' }],
      routines:[{ id:'fr', name:'Future routine', items:[{ id:'fi', exerciseId:'fx', sets:1, repsMin:5, repsMax:5 }] }] };
    await page.evaluate(f => window.testAPI.importRoutines(new File([JSON.stringify(f)], 'f.json')), newer);
    await page.waitForFunction(() => /newer Lift Log/.test(document.querySelector('#toast-region').textContent));
    assert.match(await toastText(), /That file is from a newer Lift Log \(1\.99\.0\)\. Update this app, then import it\./);
    assert.equal(await routines(), before, 'no routine imported');
    await page.evaluate(() => window.testAPI.importHistory(new File([JSON.stringify({ app:'liftlog', kind:'history', schemaVersion:'2.0.0', workouts:[] })], 'h.json')));
    await page.waitForFunction(() => /2\.0\.0/.test(document.querySelector('#toast-region').textContent));

    /* 3. A current file with an unknown set type imports, and the toast counts what it skipped. */
    const odd = { ...newer, schemaVersion:'1.17.0', version:17 };
    odd.routines[0].items[0] = { id:'fi', exerciseId:'fx', sets:1, repsMin:5, repsMax:5,
      setPlan:[{ type:'cluster', weight:100, reps:2 }, { type:'working', weight:80, repsMin:5, repsMax:5 }] };
    await page.evaluate(f => window.testAPI.importRoutines(new File([JSON.stringify(f)], 'f.json')), odd);
    await page.waitForFunction(() => /Imported/.test(document.querySelector('#toast-region').textContent));
    assert.match(await toastText(), /skipped 1 planned set of a type this app does not know/);

    /* 4. A handoff from a device with its own sample data uses this device's exercises and routine. */
    const received = await page.evaluate(async () => {
      const t = window.testAPI, other = t.seedState(), r = other.routines[0];
      other.workouts = [];
      other.activeWorkout = { id:'aw', routineId:r.id, routineName:r.name, startedAt:Date.now() - 60000, finishedAt:null, notes:'', currentExerciseIndex:0, timer:null,
        exercises:r.items.map((it, k) => { const e = other.exercises.find(x => x.id === it.exerciseId);
          return { exerciseId:e.id, name:e.name, category:e.category, unit:e.unit, loadMode:e.loadMode, equipmentKey:e.equipmentKey, movementFamily:e.movementFamily,
            plannedSets:1, targetRepsMin:8, targetRepsMax:10, targetRir:null, notes:'', skipped:false,
            sets:[{ id:'s' + k, weight:40, reps:8, completed:true, completedAt:Date.now(), unit:'kg' }] }; }) };
      const counts = () => ({ exercises:t.state.exercises.length, routines:t.state.routines.length });
      const before = counts();
      const done = t.workoutHandoff.receive({ app:'liftlog', kind:'workout-handoff', version:1, id:crypto.randomUUID(), createdAt:new Date().toISOString(), workoutId:'aw', backup:other });
      await new Promise(r => setTimeout(r, 300));
      [...document.querySelectorAll('dialog[open] button')].find(b => /Receive/.test(b.textContent)).click();
      await done;
      const w = t.state.activeWorkout, local = new Set(t.state.exercises.map(e => e.id));
      return { before, after:counts(), local:w.exercises.every(ex => local.has(ex.exerciseId)), routine:t.state.routines.some(x => x.id === w.routineId) };
    });
    assert.deepEqual(received.after, received.before, 'no duplicate exercise or routine');
    assert.equal(received.local, true, 'the sets land on this device’s exercises');
    assert.equal(received.routine, true, 'and on its routine');

    assert.deepEqual(errors, []);
    console.log('transfers: 9 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
