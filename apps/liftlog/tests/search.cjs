// Typing in a search box: every key is kept, the caret stays, and only the results change. node tests/search.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } }), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ startRoutine, navigate, render, get state(){return state} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    /* One finished workout, so History has a row to search. */
    const { exercise, routine } = await page.evaluate(() => {
      const t = window.testAPI, r = t.state.routines[0];
      t.startRoutine(r.id);
      const w = t.state.activeWorkout; t.state.activeWorkout = null;
      w.finishedAt = w.startedAt + 3600000; t.state.workouts.unshift(w);
      t.navigate('exercises');
      return { exercise:t.state.exercises.find(e => !e.archived).name, routine:r.name };
    });

    const search = page.locator('#ex-search');
    await search.click();
    await page.evaluate(() => { window.searchBox = document.getElementById('ex-search'); });
    await page.keyboard.type(exercise);
    assert.equal(await search.inputValue(), exercise, 'every typed character stays in the box');
    assert.ok((await page.locator('#ex-list .list-name').allTextContents()).includes(exercise), 'the typed name is listed');
    assert.equal(await page.evaluate(() => document.activeElement === window.searchBox), true,
      'the box being typed in is the same element, still focused');
    await page.keyboard.press('Home'); await page.keyboard.type('x');
    assert.equal(await search.inputValue(), 'x' + exercise, 'the caret stays where it was put');
    assert.equal(await page.locator('#ex-list .list-row').count(), 0);
    assert.match(await page.locator('#main').innerText(), /No exercises match this view/);
    await search.fill('');
    await page.keyboard.type('zzz');
    assert.equal(await page.locator('#ex-list .list-row').count(), 0, 'hidden movement ids do not match');

    await page.evaluate(() => window.testAPI.navigate('history'));
    const history = page.locator('#history-search');
    await history.click();
    await page.keyboard.type(routine);
    assert.equal(await history.inputValue(), routine, 'History search keeps every character');
    assert.ok(await page.locator('.hist-row').count() >= 1, 'the template name finds its workouts');
    await page.keyboard.type('zzz');
    assert.equal(await page.locator('.hist-row').count(), 0);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'history-search');
    assert.deepEqual(errors, []);
    console.log('PASS typing in the Exercises and History search boxes keeps every key');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
