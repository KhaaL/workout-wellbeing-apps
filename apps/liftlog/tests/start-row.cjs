// Workout tab: New template, Import and Start empty session share one row, with and without templates. node tests/start-row.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    for (const width of [320, 390, 1000]) for (const withRoutines of [false, true]) {
      const page = await browser.newPage({ viewport:{ width, height:800 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const html = appWithTestAPI(`{ navigate, get state(){return state} }`);
      await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
      await page.goto('https://liftlog.test/');
      await page.evaluate(withRoutines => {
        const t = window.testAPI;
        t.state.exercises = [{ id:'a', name:'Chest Press', category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_push', archived:false, notes:'', url:'' }];
        t.state.routines = withRoutines ? [{ id:'r', name:'Upper', items:[{ id:'i1', exerciseId:'a', sets:3, repsMin:8, repsMax:10, weight:40 }] }] : [];
        t.state.workouts = []; t.state.activeWorkout = null;
        t.navigate('today');
      }, withRoutines);
      const where = width + 'px ' + (withRoutines ? 'with' : 'without') + ' templates';

      /* One row: the three controls overlap vertically, share a height and stay inside the screen. */
      const scope = withRoutines ? '.routine-actions' : '.empty';
      const boxes = await page.evaluate(scope => {
        const root = document.querySelector('#main ' + scope);
        const find = sel => root.querySelector(sel);
        return [find('[data-action="routine-new"]'), find('[data-action="import-routines"]'), find('[data-action="start-empty"]')].map(n => {
          const r = n.getBoundingClientRect(); return { x:r.x, y:r.y, w:r.width, h:r.height, clipped:n.scrollWidth > n.clientWidth + 1 };
        });
      }, scope);
      assert.equal(await page.locator('#main [data-action="start-empty"]').count(), 1, where + ': one Start empty session button');
      assert.ok(boxes.every(b => Math.abs(b.y - boxes[0].y) <= 1), where + ': same top ' + JSON.stringify(boxes));
      assert.ok(boxes.every(b => Math.abs(b.h - boxes[0].h) <= 1), where + ': same height ' + JSON.stringify(boxes));
      assert.ok(boxes[0].x + boxes[0].w <= boxes[1].x && boxes[1].x + boxes[1].w <= boxes[2].x, where + ': New template, Import, Start empty session in that order');
      assert.ok(boxes.every(b => b.x >= 0 && b.x + b.w <= width && !b.clipped), where + ': inside the screen, labels not clipped');
      assert.ok(boxes.every(b => b.w >= 44 && b.h >= 38), where + ': usable targets');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, where + ': no sideways scroll');
      assert.equal(await page.getByRole('button', { name:'Start empty session' }).textContent().then(t => t.trim()), 'Start empty session', where + ': full label');
      if (width === 390 || width === 1000) await page.screenshot({ path:'/tmp/wellbeing-liftlog-start-row-' + width + (withRoutines ? '-routines' : '-empty') + '.png' });

      /* It still starts an empty session. */
      await page.locator('#main [data-action="start-empty"]').click();
      await page.waitForFunction(() => !!window.testAPI.state.activeWorkout);
      assert.equal(await page.locator('#overview-finish').isVisible(), false);
      assert.equal(await page.locator('#session-add-open.btn-primary').isVisible(), true);
      if (width === 390 && !withRoutines){
        await page.evaluate(() => { const t = window.testAPI; t.state.exercises = []; t.navigate('today'); });
        await page.locator('[data-action="session-new-exercise"]').click();
        assert.equal(await page.locator('[data-form="ex-new"]').isVisible(), true);
      }
      assert.deepEqual(errors, [], where);
      await page.close();
    }
    console.log('start-row: checks passed at 320, 390 and 1000px, with and without templates');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
