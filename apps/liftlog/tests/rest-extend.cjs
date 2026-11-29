// +0:30 on a running rest: the clock and the alarm both move to 30 s past the time left. node tests/rest-extend.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport:{ width:390, height:844 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ startEmpty:()=>workoutController().startEmpty(), loadTimer, startTimer, addThirty, timerLeft, get timer(){return timer}, get state(){return state} }`);
    await page.clock.install({ time:new Date('2026-01-20T09:00:00Z') });
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => { const t = window.testAPI; t.startEmpty(); t.loadTimer(90); t.startTimer(); });
    await page.clock.runFor(80000);
    const after = await page.evaluate(() => { const t = window.testAPI; t.addThirty(); return { left:t.timerLeft(t.timer), remaining:t.timer.remaining }; });
    assert.ok(Math.abs(after.left - 40) < 1, 'the clock shows 10 s + 30 s: ' + after.left);
    assert.ok(Math.abs(after.remaining - 40) < 1, 'the alarm is scheduled from the time left, not the 90 s rest: ' + after.remaining);
    await page.evaluate(() => { const t = window.testAPI; t.timer.running = false; t.timer.remaining = 20; t.addThirty(); });
    assert.equal(await page.evaluate(() => window.testAPI.timer.remaining), 50, 'a paused rest adds 30 s to what is left');
    assert.deepEqual(errors, []);
    console.log('PASS +0:30 moves the clock and the alarm to 30 s past the time left');
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
