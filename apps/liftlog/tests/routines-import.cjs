// The Workout tab imports a templates file without a trip to Settings. node tests/routines-import.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, sampleRoutinesFile, planRoutineImport, applyRoutineImport, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const sample = await page.evaluate(() => {
      const t = window.testAPI;
      t.state.exercises = []; t.state.routines = []; t.state.workouts = [];
      t.navigate('today');
      return JSON.stringify(t.sampleRoutinesFile());
    });
    const file = { name:'routines.json', mimeType:'application/json', buffer:Buffer.from(sample) };
    const pickers = page.locator('#main input[data-change="import-routines"]');

    /* With no routines, the empty state carries the one import button. */
    assert.equal(await pickers.count(), 1, 'the empty Templates tab shows one import button');
    assert.equal(await page.locator('.empty .file-btn').textContent(), ' Import templates');
    assert.equal(await page.locator('.view-head .view-sub, .view-head [data-action="routine-new"]').count(), 0, 'the empty header has no count line and no New template button');
    assert.equal(await page.locator('.empty [data-action="routine-new"]').count(), 1, 'the empty state keeps New template');
    await pickers.first().setInputFiles(file);
    await page.waitForFunction(() => window.testAPI.state.routines.length === 3);
    assert.match(await page.locator('#toast-region').textContent(), /Imported 2 templates and 1 plan/);

    /* With templates, Import is an outlined button the size of New template, to its right. */
    const quiet = page.locator('.routine-actions .file-btn');
    assert.equal(await quiet.count(), 1, 'the template tools show an import button');
    assert.equal((await quiet.textContent()).trim(), 'Import');
    const [q, n] = [await quiet.locator('span').boundingBox(), await page.locator('.routine-actions [data-action="routine-new"]').boundingBox()];
    assert.ok(Math.abs(q.height - n.height) <= 1, 'the import button is the height of New template');
    assert.ok(q.x > n.x + n.width, 'the import button sits to the right of New template');
    await quiet.locator('input').setInputFiles(file);
    await page.waitForFunction(() => /skipped/.test(document.querySelector('#toast-region').textContent));
    assert.equal(await page.evaluate(() => window.testAPI.state.routines.length), 3, 'importing the same file again adds nothing');

    /* The editor replaces the template tools. */
    await page.locator('.routine-actions [data-action="routine-new"]').click();
    assert.equal(await page.locator('.routine-actions input[data-change="import-routines"]').count(), 0, 'the template editor has no import button');

    /* Settings' format reference opens and lists every field, the last one included. */
    await page.evaluate(() => { window.testAPI.navigate('settings'); document.querySelectorAll('details').forEach(d => { d.open = true; }); });
    await page.locator('[data-action="schema-open"]').click();
    await page.waitForFunction(() => document.getElementById('schema-dlg').open);
    assert.match(await page.locator('#schema-body').textContent(), /exercises\[\]\.straightSetsOnly/, 'the format reference opens with its full field list');

    /* The downloaded sample lists your exercise library; a sample exercise named like one of yours gives way to it. */
    await page.evaluate(() => {
      const t = window.testAPI, mk = (id, name, unit, archived) => ({ id, name, category:'Legs', movementFamily:'squat', unit, loadMode:unit === 'time' ? 'duration' : 'total',
        equipmentKey:'', archived:!!archived, notes:'', url:'' });
      t.state.exercises = [mk('mine-squat', 'back squat', 'kg'), mk('mine-plank', 'Plank', 'time'), mk('mine-row', 'Seated Row', 'kg'), mk('mine-old', 'Old Lift', 'kg', true)];
      t.state.routines = [];
    });
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#schema-dlg [data-action="sample-routines"]').click()]);
    const sent = JSON.parse(require('node:fs').readFileSync(await download.path(), 'utf8'));
    const ids = sent.exercises.map(e => e.id);
    assert.deepEqual(ids.slice(0, 3), ['mine-squat', 'mine-plank', 'mine-row'], 'your active exercises come first, with their own ids');
    assert.equal(ids.includes('mine-old') || ids.includes('ex-squat') || ids.includes('ex-plank'), false,
      'no archived exercise, and no sample exercise that one of yours replaces');
    const used = sent.routines.flatMap(r => r.items.map(it => it.exerciseId));
    assert.equal(used.includes('mine-squat') && !used.includes('ex-squat'), true, 'sample templates point at your Back Squat');
    assert.equal(sent.routines.some(r => (r.keptSupersets || []).includes('ex-split-squat|mine-plank')), true, 'a kept superset follows the swap');
    assert.match(await page.locator('#toast-region').textContent(), /with your 3 exercises/);
    /* Imported back, the routines land on your exercises: no second Back Squat or Plank. */
    const after = await page.evaluate(file => {
      const t = window.testAPI; t.applyRoutineImport(t.planRoutineImport(file), new Map());
      const names = t.state.exercises.map(e => e.name.toLowerCase());
      return { squats:names.filter(n => n === 'back squat').length, planks:names.filter(n => n === 'plank').length,
        onMine:t.state.routines.some(r => r.items.some(it => it.exerciseId === 'mine-squat')) };
    }, sent);
    assert.deepEqual(after, { squats:1, planks:1, onMine:true }, 'the import matches your exercises by id');
    await page.locator('#schema-dlg [data-action="schema-close"]').click();

    assert.deepEqual(errors, []);
    console.log('routines-import: 18 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
