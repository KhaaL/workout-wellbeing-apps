// The History session editor is a sheet over a copy of the session: Save writes it as one Recent change with Undo, Cancel asks before dropping changes, and History stays as it was until Save. node apps/liftlog/tests/session-editor.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

const DAY = 86400000;

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport:{ width:390, height:844 } })).newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, startRoutine, toggleSet, finishWorkout, openDetail, recentChanges,
      get ui(){return ui}, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(DAY => {
      const t = window.testAPI;
      t.state.exercises = [{ id:'sq', name:'Squat', category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'' }];
      t.state.routines = [{ id:'r', name:'Legs', items:[{ id:'i', exerciseId:'sq', sets:3, repsMin:8, repsMax:10, weight:80 }] }];
      t.state.workouts = [];
      for (const [name, ago] of [['Older', 3], ['Newer', 1]]){
        t.startRoutine('r');
        const w = t.state.activeWorkout;
        w.exercises[0].sets.forEach(s => t.toggleSet(s.id));
        t.finishWorkout();
        const done = t.state.workouts.find(x => x.id === w.id);
        done.routineName = name; done.startedAt -= ago * DAY; done.finishedAt -= ago * DAY;
      }
      t.state.workouts.sort((a, b) => b.startedAt - a.startedAt);
      t.ui.detail = null; t.navigate('history');
    }, DAY);
    const history = () => page.evaluate(() => window.testAPI.state.workouts.map(w => w.routineName + ':' + w.exercises[0].sets.length));
    const newerId = await page.evaluate(() => window.testAPI.state.workouts[0].id);
    const editor = page.getByRole('dialog', { name:'Edit session' });
    const openEditor = async () => {
      await page.evaluate(id => window.testAPI.openDetail('workout', id), newerId);
      await page.locator('#detail-edit').click();
    };

    /* 1. Edit session swaps the session's sheet for the editor sheet; nothing edits in the page. */
    await openEditor();
    assert.equal(await editor.isVisible(), true);
    assert.equal(await page.locator('#main #hedit').count(), 0, 'no editor under the History row');
    const footer = await page.locator('#detail-actions button').evaluateAll(bs => bs.map(b => b.getAttribute('aria-label') || b.textContent.trim()));
    assert.deepEqual(footer, ['Cancel', 'Save session'], 'Cancel, then Save on the right');

    /* 2. Edits stay in the editor until Save. Save writes them as one Recent change, and its Undo restores the session. */
    await editor.getByLabel('Session name').fill('Leg day');
    await editor.locator('[data-action="hset-add"]').click();
    assert.deepEqual(await history(), ['Newer:3', 'Older:3'], 'History is unchanged while editing');
    const changesBefore = await page.evaluate(() => window.testAPI.recentChanges.list().length);
    await page.getByRole('button', { name:'Save session', exact:true }).click();
    assert.deepEqual(await history(), ['Leg day:4', 'Older:3']);
    assert.equal(await page.getByRole('dialog', { name:'Leg day' }).isVisible(), true, 'Save returns to the session sheet');
    assert.equal(await page.evaluate(() => window.testAPI.recentChanges.list().length), changesBefore + 1, 'one Recent change for the whole edit');
    await page.locator('#toast-region button', { hasText:'Undo' }).click();
    assert.deepEqual(await history(), ['Newer:3', 'Older:3'], 'Undo restores the session as it was');

    /* 3. Cancel without changes closes at once, back on the session sheet. */
    await openEditor();
    await page.locator('#detail-actions').getByRole('button', { name:'Cancel', exact:true }).click();
    assert.equal(await page.getByRole('dialog', { name:'Newer' }).isVisible(), true);

    /* 4. Cancel with changes asks first. Keep editing keeps the typed value; Discard drops it. */
    await openEditor();
    await editor.getByLabel('Session name').fill('Typo');
    await page.locator('#detail-actions').getByRole('button', { name:'Cancel', exact:true }).click();
    const ask = page.getByRole('dialog', { name:'Discard changes to this session?' });
    await ask.getByRole('button', { name:'Cancel', exact:true }).click();
    assert.equal(await editor.getByLabel('Session name').inputValue(), 'Typo', 'the editor comes back as it was');
    await page.locator('#detail-actions').getByRole('button', { name:'Cancel', exact:true }).click();
    await ask.getByRole('button', { name:'Discard', exact:true }).click();
    assert.deepEqual(await history(), ['Newer:3', 'Older:3']);
    assert.equal(await page.getByRole('dialog', { name:'Newer' }).isVisible(), true);

    /* 5. Esc with changes asks too. */
    await openEditor();
    await editor.getByLabel('Session name').fill('Typo');
    await page.keyboard.press('Escape');
    await ask.waitFor();
    assert.equal(await editor.isVisible(), true, 'Esc asks before dropping changes, over the open editor');
    await ask.getByRole('button', { name:'Discard', exact:true }).click();
    assert.deepEqual(await history(), ['Newer:3', 'Older:3']);

    /* 6. Deleting a set and moving the start time wait for Save; a start before the older session reorders History then. */
    await openEditor();
    await editor.locator('.hset-more').first().click();
    await page.getByRole('button', { name:'Delete set 1', exact:true }).click();
    const started = editor.getByLabel('Started');
    await started.fill('2020-01-01T08:00');
    await started.press('Tab');
    assert.deepEqual(await history(), ['Newer:3', 'Older:3'], 'nothing written before Save');
    await page.getByRole('button', { name:'Save session', exact:true }).click();
    assert.deepEqual(await history(), ['Older:3', 'Newer:2'], 'Save writes the deletion and reorders History');

    assert.deepEqual(errors, []);
    console.log('session editor: 6 checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
