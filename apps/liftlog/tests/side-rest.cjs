// One side at a time: Done logs the left side and starts the rest between sides, then the right side logs the set. node apps/liftlog/tests/side-rest.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('bss', 'Split Squat', { sideRestSeconds:45, restSeconds:150 }), def('row', 'Seated Row', { category:'Pull', movementFamily:'horizontal_pull' }),
  def('press', 'Leg Press')];
const warm = { type:'warmup', weight:20, reps:8 }, work = { type:'working', weight:60, repsMin:8, repsMax:10 };

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport:{ width:390, height:844 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, currentMemberIndex, prepareBackup, saveNewExercise, switchSupersetMember,
      get timer(){return timer}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const begin = items => page.evaluate(({ lib, items }) => {
      const t = window.testAPI;
      t.state.exercises = JSON.parse(JSON.stringify(lib)); t.state.workouts = []; t.state.activeWorkout = null;
      t.state.settings.autoRest = true; t.state.settings.defaultRest = 90;
      t.state.routines = [{ id:'r', name:'Legs', items }];
      t.startRoutine('r'); t.navigate('today');
    }, { lib, items });
    const look = () => page.evaluate(() => {
      const t = window.testAPI, w = t.state.activeWorkout, ex = w.exercises[t.currentMemberIndex(w)];
      const open = document.querySelector('#main .set-row:not(.is-done) .set-done-btn');
      return { name:ex.name, sets:ex.sets.map(s => ({ done:!!s.completed, left:!!s.leftDoneAt })),
        box:open ? open.textContent.trim() : null, aria:open ? open.getAttribute('aria-label') : null,
        note:(document.querySelector('#main .side-note') || {}).textContent || '',
        label:document.querySelector('#timer-label').textContent, rest:t.timer.seconds, running:t.timer.running };
    });
    const tapDone = () => page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();

    /* 1. Before any tap: the box says L and the panel says left first. */
    await begin([{ id:'i0', exerciseId:'bss', sets:2, repsMin:8, repsMax:10, weight:60, supersetOf:'s', setPlan:[warm, work, work] },
      { id:'i1', exerciseId:'row', sets:2, repsMin:8, repsMax:10, weight:40, supersetOf:'s' }]);
    let v = await look();
    assert.equal(v.box, '', 'a warm-up logs in one tap: its box carries no side');
    await tapDone();
    v = await look();
    assert.deepEqual(v.sets.map(s => s.done), [true, false, false], 'the warm-up logged in one tap');
    assert.equal(v.box, 'L'); assert.match(v.aria, /left side of set 2/);
    assert.match(v.note, /left side first.*0:45 between sides/);

    /* 2. The first tap logs the left side: the set stays open, the side rest runs, no superset handover. */
    await tapDone();
    v = await look();
    assert.equal(v.name, 'Split Squat', 'the left side does not hand over to the partner');
    assert.deepEqual(v.sets[1], { done:false, left:true });
    assert.equal(v.box, 'R'); assert.match(v.aria, /right side of set 2 .*finish the set/);
    assert.match(v.note, /Set 2: left side done\. Right side next\./);
    assert.equal(v.rest, 45); assert.equal(v.running, true);
    assert.match(v.label, /Split Squat · right side next/);

    /* 3. Undo left side in the set editor reopens the set from the left and stops the side rest. */
    await page.locator('#main .set-row:not(.is-done) .set-edit-btn').first().click();
    await page.getByRole('button', { name:'Undo left side' }).click();
    v = await look();
    assert.deepEqual(v.sets[1], { done:false, left:false });
    assert.equal(v.box, 'L'); assert.equal(v.running, false); assert.equal(v.rest, 150);
    assert.doesNotMatch(v.label, /right side/);

    /* 4. Left then right: one row logged, the normal rest runs, the superset hands over. */
    await tapDone(); await tapDone();
    v = await page.evaluate(() => { const t = window.testAPI, ex = t.state.activeWorkout.exercises[0], s = ex.sets[1];
      return { done:s.completed, order:s.leftDoneAt > 0 && s.completedAt >= s.leftDoneAt, logged:ex.sets.filter(x => x.completed).length,
        rest:t.timer.seconds, running:t.timer.running, key:t.timer.key, label:document.querySelector('#timer-label').textContent,
        now:t.state.activeWorkout.exercises[t.currentMemberIndex(t.state.activeWorkout)].name }; });
    assert.deepEqual(v, { done:true, order:true, logged:2, rest:150, running:true, key:'exercise:bss', label:'Rest · Split Squat', now:'Seated Row' });

    /* 5. Un-logging a set clears its left side: the next tap starts from the left again. */
    await page.evaluate(() => window.testAPI.switchSupersetMember(0));
    await page.locator('#main .set-row.is-done .set-done-btn').nth(1).click();
    v = await look();
    assert.equal(v.name, 'Split Squat');
    assert.deepEqual(v.sets[1], { done:false, left:false }, 'an un-logged set has no left side');
    assert.equal(v.box, 'L');

    /* 6. An exercise without a rest between sides logs in one tap. */
    await begin([{ id:'i0', exerciseId:'press', sets:2, repsMin:8, repsMax:10, weight:100 }]);
    await tapDone();
    v = await look();
    assert.deepEqual(v.sets.map(s => s.done), [true, false]); assert.equal(v.note, ''); assert.equal(v.box, '');

    /* 7. The library keeps the field: new exercise form, backup validation and the exercise sheet. */
    const lib7 = await page.evaluate(() => {
      const t = window.testAPI;
      t.saveNewExercise({ name:'Single-Leg RDL', category:'Hinge', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'hinge', group:'', notes:'', instructions:'', url:'', sideRestSeconds:'30', restSeconds:'' });
      const made = t.state.exercises.find(e => e.name === 'Single-Leg RDL');
      const bad = (() => { const d = JSON.parse(JSON.stringify(t.state)); d.exercises[0].sideRestSeconds = 'x'; try { t.prepareBackup(d); return 'accepted'; } catch (e) { return e.message; } })();
      const badSet = (() => { const d = JSON.parse(JSON.stringify(t.state)); d.activeWorkout.exercises[0].sets[0].leftDoneAt = 'soon'; try { t.prepareBackup(d); return 'accepted'; } catch (e) { return e.message; } })();
      return { side:made.sideRestSeconds, bad, badSet };
    });
    assert.equal(lib7.side, 30);
    assert.match(lib7.bad, /sideRestSeconds/); assert.match(lib7.badSet, /leftDoneAt/);

    assert.deepEqual(errors, []);
    console.log('side-rest: 7 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
