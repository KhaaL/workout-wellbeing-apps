// Moving data in: a restore sets the workout in progress aside, newer files are refused, and an old workout handoff file is refused by Restore from file. node tests/transfers.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const html = appWithTestAPI(`{ navigate, startRoutine, toggleSet, currentExercise, backupPayload, applyFullBackup, importRoutines, importHistory,
      flushSave, get state(){return state} }`);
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
    await dlg.getByRole('button', { name:'Restore backup' }).click();
    await page.waitForFunction(() => !window.testAPI.state.activeWorkout);
    await page.locator('#toast-region button', { hasText:'Restore workout' }).click();
    assert.equal(await loggedNow(), 1, 'the set-aside workout comes back with its set');

    /* 2. Routine and history files from a newer version are refused; nothing is imported. */
    await page.evaluate(() => { window.testAPI.state.activeWorkout = null; window.testAPI.navigate('settings'); });
    const routines = () => page.evaluate(() => window.testAPI.state.routines.length);
    const before = await routines();
    const newer = { app:'liftlog', kind:'routines', schemaVersion:'1.99.0', version:99, exercises:[{ id:'fx', name:'Future Lift', unit:'kg' }],
      routines:[{ id:'fr', name:'Future template', items:[{ id:'fi', exerciseId:'fx', sets:1, repsMin:5, repsMax:5 }] }] };
    await page.evaluate(f => window.testAPI.importRoutines(new File([JSON.stringify(f)], 'f.json')), newer);
    const importStatus = page.locator('.plan-import .save-status');
    await page.waitForFunction(() => document.querySelector('.plan-import .save-status')?.textContent);
    assert.match(await importStatus.textContent(), /That file is from a newer Liftlog \(1\.99\.0\)\. Update this app, then import it\./);
    assert.equal(await routines(), before, 'no template imported');
    await page.locator('.plan-import').getByRole('button', { name:'Cancel' }).click();
    await page.evaluate(() => window.testAPI.importHistory(new File([JSON.stringify({ app:'liftlog', kind:'history', schemaVersion:'2.0.0', workouts:[] })], 'h.json')));
    await page.waitForFunction(() => /2\.0\.0/.test(document.querySelector('#toast-region').textContent));

    /* 3. A current file with an unknown set type imports, and the preview counts what it leaves out. */
    const odd = { ...newer, schemaVersion:'1.17.0', version:17 };
    odd.routines[0].items[0] = { id:'fi', exerciseId:'fx', sets:1, repsMin:5, repsMax:5,
      setPlan:[{ type:'cluster', weight:100, reps:2 }, { type:'working', weight:80, repsMin:5, repsMax:5 }] };
    await page.evaluate(f => window.testAPI.importRoutines(new File([JSON.stringify(f)], 'f.json')), odd);
    await page.locator('.plan-preview').waitFor();
    assert.match(await page.locator('.plan-preview').textContent(), /Leaves out 1 planned set of a type this app does not know\./);
    await page.locator('.plan-import').getByRole('button', { name:'Import', exact:true }).click();
    await page.waitForFunction(() => /Imported/.test(document.querySelector('#toast-region').textContent));

    /* 4. Restore from file refuses a file from the removed workout handoff and keeps the data. */
    const routinesBefore = await routines();
    await page.locator('#importBackup').setInputFiles({ name:'workout-handoff.json', mimeType:'application/json',
      buffer:Buffer.from(JSON.stringify({ app:'liftlog', kind:'workout-handoff', version:1, id:'00000000-0000-4000-8000-000000000000', createdAt:new Date().toISOString(), workoutId:'aw', backup:{} })) });
    await page.waitForFunction(() => /no longer does/.test(document.querySelector('#toast-region').textContent));
    assert.match(await toastText(), /Restore a full backup file instead\./);
    assert.equal(await routines(), routinesBefore, 'nothing restored');

    assert.deepEqual(errors, []);
    console.log('transfers: 8 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
