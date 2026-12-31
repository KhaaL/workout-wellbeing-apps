// Deleting a library exercise and discarding a workout both go to Recently deleted, with Undo. node tests/recoverable.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const html = appWithTestAPI(`{ navigate, startRoutine, toggleSet, currentExercise, recentChanges, flushSave,
      deleteExercise:(...a) => exercisesController().deleteExercise(...a), confirmDiscardWorkout, get state(){return state} }`);
    const ctx = await browser.newContext({ serviceWorkers:'block', viewport:{ width:390, height:844 } });
    await ctx.route('**/*', route => route.request().url().startsWith('https://liftlog.test/')
      ? route.fulfill({ contentType:'text/html', body:html }) : route.abort());
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto('https://liftlog.test/');
    const dlg = page.locator('dialog[open]');
    const undo = () => page.locator('#toast-region button', { hasText:'Undo' }).click();
    const inLibrary = id => page.evaluate(id => window.testAPI.state.exercises.find(e => e.id === id) || null, id);

    /* 1. An exercise with history: the dialog counts its sessions and offers Archive instead. */
    const ex = await page.evaluate(() => {
      const s = window.testAPI.state, used = new Set(s.workouts.flatMap(w => w.exercises.map(e => e.exerciseId)));
      const e = s.exercises.find(x => used.has(x.id)); e.instructions = 'Elbows in'; window.testAPI.flushSave();
      return { id:e.id, name:e.name, sessions:s.workouts.filter(w => w.exercises.some(b => b.exerciseId === e.id)).length };
    });
    await page.evaluate(id => window.testAPI.deleteExercise(id), ex.id);
    assert.match(await dlg.textContent(), new RegExp('Its ' + ex.sessions + ' logged sessions? stays? in History'), 'the dialog counts the sessions');
    await dlg.getByRole('button', { name:'Archive instead' }).click();
    assert.equal((await inLibrary(ex.id)).archived, true, 'Archive instead archives it');

    /* 2. Delete, then Undo: the exercise comes back with its instructions. */
    await page.evaluate(id => window.testAPI.deleteExercise(id), ex.id);
    assert.equal(await dlg.getByRole('button', { name:'Archive instead' }).count(), 0, 'no Archive offer for an archived exercise');
    await dlg.getByRole('button', { name:'Delete exercise' }).click();
    assert.equal(await inLibrary(ex.id), null);
    await undo();
    assert.equal((await inLibrary(ex.id)).instructions, 'Elbows in', 'Undo restores it whole');

    /* 3. Restore is refused while another exercise has taken the name. */
    await page.evaluate(id => window.testAPI.deleteExercise(id), ex.id);
    await dlg.getByRole('button', { name:'Delete exercise' }).click();
    await page.evaluate(name => { const t = window.testAPI; t.state.exercises.push({ ...t.state.exercises[0], id:'taken', name }); t.flushSave(); }, ex.name);
    await undo();
    assert.equal(await inLibrary(ex.id), null, 'no second exercise of the same name');
    assert.match(await page.locator('#toast-region').textContent(), /Another exercise is now called/);

    /* 4. A discarded workout comes back with its logged set. */
    await page.evaluate(() => { const t = window.testAPI; t.startRoutine(t.state.routines[0].id); t.navigate('today');
      t.toggleSet(t.currentExercise().sets[0].id, false); t.confirmDiscardWorkout(); });
    await dlg.getByRole('button', { name:'Discard workout' }).click();
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout), null);
    await undo();
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets.filter(s => s.completed).length), 1, 'Undo brings the session back');

    /* 5. It is not restored over another workout in progress. */
    await page.evaluate(() => { window.testAPI.confirmDiscardWorkout(); });
    await dlg.getByRole('button', { name:'Discard workout' }).click();
    const restore = await page.evaluate(() => {
      const t = window.testAPI, entry = t.recentChanges.list().find(e => e.label === 'Discarded workout');
      t.startRoutine(t.state.routines[1].id);
      try { t.recentChanges.undo(entry.id); return 'restored'; } catch (e) { return e.message; }
    });
    assert.match(restore, /Finish or discard the workout in progress/);

    assert.deepEqual(errors, []);
    console.log('recoverable: 9 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
