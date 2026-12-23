// Templates: a finished session saved as a template without loads, and a one-off plan kept as one. node tests/templates.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, openDetail, startRoutine, newWorkout, backupPayload, prepareBackup, templateDraftFrom, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => {
      const t = window.testAPI, mk = (id, name, unit = 'kg') => ({ id, name, category:'Push', unit, loadMode:unit === 'kg' ? 'total' : 'none', equipmentKey:'', movementFamily:'horizontal_push', archived:false, notes:'', url:'' });
      t.state.exercises = [mk('a', 'Bench'), mk('b', 'Row'), mk('c', 'Plank', 'time'), mk('d', 'Curl'), mk('e', 'Dip')];
      const item = (id, ex, more) => ({ id, exerciseId:ex, sets:3, repsMin:8, repsMax:10, targetRir:2, weight:null, ...more });
      t.state.routines = [
        { id:'r1', name:'Day A', items:[item('i1', 'a')] },
        { id:'p1', name:'Day A', plan:true, plannedFor:'2030-01-02', items:[item('k1', 'a', { weight:70 }), item('k2', 'b', { supersetOf:'s' }), item('k3', 'd', { supersetOf:'s' })] }];
      let n = 0;
      const set = more => ({ id:'s' + (++n), weight:50, reps:9, durationSeconds:null, rpe:null, rir:null, completed:true, completedAt:Date.now(), unit:'kg', ...more });
      const ex = (id, name, sets, more) => ({ exerciseId:id, name, category:'Push', unit:'kg', loadMode:'total', plannedSets:3, targetRepsMin:8, targetRepsMax:10, targetRir:2, targetWeight:50, notes:'', skipped:false, sets, ...more });
      t.state.workouts = [{ id:'w1', routineId:'r1', routineName:'Day A', startedAt:Date.now() - 9e7, finishedAt:Date.now() - 8.7e7, notes:'', exercises:[
        /* a warm-up, two done sets and one left undone */
        ex('a', 'Bench', [set({ countForVolume:false, weight:20 }), set(), set({ weight:55 }), set({ completed:false })]),
        ex('b', 'Row', [set(), set()], { supersetOf:'x' }), ex('d', 'Curl', [set(), set()], { supersetOf:'x' }),
        /* its own targets per set */
        ex('e', 'Dip', [set({ role:'top', targetRepsMin:5, targetRepsMax:6, targetRir:1 }), set({ role:'backoff', targetRepsMin:10, targetRepsMax:12, targetRir:2 })], { eitherOf:'gone' }),
        /* no target: the range that was done */
        ex('c', 'Plank', [set({ unit:'time', weight:null, reps:null, durationSeconds:40 }), set({ unit:'time', weight:null, reps:null, durationSeconds:55 })], { unit:'time', targetRepsMin:null, targetRepsMax:null, targetRir:null }),
        ex('gone', 'Old machine', [set()]), ex('a', 'Bench', [], { skipped:true })] }];
      t.state.activeWorkout = null; t.navigate('history'); t.openDetail('workout', 'w1');
    });

    /* 1. The name is asked first: empty and taken names are refused, and Cancel saves nothing. */
    const open = page.locator('#detail-template'), dialog = page.getByRole('dialog', { name:'Save as template' });
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#detail-actions button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 44; })), 'the actions fit the phone');
    await open.click();
    const name = dialog.getByLabel('Template name');
    assert.equal(await name.inputValue(), 'Day A (copy)', 'the offered name is free');
    assert.match(await dialog.innerText(), /5 exercises · 10 planned sets\. Loads and warm-ups are left out.*1 exercise no longer in your library is left out too\./);
    await dialog.getByRole('button', { name:'Cancel' }).click();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'detail-template', 'Cancel returns focus');
    assert.equal(await page.evaluate(() => window.testAPI.state.routines.length), 2, 'Cancel saves nothing');
    await open.click();
    for (const [text, message] of [['  ', 'Give the template a name.'], ['day a', 'Another template has this name.']]){
      await name.fill(text); await name.press('Enter');
      assert.equal(await dialog.getByRole('alert').innerText(), message);
    }
    await name.fill('Staple push'); await name.press('Enter');
    await page.getByText('Saved template “Staple push”').waitFor();
    assert.equal(await page.locator('#detail-dlg').evaluate(d => d.open), true, 'the session stays open');

    /* 2. What it holds. */
    const saved = await page.evaluate(() => window.testAPI.state.routines.find(r => r.name === 'Staple push'));
    assert.deepEqual(saved.items.map(it => [it.exerciseId, it.sets, it.repsMin, it.repsMax, it.targetRir, it.weight]),
      [['a', 2, 8, 10, 2, null], ['b', 2, 8, 10, 2, null], ['d', 2, 8, 10, 2, null], ['e', 2, 5, 6, 1, null], ['c', 2, 40, 55, null, null]]);
    assert.ok(saved.items[1].supersetOf && saved.items[1].supersetOf === saved.items[2].supersetOf, 'the superset is kept');
    assert.ok(!('eitherOf' in saved.items[3]), 'half an either-of pair is not');
    assert.deepEqual(saved.items[3].setPlan, [{ type:'top', repsMin:5, repsMax:6, targetRir:1 }, { type:'backoff', repsMin:10, repsMax:12, targetRir:2 }]);
    assert.ok(!('plan' in saved) && !('setPlan' in saved.items[0]));

    /* 3. It starts from the latest results, and a backup keeps it. */
    const started = await page.evaluate(id => { const t = window.testAPI, w = t.newWorkout(t.state.routines.find(r => r.id === id));
      return { bench:w.exercises[0].sets.map(s => s.weight), backup:t.prepareBackup(t.backupPayload()).routines.find(r => r.id === id) }; }, saved.id);
    assert.deepEqual(started.bench, [50, 55], 'the loads come from the last session');
    assert.deepEqual(started.backup, saved);

    /* 4. It also saves while another workout is running, which stays as it is. */
    await page.locator('#detail-close').click();
    await page.evaluate(() => { window.testAPI.startRoutine('r1'); });
    await page.waitForFunction(() => window.testAPI.state.activeWorkout);
    await page.evaluate(() => { const t = window.testAPI; t.navigate('history'); t.openDetail('workout', 'w1'); });
    await open.click(); await name.fill('Second'); await name.press('Enter');
    await page.waitForFunction(() => window.testAPI.state.routines.some(r => r.name === 'Second') && window.testAPI.state.activeWorkout);

    /* 5. A session with nothing completed offers no template. */
    assert.equal(await page.evaluate(() => { const t = window.testAPI, w = JSON.parse(JSON.stringify(t.state.workouts[0])); w.exercises.forEach(x => x.sets.forEach(s => { s.completed = false; })); return t.templateDraftFrom(w).items.length; }), 0);

    /* 6. Keep as template copies the plan with its loads; the plan stays. */
    /* Closing one sheet and opening the next at once: the first one's close event arrives late and must leave the second open. */
    await page.evaluate(() => { const t = window.testAPI; document.querySelector('#detail-close').click(); t.state.activeWorkout = null; t.navigate('today'); t.openDetail('routine', 'p1'); });
    await page.evaluate(() => new Promise(done => setTimeout(done, 50)));
    assert.equal(await page.locator('#detail-dlg').evaluate(d => d.open), true, 'the second sheet stays open');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('#detail-actions button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })), 'the plan actions fit the phone');
    await page.setViewportSize({ width:320, height:640 });
    assert.equal(await page.evaluate(() => new Set([...document.querySelectorAll('#detail-actions button')].map(b => Math.round(b.getBoundingClientRect().top))).size), 2, 'at 320px: one row of actions, then Start');
    await page.setViewportSize({ width:390, height:844 });
    await page.getByRole('button', { name:'Keep Day A as a template' }).click();
    await page.getByText('Saved template “Day A (copy)”').waitFor();
    const kept = await page.evaluate(() => { const t = window.testAPI; return { plan:t.state.routines.find(r => r.id === 'p1'), copy:t.state.routines.find(r => r.name === 'Day A (copy)') }; });
    assert.equal(kept.plan.plannedFor, '2030-01-02');
    assert.ok(!('plan' in kept.copy) && !('plannedFor' in kept.copy));
    assert.equal(kept.copy.items[0].weight, 70);
    assert.ok(kept.copy.items.every((it, i) => it.id !== kept.plan.items[i].id) && kept.copy.items[1].supersetOf === kept.copy.items[2].supersetOf);
    assert.equal(await page.locator('#detail-title').innerText(), 'Day A (copy)', 'its sheet opens');
    assert.equal(await page.locator('#detail-keep').count(), 0, 'a template needs no keeping');
    await page.locator('#detail-close').click();
    assert.deepEqual(await page.getByRole('list', { name:'Templates' }).locator('.list-name').allTextContents(), ['Day A', 'Staple push', 'Second', 'Day A (copy)']);

    /* 7. The app says template or plan; "routine" is left to the data. */
    for (const view of ['today', 'history', 'exercises', 'settings']){
      await page.evaluate(v => window.testAPI.navigate(v), view);
      const seen = await page.evaluate(() => { const m = document.querySelector('#main').cloneNode(true); m.querySelectorAll('code, pre').forEach(x => x.remove());
        return [m.textContent, ...[...m.querySelectorAll('[aria-label],[title],[placeholder]')].flatMap(x => ['aria-label', 'title', 'placeholder'].map(a => x.getAttribute(a) || ''))].filter(s => /routine/i.test(s)).map(s => (s.match(/.{0,40}routine.{0,40}/i) || [''])[0]); });
      assert.deepEqual(seen, [], view);
    }
    assert.deepEqual(errors, []);
    console.log('templates: all checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
