// Typing a set value: one debounced write of the state, not one per keystroke, and the value survives a reload. node tests/typing.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport:{ width:390, height:844 } }), page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ startRoutine, navigate, get state(){return state} }`);
    await page.clock.install({ time:new Date('2026-01-20T09:00:00Z') });
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.addInitScript(() => {
      const write = Storage.prototype.setItem;window.stateWrites = 0;
      Storage.prototype.setItem = function(key, value){ if (key === 'liftlog.v1') window.stateWrites++; return write.call(this, key, value); };
    });
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => { const t = window.testAPI; t.startRoutine(t.state.routines[0].id); t.navigate('today'); });
    await page.clock.runFor(1000);
    const reps = page.locator('input[data-bind="set"][data-change="set-reps"]').first();
    const changes = () => page.evaluate(() => JSON.parse(localStorage.getItem('liftlog.v1.recent-changes') || '[]').length);
    await reps.click();const before = await changes();await page.evaluate(() => { window.stateWrites = 0; });
    await page.keyboard.type('123');
    assert.equal(await page.evaluate(() => window.stateWrites), 0, 'keystrokes alone write nothing yet');
    await page.clock.runFor(400);
    assert.equal(await page.evaluate(() => window.stateWrites), 1, 'one debounced write for three digits');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('liftlog.v1')).activeWorkout.exercises[0].sets[0].reps);
    assert.equal(saved, 123, 'the typed value is saved');
    assert.ok(await changes() > before, 'History → Recent changes still records the edit');
    assert.deepEqual(errors, []);
    console.log('PASS typing a set value writes the state once, after the debounce');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
