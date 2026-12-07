// Superset counting and turns: every member's sets count, and a member with no sets takes no turn. node tests/superset-turns.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const lib = [['bench', 'Bench Press'], ['row', 'Seated Row'], ['curl', 'Cable Curl']]
  .map(([id, name]) => ({ id, name, category:'Other', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'other', archived:false, notes:'', url:'' }));
const item = (id, exerciseId, sets, pair) => ({ id, exerciseId, sets, repsMin:8, repsMax:10, targetRir:null, weight:40, ...(pair ? { supersetOf:'s' } : {}) });

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, toggleSet, deleteSet, switchSupersetMember, currentExercise, workoutSets, workoutPlannedSets,
      get ui(){return ui}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    const begin = items => page.evaluate(({ lib, items }) => {
      const t = window.testAPI;
      t.state.exercises = lib; t.state.workouts = []; t.state.activeWorkout = null; t.state.settings.autoRest = true;
      t.state.routines = [{ id:'r', name:'R', items }]; t.startRoutine('r'); t.navigate('today');
    }, { lib, items });
    const logNext = () => page.evaluate(() => { const t = window.testAPI, ex = t.currentExercise(); t.toggleSet(ex.sets.find(s => !s.completed).id, false); return t.currentExercise().name; });

    /* 1. Four superset sets count as four, beside a plan of six. */
    await begin([item('i0', 'bench', 2, true), item('i1', 'row', 2, true), item('i2', 'curl', 2)]);
    for (let k = 0; k < 4; k++) await logNext();
    const count = await page.evaluate(() => { const t = window.testAPI, w = t.state.activeWorkout; return [t.workoutSets(w), t.workoutPlannedSets(w)]; });
    assert.deepEqual(count, [4, 6], 'every superset member counts');
    await page.evaluate(() => { const t = window.testAPI; t.ui.overviewOpen = true; t.render(); });
    assert.match(await page.locator('#overview-dlg').textContent(), /4\/6 sets done/, 'the overview says 4/6');

    /* 2. A member whose only set was deleted takes no turn: the superset carries on and ends. */
    await page.evaluate(() => { const t = window.testAPI; t.ui.overviewOpen = false; t.render(); });
    await begin([item('i0', 'bench', 2, true), item('i1', 'row', 1, true), item('i2', 'curl', 2)]);
    await page.evaluate(async () => {
      const t = window.testAPI; t.switchSupersetMember(1); t.deleteSet(t.currentExercise().sets[0].id);
      await new Promise(r => setTimeout(r, 50)); t.switchSupersetMember(0);
    });
    assert.equal(await logNext(), 'Bench Press', 'the bench keeps the turn');
    assert.equal(await logNext(), 'Cable Curl', 'and the superset ends after its last set');

    assert.deepEqual(errors, []);
    console.log('superset-turns: 4 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
