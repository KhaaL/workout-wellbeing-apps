// What shares a line on a phone: the note or last session beside the icons, the rest label, overview set counts, Start, History rows, the template pencil. node tests/screen-space.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const LONG = 'Neutral grip, shoulders down, elbows a little in front of the body, slow on the way down and no shrug at the top of the set.';
const ex = (id, name, more = {}) => ({ id, name, category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'other', archived:false, notes:'', url:'', instructions:'', ...more });
const LIB = [
  ex('noted', 'Shoulder Press', { notes:LONG }), ex('plain', 'Push-Up'),
  ex('three', 'Bench Press', { notes:'Eyes under the bar', instructions:'Brace.', url:'https://example.com/bench' }),
  ex('three-plain', 'Seated Cable Row (Neutral Grip Handle Attachment)', { instructions:'Pull.', url:'https://example.com/row' }),
  ex('old', 'Old Lift', { archived:true })];

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:360, height:700 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, newRoutineDraft, get ui(){return ui}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(lib => {
      const t = window.testAPI, day = 864e5, at = Date.now() - 3 * day, ids = lib.filter(e => !e.archived).map(e => e.id);
      t.state.exercises = lib;
      t.state.workouts = [{ id:'w', routineName:'Day', startedAt:at, finishedAt:at + 36e5, notes:'', exercises:ids.map(id => ({ exerciseId:id, name:lib.find(e => e.id === id).name,
        category:'Push', unit:'kg', excludeFromProgression:{ reason:'sleep' }, sets:[{ id:'s' + id, weight:40, reps:9, unit:'kg', completed:true }] })) }];
      t.state.routines = [{ id:'r', name:'Day', items:ids.map((id, i) => ({ id:'i' + i, exerciseId:id, sets:3, repsMin:8, repsMax:12, weight:40 })) }];
      t.startRoutine('r'); t.navigate('today');
    }, LIB);
    const show = (i, more) => page.evaluate(([i, more]) => { const t = window.testAPI, w = t.state.activeWorkout; w.currentExerciseIndex = i; Object.assign(w.exercises[i], more); t.render(); }, [i, more || {}]);
    const box = sel => page.locator(sel).first().evaluate(el => { const r = el.getBoundingClientRect(); return { top:r.top, bottom:r.bottom, left:r.left, right:r.right }; });
    const beside = (a, b) => a.top < b.bottom && b.top < a.bottom && a.right <= b.left + 1;
    const fits = async at => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'no side scroll: ' + at);

    for (const width of [360, 320]){
      await page.setViewportSize({ width, height:700 });
      /* 1. The note sits beside up to three icons, and below four. */
      for (const [i, icons] of [[0, 1], [2, 3]]){
        await show(i, { excludeFromProgression:null });
        assert.equal(await page.locator('#main .ex-links > *').count(), icons);
        assert.ok(beside(await box('#main .ex-notes'), await box('#main .ex-links')), icons + ' icons: the note is beside them');
        await fits('note');
      }
      await show(2, { excludeFromProgression:{ reason:'sleep' } });
      assert.ok((await box('#main .ex-notes')).top >= (await box('#main .ex-links')).bottom, 'four icons: the note is below them');
      await fits('four icons');

      /* 2. Without a note, last session starts open there; three icons leave no room, so it stays behind its icon. */
      await show(1);
      assert.match(await page.locator('#last-line').textContent(), / · 40 × 9 kg$/);
      assert.ok(beside(await box('#last-line'), await box('#main .ex-links')));
      await show(3);
      assert.equal(await page.locator('#last-line').count(), 0);

      /* 3. The resting countdown opens the controls on demand. */
      const label = page.locator('#timer-label');
      assert.equal(await page.locator('#timer-add30').isVisible(), false);
      assert.match(await label.textContent(), /Start/);
      assert.equal(await label.evaluate(el => el.scrollHeight <= el.clientHeight + 1), true, 'a long name is not cut: ' + await label.textContent());
      await page.locator('#rest-button').click(); await page.waitForTimeout(1100);
      assert.equal(await page.locator('#timer-toggle').count(), 0);
      await page.locator('#timer-time').click();
      await page.locator('#timer-toggle').click();
      assert.equal(await page.locator('#timer-reset').isVisible(), true);
      assert.ok(await page.locator('#timer-toggle').isVisible());
      await fits('paused');
      await page.locator('#timer-reset').click();
      await page.locator('#rest-close').click();

      /* 4. Overview: the set count is beside the name, and a long name wraps in full. */
      await page.evaluate(() => { const t = window.testAPI; t.ui.overviewOpen = true; t.render(); });
      const row = '#overview-dlg .overview-row[data-idx="3"] ';
      assert.ok(beside(await box(row + '.ov-title'), await box(row + '.ov-meta')));
      assert.equal(await page.locator(row + '.ov-title').evaluate(el => el.scrollWidth <= el.clientWidth), true, 'the name is not cut');
      const marked = '#overview-dlg .overview-row[data-idx="2"] ';
      assert.ok((await box(marked + '.ov-meta')).top >= (await box(marked + '.ov-title')).bottom - 1, 'a row with a chip keeps its second line');
      await page.evaluate(() => { const t = window.testAPI; t.ui.overviewOpen = false; t.render(); });
    }
    await page.setViewportSize({ width:360, height:700 });

    /* 5. Workout tab: Start is on the template's line, and the last session is one button to History. */
    await page.evaluate(() => { const t = window.testAPI; t.state.activeWorkout = null; t.navigate('today'); });
    assert.ok(beside(await box('.list-row.has-start .list-open'), await box('.list-row.has-start [data-action="routine-start"]')));
    await page.getByRole('region', { name:'Last session' }).getByRole('button').click();
    assert.equal(await page.locator('h1').textContent(), 'History');

    /* 6. History: the date is right under the name, and the chip stays in one piece. */
    const hist = await page.locator('.hist-row').first().evaluate(r => { const b = r.querySelector('b').getBoundingClientRect(), k = r.querySelector('.k').getBoundingClientRect(); return [k.top - b.bottom, r.querySelector('.status-chip').getClientRects().length]; });
    assert.ok(hist[0] < 6, 'gap ' + hist[0]); assert.equal(hist[1], 1);

    /* 7. Exercises: notes in full; what archiving does is said while the archived ones are shown. */
    await page.evaluate(() => window.testAPI.navigate('exercises'));
    assert.ok((await page.locator('#ex-list').textContent()).includes(LONG));
    assert.equal(await page.locator('#ex-list .quote').first().evaluate(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1), true);
    const about = page.getByText('Archived exercises are hidden in History');
    assert.equal(await about.count(), 0);
    await page.locator('#ex-archived-toggle').click();
    assert.equal(await about.count(), 1);

    /* 8. Template editor: the pencil is on the name's line. */
    await page.evaluate(() => { const t = window.testAPI; t.navigate('today'); t.ui.routineDraft = t.newRoutineDraft(t.state.routines[0]); t.render(); });
    const name = await box('.item-row .item-name'), pencil = await box('.item-row .ri-more'), sets = await box('.item-row .field');
    assert.ok(pencil.top < name.bottom && pencil.bottom <= sets.top + 4, 'pencil on the name\'s line, above the fields');
    await fits('template');

    /* 9. A wide screen: the title is shown, the note is under it, and Finish stays on the title's line. */
    await page.setViewportSize({ width:1000, height:800 });
    await page.evaluate(() => { const t = window.testAPI; t.ui.routineDraft = null; t.startRoutine('r'); t.navigate('today'); });
    assert.ok((await box('#main .ex-notes')).top >= (await box('#workout-title')).bottom - 1);
    assert.ok(beside(await box('#workout-title'), await box('.workout-head-actions')), 'a long note does not push Finish down');

    /* 10. A short exercise that fits above the bar does not scroll; a long one scrolls clear of the bar, which stays at the bottom edge. */
    const setCount = n => page.evaluate(n => { const t = window.testAPI, w = t.state.activeWorkout, entry = w.exercises[1]; w.currentExerciseIndex = 1;
      entry.sets = Array.from({ length:n }, (_, i) => ({ ...entry.sets[0], id:'n' + i })); t.render(); scrollTo(0, 0); }, n);
    const settled = () => page.waitForFunction(() => { const bar = document.querySelector('.actionbar').getBoundingClientRect();
      return Math.abs(bar.bottom - innerHeight) <= 1 && (innerWidth > 700 || document.documentElement.style.getPropertyValue('--action-h') === Math.ceil(bar.height) + 'px'); });
    for (const [width, height] of [[360, 700], [390, 844], [1000, 900]]){
      await page.setViewportSize({ width, height });
      await setCount(1); await settled();
      assert.equal(await page.evaluate(() => { scrollTo(0, 1e5); return scrollY; }), 0, width + 'px: one set fits, so the page does not scroll');
      await setCount(12); await settled();
      assert.ok(await page.evaluate(() => { scrollTo(0, 1e5); return scrollY; }) > 0, width + 'px: twelve sets scroll');
      assert.ok((await box('.ex-panel')).bottom <= (await box('.actionbar')).top, width + 'px: the bar covers nothing at the end');
    }

    assert.deepEqual(errors, []);
    console.log('screen-space: 10 parts passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
