// One-set view shows the next set with plus, minus and Done. The layout preference survives reload.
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
      s.routines = [{ id:'r', name:'Day', items }]; t.setTapGap = 0; t.startRoutine('r');
      /* the question Done asks during a rest has its own checks in mobile-workout.cjs */
      s.activeWorkout.skipRestWarning = true; t.navigate('today');
    }, { lib, items, effort });
    const sets = (i = 0) => page.evaluate(i => window.testAPI.state.activeWorkout.exercises[i].sets.map(s => [!!s.completed, s.weight ?? s.addedWeight ?? null, s.reps ?? s.durationSeconds ?? null]), i);
    const card = page.locator('#main .one-set'), done = page.locator('#main .one-set-done'), table = page.locator('#main .set-row');
    const step = name => page.getByRole('button', { name, exact:true }).tap();
    /* What the card shows: each field's value, or the placeholder that stands for it. */
    const shown = () => card.locator('input').evaluateAll(all => all.map(i => i.value || i.placeholder).join(' | '));

    /* 1. On by default on a new touch device. The switch is stored on the device and stays out of saved data. */
    await begin([item('squat'), item('row')]);
    assert.equal(await card.count(), 1); assert.equal(await table.count(), 0);
    await page.evaluate(() => window.testAPI.navigate('settings'));
    const flip = page.locator('#sw-one-set'); assert.equal(await flip.isChecked(), true);
    await flip.check();
    assert.equal(await page.evaluate(() => localStorage.getItem('liftlog.v1.one-set-view')), '1');
    assert.equal(await page.evaluate(() => { window.testAPI.flushSave(); return /oneSet/i.test(JSON.stringify(window.testAPI.state)); }), false);

    /* 2. The card shows one set, and an untouched count is the one Done logs: the bottom of the target until a count is entered. */
    await page.evaluate(() => window.testAPI.navigate('today'));
    assert.equal(await card.count(), 1); assert.equal(await table.count(), 0);
    assert.equal(await card.locator('h3').textContent(), 'Set 1 of 3'); assert.equal(await shown(), '40 | 8');
    assert.equal(await done.textContent(), 'Done');
    assert.deepEqual(await card.locator('.one-set-cap').allTextContents(), ['Weight (kg)', 'Reps 8–12']);
    await step('More weight'); await step('More reps'); await step('More reps'); await step('Less reps');
    assert.equal(await shown(), '42.5 | 9');
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Less reps', 'focus stays on the button');
    await done.tap();
    assert.deepEqual((await sets())[0], [true, 42.5, 9]);
    assert.equal(await card.locator('h3').textContent(), 'Set 2 of 3');
    assert.equal(await page.evaluate(() => document.activeElement.classList.contains('one-set-done')), true, 'the next Done has the focus');
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), true, 'the rest starts');
    assert.match(await page.locator('.log-feedback').textContent(), /42.5 kg × 9/);

    /* 3. Undo reopens the set with its figures. A double tap on Done logs one set. */
    assert.match(await page.locator('.log-feedback').textContent(), /Set 1 logged.*Undo/);
    await page.locator('.log-feedback button', { hasText:'Undo' }).tap();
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
    assert.equal(await table.count(), 3); await page.locator('#sets-view').tap();
    assert.equal(await card.count(), 1); assert.equal(await page.locator('#workout-title').textContent(), 'Row');

    /* 6. Typed figures reach the button and the log; the last set moves on. */
    await page.evaluate(() => { window.testAPI.state.settings.valuePicker = false; window.testAPI.render(); });
    await card.locator('input[id^="sr-"]').fill('10'); assert.equal(await shown(), '40 | 10');
    for (let i = 0; i < 3; i++) await done.tap();
    assert.deepEqual(await sets(1), [[true, 40, 10], [true, 40, 8], [true, 40, 8]]);
    await page.evaluate(() => { window.testAPI.state.settings.valuePicker = true; });

    /* 6b. A count outside the target range colors its border: short in warning, past the top in success. */
    await begin([item('squat')]);
    const mark = (part = 'borderTopColor') => page.locator('#main input[id^="sr-"]').first().evaluate((el, part) => {
      el.getAnimations().forEach(a => a.finish()); /* the border color fades in */
      const probe = document.body.appendChild(document.createElement('i')), color = v => { probe.style.color = 'var(' + v + ')'; return getComputedStyle(probe).color; };
      const shown = getComputedStyle(el)[part], found = ['--warning', '--success'].find(v => color(v) === shown) || 'none';
      probe.remove(); return found;
    }, part);
    assert.equal(await mark(), 'none');
    await step('Less reps'); assert.equal(await shown(), '40 | 7'); assert.equal(await mark(), '--warning');
    await step('More reps'); assert.equal(await mark(), 'none');
    for (let i = 0; i < 4; i++) await step('More reps');
    assert.equal(await shown(), '40 | 12'); assert.equal(await mark(), 'none');
    await step('More reps'); assert.equal(await mark(), '--success');
    await page.evaluate(() => { window.testAPI.state.settings.valuePicker = false; window.testAPI.render(); });
    await card.locator('input[id^="sr-"]').fill('6'); await page.keyboard.press('Tab'); assert.equal(await mark(), '--warning', 'a typed count is marked');
    /* The table colors the number as well as the border. */
    const both = async () => [await mark(), await mark('color')], first = table.first().locator('input[id^="sr-"]');
    await page.locator('#sets-view').tap(); assert.deepEqual(await both(), ['--warning', '--warning']);
    await first.fill('10'); await page.keyboard.press('Tab'); assert.deepEqual(await both(), ['none', 'none']);
    await first.fill('13'); await page.keyboard.press('Tab'); assert.deepEqual(await both(), ['--success', '--success']);
    await page.locator('#sets-view').tap(); assert.equal(await card.count(), 1);
    await page.evaluate(() => { window.testAPI.state.settings.valuePicker = true; });

    /* 7. Seconds, added load, effort and a warm-up. Effort is never filled in. */
    await begin([item('plank', { weight:null, repsMin:30, repsMax:45 })]);
    assert.equal(await shown(), '30'); await step('More seconds'); assert.equal(await shown(), '35');
    assert.equal(await card.locator('input').count(), 1, 'a timed set has no weight');
    await begin([item('squat', { targetRir:2 })]);
    assert.equal(await shown(), '40 | 8 | 2');
    const effort = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets.map(s => s.rir ?? null));
    assert.deepEqual(await effort(), [null, null, null]);
    await done.tap();
    assert.deepEqual(await effort(), [2, null, null]);
    await step('More RIR'); assert.equal(await shown(), '40 | 8 | 3');
    for (let i = 0; i < 4; i++) await step('Less RIR');
    await done.tap();
    assert.deepEqual(await effort(), [2, 0, null]);
    await begin([item('squat', { targetRir:10 })]);
    await step('More RIR'); assert.equal(await shown(), '40 | 8 | 10');
    await begin([item('dip', { weight:null })], 'rir');
    await step('More weight'); assert.equal(await shown(), '2.5 | 8 | –');
    assert.equal(await card.locator('input[id^="se-"]').inputValue(), '');
    await card.locator('input[id^="se-"]').tap(); await page.getByRole('button', { name:'RIR 2', exact:true }).tap();
    assert.equal((await sets())[0][0], false, 'the effort pick waits for Done'); assert.equal(await shown(), '2.5 | 8 | 2');
    await begin([item('squat')]);
    await step('Edit set 1'); await step('Mark as warm-up');
    assert.match(await card.locator('h3').textContent(), /warm-up/);
    assert.equal(await card.locator('.one-set-range').count(), 0, 'a warm-up has no target range');

    await done.tap(); assert.equal(await card.locator('h3').textContent(), 'Set 2 of 3');

    /* 8a. A unilateral set takes one Done per side, each with its own Undo; figures typed in between stay. */
    const heading = () => card.locator('h3').textContent(), undo = () => page.locator('.log-feedback button', { hasText:'Undo' }).tap();
    const half = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[0].firstSide ?? null);
    await begin([item('one')]);
    assert.equal(await heading(), 'Set 1 of 3 · Left'); assert.equal(await done.textContent(), 'Done left');
    await done.tap();
    assert.equal(await heading(), 'Set 1 of 3 · Right'); assert.equal(await done.textContent(), 'Done right');
    assert.equal(await half(), 'left'); assert.equal((await sets())[0][0], false);
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), true, 'the left side rests');
    assert.match(await page.locator('.log-feedback').textContent(), /Set 1 · left side logged/);
    await step('More reps'); await undo();
    assert.equal(await half(), null); assert.equal(await heading(), 'Set 1 of 3 · Left'); assert.equal(await shown(), '40 | 9');
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), false, 'its rest is taken back');
    await done.tap(); await done.tap();
    assert.deepEqual((await sets())[0], [true, 40, 9]); assert.equal(await heading(), 'Set 2 of 3 · Left');
    await undo(); assert.equal(await heading(), 'Set 1 of 3 · Right', 'undo of the set keeps the first side');
    await page.evaluate(() => { window.testAPI.setTapGap = 500; }); await page.waitForTimeout(600);
    await done.tap(); await page.waitForTimeout(600);
    const at = await done.boundingBox();
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
    assert.equal(await heading(), 'Set 2 of 3 · Right', 'a double tap logs one side');
    await page.evaluate(() => { window.testAPI.setTapGap = 0; });

    /* 8b. In a superset Done hands over to the partner, the line names it, and a tap on the line switches early. */
    const title = () => page.locator('#workout-title').textContent(), partner = page.locator('.next-up');
    await begin([item('squat', { sets:2, supersetOf:'s' }), item('row', { sets:1, supersetOf:'s' })]);
    assert.match(await partner.textContent(), /B · Row/);
    await done.tap(); assert.equal(await title(), 'Row'); assert.match(await partner.textContent(), /A · Squat/);
    await undo(); assert.equal(await title(), 'Squat'); assert.equal(await heading(), 'Set 1 of 2');
    await partner.tap(); assert.equal(await title(), 'Squat'); await step('Start now'); assert.equal(await title(), 'Row'); assert.equal((await sets())[0][0], false, 'switching logs nothing');
    await done.tap(); assert.equal(await title(), 'Squat'); assert.equal(await partner.count(), 0, 'no partner line once the partner is finished');
    await done.tap(); await done.tap(); assert.equal((await sets()).every(s => s[0]), true);

    /* 8c. A unilateral exercise in a superset logs both sides before it hands over. */
    await begin([item('one', { supersetOf:'s' }), item('row', { supersetOf:'s' })]);
    await done.tap(); assert.equal(await title(), 'Split Squat (R), right side next'); await done.tap(); assert.equal(await title(), 'Row');

    /* 9. Nothing overflows sideways at 320 px, and the controls are at least 48 px. */
    await page.setViewportSize({ width:320, height:568 }); await begin([item('squat', { weight:142.5 })], 'rir');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(await card.locator('button').evaluateAll(all => all.filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.width < 47.5 || r.height < 47.5) && !b.matches('.how-to,.one-set-info'); }).map(b => b.outerHTML)), []);

    /* The large figures still fit: "142.5" is not cut off. */
    assert.deepEqual(await card.locator('input').evaluateAll(all => all.map(i => [getComputedStyle(i).fontSize, i.scrollWidth <= i.clientWidth])), [['28px', true], ['28px', true], ['28px', true]]);

    /* A three-digit range of seconds stays on one line in its column. */
    await begin([item('plank', { weight:null, repsMin:120, repsMax:180 })]);
    assert.deepEqual(await card.locator('.one-set-range').evaluate(el => [el.textContent, el.scrollWidth <= el.clientWidth, el.getClientRects()[0].height < 20]), ['120–180', true, true]);

    /* 10. The card fits one screen with every optional part present, at each size, with the picker closed and open. */
    const full = { url:'https://example.com/a', instructions:'Brace.', notes:'Controlled reps, elbows close to the body, and a slow way down on every single repetition.' };
    for (const [width, height, kind] of [[390, 844], [390, 664], [360, 640], [375, 553], [320, 568], [320, 454], [844, 390], [667, 331]].flatMap(size => [[...size, 'plain'], [...size, 'superset'], [...size, 'unilateral']])){
      await page.setViewportSize({ width, height });
      await begin([item('squat', { weight:142.5, ...(kind === 'superset' && { supersetOf:'s' }) }), item('row', kind === 'superset' ? { supersetOf:'s' } : {})], 'rir');
      if (kind === 'unilateral') await page.evaluate(() => { window.testAPI.state.exercises[0].unilateral = true; window.testAPI.state.activeWorkout.exercises[0].unilateral = true; });
      await page.evaluate(full => { const t = window.testAPI, s = t.state, at = Date.now() - 3 * 864e5; Object.assign(s.exercises[0], full); s.activeWorkout.exercises[0].notes = full.notes;
        s.workouts = [1, 2, 3].map(n => ({ id:'w' + n, routineName:'Day', startedAt:at - n * 2 * 864e5, finishedAt:at - n * 2 * 864e5 + 36e5, notes:'', exercises:[{ exerciseId:'squat', name:'Squat', category:'Legs', unit:'kg', loadMode:'total',
          targetRepsMin:8, targetRepsMax:12, sets:[1, 2, 3].map(i => ({ id:'h' + n + i, weight:140, reps:12, rir:2, unit:'kg', completed:true })) }] })); t.render(); }, full);
      const fits = async when => {
        await page.waitForTimeout(80);
        const got = await page.evaluate(() => { const d = document.documentElement, q = s => document.querySelector(s).getBoundingClientRect(), hit = q('.one-set-done');
          return { over:d.scrollHeight - d.clientHeight, side:d.scrollWidth - d.clientWidth, clear:hit.height >= 43.5 && hit.bottom <= q('.actionbar').top,
            onTop:!!document.elementFromPoint(hit.left + hit.width / 2, hit.top + hit.height / 2).closest('.one-set-done') }; });
        assert.deepEqual(got, { over:0, side:0, clear:true, onTop:true }, width + 'x' + height + ' ' + kind + ' ' + when);
      };
      await fits('first set'); await card.locator('input[id^="sr-"]').tap(); await fits('picker open');
      await page.getByRole('button', { name:'9 reps', exact:true }).tap(); await done.tap(); await fits('a set logged, with inline Undo');
      assert.ok(await page.locator('.log-feedback button').evaluate(button => {
        const r = button.getBoundingClientRect();
        return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('button') === button &&
          [...document.querySelectorAll('.one-set-step')].every(step => {
            const b = step.getBoundingClientRect();
            return b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom;
          });
      }), 'Undo stays clear of the steppers at ' + width + 'x' + height);
      if (kind !== 'plain'){ await done.tap(); await fits('both rests running'); }
    }

    /* 11. The note and the load suggestion are one line each; a tap opens the table, which spells them out. */
    await page.setViewportSize({ width:390, height:844 }); await page.waitForTimeout(80);
    assert.match(await card.locator('.one-set-info').textContent(), /Last time 140 × 12.*Load suggestion.*Controlled reps/);
    await card.locator('.one-set-info').tap();
    assert.equal(await table.count(), 3); assert.equal(await page.locator('#main .load-cue').count(), 1); assert.equal(await page.locator('#main .ex-notes').count(), 1);
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('one-set-on')), false);

    /* 12. The switch survives a reload. */
    await page.reload(); assert.equal(await page.evaluate(() => { window.testAPI.navigate('settings'); return document.querySelector('#sw-one-set').checked; }), true);
    assert.deepEqual(errors, []);
    console.log('one-set view: 12 parts passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
