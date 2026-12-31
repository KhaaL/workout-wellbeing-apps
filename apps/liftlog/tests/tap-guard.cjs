// The set loop: a double tap on Done logs one set, and unticked warm-up rows do not hold an exercise open. node tests/tap-guard.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const lib = [['bench', 'Bench Press'], ['row', 'Seated Row'], ['curl', 'Cable Curl']]
  .map(([id, name]) => ({ id, name, category:'Other', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'other', archived:false, notes:'', url:'' }));
const warm = { type:'warmup', weight:20, reps:8 }, work = { type:'working', weight:60, repsMin:8, repsMax:10 };

(async () => {
  const browser = await launchBrowser();
  try {
    const ctx = await browser.newContext({ viewport:{ width:390, height:844 }, hasTouch:true, isMobile:true });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, startRoutine, toggleSet, currentMemberIndex, set setTapGap(v){ setTapGap = v; },
      get timer(){return timer}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.addInitScript(() => { localStorage.setItem('liftlog.v1.one-set-view','0'); localStorage.setItem('liftlog.v1.pin-picker','1'); });
    await page.goto('https://liftlog.test/');
    const begin = items => page.evaluate(({ lib, items }) => {
      const t = window.testAPI;
      t.state.exercises = lib; t.state.workouts = []; t.state.activeWorkout = null; t.state.settings.autoRest = true;
      t.state.routines = [{ id:'r', name:'Upper', items }];
      t.startRoutine('r'); t.navigate('today'); window.scrollTo(0, 0);
    }, { lib, items });
    const onScreen = () => page.evaluate(() => { const t = window.testAPI, w = t.state.activeWorkout; return w.exercises[t.currentMemberIndex(w)].name; });
    const logged = i => page.evaluate(i => window.testAPI.state.activeWorkout.exercises[i].sets.filter(s => s.completed).length, i);

    /* 1. A second tap at the same point 150 ms later is the same press: one set. */
    await page.evaluate(() => { window.testAPI.setTapGap = 500; });
    await begin([{ id:'i0', exerciseId:'bench', sets:3, repsMin:8, repsMax:10, targetRir:2, weight:60 }]);
    const box = await page.locator('#main .set-done-btn').first().boundingBox();
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    await page.touchscreen.tap(x, y); await page.waitForTimeout(150);
    await page.touchscreen.tap(x, y); await page.waitForTimeout(150);
    assert.equal(await logged(0), 1, 'a double tap logs one set');
    await page.touchscreen.tap(x, y); await page.waitForTimeout(100);
    assert.equal(await logged(0), 1, 'a third quick tap does not un-log it');

    /* 2. A tap after the gap counts. The keyboard has no position and always counts. */
    await page.waitForTimeout(600);
    const next = await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().boundingBox();
    await page.touchscreen.tap(next.x + next.width / 2, next.y + next.height / 2);
    assert.equal(await logged(0), 2, 'a tap after the gap logs the next set');
    await page.locator('#main .set-row:not(.is-done) .set-done-btn').first().focus();
    await page.keyboard.press('Enter');
    assert.equal(await logged(0), 3, 'Enter right after a tap still logs');
    await page.evaluate(() => { window.testAPI.setTapGap = 0; });

    /* 3. An unticked warm-up row does not hold an exercise open once its working sets are logged. */
    await begin([{ id:'i0', exerciseId:'bench', sets:1, repsMin:8, repsMax:10, targetRir:2, weight:60, setPlan:[warm, warm, work] },
      { id:'i1', exerciseId:'row', sets:2, repsMin:8, repsMax:10, targetRir:2, weight:40 }]);
    await page.evaluate(() => { const t = window.testAPI, ex = t.state.activeWorkout.exercises[0]; t.toggleSet(ex.sets[2].id, false); });
    assert.equal(await onScreen(), 'Seated Row', 'the last working set moves on past two unticked warm-ups');
    assert.equal(await page.evaluate(() => window.testAPI.timer.running), false, 'and starts no rest for a set that will not come');

    /* 4. In a superset, a member with only an unticked warm-up left is finished. */
    await begin([{ id:'i0', exerciseId:'bench', sets:2, repsMin:8, repsMax:10, targetRir:2, weight:60, supersetOf:'s', setPlan:[warm, work, work] },
      { id:'i1', exerciseId:'row', sets:2, repsMin:8, repsMax:10, targetRir:2, weight:40, supersetOf:'s' },
      { id:'i2', exerciseId:'curl', sets:2, repsMin:8, repsMax:10, targetRir:2, weight:10 }]);
    const seq = await page.evaluate(() => {
      const t = window.testAPI, w = t.state.activeWorkout, out = [];
      for (let k = 0; k < 4; k++){
        const ex = w.exercises[t.currentMemberIndex(w)], s = ex.sets.find(x => !x.completed && x.countForVolume !== false);
        t.toggleSet(s.id, false); out.push(w.exercises[t.currentMemberIndex(w)].name);
      }
      return out;
    });
    assert.deepEqual(seq, ['Seated Row', 'Bench Press', 'Seated Row', 'Cable Curl'], 'the superset ends after the working sets');

    assert.deepEqual(errors, []);
    console.log('tap-guard: 8 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
