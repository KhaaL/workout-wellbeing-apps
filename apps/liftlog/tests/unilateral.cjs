// One side at a time (in a superset: both sides, then the partner): Done logs the first side and starts that side's rest, a half-filled box waits for the other side, which logs the set. node apps/liftlog/tests/unilateral.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('rdl', 'SL RDL', { unilateral:true, restSeconds:75, movementFamily:'hinge' }), def('row', 'Seated Row', { category:'Pull', movementFamily:'horizontal_pull' }),
  def('press', 'Leg Press')];
const warm = { type:'warmup', weight:20, reps:8, restSec:45 }, work = { type:'working', weight:60, repsMin:8, repsMax:10 };

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport:{ width:390, height:844 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ get clockLabel(){ const el = document.createElement('span'); el.innerHTML = nextSetLabel(timer).html; return el.textContent; }, navigate, render, startRoutine, currentMemberIndex, prepareBackup, saveNewExercise, switchSupersetMember, tickTimer, restoreTimer,
      get timer(){return timer}, get restTimers(){return restTimers}, get state(){return state}, get ui(){return ui} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const begin = (items, start = 'left') => page.evaluate(({ lib, items, start }) => {
      const t = window.testAPI;
      t.state.exercises = JSON.parse(JSON.stringify(lib)); t.state.workouts = []; t.state.activeWorkout = null;
      t.state.settings.autoRest = true; t.state.settings.defaultRest = 90; t.state.settings.unilateralStart = start;
      t.state.routines = [{ id:'r', name:'Legs', items }];
      t.startRoutine('r'); t.navigate('today');
    }, { lib, items, start });
    const look = () => page.evaluate(() => {
      const t = window.testAPI, w = t.state.activeWorkout, ex = w.exercises[t.currentMemberIndex(w)];
      const open = document.querySelector('#main .set-row:not(.is-done) .set-done-btn');
      return { name:ex.name, title:document.querySelector('#workout-title').textContent,
        sets:ex.sets.map(s => ({ done:!!s.completed, first:s.firstSide || null })),
        half:open ? open.classList.contains('is-half') : null, aria:open ? open.getAttribute('aria-label') : null,
        mark:document.querySelector('#main .set-row.is-current .set-mark')?.textContent ?? null,
        label:t.clockLabel, rest:t.timer.seconds, running:t.timer.running };
    });
    const tapDone = () => page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();

    /* 1. A warm-up takes two taps too: each side rests for the warm-up's own length. */
    await begin([{ id:'i0', exerciseId:'rdl', sets:2, repsMin:8, repsMax:10, weight:60, supersetOf:'s', setPlan:[warm, work, work] },
      { id:'i1', exerciseId:'row', sets:2, repsMin:8, repsMax:10, weight:40, supersetOf:'s' }]);
    let v = await look();
    assert.match(v.title, /^SL RDL \(L\)/, 'the warm-up names its first side'); assert.match(v.aria, /left side of set 1 \(warm-up\)$/);
    assert.equal(v.mark, 'W', 'a warm-up row shows W alone');
    await tapDone();
    v = await look();
    assert.deepEqual(v.sets[0], { done:false, first:'left' }, 'the first tap logs one side of the warm-up');
    assert.equal(v.half, true); assert.match(v.title, /^SL RDL \(R\)/); assert.equal(v.mark, 'W');
    assert.equal(v.rest, 45, 'the warm-up\u2019s own rest'); assert.match(v.label, /^SL RDL set 2 \(L\) in$/, 'the clock counts down to the left side\u2019s next set');
    await tapDone();
    v = await look();
    assert.deepEqual(v.sets.map(s => s.done), [true, false, false], 'the second tap logs the warm-up');
    assert.equal(v.rest, 45); assert.match(v.label, /^SL RDL set 2 \(L\) in$/);
    assert.match(v.title, /^SL RDL \(L\)/); assert.equal(v.half, false); assert.match(v.aria, /left side of set 2$/);
    assert.equal(v.mark, 'L', 'the current working row shows the side its next tap logs');
    assert.equal(await page.locator('#main .set-row:not(.is-done):not(.is-current) .set-mark .side').count(), 0, 'only the current row carries a side');

    /* 2. The first tap: the left side's own rest starts and the bar shows the right side's, which ends first; the box is half filled, no handover. */
    await tapDone();
    v = await look();
    assert.equal(v.name, 'SL RDL', 'the first side does not hand over to the partner');
    assert.deepEqual(v.sets[1], { done:false, first:'left' });
    assert.equal(v.half, true); assert.match(v.aria, /right side of set 2 and finish the set/);
    assert.match(v.title, /^SL RDL \(R\)/); assert.equal(v.mark, 'R', 'the row switches to the other side');
    assert.equal(v.rest, 45); assert.equal(v.running, true); assert.match(v.label, /^SL RDL set 2 \(R\) in$/, 'the right side still rests from its warm-up');
    assert.deepEqual(await page.evaluate(() => { const c = window.testAPI.restTimers.get('exercise:rdl|left'); return [c.seconds, c.running]; }), [75, true], 'the left side rests for its set 3');
    assert.equal(await page.locator('#main .set-row:not(.is-done) .set-done-btn.is-half path[fill="currentColor"]').count(), 1, 'the half-filled icon');
    /* Superset option A: leaving and returning to the Workout tab keeps the second side on screen,
       although the partner is ready and this exercise is resting. */
    await page.evaluate(() => { window.testAPI.navigate('history'); window.testAPI.navigate('today'); });
    assert.equal((await look()).name, 'SL RDL', 'the partner waits until both sides are done');

    /* 3. Undo in the set editor reopens the set and stops that rest. */
    await page.locator('#main .set-row:not(.is-done) .set-edit-btn').first().click();
    await page.getByRole('button', { name:'Undo left side' }).click();
    v = await look();
    assert.deepEqual(v.sets[1], { done:false, first:null }); assert.equal(v.half, false);
    assert.equal(await page.evaluate(() => window.testAPI.restTimers.has('exercise:rdl|left')), false, 'the left clock is stopped');
    assert.equal(v.label, 'SL RDL set 2 (R) in', 'the right side\u2019s rest is untouched');

    /* 4. Both taps: one row logged, the same rest for the right side, then the superset hands over. */
    await tapDone(); await tapDone();
    v = await page.evaluate(() => { const t = window.testAPI, ex = t.state.activeWorkout.exercises[0], s = ex.sets[1];
      return { done:s.completed, order:s.firstSideAt > 0 && s.completedAt >= s.firstSideAt, logged:ex.sets.filter(x => x.completed).length,
        rest:t.restTimers.get('exercise:rdl|right').seconds, running:t.restTimers.get('exercise:rdl|right').running,
        slot:document.querySelector('#timer-slots [data-key="exercise:rdl|left"] .ab-slot-time').textContent.replace(/\d+:\d\d$/, 'm:ss'),
        now:t.state.activeWorkout.exercises[t.currentMemberIndex(t.state.activeWorkout)].name }; });
    assert.deepEqual(v, { done:true, order:true, logged:2, rest:75, running:true, slot:'m:ss', now:'Seated Row' },
      'the RDL rest runs in its own place in the bar while the row is up');

    /* 5. Un-logging a set clears its first side. */
    await page.evaluate(() => window.testAPI.switchSupersetMember(0));
    await page.locator('#main .set-row.is-done .set-done-btn').nth(1).click();
    v = await look();
    assert.deepEqual(v.sets[1], { done:false, first:null }); assert.equal(v.half, false);

    /* 6. Settings: right side first, the setting saves on change. */
    await begin([{ id:'i0', exerciseId:'rdl', sets:2, repsMin:8, repsMax:10, weight:60 }], 'left');
    await page.evaluate(() => window.testAPI.navigate('settings'));
    await page.getByRole('radiogroup', { name:'Starting side' }).getByText('Right side first').click();
    assert.equal(await page.evaluate(() => window.testAPI.state.settings.unilateralStart), 'right');
    await page.evaluate(() => window.testAPI.navigate('today'));
    v = await look();
    assert.match(v.title, /^SL RDL \(R\)/);
    await tapDone();
    v = await look();
    assert.deepEqual(v.sets[0], { done:false, first:'right' }); assert.match(v.title, /^SL RDL \(L\)/); assert.match(v.label, /^SL RDL set 2 \(R\) in$/);

    /* 6b. One clock per side, about 40 s between taps, rest 75 s (passes run 1 s over, since a clock ends on a whole second): the bar shows the one that ends first. */
    const bar = () => page.evaluate(() => { const t = window.testAPI;
      return [t.clockLabel, Math.round(t.timer.running ? (t.timer.endsAt - Date.now()) / 1000 : t.timer.remaining)]; });
    const near = async (label, sec, why) => { const [l, r] = await bar(); assert.equal(l, label, why); assert.ok(Math.abs(r - sec) <= 3, why + ': ' + r + ' s, want ' + sec); };
    const pass = sec => page.evaluate(sec => { const t = window.testAPI; for (const c of [t.timer, ...t.restTimers.values()]) if (c.running) c.endsAt -= sec * 1000; t.tickTimer(); }, sec);
    await begin([{ id:'i0', exerciseId:'rdl', sets:3, repsMin:8, repsMax:10, weight:60 }]);
    await tapDone(); await near('SL RDL set 2 (L) in', 75, 'the first tap starts the left side\u2019s rest');
    await pass(40); await tapDone(); await near('SL RDL set 2 (L) in', 35, 'the second tap leaves the left clock running');
    await page.locator('#side-times .ab-slot-time').first().click();
    await page.locator('#timer-toggle').click();
    assert.equal(await page.evaluate(() => [window.testAPI.timer, ...window.testAPI.restTimers.values()].some(c => c.running)), false, 'Pause stops both sides');
    await page.locator('#timer-toggle').click();
    assert.equal(await page.evaluate(() => [window.testAPI.timer, ...window.testAPI.restTimers.values()].filter(c => c.running).length), 2, 'Resume starts both sides');
    await page.locator('#rest-close').click();
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout = JSON.parse(JSON.stringify(t.state.activeWorkout)); t.restoreTimer(); t.render(); });
    await near('SL RDL set 2 (L) in', 35, 'both clocks survive a reload');
    await pass(36); await near('SL RDL set 2 (L) now', 0, 'the left side is ready');
    await tapDone(); await near('SL RDL set 2 (R) in', 40, 'then the right side\u2019s rest is the shortest');
    await pass(41); await near('SL RDL set 2 (R) now', 0, 'the right side is ready');
    await tapDone(); await near('SL RDL set 3 (L) in', 35, 'and back to the left');
    await pass(80); await tapDone();
    assert.equal((await bar())[0], 'SL RDL rest', 'the last left set starts no rest, and a finished right clock is dropped');

    /* 7. Other exercises log in one tap. */
    await begin([{ id:'i0', exerciseId:'press', sets:2, repsMin:8, repsMax:10, weight:100 }]);
    await tapDone();
    v = await look();
    assert.deepEqual(v.sets.map(s => s.done), [true, false]); assert.doesNotMatch(v.title, /\((L|R)\)/);

    /* 8. The library toggle, validation and v18 data. */
    const out = await page.evaluate(() => {
      const t = window.testAPI;
      t.saveNewExercise({ name:'Single-Arm Row', category:'Pull', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_pull', group:'', notes:'', instructions:'', url:'', restSeconds:'', unilateral:true });
      const made = t.state.exercises.find(e => e.name === 'Single-Arm Row');
      const bad = patch => { const d = JSON.parse(JSON.stringify(t.state)); patch(d); try { t.prepareBackup(d); return 'accepted'; } catch (e) { return e.message; } };
      const v18 = JSON.parse(JSON.stringify(t.state)); v18.version = 18;
      v18.exercises = v18.exercises.map(e => { const { unilateral, ...rest } = e; return e.id === 'press' ? { ...rest, sideRestSeconds:45 } : rest; });
      v18.activeWorkout.exercises[0].sets[1] = { ...v18.activeWorkout.exercises[0].sets[1], leftDoneAt:Date.now() };
      const migrated = t.prepareBackup(v18);
      return { made:made.unilateral, badEx:bad(d => { d.exercises[0].unilateral = 'yes'; }), badSide:bad(d => { d.activeWorkout.exercises[0].sets[0].firstSideAt = 1; d.activeWorkout.exercises[0].sets[0].firstSide = 'middle'; }),
        version:migrated.version, press:migrated.exercises.find(e => e.id === 'press'), set:migrated.activeWorkout.exercises[0].sets[1] };
    });
    assert.equal(out.made, true);
    assert.match(out.badEx, /unilateral/); assert.match(out.badSide, /firstSide/);
    assert.equal(out.version, 19); assert.equal(out.press.unilateral, true); assert.equal('sideRestSeconds' in out.press, false);
    assert.equal(out.set.firstSide, 'left'); assert.ok(out.set.firstSideAt > 0); assert.equal('leftDoneAt' in out.set, false);

    /* 9. The exercise editor shows the toggle. */
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout = null; t.navigate('exercises'); t.ui.showExerciseForm = true; t.render(); });
    const toggle = page.getByRole('checkbox', { name:/^One side at a time/ });
    assert.equal(await toggle.count(), 1); assert.equal(await toggle.isChecked(), false);
    assert.match(await page.locator('#main').textContent(), /one side at a time/i, 'the library row is tagged');

    assert.deepEqual(errors, []);
    console.log('unilateral: 10 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
