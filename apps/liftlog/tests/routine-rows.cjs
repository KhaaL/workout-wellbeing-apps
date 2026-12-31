// Workout screen and routine editor: Start on each routine, one way in to pairing, rows with a handle and a pencil. node tests/routine-rows.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, newRoutineDraft, routineById, get ui(){return ui}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => {
      const t = window.testAPI, mk = (id, name) => ({ id, name, category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_push', archived:false, notes:'', url:'' });
      t.state.exercises = [mk('a', 'Bench'), mk('b', 'Row'), mk('c', 'Plank')];
      const item = (id, ex) => ({ id, exerciseId:ex, sets:3, repsMin:8, repsMax:10 });
      t.state.routines = [{ id:'r1', name:'Day A', items:[item('i1', 'a'), item('i2', 'b'), item('i3', 'c')] }, { id:'r2', name:'Day B', items:[item('j1', 'b')] }];
      t.state.workouts = []; t.state.activeWorkout = null; t.navigate('today');
    });

    /* 1. Each template can start directly or open its detail sheet. */
    assert.deepEqual(await page.locator('#main [data-action="routine-start"]').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label'))), ['Start Day A', 'Start Day B']);
    assert.equal(await page.locator('#main .btn-primary[data-action="routine-start"]').count(), 0);
    await page.getByRole('button', { name:'Day B', exact:true }).click();
    assert.equal(await page.locator('#detail-start').isVisible(), true, 'the sheet starts it');
    await page.locator('#detail-close').click();

    /* 1b. What is ahead comes first: Planned, Templates, then the last session. With no templates the last session still shows. */
    await page.waitForFunction(() => !document.querySelector('#detail-dlg').open);
    await page.evaluate(() => { const t = window.testAPI;
      t.state.routines.push({ ...JSON.parse(JSON.stringify(t.state.routines[1])), id:'p1', name:'Day C', plan:true, plannedFor:null });
      t.state.workouts = [{ id:'w1', routineId:'r1', routineName:'Day A', startedAt:Date.now() - 9e7, finishedAt:Date.now() - 8.7e7, notes:'', exercises:[{ id:'x', exerciseId:'a', name:'Bench', unit:'kg', sets:[{ id:'s', unit:'kg', weight:40, reps:8, completed:true }] }] }];
      t.render(); });
    const order = () => page.evaluate(() => [...document.querySelectorAll('#main [aria-label="Planned sessions"], #main [aria-label="Templates"], #main [aria-label="Last session"]')].map(el => el.getAttribute('aria-label')));
    assert.deepEqual(await order(), ['Planned sessions', 'Templates', 'Last session']);
    await page.evaluate(() => { const t = window.testAPI; window.kept = t.state.routines.filter(r => !r.plan); t.state.routines = []; t.render(); });
    assert.deepEqual(await order(), ['Last session']);
    await page.evaluate(() => { const t = window.testAPI; t.state.routines = window.kept; t.state.workouts = []; t.render(); });

    /* 2. The editor has one Pair exercises row; its menu offers Pair exercises… and Exercise alternatives…. */
    await page.waitForFunction(() => !document.querySelector('#detail-dlg').open);
    await page.getByRole('button', { name:'Day A', exact:true }).click();
    await page.locator('#detail-edit').click();
    assert.equal(await page.locator('#routine-form [data-action="pair-open"]').count(), 0, 'no separate pair buttons');
    await page.locator('#routine-pair-open').click();
    const choose = page.getByRole('dialog', { name:'Pair exercises' });
    assert.deepEqual(await choose.locator('button').allTextContents(), ['Pair exercises…', 'Exercise alternatives…', 'Cancel']);
    await choose.getByRole('button', { name:'Pair exercises…' }).click();
    await page.getByRole('dialog', { name:'Paired exercises' }).waitFor();
    assert.equal(await page.getByRole('dialog', { name:'Paired exercises' }).isVisible(), true);
    await page.getByRole('dialog', { name:'Paired exercises' }).getByRole('button', { name:'Close' }).click();

    /* 3. Each row has a handle and a pencil, no arrows or trash; the handle moves, the pencil removes. */
    assert.equal(await page.locator('#routine-form .item-row [data-action="ritem-up"], #routine-form .item-row [data-action="ritem-rm"]').count(), 0);
    assert.equal(await page.locator('#routine-form .item-row').evaluateAll(rs => rs.every(r => r.querySelector('.grip') && r.querySelector('.ri-more'))), true);
    await page.locator('#ri-more-0').click();
    const menu = page.getByRole('dialog', { name:'Bench' });
    assert.deepEqual(await menu.locator('button').allTextContents(), ['Remove Bench', 'Cancel'], 'the pencil offers no move: the handle does that');
    await menu.getByRole('button', { name:'Cancel' }).click();
    /* the menu's close handler returns focus to the pencil; wait for it so it cannot land after the move */
    await page.waitForFunction(() => !document.querySelector('dialog.numeric-editor') && document.activeElement && document.activeElement.id === 'ri-more-0');
    await page.locator('#ri-grip-0').press('ArrowDown');
    await page.waitForFunction(() => window.testAPI.ui.routineDraft.items.map(it => it.exerciseId).join() === 'b,a,c');
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.id), 'ri-grip-1', 'focus follows the moved row, on its handle');
    await page.locator('#ri-more-2').click();
    await page.getByRole('dialog', { name:'Plank' }).getByRole('button', { name:'Remove Plank' }).click();
    await page.waitForFunction(() => window.testAPI.ui.routineDraft.items.length === 2);

    /* 4. Cancel, then Save; Add exercise is the footer's last button, at its far right, apart from both. */
    assert.equal(await page.locator('#routine-form .routine-tools .ov-tool-title', { hasText:'Add exercise' }).count(), 0, 'no separate Add exercise band');
    assert.deepEqual(await page.locator('#routine-form .form-footer button:visible').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label') || b.textContent.trim())),
      ['Cancel', 'Save template', 'Add exercise…']);
    assert.equal(await page.evaluate(() => {
      const f = document.querySelector('#routine-form .form-footer').getBoundingClientRect(), add = document.getElementById('routine-add-open').getBoundingClientRect();
      return Math.abs(f.right - add.right) < 1 && add.top < f.bottom;
    }), true, 'it sits at the right edge of the footer row');
    assert.equal(await page.locator('#routine-add-open').isEnabled(), true);
    /* with an empty library it stays, greyed out */
    await page.evaluate(() => { const t = window.testAPI; t.state.exercises.forEach(e => { e.archived = true; }); t.render(); });
    assert.equal(await page.locator('#routine-add-open').isDisabled(), true, 'an empty library disables it');
    assert.match(await page.locator('#routine-add-open').getAttribute('title'), /Add one in Exercises first/);

    /* 5. The Workout list: no count line, no keyboard tip, and each summary on one line, cut to fit. */
    await page.evaluate(() => {
      const t = window.testAPI, mk = (id, name) => ({ id, name, category:'Pull', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_pull', archived:false, notes:'', url:'' });
      const names = ['Band Pull-Apart', 'Single Arm Cable Row', 'Side-lying Arm Raise', 'Bulgarian Split Squat', 'Leg Extension (M07)', 'Chest Press Machine'];
      t.state.exercises = names.map((n, k) => mk('x' + k, n));
      const plan = w => [{ type:'warmup', weight:20, reps:8 }, { type:'working', weight:w, repsMin:8, repsMax:12, targetRir:2 }];
      t.state.routines = [{ id:'p1', name:'Day B', plan:true, plannedFor:null, items:[
        { id:'k0', exerciseId:'x0', sets:2, repsMin:15, repsMax:15 },
        ...names.slice(1).map((n, k) => ({ id:'k' + (k + 1), exerciseId:'x' + (k + 1), sets:1, repsMin:8, repsMax:12, setPlan:plan(40 + k) }))] }];
      t.ui.routineDraft = null; t.ui.detail = null; t.navigate('today');
    });
    assert.equal(await page.locator('#main .view-head .view-sub').count(), 0, 'the Workout heading has no count line');
    assert.equal(await page.getByText('Tip: press').count(), 0, 'no keyboard tip');
    const meta = await page.locator('#main .list-meta.is-line').first().evaluate(el => ({
      oneLine:el.getBoundingClientRect().height < parseFloat(getComputedStyle(el).lineHeight) * 1.5, cut:el.scrollWidth > el.clientWidth, text:el.textContent }));
    assert.equal(meta.oneLine && meta.cut, true, 'the summary beside Start stays on one line and is cut off');
    assert.match(meta.text, /Leg Extension \(M07\), Chest Press Machine$/, 'every exercise name is in the text; the browser does the cutting');

    /* 6. On a desktop the editor's rows each share one line: handle, name, plan or fields, pencil. */
    await page.setViewportSize({ width:920, height:900 });
    await page.evaluate(() => { const t = window.testAPI; t.ui.routineDraft = t.newRoutineDraft(t.routineById('p1')); t.render(); });
    const centres = await page.locator('#routine-form .item-row').evaluateAll(rows => rows.map(r => {
      const mid = b => (b.top + b.bottom) / 2, range = document.createRange();
      range.selectNodeContents(r.querySelector('.item-name').firstChild);
      const box = r.querySelector('.set-plan-open') || r.querySelector('input');
      const parts = [r.querySelector('.grip').getBoundingClientRect(), range.getBoundingClientRect(), box.getBoundingClientRect(), r.querySelector('.ri-more').getBoundingClientRect()].map(mid);
      return Math.max(...parts) - Math.min(...parts);
    }));
    assert.equal(centres.length, 6);
    assert.equal(centres.every(d => d <= 1), true, 'handle, name, plan or input and pencil share a centre within 1 px: ' + centres.join(', '));

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log('routine-rows: 23 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
