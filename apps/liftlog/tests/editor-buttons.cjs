// One look for the same action everywhere: the floppy-disk save on every editor, the trash icon on every sheet, one exercise picker, one Progression row. node tests/editor-buttons.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:900 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, openDetail, get ui(){return ui}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => {
      const t = window.testAPI, now = Date.now(), mk = (id, name) => ({ id, name, category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_push', archived:false, notes:'', url:'' });
      t.state.exercises = [mk('a', 'Chest Press'), mk('b', 'Pec Fly'), mk('c', 'Dip Machine')];
      t.state.routines = [{ id:'r', name:'Push', items:[{ id:'i1', exerciseId:'a', sets:3, repsMin:8, repsMax:10 }] }];
      t.state.activeWorkout = null;
      t.state.workouts = [{ id:'w1', routineId:'r', routineName:'Push', startedAt:now - 86400000, finishedAt:now - 86400000 + 3600000, notes:'',
        exercises:[{ exerciseId:'a', name:'Chest Press', category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_push', notes:'', skipped:false,
          plannedSets:1, targetRepsMin:8, targetRepsMax:10, sets:[{ id:'s1', weight:50, reps:8, rir:2, completed:true, completedAt:now - 86400000 + 600000, unit:'kg' }] }] }];
      t.render();
    });
    /* Every editor footer reads Cancel, then Save on the right. */
    const footer = loc => loc.locator('button').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label') || b.textContent.trim()));
    /* On a phone the two share one row in equal halves. */
    const halves = () => page.locator('#detail-actions button').evaluateAll(bs => { const [c, v] = bs.map(b => b.getBoundingClientRect());
      return bs.length === 2 && c.top === v.top && c.right < v.left && Math.abs(c.width - v.width) < 1; });
    const isSave = loc => loc.evaluate(b => !!b.querySelector('svg path[d^="M5 3h11"]') && b.textContent.trim() === b.querySelector('.sr-only').textContent.trim());

    /* 1. The history sheet deletes with the trash icon, as the routine and exercise sheets do. */
    await page.evaluate(() => { window.testAPI.navigate('history'); window.testAPI.openDetail('workout', 'w1'); });
    const del = page.locator('#detail-delete-workout');
    assert.equal(await del.getAttribute('aria-label'), 'Delete session');
    assert.equal(await del.evaluate(b => !!b.querySelector('svg') && !b.querySelector('span:not(.sr-only)')), true, 'icon only');
    /* Edit is the pencil alone, last, and Delete, Copy and Edit share one row down to 320 px. */
    const iconOnly = loc => loc.evaluate(b => !!b.querySelector('svg') && [...b.querySelectorAll('span:not(.sr-only)')].every(t => !t.getClientRects().length));
    const actionRows = () => page.locator('#detail-actions button').evaluateAll(bs => new Set(bs.map(b => Math.round(b.getBoundingClientRect().top))).size);
    assert.equal(await page.locator('#detail-edit').getAttribute('aria-label'), 'Edit session');
    assert.equal(await iconOnly(page.locator('#detail-edit')), true, 'Edit session is the pencil alone');
    assert.deepEqual(await footer(page.locator('#detail-actions')), ['Delete session', 'Copy to clipboard', 'Save as template…', 'Edit session']);
    assert.equal(await actionRows(), 1, 'one row at 390 px');
    await page.setViewportSize({ width:320, height:900 });
    assert.equal(await actionRows(), 1, 'one row at 320 px');
    assert.equal(await iconOnly(page.locator('#detail-copy')), true, 'Copy shows its icon alone below 360 px');
    await page.setViewportSize({ width:390, height:900 });

    /* 2. The history editor saves with the floppy disk and shows the Progression row. */
    await page.locator('#detail-edit').click();
    const saveSession = page.getByRole('button', { name:'Save session', exact:true });
    assert.equal(await isSave(saveSession), true);
    assert.equal(await page.locator('#hedit .ov-tool .ov-tool-title').textContent(), 'Progression');
    assert.equal(await page.locator('#hedit [data-action="exclude-all"]').textContent(), 'Exclude all…');
    assert.deepEqual(await footer(page.locator('#detail-actions')), ['Cancel', 'Save session'], 'session editor: Cancel, then Save');
    assert.equal(await halves(), true, 'session editor: one row');
    await saveSession.click();
    await page.getByRole('dialog', { name:'Push' }).waitFor();   /* Save returns to the session sheet */
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !window.testAPI.ui.detail);   /* set by the sheet's close event */

    /* 3. The routine editor saves with the floppy disk and adds through the picker dialog. */
    await page.evaluate(() => { window.testAPI.navigate('today'); window.testAPI.openDetail('routine', 'r'); });
    assert.equal(await page.locator('#detail-edit').getAttribute('aria-label'), 'Edit Push');
    assert.equal(await iconOnly(page.locator('#detail-edit')), true, 'the routine sheet\u2019s Edit is the pencil alone');
    await page.locator('#detail-edit').click();
    assert.equal(await isSave(page.getByRole('button', { name:'Save template', exact:true })), true);
    assert.equal(await page.locator('#routine-form select#routine-add-select').count(), 0, 'no inline picker');
    await page.locator('#routine-add-open').click();
    const pick = page.getByRole('dialog', { name:'Add exercise' });
    await pick.locator('select').selectOption({ label:'Dip Machine' });
    await pick.getByRole('button', { name:'Add' }).click();
    await page.waitForFunction(() => window.testAPI.ui.routineDraft && window.testAPI.ui.routineDraft.items.some(it => it.exerciseId === 'c'));
    await page.getByRole('button', { name:'Save template', exact:true }).click();
    await page.waitForFunction(() => window.testAPI.state.routines[0].items.length === 2);

    /* 4. The exercise editor and the set editor save with the floppy disk. */
    await page.evaluate(() => { window.testAPI.navigate('exercises'); window.testAPI.openDetail('exercise', 'a'); });
    assert.equal(await page.locator('#detail-edit').getAttribute('aria-label'), 'Edit Chest Press');
    assert.equal(await iconOnly(page.locator('#detail-edit')), true, 'the exercise sheet\u2019s Edit is the pencil alone');
    for (const archived of [true, false]) for (const width of [320, 343, 359, 360, 390, 412, 480, 481]){
      await page.setViewportSize({ width, height:900 });
      await page.evaluate(on => { const t = window.testAPI; t.state.exercises[0].archived = on; t.render(); }, archived);
      assert.equal(await actionRows(), 1, 'the exercise sheet\u2019s actions share one row at ' + width + ' px, archived: ' + archived);
      assert.equal(await page.locator('#detail-actions').evaluate(d => d.scrollWidth <= d.clientWidth), true, 'nothing overflows at ' + width + ' px');
    }
    await page.setViewportSize({ width:390, height:900 });
    /* Merge and Archive are behind More…; Merge opens its form in the list. */
    assert.deepEqual(await footer(page.locator('#detail-actions')), ['Delete Chest Press', 'More for Chest Press', 'Duplicate Chest Press', 'Edit Chest Press']);
    const more = page.getByRole('dialog', { name:'More for Chest Press' });
    await page.locator('#detail-more').click();
    assert.deepEqual(await more.locator('button').allTextContents(), ['Merge…', 'Archive', 'Cancel']);
    await more.getByRole('button', { name:'Merge…' }).click();
    await page.locator('#ex-merge-form').waitFor();
    assert.equal(await page.evaluate(() => document.activeElement.id), 'ex-merge-form', 'the merge form takes the focus');
    await page.locator('[data-action="ex-merge-cancel"]').click();
    await page.evaluate(() => window.testAPI.openDetail('exercise', 'a'));
    await page.locator('#detail-edit').click();
    assert.equal(await isSave(page.getByRole('dialog', { name:'Edit Chest Press' }).getByRole('button', { name:'Save', exact:true })), true);
    assert.deepEqual(await footer(page.locator('#detail-actions')), ['Cancel', 'Save'], 'exercise editor: Cancel, then Save');
    for (const width of [320, 343, 390]){
      await page.setViewportSize({ width, height:900 });
      assert.equal(await halves(), true, 'exercise editor: one row at ' + width + ' px');
    }
    await page.evaluate(() => { const t = window.testAPI; t.ui.exerciseDraft = null; t.startRoutine('r'); t.navigate('today'); });
    await page.locator('#main .set-done-btn').first().click();
    await page.locator('#main .set-row.is-done .set-summary').first().click();
    assert.equal(await isSave(page.locator('dialog.numeric-editor').getByRole('button', { name:'Save changes', exact:true })), true);
    assert.deepEqual(await footer(page.locator('dialog.numeric-editor .editor-pair')), ['Cancel', 'Save changes'], 'set editor: Cancel, then Save');

    assert.deepEqual(errors, []);
    console.log('editor-buttons: 28 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
