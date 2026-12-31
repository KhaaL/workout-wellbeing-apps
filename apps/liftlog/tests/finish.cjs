// Finishing a workout: the question when planned sets are left, the single save toast with its backup button, and the last-session date. node tests/finish.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');


(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, workoutController, get ui(){return ui}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const start = () => page.evaluate(() => {
      const t = window.testAPI;
      t.state.activeWorkout = null;
      t.state.exercises = [{ id:'bench', name:'Bench Press' }, { id:'fly', name:'Fly' }].map(e => ({ ...e, category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_push', archived:false, notes:'', url:'' }));
      t.state.routines = [{ id:'r1', name:'Push', items:[{ id:'i1', exerciseId:'bench', sets:3, repsMin:6, repsMax:8, weight:100 }, { id:'i2', exerciseId:'fly', sets:3, repsMin:10, repsMax:12, weight:20 }] }];
      t.state.settings.autoRest = false;
      t.startRoutine('r1'); t.navigate('today');
    });
    /* On a phone the workout screen has no app header: Finish is the bottom button of the session overview. */
    const finish = { click:async () => {
      if (!await page.locator('#overview-dlg').evaluate(d => d.open)) await page.locator('#overview-toggle-btn').click();
      await page.locator('#overview-finish').click(); } };
    const ask = page.getByRole('dialog', { name:'Finish workout?' });
    await start();
    const top = () => page.evaluate(() => { const strip = document.querySelector('.session-strip'), r = strip && strip.getBoundingClientRect(), shown = q => !!document.querySelector(q)?.getClientRects().length;
      return { header:shown('.app-header'), strip:r && [Math.round(r.left), Math.round(r.top), Math.round(innerWidth - r.right)], panelFinish:shown('#main .workout-head-actions [data-action="finish-workout"]') }; });
    assert.deepEqual(await top(), { header:false, strip:[0, 0, 0], panelFinish:false }, 'the strip is the top bar, edge to edge');
    for (const width of [320, 390]){
      await page.setViewportSize({ width, height:844 });
      assert.deepEqual((await top()).strip, [0, 0, 0], 'edge to edge at ' + width);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no side scroll at ' + width);
    }
    const strip = page.locator('.session-strip');
    assert.match(await strip.innerText(), /^Bench Press\s+0 of 6 sets\s+Overview\s*$/, 'the strip names the exercise and what a tap opens');
    /* The other screens are in the overview's More…, and leaving closes it with the workout still running. */
    for (const [name, view] of [['History', 'history'], ['Exercises', 'exercises'], ['Settings', 'settings']]){
      await page.locator('#overview-toggle-btn').click();
      await page.locator('#overview-more').click();
      await page.getByRole('button', { name:'Go to ' + name }).click();
      await page.waitForFunction(v => window.testAPI.ui.view === v, view);   /* the menu acts once its close event arrives */
      assert.deepEqual(await page.evaluate(() => [window.testAPI.ui.view, !!document.querySelector('dialog[open]'), !!window.testAPI.state.activeWorkout]), [view, false, true], name + ' opens from the overview');
      assert.equal((await top()).header, true, 'other screens keep the app header');
      await page.getByRole('button', { name:'Return to workout' }).click();
      assert.equal(await page.locator('#overview-dlg').evaluate(d => d.open), false, 'and the overview stays closed on return');
    }
    await page.evaluate(() => window.testAPI.navigate('today'));

    /* Planned sets left: Finish asks first, and Cancel keeps the workout going. */
    await page.evaluate(() => { const t = window.testAPI; t.state.workouts = []; });
    await start();
    await page.locator('.set-done-btn').nth(0).click();
    await finish.click();
    assert.match(await ask.textContent(), /5 planned sets are not logged\. Finishing removes them from this workout\./, 'the question names the unlogged sets');
    assert.equal(await ask.getByRole('button', { name:'Cancel' }).evaluate(b => b === document.activeElement), true, 'Cancel has focus');
    await ask.getByRole('button', { name:'Cancel' }).click();
    assert.ok(await page.evaluate(() => !!window.testAPI.state.activeWorkout), 'Cancel keeps the workout');
    await finish.click();
    await ask.getByRole('button', { name:'Finish workout' }).click();
    assert.ok(await page.evaluate(() => !window.testAPI.state.activeWorkout && window.testAPI.state.workouts.length === 1), 'Finish workout saves it');

    /* One toast says saved and, the first time, that a backup is due, with a button there. */
    const toast = page.locator('#toast-region .toast');
    assert.match(await toast.textContent(), /^Workout saved: 600 kg total\. 1 workout since your last backup\.Back up$/);
    await toast.getByRole('button', { name:'Back up' }).click();
    assert.equal(await page.evaluate(() => window.testAPI.ui.view), 'settings', 'Back up opens Settings');
    assert.ok(await page.locator('[data-settings-section="storage"]').evaluate(d => d.open), 'with Backups & cloud storage open');

    /* Every planned set logged: Finish asks separately from Discard. */
    await start();
    for (let i = 0; i < 3; i++) await page.locator('.set-done-btn').nth(i).click();
    for (let i = 0; i < 3; i++) await page.locator('.set-done-btn').nth(i).click();
    assert.equal(await page.getByText('All sets logged').isVisible(), true);
    assert.equal(await page.locator('#timer-panel').isVisible(), false);
    await page.evaluate(() => { const w = window.testAPI.state.activeWorkout; w.currentExerciseIndex = 0; window.testAPI.render(); });
    await finish.click();
    assert.match(await ask.textContent(), /6 sets logged\./);
    assert.deepEqual(await ask.getByRole('button').allTextContents(), ['Cancel', 'Finish workout']);
    await ask.getByRole('button', { name:'Finish workout' }).click();
    assert.match(await toast.textContent(), /^Workout saved: /, 'the reminder is said once per page load');

    /* Discard saves nothing, and Undo in the toast brings the workout back with its sets. */
    await start(); await page.locator('.set-done-btn').nth(0).click();
    const saved = await page.evaluate(() => window.testAPI.state.workouts.length);
    await page.locator('#overview-toggle-btn').click();
    await page.locator('#overview-more').click();
    await page.getByRole('button', { name:'Discard workout…' }).click();
    await page.getByRole('dialog', { name:'Discard workout?' }).getByRole('button', { name:'Discard workout' }).click();
    assert.deepEqual(await page.evaluate(() => [window.testAPI.state.activeWorkout, window.testAPI.state.workouts.length]), [null, saved]);
    await page.locator('#toast-region button', { hasText:'Undo' }).click();
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets.filter(s => s.completed).length), 1);
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout = null; t.ui.overviewOpen = false; t.render(); });

    /* Nothing logged keeps its own question. */
    await start();
    await finish.click();
    assert.equal(await page.getByRole('dialog', { name:'No sets completed' }).count(), 1);
    await page.getByRole('dialog', { name:'No sets completed' }).getByRole('button', { name:'Cancel' }).click();

    /* What counts as open: an either-of pair once, at its larger member; skipped exercises and warm-ups not at all. */
    assert.deepEqual(await page.evaluate(() => {
      const open = window.testAPI.workoutController().openWorkSets;
      const set = (done, warm) => ({ completed:done, ...(warm ? { countForVolume:false, countForPR:false } : {}) });
      return [
        open({ exercises:[{ eitherOf:'p', sets:[set(), set(), set()] }, { eitherOf:'p', sets:[set(), set()] }] }),
        open({ exercises:[{ supersetOf:'s', sets:[set(), set()] }, { supersetOf:'s', sets:[set(true), set()] }] }),
        open({ exercises:[{ skipped:true, sets:[set(), set()] }, { sets:[set(false, true), set(true), set()] }] })];
    }), [3, 3, 1]);

    /* The last-session strip names the day as the rest of the app does. */
    await page.evaluate(() => { window.testAPI.state.activeWorkout = null; });
    await start();
    const day = await page.evaluate(() => new Date(window.testAPI.state.workouts[0].startedAt).toLocaleDateString(undefined, { month:'short', day:'numeric' }));
    assert.equal(await page.locator('#main .prev-perf').count(), 0, 'no standing last-session row');
    /* with no note and at most two icons it starts open on the title's row; the icon hides and shows it */
    const history = page.locator('#main [data-action="last-toggle"]');
    assert.equal(await history.getAttribute('aria-expanded'), 'true');
    await history.click();
    assert.equal(await page.locator('#last-line').count(), 0);
    await history.click();
    assert.ok((await page.locator('#last-line').textContent()).startsWith(day), 'the last-session line names the day as the rest of the app does');

    /* The flag on the last exercise opens the overview while sets are open, and Finish once none are. */
    await start();
    const flag = page.locator('#btn-next-ex');
    await flag.click();
    assert.equal(await flag.getAttribute('aria-label'), 'Wrap up: session overview');
    assert.equal(await flag.evaluate(b => b.classList.contains('is-last')), false, 'not highlighted with sets open');
    await flag.click();
    assert.deepEqual(await page.evaluate(() => [document.querySelector('#overview-dlg').open, window.testAPI.state.activeWorkout.currentExerciseIndex]), [true, 1], 'the flag shows the overview and stays on the exercise');
    await page.locator('#overview-dlg').getByRole('button', { name:'Close session overview' }).click();
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout.exercises.forEach(x => x.sets.forEach(s => { s.completed = true; s.completedAt = Date.now(); s.reps = 8; })); t.render(); });
    assert.equal(await flag.getAttribute('aria-label'), 'Finish workout');
    assert.equal(await flag.evaluate(b => b.classList.contains('is-last')), true);
    await flag.click(); await ask.getByRole('button', { name:'Finish workout' }).click();
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout), null, 'the flag finishes a complete workout');
    /* A wide screen keeps the header, the title and Finish beside it. */
    await start(); await page.setViewportSize({ width:1000, height:800 });
    const wide = await top();
    assert.ok(wide.header && wide.panelFinish && wide.strip[1] > 0, 'wide layout unchanged: ' + JSON.stringify(wide));
    assert.match(await strip.innerText(), /^Exercise 1 of 2/);
    await page.locator('#overview-toggle-btn').click();
    await page.locator('#overview-more').click();
    const more = page.getByRole('dialog', { name:'More for this session' });
    assert.equal(await more.getByRole('button', { name:/^Go to/ }).count(), 0, 'no second navigation where the header has one');
    await more.getByRole('button', { name:'Cancel' }).click();
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout.exercises = []; t.state.activeWorkout.currentExerciseIndex = 0; t.render(); });
    assert.equal(await page.locator('#overview-finish').isVisible(), false);
    assert.equal(await page.locator('#session-add-open.btn-primary').isVisible(), true);
    assert.equal(await page.locator('#overview-more').isVisible(), true, 'can still discard');
    await page.locator('#overview-dlg').getByRole('button', { name:'Close session overview' }).click();
    await page.setViewportSize({ width:390, height:844 });
    assert.deepEqual(errors, []);
    console.log('finish: 22 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
