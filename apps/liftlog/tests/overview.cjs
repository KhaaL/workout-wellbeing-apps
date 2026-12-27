// The session overview: exercise rows that open on tap, Add exercise below them, and the rest in More…. node tests/overview.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:360, height:900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, startRoutine, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => {
      const t = window.testAPI, mk = (id, name, fam) => ({ id, name, category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:fam, archived:false, notes:'', url:'' });
      t.state.exercises = [mk('a', 'Leg Press', 'squat'), mk('b', 'Chest Press', 'horizontal_push'), mk('c', 'Face Pull', 'horizontal_pull'), mk('e', 'Barbell Bench Press', 'horizontal_push')];
      t.state.workouts = []; t.state.activeWorkout = null;
      t.state.routines = [{ id:'r', name:'Full', items:['a', 'b', 'c'].map((x, i) => ({ id:'i' + i, exerciseId:x, sets:3, repsMin:8, repsMax:10 })) }];
      t.startRoutine('r'); t.navigate('today');
    });
    const sheet = page.locator('#overview-dlg');
    await page.locator('#overview-toggle-btn').click();

    /* 1. Every row shows its set count; each row, the current one included, opens on tap with a chevron. */
    const rows = await sheet.locator('.overview-row').evaluateAll(rs => rs.map(r => ({
      meta:(r.querySelector('.ov-meta') || {}).textContent, jump:!!r.querySelector('button.ov-open .ov-chev') })));
    assert.deepEqual(rows, [{ meta:'0/3 sets', jump:true }, { meta:'0/3 sets', jump:true }, { meta:'0/3 sets', jump:true }]);

    /* 2. Add exercise follows the list; the bottom bar has More… and Finish. More… lists the rest, Discard last. */
    const actions = await sheet.locator('.ov-tools .ov-action').evaluateAll(bs => bs.map(b => b.childNodes[0].textContent));
    assert.deepEqual(actions, ['Add exercise…']);
    assert.deepEqual((await sheet.locator('.dlg-actions button').allTextContents()).map(x => x.trim()), ['More…', 'Finish workout']);
    const more = page.getByRole('dialog', { name:'More for this session' });
    for (const [width, height] of [[320, 568], [700, 390], [360, 900]]){
      await page.setViewportSize({ width, height });
      assert.equal(new Set(await sheet.locator('.dlg-actions button').evaluateAll(bs => bs.map(b => b.getBoundingClientRect().top))).size, 1, 'one row at ' + width + ' px');
      await page.locator('#overview-more').click();
      assert.deepEqual(await more.locator('button').allTextContents(), ['Superset…', 'Add session note…', 'Exclude all from progression…',
        'Go to History', 'Go to Exercises', 'Go to Settings', 'Discard workout…', 'Cancel']);
      await more.getByRole('button', { name:'Cancel' }).scrollIntoViewIfNeeded();
      assert.equal(await more.getByRole('button', { name:'Cancel' }).evaluate(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }), true, 'the whole menu is reachable at ' + height + ' px');
      await more.getByRole('button', { name:'Cancel' }).click();
      assert.equal(await page.evaluate(() => document.activeElement.id), 'overview-more', 'Cancel returns the focus');
    }
    assert.equal(await sheet.evaluate(el => { const list = [...el.querySelectorAll('.overview-row')].pop(), band = el.querySelector('.ov-tools');
      return getComputedStyle(band).backgroundColor !== getComputedStyle(list).backgroundColor && band.getBoundingClientRect().top - list.getBoundingClientRect().bottom >= 12; }),
      true, 'the band has its own background and a gap above it');
    assert.equal(await sheet.locator('.ov-tools select').count(), 0, 'no picker inline in the band');

    /* 3. Add exercise… picks in a dialog; Cancel adds nothing, Add appends and the sheet stays open. */
    await page.locator('#session-add-open').click();
    const add = page.getByRole('dialog', { name:'Add exercise' });
    assert.deepEqual(await add.locator('option').allTextContents(), ['Barbell Bench Press'], 'only what is not in the session');
    await add.getByRole('button', { name:'Cancel' }).click();
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.exercises.length), 3);
    await page.locator('#session-add-open').click();
    await add.getByRole('button', { name:'Add' }).click();
    await page.waitForFunction(() => window.testAPI.state.activeWorkout.exercises.length === 4);
    assert.equal(await sheet.evaluate(d => d.open), true, 'the overview stays open');
    assert.equal(await page.locator('#session-add-open').count(), 0, 'nothing left to add, so the row is gone');

    /* 3b. The session note opens below the exercise and closes with Done. */
    await page.locator('#overview-more').click();
    await more.getByRole('button', { name:'Add session note…' }).click();
    await page.waitForFunction(() => !document.querySelector('#overview-dlg').open);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'wnotes', 'the note field takes the focus');
    await page.fill('#wnotes', 'Seat at 4');
    await page.getByRole('button', { name:'Done', exact:true }).click();
    assert.equal(await page.locator('#wnotes').count(), 0, 'Done closes the note');
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.notes), 'Seat at 4');
    await page.locator('#overview-toggle-btn').click();
    await page.locator('#overview-more').click();
    assert.equal(await more.getByRole('button', { name:'Session note…' }).count(), 1, 'a session with a note says Session note…');
    await more.getByRole('button', { name:'Cancel' }).click();

    /* 4. Tapping a row's name opens that exercise. */
    await sheet.locator('#ov-jump-2').click();
    await page.waitForFunction(() => !document.querySelector('#overview-dlg').open);
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.currentExerciseIndex), 2);

    /* 5. The row being worked on closes the sheet and returns to its exercise, from anywhere on the page. The whole row takes the tap, except the drag handle. */
    await page.setViewportSize({ width:343, height:500 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const order = () => page.evaluate(() => window.testAPI.state.activeWorkout.exercises.map(ex => ex.exerciseId + ex.skipped));
    const before = await order();
    await page.locator('#overview-toggle-btn').click();
    assert.equal(await sheet.locator('#ov-jump-2').getAttribute('aria-label'), 'Return to Face Pull');
    const areas = await sheet.locator('.overview-row').evaluateAll(rs => rs.map(r => {
      const b = r.getBoundingClientRect(), g = r.querySelector('.grip').getBoundingClientRect(), hit = (x, y) => document.elementFromPoint(x, y).closest('button');
      const jump = r.querySelector('.ov-open'), grip = r.querySelector('.grip'), mid = b.top + b.height / 2;
      return [hit(b.right - 3, mid) === jump, hit(b.right - 60, b.top + 3) === jump, hit(b.right - 60, b.bottom - 4) === jump, hit(g.left + 2, mid) === grip, hit(g.right - 2, mid) === grip];
    }));
    assert.deepEqual(areas, areas.map(() => [true, true, true, true, true]), 'the row jumps up to its edges and the handle still drags');
    const now = await sheet.locator('.is-current-row').boundingBox();
    await page.mouse.click(now.x + now.width - 4, now.y + now.height / 2);
    await page.waitForFunction(() => !document.querySelector('#overview-dlg').open);
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.currentExerciseIndex), 2, 'the same exercise');
    assert.deepEqual(await order(), before, 'nothing moved');
    await page.waitForFunction(() => { const r = document.querySelector('#main .set-row').getBoundingClientRect(), s = document.querySelector('.session-strip').getBoundingClientRect(); return r.top >= s.bottom && r.top < innerHeight; });

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    assert.deepEqual(errors, []);
    console.log('overview: 21 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
