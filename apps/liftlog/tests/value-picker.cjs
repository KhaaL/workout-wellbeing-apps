// Value picker: the open set row picks load, reps and effort from a row of buttons, so "10, 2, Done" logs a set in 3 taps without the phone keyboard. Effort is never filled for you. node apps/liftlog/tests/value-picker.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('squat', 'Squat'), def('plank', 'Plank', { unit:'time', movementFamily:'core' }),
  def('db', 'Dumbbell Press', { category:'Push', movementFamily:'horizontal_push' }),
  def('dip', 'Dip', { category:'Push', unit:'bw', loadMode:'bodyweight_added', movementFamily:'vertical_push' })];
const warm = { type:'warmup', weight:40, reps:5, restSec:45 }, work = { type:'working', weight:80, repsMin:8, repsMax:10 };

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport:{ width:390, height:844 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const begin = (items, effort = 'rir') => page.evaluate(({ lib, items, effort }) => {
      const t = window.testAPI;
      t.state.exercises = JSON.parse(JSON.stringify(lib)); t.state.workouts = []; t.state.activeWorkout = null;
      t.state.settings.autoRest = false; t.state.settings.effortMetric = effort;
      t.state.routines = [{ id:'r', name:'Legs', items }];
      t.startRoutine('r'); t.navigate('today');
    }, { lib, items, effort });
    const picker = () => page.evaluate(() => {
      const el = document.querySelector('#main .value-picker');
      if (!el) return null;
      const row = el.previousElementSibling, set = [...document.querySelectorAll('#main .set-row')].indexOf(row) + 1;
      return { set, label:el.getAttribute('aria-label'), cap:el.querySelector('.vp-cap').textContent,
        values:[...el.querySelectorAll('[data-action="pick-value"]')].map(b => b.textContent),
        target:[...el.querySelectorAll('.is-target')].map(b => b.textContent),
        pressed:[...el.querySelectorAll('[aria-pressed="true"]')].map(b => b.textContent) };
    });
    const sets = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets
      .map(s => ({ done:!!s.completed, reps:s.reps ?? null, sec:s.durationSeconds ?? null, rir:s.rir ?? null })));
    const loads = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets.map(s => s.weight ?? s.addedWeight ?? null));
    const openLoad = (i = 0) => page.locator('#main .set-row:not(.is-done) input[id^="sw-"]').nth(i).click();
    const pick = (label) => page.getByRole('button', { name:label, exact:true }).click();

    /* 1. The picker sits under the first open set at its count: the target range 8 to 10, widened by 2 each way. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }]);
    let p = await picker();
    assert.deepEqual(p, { set:1, label:'Set 1 reps', cap:'reps', values:['6', '7', '8', '9', '10', '11', '12'], target:['8', '9', '10'], pressed:[] });
    assert.equal(await page.locator('#main .value-picker').count(), 1, 'one picker at a time');
    /* The tray hangs from the field it fills: only that field's label carries the pointer, and the caption names it. */
    const tethered = () => page.evaluate(() => [...document.querySelectorAll('#main .field.is-picking input')].map(i => i.id.slice(0, 3)));
    assert.deepEqual(await tethered(), ['sr-'], 'the pointer sits under the reps field');
    assert.equal(await page.locator('#main .value-picker .vp-cap').evaluate(c => getComputedStyle(c).textTransform), 'uppercase', 'the caption reads REPS');
    assert.equal(await page.locator('#sr-' + (await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[0].id))).getAttribute('inputmode'), 'none', 'the count field keeps the keyboard closed');

    /* 2. "10, 2, Done": reps fill, the RIR picker follows, RIR closes it, Done logs 10 @ RIR 2. */
    await pick('10 reps');
    assert.equal((await sets())[0].reps, 10);
    p = await picker();
    assert.deepEqual([p.set, p.cap, p.values], [1, 'RIR', ['0', '1', '2', '3', '4', '5']], 'effort follows the count');
    assert.deepEqual(await tethered(), ['se-'], 'the pointer moves to the RIR field');
    assert.equal(await page.evaluate(() => document.activeElement.className.includes('set-done-btn')), true, 'Done has the focus');
    await pick('RIR 2');
    assert.equal((await sets())[0].rir, 2);
    assert.equal(await picker(), null, 'picking effort closes the picker');
    await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
    assert.deepEqual((await sets())[0], { done:true, reps:10, sec:null, rir:2 }, '3 taps logged 10 @ RIR 2');
    p = await picker();
    assert.deepEqual([p.set, p.cap], [2, 'reps'], 'the next open set gets the count picker');

    /* 3. Tapping a field opens the picker for that field; the set's value shows pressed. */
    const id2 = await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[1].id);
    await pick('9 reps');
    assert.equal((await picker()).cap, 'RIR');
    await page.locator('#sr-' + id2).click();
    p = await picker();
    assert.deepEqual([p.cap, p.pressed], ['reps', ['9']], 'the count field reopens the count picker');
    await page.locator('#se-' + id2).click();
    assert.equal((await picker()).cap, 'RIR', 'the effort field opens the effort picker');

    /* 4. "…" hands the field to the keyboard, and typing still writes the set. */
    await page.locator('#sr-' + id2).click();
    await page.getByRole('button', { name:'Type set 2 reps' }).click();
    const typed = await page.evaluate(() => ({ id:document.activeElement.id, mode:document.activeElement.inputMode }));
    assert.deepEqual(typed, { id:'sr-' + id2, mode:'numeric' });
    await page.keyboard.type('11');
    assert.equal((await sets())[1].reps, 11, 'typing writes the set');

    /* 5. The set editor keeps its keyboard fields. */
    await page.getByRole('button', { name:'Edit set 2' }).click();
    const modes = await page.evaluate(() => [...document.querySelectorAll('dialog[open] input[type="number"]')].map(i => i.getAttribute('inputmode')));
    assert.ok(modes.length >= 2 && !modes.includes('none'), 'editor inputs open the keyboard: ' + modes);
    await page.keyboard.press('Escape');

    /* 6. A warm-up has no target: values centre on its own reps. RPE offers 7 to 10 in halves. */
    await begin([{ id:'i0', exerciseId:'squat', sets:1, repsMin:8, repsMax:10, weight:80, setPlan:[warm, work] }], 'rpe');
    p = await picker();
    assert.deepEqual([p.values, p.target, p.pressed], [['3', '4', '5', '6', '7'], [], ['5']], 'warm-up values centre on 5 reps');
    await pick('5 reps');
    assert.deepEqual((await picker()).values, ['7', '7.5', '8', '8.5', '9', '9.5', '10']);

    /* 7. A timed set steps in 5 seconds; the picker fits a 320 px screen. */
    await begin([{ id:'i0', exerciseId:'plank', sets:1, repsMin:30, repsMax:45 }], 'none');
    p = await picker();
    assert.deepEqual([p.cap, p.values, p.target], ['sec', ['20', '25', '30', '35', '40', '45', '50'], ['30', '35', '40', '45']]);
    await pick('40 sec');
    assert.equal((await sets())[0].sec, 40);
    assert.equal(await picker(), null, 'without effort tracking the count closes the picker');
    await page.locator('#main .set-row:not(.is-done) input[data-field="durationSeconds"]').click();
    await page.setViewportSize({ width:320, height:640 });
    const fit = await page.evaluate(() => {
      const el = document.querySelector('#main .value-picker'), r = el.getBoundingClientRect();
      const btns = [...el.querySelectorAll('button')].map(b => b.getBoundingClientRect());
      return { right:Math.max(...btns.map(b => b.right)) <= r.right + 0.5, width:Math.min(...btns.map(b => b.width)), height:Math.min(...btns.map(b => b.height)) };
    });
    assert.equal(fit.right, true, 'no button overflows at 320 px');
    assert.ok(fit.width >= 24 && fit.height >= 40, 'buttons stay tappable: ' + JSON.stringify(fit));

    await page.setViewportSize({ width:390, height:844 });

    /* 8. Load: the Settings step (2.5 kg), two steps each way. A pick writes this row only, since the rows below hold
       their planned load, then moves on to reps. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }]);
    await openLoad();
    p = await picker();
    assert.deepEqual([p.set, p.cap, p.values, p.pressed, p.target], [1, 'kg', ['75', '77.5', '80', '82.5', '85'], ['80'], []]);
    await pick('82.5 kg');
    assert.deepEqual(await loads(), [82.5, 80], 'a planned load below is kept, as when typed');
    assert.equal((await picker()).cap, 'reps', 'the load moves on to the count');
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout.exercises[0].sets[1].weight = null; t.render(); });
    await openLoad();
    await pick('85 kg');
    assert.deepEqual(await loads(), [85, 85], 'an empty row below takes the load, as when typed');

    /* 9. Two dumbbells: the row shows and picks one, the set stores both. Bodyweight picks added load from 0. */
    await begin([{ id:'i0', exerciseId:'db', sets:1, repsMin:8, repsMax:10, weight:40, implementCount:2 }]);
    await openLoad();
    p = await picker();
    assert.deepEqual([p.values, p.pressed], [['15', '17.5', '20', '22.5', '25'], ['20']], 'one dumbbell is 20 kg');
    await pick('22.5 kg');
    assert.deepEqual(await loads(), [45], 'the set stores the total of both');
    await begin([{ id:'i0', exerciseId:'dip', sets:1, repsMin:8, repsMax:10 }]);
    await openLoad();
    p = await picker();
    assert.deepEqual([p.cap, p.values], ['+kg', ['0', '2.5', '5', '7.5', '10']], 'no load starts the row at 0');
    await pick('5 +kg');
    assert.deepEqual(await loads(), [5]);

    /* 10. RIR is never filled for you: not by Done, not from the plan's target, not into an added set. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80, targetRir:2 }]);
    assert.deepEqual((await picker()).pressed, [], 'nothing pressed before a pick');
    await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
    await page.getByRole('button', { name:'Add set to Squat' }).click();
    assert.deepEqual((await sets()).map(s => [s.done, s.reps, s.rir]), [[true, 8, null], [false, null, null], [false, null, null]],
      'Done fills the count and leaves RIR empty; an added set has no RIR');

    assert.deepEqual(errors, []);
    console.log('value picker: 10 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
