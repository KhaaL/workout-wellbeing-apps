// Swiping the exercise card sideways steps to the next or previous exercise. node tests/swipe.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport:{ width:390, height:600 }, isMobile:true, hasTouch:true, serviceWorkers:'block' });
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, startRoutine, currentMemberIndex, get state(){return state}, get ui(){return ui} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.addInitScript(() => { localStorage.setItem('liftlog.v1.one-set-view','0'); });
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => {
      const t = window.testAPI;
      t.state.exercises = ['Squat', 'Row', 'Press'].map((name, i) => ({ id:'e' + i, name, category:'Legs', unit:'kg', notes:'Slow on the way down' }));
      t.state.workouts = []; t.state.routines = [{ id:'r', name:'Day', items:[0, 1, 2].map(i => ({ id:'i' + i, exerciseId:'e' + i, sets:8, repsMin:5, repsMax:8, weight:40 })) }];
      t.startRoutine('r'); t.navigate('today');
    });
    /* Real touch input through the browser, so touch-action and scrolling take part. */
    const cdp = await context.newCDPSession(page);
    const touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints:points.map(([x, y], id) => ({ x, y, id })) });
    const at = () => page.evaluate(() => window.testAPI.currentMemberIndex(window.testAPI.state.activeWorkout));
    const swipe = async (x, y, dx, dy = 0) => {
      await touch('touchStart', [x, y]);
      for (let i = 1; i <= 8; i++) await touch('touchMove', [x + dx * i / 8, y + dy * i / 8]);
      await touch('touchEnd'); await page.waitForTimeout(80);
    };
    const mid = async sel => { const b = await page.locator(sel).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    const note = await mid('#main .ex-notes');

    /* 1. Left is next, right is previous, and focus lands on the exercise as after an arrow. */
    await swipe(300, note[1], -150); assert.equal(await at(), 1, 'left opens the next exercise');
    assert.equal(await page.locator('#workout-title').textContent(), 'Row');
    assert.equal(await page.evaluate(() => document.querySelector('.ex-panel').style.transform), '', 'the card is back in place');
    await swipe(100, note[1], 150); assert.equal(await at(), 0, 'right opens the previous exercise');

    /* 2. Nothing before the first; past the last the arrow wraps up, the swipe stops. */
    await swipe(100, note[1], 150); assert.equal(await at(), 0);
    await swipe(300, note[1], -150); await swipe(300, note[1], -150); assert.equal(await at(), 2);
    await swipe(300, note[1], -150); assert.equal(await at(), 2);
    assert.equal(await page.evaluate(() => window.testAPI.ui.overviewOpen || !!document.querySelector('dialog[open]')), false, 'no overview and no finish question');
    await swipe(100, note[1], 150); assert.equal(await at(), 1);

    /* 3. Short, slanted and edge swipes, and swipes from a field or a Done box, change nothing. */
    await swipe(300, note[1], -45); assert.equal(await at(), 1, 'too short');
    await swipe(300, note[1], -90, 80); assert.equal(await at(), 1, 'slanted');
    await page.evaluate(() => scrollTo(0, 0));
    await swipe(12, note[1], 150); assert.equal(await at(), 1, 'from the screen edge');
    for (const sel of ['#main [data-field="reps"]', '#main [data-action="toggle-set"]']){
      const [x, y] = await mid(sel); await swipe(x, y, x > 200 ? -150 : 150); assert.equal(await at(), 1, 'from ' + sel);
    }
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[1].sets.some(s => s.completed)), false);

    /* 4. A vertical drag still scrolls the page, and two fingers never step. */
    await swipe(200, 400, 0, -200); await page.waitForTimeout(300);
    assert.ok(await page.evaluate(() => scrollY) > 50, 'the page scrolls'); assert.equal(await at(), 1);
    await page.evaluate(() => scrollTo(0, 0));
    await touch('touchStart', [250, note[1]]); await touch('touchStart', [250, note[1]], [150, note[1]]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [250 - i * 12, note[1]], [150 - i * 12, note[1]]);
    await touch('touchEnd'); await page.waitForTimeout(80); assert.equal(await at(), 1, 'two fingers');

    /* 5. A swipe that starts on a button does not press it; a tap after it does. */
    const more = page.locator('#main .ex-panel button', { hasText:'More' }).first();
    await more.scrollIntoViewIfNeeded(); const box = await more.boundingBox();
    await swipe(box.x + box.width / 2, box.y + box.height / 2, 120); assert.equal(await at(), 0);
    assert.equal(await page.locator('dialog[open]').count(), 0, 'the swiped button did not run');
    await page.locator('#btn-next-ex').tap(); await page.waitForTimeout(80); assert.equal(await at(), 1, 'a tap right after a swipe counts');

    /* 6. Typed text is kept when a swipe leaves the exercise. */
    await page.evaluate(() => { scrollTo(0, 0); document.activeElement.blur(); });
    const weight = page.locator('#main [data-field="weight"]').first(); await weight.fill('42.5');
    const y = (await mid('#main .ex-notes'))[1]; await swipe(300, y, -150); assert.equal(await at(), 2);
    assert.equal(await page.evaluate(() => window.testAPI.state.activeWorkout.exercises[1].sets[0].weight), 42.5);

    assert.deepEqual(errors, []);
    console.log('swipe: 6 parts passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
