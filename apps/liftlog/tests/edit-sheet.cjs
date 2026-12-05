// Exercises → an exercise's sheet → Edit: the editor is a sheet, not a form in the list. node tests/edit-sheet.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    for (const [width, height] of [[360, 640], [1000, 800]]) {
      const page = await browser.newPage({ viewport:{ width, height } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      const html = appWithTestAPI(`{ navigate, get ui(){return ui}, get state(){return state} }`);
      await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
      await page.goto('https://liftlog.test/');
      await page.evaluate(() => {
        const t = window.testAPI, mk = (id, name) => ({ id, name, category:'Push', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'horizontal_push', archived:false, notes:'', url:'' });
        t.state.exercises = [mk('a', 'Chest Press'), mk('b', 'Incline Press')];
        t.state.routines = []; t.state.workouts = []; t.state.activeWorkout = null; t.state.exerciseLinks = [];
        t.navigate('exercises');
      });
      const where = width + 'px';
      const sheet = name => page.getByRole('dialog', { name });
      const focusId = () => page.evaluate(() => document.activeElement && document.activeElement.id);
      const draft = () => page.evaluate(() => window.testAPI.ui.exerciseDraft);

      /* 1. Edit swaps the exercise's sheet for an editor sheet; the list gets no inline form. */
      await page.locator('#open-exercise-a').click();
      await sheet('Chest Press').waitFor();
      await page.locator('#detail-edit').click();
      const editor = sheet('Edit Chest Press');
      await editor.waitFor();
      assert.equal(await editor.locator('[data-field="name"]').inputValue(), 'Chest Press', where);
      assert.equal(await page.locator('#ex-list #ex-edit-form, #ex-list .is-editing').count(), 0, where + ': no inline editor in the list');
      assert.equal(await page.locator('#detail-dlg #ex-edit-form').count(), 1, where + ': the form is in the sheet');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, where + ': fits the width');
      const save = editor.getByRole('button', { name:'Save', exact:true });
      const box = await save.boundingBox();
      assert.ok(box && box.y >= 0 && box.y + box.height <= height, where + ': Save is on screen ' + JSON.stringify(box));

      /* Save opens under the pointer after a click on Edit, so hovering it has to keep it readable. */
      await page.mouse.move(2, 2);
      const fill = () => save.evaluate(b => getComputedStyle(b).backgroundColor);
      const idle = await fill();
      await save.hover();
      assert.equal(await fill(), idle, where + ': hovered Save keeps its primary colour');
      await page.mouse.move(2, 2);

      /* 2. Save writes the exercise, closes the sheet and returns focus to the row. */
      await editor.locator('[data-field="name"]').fill('Chest Press Machine');
      await editor.locator('[data-field="notes"]').fill('Seat 4');
      await save.click();
      await page.waitForFunction(() => !document.querySelector('#detail-dlg').open);
      assert.deepEqual(await page.evaluate(() => { const e = window.testAPI.state.exercises[0]; return [e.name, e.notes]; }), ['Chest Press Machine', 'Seat 4'], where);
      assert.equal(await draft(), null, where + ': the draft is cleared');
      assert.equal(await focusId(), 'open-exercise-a', where + ': focus returns to the exercise row');

      /* 3. A name another exercise already has keeps the editor open with its text. */
      await page.locator('#open-exercise-a').click();
      await page.locator('#detail-edit').click();
      const second = sheet('Edit Chest Press Machine');
      await second.locator('[data-field="name"]').fill('Incline Press');
      await second.getByRole('button', { name:'Save', exact:true }).click();
      assert.equal(await page.evaluate(() => document.querySelector('#detail-dlg').open), true, where + ': the editor stays open on a name clash');
      assert.equal(await second.locator('[data-field="name"]').inputValue(), 'Incline Press', where + ': the typed name is kept');
      assert.equal(await page.evaluate(() => window.testAPI.state.exercises[0].name), 'Chest Press Machine', where + ': nothing was saved');

      /* 4. Cancel discards the draft and returns focus to the row. */
      await second.getByRole('button', { name:'Cancel', exact:true }).click();
      await page.waitForFunction(() => !document.querySelector('#detail-dlg').open);
      assert.equal(await draft(), null, where);
      assert.equal(await focusId(), 'open-exercise-a', where);

      /* 5. Escape closes the editor the same way. */
      await page.locator('#open-exercise-a').click();
      await page.locator('#detail-edit').click();
      await sheet('Edit Chest Press Machine').waitFor();
      await page.keyboard.press('Escape');
      await page.waitForFunction(() => !document.querySelector('#detail-dlg').open && !window.testAPI.ui.exerciseDraft);
      assert.equal(await draft(), null, where + ': Escape clears the draft');
      assert.equal(await focusId(), 'open-exercise-a', where + ': Escape returns focus to the row');
      assert.equal(await page.evaluate(() => window.testAPI.state.exercises[0].name), 'Chest Press Machine', where);
      assert.deepEqual(errors, [], where);
      await page.close();
    }
    console.log('edit-sheet: checks passed at phone and desktop width');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
