// Pinned value picker in All sets. Choosing the final value logs the set and offers inline Undo.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('squat', 'Squat'), def('plank', 'Plank', { unit:'time', movementFamily:'core' }),
  def('db', 'Dumbbell Press', { category:'Push', movementFamily:'horizontal_push' }),
  def('dip', 'Dip', { category:'Push', unit:'bw', loadMode:'bodyweight_added', movementFamily:'vertical_push' }),
  def('one', 'Split Squat', { unilateral:true })];
const seq = (lo, hi, step) => Array.from({ length:Math.round((hi - lo) / step) + 1 }, (_, i) => String(Math.round((lo + i * step) * 100) / 100));
const warm = { type:'warmup', weight:40, reps:5, restSec:45 }, work = { type:'working', weight:80, repsMin:8, repsMax:10 };

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport:{ width:390, height:844 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, set setTapGap(v){ setTapGap = v; }, flushSave, get timer(){return timer}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.addInitScript(() => { localStorage.setItem('liftlog.v1.one-set-view','0'); localStorage.setItem('liftlog.v1.pin-picker','1'); });
    await page.goto('https://liftlog.test/');
    const begin = (items, effort = 'rir', autoRest = false) => page.evaluate(({ lib, items, effort, autoRest }) => {
      const t = window.testAPI;
      t.state.exercises = JSON.parse(JSON.stringify(lib)); t.state.workouts = []; t.state.activeWorkout = null;
      t.state.settings.autoRest = autoRest; t.state.settings.effortMetric = effort;
      t.state.routines = [{ id:'r', name:'Legs', items }];
      t.startRoutine('r'); t.navigate('today');
    }, { lib, items, effort, autoRest });
    const picker = () => page.evaluate(() => {
      const el = document.querySelector('#main .value-picker');
      if (!el) return null;
      const row = document.querySelector('#main .field.is-picking').closest('.set-row'), set = [...document.querySelectorAll('#main .set-row')].indexOf(row) + 1;
      return { set, label:el.getAttribute('aria-label'), cap:el.querySelector('.vp-cap').textContent,
        values:[...el.querySelectorAll('[data-action="pick-value"]')].map(b => b.textContent),
        target:[...el.querySelectorAll('.is-target')].map(b => b.textContent),
        pressed:[...el.querySelectorAll('[aria-pressed="true"]')].map(b => b.textContent) };
    });
    /* The value under the middle of the strip, as the strip opens. */
    const centred = () => page.evaluate(() => {
      const strip = document.querySelector('#main .vp-strip'), r = strip.getBoundingClientRect(), mid = r.left + r.width / 2;
      const b = [...strip.querySelectorAll('button')].find(x => { const q = x.getBoundingClientRect(); return q.left <= mid && q.right >= mid; });
      return b ? b.textContent : null;
    });
    const sets = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets
      .map(s => ({ done:!!s.completed, reps:s.reps ?? null, sec:s.durationSeconds ?? null, rir:s.rir ?? null })));
    const loads = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets.map(s => s.weight ?? s.addedWeight ?? null));
    const openLoad = (i = 0) => page.locator('#main .set-row:not(.is-done) input[id^="sw-"]').nth(i).click();
    const pick = (label) => page.getByRole('button', { name:label, exact:true }).click();

    /* 1. The picker starts on the first open set's count: 1 to 50 reps, opened on the middle of the target range 8 to 10. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }]);
    let p = await picker();
    assert.deepEqual(p, { set:1, label:'Set 1 reps', cap:'reps', values:seq(1, 50, 1), target:['8', '9', '10'], pressed:[] });
    assert.equal(await centred(), '8', 'the strip opens centred on the target');
    assert.equal(await page.locator('#main .vp-strip').evaluate(el => el.scrollWidth > el.clientWidth && getComputedStyle(el).overflowX), 'auto', 'the reps scroll sideways');
    assert.equal(await page.locator('#main .set-mark .side').count(), 0, 'a two-sided exercise shows no side letter');
    await page.locator('#main .vp-strip').evaluate(el => { el.scrollLeft = el.scrollWidth; });
    await pick('50 reps');
    assert.equal((await sets())[0].reps, 50, 'a value scrolled to is picked like any other');
    await page.locator('#sr-' + (await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[0].id))).click();
    assert.equal(await page.evaluate(() => { const strip = document.querySelector('#main .vp-strip'), r = strip.getBoundingClientRect();
      const q = strip.querySelector('[aria-pressed="true"]').getBoundingClientRect(); return q.left >= r.left - 0.5 && q.right <= r.right + 0.5; }), true,
      'the strip reopens with the set\u2019s own value in view, at the end of the strip');
    assert.equal(await page.locator('#main .value-picker').count(), 1, 'one picker at a time');
    /* Only the field the picker fills is marked, and the caption names it. */
    const tethered = () => page.evaluate(() => [...document.querySelectorAll('#main .field.is-picking input')].map(i => i.id.slice(0, 3)));
    assert.deepEqual(await tethered(), ['sr-'], 'the reps field is marked');
    assert.equal(await page.locator('#main .value-picker .vp-cap').evaluate(c => getComputedStyle(c).textTransform), 'uppercase', 'the caption reads REPS');
    assert.equal(await page.locator('#sr-' + (await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[0].id))).getAttribute('inputmode'), 'none', 'the count field keeps the keyboard closed');

    /* 2. "10, 2": reps fill, the RIR picker follows, and RIR logs the set 10 @ RIR 2. Undo reopens it on RIR. */
    await pick('10 reps');
    assert.equal((await sets())[0].reps, 10);
    p = await picker();
    assert.deepEqual([p.set, p.cap, p.values], [1, 'RIR', ['0', '1', '2', '3', '4', '5']], 'effort follows the count');
    assert.deepEqual(await tethered(), ['se-'], 'the mark moves to the RIR field');
    assert.equal(await page.evaluate(() => document.activeElement.className.includes('set-done-btn')), true, 'Done has the focus');
    const toastText = () => page.locator('.log-feedback').textContent();
    const undo = () => page.locator('.log-feedback button', { hasText:'Undo' }).click();
    await pick('RIR 1');
    assert.deepEqual((await sets())[0], { done:true, reps:10, sec:null, rir:1 }, 'the RIR tap logs the set');
    assert.equal(await toastText(), 'Set 1 loggedUndo', 'the toast names the set and offers Undo');
    p = await picker();
    assert.deepEqual([p.set, p.cap], [2, 'reps'], 'the next open set gets the count picker');
    await undo();
    assert.deepEqual((await sets())[0], { done:false, reps:10, sec:null, rir:1 }, 'Undo reopens the set with its figures');
    p = await picker();
    assert.deepEqual([p.set, p.cap, p.pressed], [1, 'RIR', ['1']], 'the picker reopens on RIR');
    await pick('RIR 2');
    assert.deepEqual((await sets())[0], { done:true, reps:10, sec:null, rir:2 }, '2 taps logged 10 @ RIR 2');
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
    assert.deepEqual([p.values, p.target, p.pressed], [seq(1, 50, 1), [], ['5']], 'a warm-up has no target');
    assert.equal(await centred(), '5', 'warm-up values centre on its 5 reps');
    await pick('5 reps');
    assert.deepEqual((await picker()).values, ['7', '7.5', '8', '8.5', '9', '9.5', '10']);

    /* 7. A timed set steps in 5 seconds to 2:00, then 15 to 10:00; the picker fits a 320 px screen. */
    await begin([{ id:'i0', exerciseId:'plank', sets:2, repsMin:30, repsMax:45 }], 'none');
    p = await picker();
    assert.deepEqual([p.cap, p.values, p.target], ['sec', seq(5, 120, 5).concat(seq(135, 600, 15)), ['30', '35', '40', '45']]);
    assert.equal(await centred(), '30');
    await pick('40 sec');
    assert.deepEqual((await sets())[0], { done:true, reps:null, sec:40, rir:null }, 'without effort tracking the count logs the set');
    assert.equal(await toastText(), 'Set 1 loggedUndo');
    assert.equal((await picker()).set, 2, 'and the picker moves to the next set');
    await page.locator('#main .set-row:not(.is-done) input[data-field="durationSeconds"]').click();
    await page.setViewportSize({ width:320, height:640 });
    const fit = () => page.evaluate(() => {
      const el = document.querySelector('#main .value-picker'), r = el.getBoundingClientRect(), strip = el.querySelector('.vp-strip').getBoundingClientRect();
      const type = el.querySelector('.vp-type').getBoundingClientRect(), btns = [...el.querySelectorAll('button')].map(b => b.getBoundingClientRect());
      return { inside:type.right <= r.right + 0.5 && strip.right <= type.left, width:Math.round(Math.min(...btns.map(b => b.width))), height:Math.min(...btns.map(b => b.height)) };
    });
    let f = await fit();
    assert.equal(f.inside, true, 'the strip ends before "…", which stays in the tray at 320 px');
    assert.ok(f.width >= 40 && f.height >= 40, 'scrolling values keep 40 px buttons: ' + JSON.stringify(f));
    await begin([{ id:'i0', exerciseId:'squat', sets:1, repsMin:8, repsMax:10, weight:80 }], 'rpe');
    await pick('9 reps');
    p = await picker();
    assert.equal(p.cap, 'RPE');
    assert.equal(await page.locator('#main .vp-strip').evaluate(el => el.scrollWidth <= el.clientWidth + 1), true, 'RPE fits without scrolling at 320 px');
    f = await fit();
    assert.ok(f.inside && f.width >= 24 && f.height >= 40, 'effort buttons stay tappable: ' + JSON.stringify(f));

    await page.setViewportSize({ width:390, height:844 });

    /* 8. Load: the Settings step (2.5 kg), from 0 to 25 steps above the current load. A pick writes this row only, since the rows below hold
       their planned load, then moves on to reps. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }]);
    await openLoad();
    p = await picker();
    assert.deepEqual([p.set, p.cap, p.values, p.pressed, p.target], [1, 'kg', seq(0, 142.5, 2.5), ['80'], []]);
    assert.equal(await centred(), '80');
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
    assert.deepEqual([p.values, p.pressed], [seq(0, 82.5, 2.5), ['20']], 'one dumbbell is 20 kg');
    await pick('22.5 kg');
    assert.deepEqual(await loads(), [45], 'the set stores the total of both');
    await begin([{ id:'i0', exerciseId:'dip', sets:1, repsMin:8, repsMax:10 }]);
    await openLoad();
    p = await picker();
    assert.deepEqual([p.cap, p.values], ['+kg', seq(0, 62.5, 2.5)], 'no load reaches 25 steps from 0');
    assert.equal(await page.locator('#main .vp-strip').evaluate(el => el.scrollLeft), 0, 'and opens at the start');
    await pick('5 +kg');
    assert.deepEqual(await loads(), [5]);

    /* 10. Done applies the RIR target only to the logged set. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80, targetRir:2 }]);
    assert.deepEqual((await picker()).pressed, [], 'nothing pressed before a pick');
    await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
    await page.getByRole('button', { name:'Add set to Squat' }).click();
    assert.deepEqual((await sets()).map(s => [s.done, s.reps, s.rir]), [[true, 8, 2], [false, null, null], [false, null, null]],
      'Done records the targets and leaves unlogged sets blank');

    assert.deepEqual(errors, []);
    /* 11. A load between steps is on the strip too. */
    await begin([{ id:'i0', exerciseId:'squat', sets:1, repsMin:8, repsMax:10, weight:81 }]);
    await openLoad();
    p = await picker();
    assert.deepEqual([p.values.slice(31, 35), p.pressed], [['77.5', '80', '81', '82.5'], ['81']]);
    assert.equal(await centred(), '81');


    /* 12. RIR on the last set logs it and moves to the next exercise. Undo comes back to the set and stops its rest. */
    await begin([{ id:'i0', exerciseId:'squat', sets:1, repsMin:8, repsMax:10, weight:80 },
      { id:'i1', exerciseId:'dip', sets:1, repsMin:8, repsMax:10 }], 'rir', true);
    await pick('9 reps');
    await pick('RIR 3');
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.currentExerciseIndex), 1, 'the last set moves on to Dip');
    await page.locator('.log-feedback button', { hasText:'Undo' }).click();
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.currentExerciseIndex), 0, 'Undo returns to Squat');
    assert.deepEqual((await sets())[0], { done:false, reps:9, sec:null, rir:3 });
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), false, 'the rest clock is stopped');
    await pick('RIR 3');
    assert.equal((await sets())[0].done, true, 'the set logs again');

    /* 13. A set with a rest from autoRest: Undo stops the clock the log started, and the next log starts it again. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }], 'rir', true);
    await pick('8 reps');
    await pick('RIR 2');
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), true, 'the log starts the rest');
    await undo();
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), false, 'Undo stops it');
    await pick('RIR 2');
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), true, 'logging again starts it');

    /* 14. RIR picked before any count waits for the count, which the done box would otherwise fill from the plan. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }]);
    const first = await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[0].id);
    await page.locator('#se-' + first).click();
    await pick('RIR 2');
    assert.deepEqual((await sets())[0], { done:false, reps:null, sec:null, rir:2 }, 'no count, no log');
    assert.equal((await picker()).cap, 'reps', 'the picker asks for the count');
    await pick('8 reps');
    p = await picker();
    assert.deepEqual([p.cap, p.pressed], ['RIR', ['2']]);
    await pick('RIR 2');
    assert.equal((await sets())[0].done, true);

    /* 15. One side at a time: RIR waits for the first side, then logs the set once that side is in. */
    await begin([{ id:'i0', exerciseId:'one', sets:2, repsMin:8, repsMax:10, weight:20 }]);
    await pick('8 reps');
    await pick('RIR 2');
    assert.deepEqual((await sets())[0], { done:false, reps:8, sec:null, rir:2 }, 'the first side is not logged by a pick');
    await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
    assert.equal((await sets())[0].done, false, 'the box logged the first side');
    await page.locator('#se-' + (await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[0].sets[0].id))).click();
    await pick('RIR 1');
    assert.deepEqual((await sets())[0], { done:true, reps:8, sec:null, rir:1 }, 'with the first side in, RIR logs the set');
    assert.deepEqual(errors, []);

    /* 12. The picker sits above the rest timer, and beside it on a phone on its side: the set rows touch, the bar stays on screen and the page still scrolls clear of it. */
    for (const [width, height] of [[343, 667], [390, 844], [667, 375], [1100, 800]]){
      await page.setViewportSize({ width, height });
      await begin([{ id:'i0', exerciseId:'squat', sets:5, repsMin:8, repsMax:10, weight:80 }]);
      await page.waitForFunction(() => Math.abs(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--action-h')) - document.querySelector('#timer-panel').getBoundingClientRect().height) <= 1);
      const at = await page.evaluate(() => {
        const box = q => document.querySelector(q).getBoundingClientRect(), rows = [...document.querySelectorAll('#main .set-row')].map(r => r.getBoundingClientRect());
        const pick = box('#timer-panel .value-picker'), bar = box('#timer-panel');
        const out = { gap:Math.max(...rows.slice(1).map((r, i) => r.top - rows[i].bottom)), above:innerHeight < 550 ? pick.right <= box('.ab-rows').left && bar.height < innerHeight * 0.4 : pick.bottom <= box('#timer-toggle').top, low:bar.bottom <= innerHeight + 1, wide:document.documentElement.scrollWidth <= innerWidth };
        window.scrollTo(0, document.body.scrollHeight);
        out.clear = document.querySelector('.sets-foot').getBoundingClientRect().bottom <= document.querySelector('#timer-panel').getBoundingClientRect().top;
        window.scrollTo(0, 0);
        return out;
      });
      assert.ok(at.gap <= 1, 'the picker does not part the set rows at ' + width + ' px: ' + at.gap);
      assert.deepEqual([at.above, at.low, at.wide, at.clear], [true, true, true, true], 'the picker has its place by the timer at ' + width + ' px');
    }
    await page.setViewportSize({ width:390, height:844 });

    /* 13. The picker stays put when it logs a set, so a double tap on the last value does not fill the next set. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }], 'none');
    await page.evaluate(() => { window.testAPI.setTapGap = 500; });
    const nine = await page.getByRole('button', { name:'9 reps', exact:true }).boundingBox();
    const tap = () => page.mouse.click(nine.x + nine.width / 2, nine.y + nine.height / 2);
    await tap(); await tap();
    assert.deepEqual((await sets()).map(s => [s.done, s.reps]), [[true, 9], [false, null]], 'a double tap logs one set');
    await page.waitForTimeout(550); await tap();
    assert.deepEqual((await sets()).map(s => s.done), [true, true], 'a later tap logs the next set');
    await page.evaluate(() => { window.testAPI.setTapGap = 0; });

    /* 14. Settings turns the picker off: the fields open the number pad, and Done logs the set. The choice is saved. */
    await begin([{ id:'i0', exerciseId:'squat', sets:2, repsMin:8, repsMax:10, weight:80 }]);
    await page.evaluate(() => window.testAPI.navigate('settings'));
    assert.equal(await page.locator('#sw-picker').isChecked(), true, 'on by default');
    await page.locator('label[for="sw-picker"]').click();
    assert.equal(await page.locator('#toast-region .toast').last().textContent(), 'Value picker off');
    await page.evaluate(() => { window.testAPI.flushSave(); });
    await page.reload();
    await page.evaluate(() => window.testAPI.navigate('today'));
    assert.equal(await page.locator('#main .value-picker, #main .is-picking').count(), 0, 'no picker and no marked field');
    assert.deepEqual(await page.locator('#main .set-row').first().locator('input').evaluateAll(all => all.map(i => i.inputMode)), ['decimal', 'numeric', 'decimal']);
    await page.locator('#main input[id^="sr-"]').first().click(); await page.keyboard.type('9');
    await page.locator('#main input[id^="se-"]').first().click(); await page.keyboard.type('2');
    assert.deepEqual((await sets())[0], { done:false, reps:9, sec:null, rir:2 }, 'typing fills the set');
    await page.locator('#main .set-done-btn').first().click();
    assert.deepEqual((await sets())[0], { done:true, reps:9, sec:null, rir:2 }, 'Done logs it');
    await page.evaluate(() => window.testAPI.navigate('settings'));
    await page.locator('label[for="sw-picker"]').click();
    await page.evaluate(() => window.testAPI.navigate('today'));
    assert.equal((await picker()).set, 2, 'and on again');
    assert.deepEqual(errors, []);
    /* 15. A set logged with the phone keyboard open redraws the picker while it is hidden. It still opens on the target. */
    const phone = await (await browser.newContext({ viewport:{ width:360, height:700 }, isMobile:true, hasTouch:true })).newPage();
    phone.on('pageerror', e => errors.push(e.message));
    await phone.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await phone.addInitScript(() => { localStorage.setItem('liftlog.v1.one-set-view','0'); localStorage.setItem('liftlog.v1.pin-picker','1'); });
    await phone.goto('https://liftlog.test/');
    await phone.evaluate(lib => {
      const t = window.testAPI; t.state.exercises = lib; t.state.workouts = []; t.state.settings.effortMetric = 'none';
      t.state.routines = [{ id:'r', name:'Legs', items:[{ id:'i0', exerciseId:'squat', sets:3, repsMin:8, repsMax:12, weight:80 }] }];
      t.startRoutine('r'); t.navigate('today');
    }, lib);
    const inView = () => phone.evaluate(() => { const s = document.querySelector('#main .vp-strip'), r = s.getBoundingClientRect();
      const b = s.querySelector('[data-centre]').getBoundingClientRect(); return r.width > 0 && Math.abs((b.left + b.right) / 2 - (r.left + r.right) / 2) < 2; });
    assert.equal(await inView(), true);
    const keyboard = open => phone.evaluate(open => { Object.defineProperty(visualViewport, 'height', { configurable:true, get:() => innerHeight - (open ? 280 : 0) }); visualViewport.dispatchEvent(new Event('resize')); }, open);
    await phone.locator('#main .vp-type').tap(); await phone.keyboard.type('9'); await keyboard(true);
    assert.equal(await phone.locator('#timer-panel').isVisible(), false, 'the keyboard hides the bar');
    await phone.locator('#main .set-done-btn').first().tap();
    await keyboard(false);
    await phone.locator('#timer-panel').waitFor(); await phone.waitForTimeout(100);
    assert.equal(await inView(), true, 'the next set opens on its target of 8 to 12');
    assert.deepEqual(errors, []);
    console.log('value picker: 15 parts passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
