// Two rest clocks in the bar change their seconds on the same tick: each clock ends on a whole second. node tests/rest-sync.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const def = (id, name, extra) => ({ id, name, category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'', ...extra });
const lib = [def('sq', 'Squat'), def('row', 'Seated Row', { category:'Pull', movementFamily:'horizontal_pull' })];
const item = (id, exerciseId) => ({ id, exerciseId, sets:3, repsMin:8, repsMax:10, weight:40, supersetOf:'s' });

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.clock.install({ time:new Date('2026-01-20T09:00:00.000Z') });
    await page.route('https://liftlog.test/**', r => r.fulfill({ contentType:'text/html',
      body:appWithTestAPI(`{ navigate, startRoutine, addThirty, get timer(){return timer}, get restTimers(){return restTimers}, get state(){return state} }`) }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(({ lib, items }) => { const t = window.testAPI; t.state.exercises = lib;
      Object.assign(t.state.settings, { autoRest:true, defaultRest:90, effortMetric:'none' });
      t.state.routines = [{ id:'r', name:'Legs', items }]; t.startRoutine('r'); t.navigate('today'); }, { lib, items:[item('i0', 'sq'), item('i1', 'row')] });
    const tapDone = () => page.locator('#main .set-row:not(.is-done) .set-done-btn').first().click();
    /* The two taps land 0.37 s and 1.71 s after a whole second. */
    await page.clock.runFor(370); await tapDone();
    await page.clock.runFor(1340); await tapDone();
    const ends = () => page.evaluate(() => { const t = window.testAPI;
      return [t.timer, ...t.restTimers.values()].filter(x => x.key && x.running).map(x => x.endsAt % 1000); });
    assert.deepEqual(await ends(), [0, 0], 'both clocks end on a whole second');
    const clocks = () => page.evaluate(() => [...document.querySelectorAll('#timer-slots .ab-slot')].map(s => (s.textContent.match(/\d+:\d\d/) || [''])[0]));
    assert.equal((await clocks()).filter(Boolean).length, 2, 'the bar shows two running clocks');
    /* Sampled every 50 ms for 3 s: whenever one clock's digits change, the other's change in the same sample. */
    let before = await clocks(), changes = 0;
    for (let i = 0; i < 60; i++){
      await page.clock.runFor(50);
      const now = await clocks(), moved = now.map((v, k) => v !== before[k]);
      assert.equal(moved[0], moved[1], 'both clocks change together: ' + before + ' -> ' + now);
      if (moved[0]) changes++;
      before = now;
    }
    assert.ok(changes >= 2, 'the clocks ticked: ' + changes);
    /* +0:30 on the clock on screen moves its end by whole seconds. */
    await page.evaluate(() => window.testAPI.addThirty());
    assert.deepEqual(await ends(), [0, 0], '+0:30 keeps the whole-second end');
    assert.deepEqual(errors, []);
    console.log('PASS two rest clocks tick on the same beat');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
