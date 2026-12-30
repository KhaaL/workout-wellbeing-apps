// One-set view (trial): the card shows the next set with plus, minus and Done; the table stays one tap away. node apps/liftlog/tests/one-set-view.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('squat', 'Squat'), def('row', 'Row'), def('plank', 'Plank', { unit:'time' }), def('dip', 'Dip', { unit:'bw', loadMode:'bodyweight_added' }), def('one', 'Split Squat', { unilateral:true })];
const item = (exerciseId, extra) => ({ id:'i-' + exerciseId, exerciseId, sets:3, repsMin:8, repsMax:12, weight:40, ...extra });

(async () => {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport:{ width:390, height:844 }, isMobile:true, hasTouch:true, serviceWorkers:'block' });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, flushSave, set setTapGap(v){ setTapGap = v; }, get timer(){return timer}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const begin = (items, effort = 'none') => page.evaluate(({ lib, items, effort }) => {
      const t = window.testAPI, s = t.state;
      s.exercises = structuredClone(lib); s.workouts = []; s.activeWorkout = null; s.settings.effortMetric = effort; s.settings.loadStep = 2.5;
      s.routines = [{ id:'r', name:'Day', items }]; t.setTapGap = 0; t.startRoutine('r'); t.navigate('today');
    }, { lib, items, effort });
    const sets = (i = 0) => page.evaluate(i => window.testAPI.state.activeWorkout.exercises[i].sets.map(s => [!!s.completed, s.weight ?? s.addedWeight ?? null, s.reps ?? s.durationSeconds ?? null]), i);
    const card = page.locator('#main .one-set'), done = page.locator('#main .one-set-done'), table = page.locator('#main .set-row');
    const step = name => page.getByRole('button', { name, exact:true }).tap();
    /* What the card shows: each field's value, or the placeholder that stands for it. */
    const shown = () => card.locator('input').evaluateAll(all => all.map(i => i.value || i.placeholder).join(' | '));

    /* 1. Off by default. The switch is stored on the device and stays out of saved data. */
    await begin([item('squat'), item('row')]);
    assert.equal(await card.count(), 0); assert.equal(await table.count(), 3);
    await page.evaluate(() => window.testAPI.navigate('settings'));
    const flip = page.locator('#sw-one-set'); assert.equal(await flip.isChecked(), false);
    await flip.check();
    assert.equal(await page.evaluate(() => localStorage.getItem('liftlog.v1.one-set-view')), '1');
    assert.equal(await page.evaluate(() => { window.testAPI.flushSave(); return /oneSet/i.test(JSON.stringify(window.testAPI.state)); }), false);

    /* 2. The card shows one set, and an untouched count is the one Done logs: the bottom of the target until a count is entered. */
    await page.evaluate(() => window.testAPI.navigate('today'));
    assert.equal(await card.count(), 1); assert.equal(await table.count(), 0);
    assert.equal(await card.locator('h3').textContent(), 'Set 1 of 3'); assert.equal(await shown(), '40 | 8');
    assert.equal(await done.textContent(), 'Done');
    assert.deepEqual(await card.locator('.one-set-cap').allTextContents(), ['Weight (kg)', 'Reps (target 8–12)']);
    await step('More weight'); await step('More reps'); await step('More reps'); await step('Less reps');
    assert.equal(await shown(), '42.5 | 9');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Less reps', 'focus stays on the button');
    await done.tap();
    assert.deepEqual((await sets())[0], [true, 42.5, 9]);
    assert.equal(await card.locator('h3').textContent(), 'Set 2 of 3');
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('one-set-done')), true, 'the next Done has the focus');
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), true, 'the rest starts');
    assert.match(await page.locator('.one-set-logged').textContent(), /^Logged: 42.5 × 9$/);

    /* 3. Undo reopens the set with its figures. A double tap on Done logs one set. */
    assert.match(await page.locator('#toast-region').textContent(), /Set 1 logged\s*Undo/);
    await page.locator('#toast-region button', { hasText:'Undo' }).tap();
    assert.deepEqual((await sets())[0], [false, 42.5, 9]); assert.equal(await card.locator('h3').textContent(), 'Set 1 of 3');
    await page.waitForTimeout(600);
    await page.evaluate(() => { window.testAPI.setTapGap = 500; });
    const box = await done.boundingBox(), x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.touchscreen.tap(x, y); await page.touchscreen.tap(x, y);
    assert.equal((await sets()).filter(s => s[0]).length, 1, 'one set from a double tap');
    await page.evaluate(() => { window.testAPI.setTapGap = 0; });

    /* 4. A tap on a figure opens the value strip; a pick fills the field and closes it, and Done logs. */
    assert.equal(await page.locator('.value-picker').count(), 0);
    await card.locator('input[id^="sr-"]').tap(); assert.equal(await page.locator('.value-picker').count(), 1);
    await page.getByRole('button', { name:'11 reps', exact:true }).tap();
    assert.equal(await page.locator('.value-picker').count(), 0);
    assert.deepEqual((await sets())[1], [false, 40, 11]); assert.equal(await shown(), '40 | 11');

    /* 5. The table for one exercise: same data, and the way back. The next exercise opens on the card. */
    await page.locator('#sets-view').tap();
    assert.equal(await table.count(), 3); assert.equal(await card.count(), 0);
    await page.locator('#sets-view').tap(); assert.equal(await card.count(), 1);
    await page.locator('#sets-view').tap(); await page.locator('#btn-next-ex').tap();
    assert.equal(await card.count(), 1); assert.equal(await page.locator('#workout-title').textContent(), 'Row');

    /* 6. Typed figures reach the button and the log; the last set moves on. */
    await page.evaluate(() => { window.testAPI.state.settings.valuePicker = false; window.testAPI.render(); });
    await card.locator('input[id^="sr-"]').fill('10'); assert.equal(await shown(), '40 | 10');
    for (let i = 0; i < 3; i++) await done.tap();
    assert.deepEqual(await sets(1), [[true, 40, 10], [true, 40, 8], [true, 40, 8]]);
    await page.evaluate(() => { window.testAPI.state.settings.valuePicker = true; });

    /* 7. Seconds, added load, effort and a warm-up. Effort is never filled in. */
    await begin([item('plank', { weight:null, repsMin:30, repsMax:45 })]);
    assert.equal(await shown(), '30'); await step('More seconds'); assert.equal(await shown(), '35');
    assert.equal(await card.locator('input').count(), 1, 'a timed set has no weight');
    await begin([item('dip', { weight:null })], 'rir');
    await step('More weight'); assert.equal(await shown(), '2.5 | 8 | –');
    assert.equal(await card.locator('input[id^="se-"]').inputValue(), '');
    await card.locator('input[id^="se-"]').tap(); await page.getByRole('button', { name:'RIR 2', exact:true }).tap();
    assert.equal((await sets())[0][0], false, 'the effort pick waits for Done'); assert.equal(await shown(), '2.5 | 8 | 2');
    await begin([item('squat')]);
    await step('Edit set 1'); await step('Mark as warm-up');
    assert.match(await card.locator('h3').textContent(), /warm-up/);

    await done.tap(); assert.equal(await card.locator('h3').textContent(), 'Set 2 of 3');

    /* 8. Unilateral exercises and supersets keep the table. */
    await begin([item('one')]); assert.equal(await card.count(), 0); assert.equal(await table.count(), 3); assert.equal(await page.locator('#sets-view').count(), 0);
    await begin([item('squat', { supersetOf:'s' }), item('row', { supersetOf:'s' })]);
    assert.equal(await card.count(), 0); assert.ok(await table.count() >= 3);

    /* 9. Nothing overflows sideways at 320 px, and the controls are at least 48 px. */
    await page.setViewportSize({ width:320, height:568 }); await begin([item('squat', { weight:142.5 })], 'rir');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(await card.locator('button').evaluateAll(all => all.filter(b => { const r = b.getBoundingClientRect(); return r.width < 47.5 || r.height < 47.5; }).map(b => b.outerHTML)), []);

    /* The large figures still fit: "142.5" is not cut off. */
    assert.deepEqual(await card.locator('input').evaluateAll(all => all.map(i => [getComputedStyle(i).fontSize, i.scrollWidth <= i.clientWidth])), [['28px', true], ['28px', true], ['28px', true]]);

    /* 10. The switch survives a reload. */
    await page.reload(); assert.equal(await page.evaluate(() => { window.testAPI.navigate('settings'); return document.querySelector('#sw-one-set').checked; }), true);
    assert.deepEqual(errors, []);
    console.log('one-set view: 10 parts passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
