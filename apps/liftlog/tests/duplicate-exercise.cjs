// Exercises → an exercise's sheet → Duplicate. node tests/duplicate-exercise.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    for (const width of [360, 1000]) {
      const page = await browser.newPage({ viewport:{ width, height:900 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const html = appWithTestAPI(`{ navigate, openDetail, get ui(){return ui}, get state(){return state} }`);
      await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
      await page.goto('https://liftlog.test/');
      await page.evaluate(() => {
        const t = window.testAPI, now = Date.now();
        t.state.exercises = [{ id:'a', name:'Chest Press', category:'Push', unit:'kg', loadMode:'total', equipmentKey:'machine', movementFamily:'horizontal_push',
          archived:false, notes:'Seat 4', instructions:'# Setup\nHandles at chest height.', url:'https://example.com/press', restSeconds:120, straightSetsOnly:true }];
        t.state.routines = []; t.state.activeWorkout = null; t.state.exerciseLinks = [];
        t.state.workouts = [{ id:'w1', routineName:'Push', startedAt:now - 86400000, finishedAt:now - 86000000, notes:'', exercises:[{ exerciseId:'a', name:'Chest Press', category:'Push', unit:'kg',
          loadMode:'total', movementFamily:'horizontal_push', notes:'', sets:[{ id:'s1', weight:100, reps:8, rir:2, completed:true, completedAt:now - 86300000, unit:'kg' }] }] }];
        t.navigate('exercises');
      });
      const where = width + 'px';

      /* 1. The sheet offers Duplicate; it makes a new exercise with the same definition and no history, and the sheet shows the copy. */
      await page.locator('#open-exercise-a').click();
      const dup = page.locator('#detail-dup');
      assert.equal(await dup.getAttribute('aria-label'), 'Duplicate Chest Press', where);
      await dup.click();
      await page.waitForFunction(() => window.testAPI.state.exercises.length === 2);
      const [orig, copy] = await page.evaluate(() => window.testAPI.state.exercises);
      assert.equal(copy.name, 'Chest Press (copy)', where);
      assert.notEqual(copy.id, orig.id, where + ': a new id');
      const { id: _a, name: _b, ...origRest } = orig, { id: _c, name: _d, ...copyRest } = copy;
      assert.deepEqual(copyRest, origRest, where + ': every other field is copied');
      assert.equal(orig.name, 'Chest Press', where + ': the original is unchanged');
      assert.equal(await page.evaluate(() => window.testAPI.ui.detail.id), copy.id, where + ': the sheet shows the copy');
      assert.match(await page.locator('#detail-dlg').textContent(), /Chest Press \(copy\)/);
      assert.equal(await page.evaluate(() => window.testAPI.state.workouts[0].exercises[0].exerciseId), 'a', where + ': history stays with the original');
      assert.match(await page.locator('#detail-dlg').textContent(), /Not logged yet/, where + ': the copy has no history');

      /* 2. The copy is independent: duplicating the original again picks the next free name. */
      await page.evaluate(() => window.testAPI.openDetail('exercise', 'a'));
      await page.locator('#detail-dup').click();
      await page.waitForFunction(() => window.testAPI.state.exercises.length === 3);
      assert.equal(await page.evaluate(() => window.testAPI.state.exercises[2].name), 'Chest Press (copy 2)', where);

      /* 3. An archived exercise duplicates as an active one. */
      await page.evaluate(() => { window.testAPI.state.exercises[0].archived = true; window.testAPI.openDetail('exercise', 'a'); });
      await page.locator('#detail-dup').click();
      await page.waitForFunction(() => window.testAPI.state.exercises.length === 4);
      assert.equal(await page.evaluate(() => window.testAPI.state.exercises[3].archived), false, where + ': the copy of an archived exercise is active');

      /* 4. The action row fits the screen and Duplicate stays a touch target. */
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, where + ': no sideways scroll');
      const box = await page.locator('#detail-dup').boundingBox();
      assert.ok(box && box.width >= 40 && box.height >= 40, where + ': Duplicate is a usable touch target ' + JSON.stringify(box));
      assert.deepEqual(errors, [], where);
      await page.close();
    }
    console.log('duplicate-exercise: checks passed at phone and desktop width');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
