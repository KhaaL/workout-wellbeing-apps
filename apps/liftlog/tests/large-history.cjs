// A long history: a downloaded backup of 1,000 workouts restores on an empty device, and Settings warns while a restore still fits. node apps/liftlog/tests/large-history.cjs after npm run build.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const html = appWithTestAPI(`{ navigate, save, exportData, startRoutine, get localStore(){return localStore}, get state(){return state} }`), errors = [];
    const open = async () => {
      const context = await browser.newContext({ viewport:{ width:390, height:844 }, acceptDownloads:true }), page = await context.newPage();
      page.on('pageerror', e => errors.push(e.message));
      await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
      await page.goto('https://liftlog.test/');
      return page;
    };
    const fill = (page, count) => page.evaluate(count => {
      const t = window.testAPI, s = t.state, day = 86400000, start = Date.now() - count * 2 * day;
      const exercises = s.exercises.slice(0, 5).map(e => ({ exerciseId:e.id, name:e.name, category:e.category, unit:'kg', loadMode:'total', plannedSets:3, targetRepsMin:8, targetRepsMax:12, targetRir:2, targetWeight:null, notes:'', skipped:false }));
      s.workouts = Array.from({ length:count }, (_, i) => ({ id:'w' + i, routineId:null, routineName:'Session', startedAt:start + i * 2 * day, finishedAt:start + i * 2 * day + 3600000, notes:'', currentExerciseIndex:0, supersetSide:0, timer:null,
        exercises:exercises.map((ex, x) => ({ ...ex, sets:[0, 1, 2, 3].map(n => ({ id:['set', i, x, n, 'abcdefghijkl'].join('-'), weight:40, reps:10, durationSeconds:null, rpe:null, rir:2, completed:true, completedAt:start + i * 2 * day + 60000, unit:'kg' })) })) }));
      t.navigate('settings');
      return { saved:t.save({ immediate:true }), length:JSON.stringify(s).length };
    }, count);

    /* 1. The warning is absent while there is plenty of room, and shows before a restore stops fitting. */
    const page = await open(), warning = page.locator('#storage-summary .storage-space');
    assert.equal((await fill(page, 200)).saved, true);
    await page.waitForTimeout(50);
    assert.equal(await warning.count(), 0, 'no warning at 200 workouts');
    const room = await page.evaluate(() => { const own = localStorage.getItem('liftlog.v1').length / window.testAPI.state.workouts.length; return Math.floor(5 * 1024 * 1024 / 2.15 / own); });
    assert.equal((await fill(page, room)).saved, true);
    await warning.waitFor();
    assert.match(await warning.innerText(), /may not fit/);
    const replace = await page.evaluate(() => { const t = window.testAPI, copy = JSON.parse(JSON.stringify(t.state)); return t.localStore.commit(copy, { key:'liftlog.v1.before-remote-restore', payload:copy }); });
    assert.equal(replace, true, 'when it first shows, a restore with its recovery copy still fits');
    await page.evaluate(() => localStorage.removeItem('liftlog.v1.before-remote-restore'));

    /* 2. 1,000 workouts: the downloaded file restores through Restore from file on an empty device. */
    const big = await fill(page, 1000);
    assert.equal(big.saved, true);
    const [download] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.testAPI.exportData())]);
    const file = await download.path();
    assert.ok(fs.statSync(file).size > 8 * 1024 * 1024, 'the file is over 8 MiB, its content is not');
    const other = await open();
    await other.evaluate(() => window.testAPI.navigate('settings'));
    await other.locator('#importBackup').setInputFiles({ name:'backup.json', mimeType:'application/json', buffer:fs.readFileSync(file) });
    await other.getByRole('button', { name:'Restore backup', exact:true }).click();
    await other.waitForFunction(() => window.testAPI.state.workouts.length === 1000);
    assert.equal(await other.evaluate(() => JSON.parse(localStorage.getItem('liftlog.v1')).workouts.length), 1000, 'it is saved, not only shown');

    /* 3. Content over 8 MiB: the download says it cannot be restored, and does not count as a backup. */
    const over = await page.evaluate(() => { const t = window.testAPI; t.state.workouts[0].notes = 'x'.repeat(8 * 1024 * 1024); t.state.settings.lastFileBackupAt = 5; t.exportData(); return t.state.settings.lastFileBackupAt; });
    assert.equal(over, 5);
    await page.getByText(/cannot restore it: Backup exceeds 8 MiB limit/).waitFor();
    assert.deepEqual(errors, []);
    console.log('large-history: all checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
