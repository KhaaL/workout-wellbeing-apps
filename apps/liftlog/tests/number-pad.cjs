// Number fields ask the phone for its number pad. A rep range uses the pad's decimal key as its dash: 8.12 becomes 8–12.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext({ viewport:{ width:343, height:667 }, isMobile:true, hasTouch:true });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const html = appWithTestAPI(`{ navigate, render, newRoutineDraft, get state(){return state}, get ui(){return ui} }`);
    await page.route('https://liftlog.test/**', route => route.fulfill({ contentType:'text/html', body:html }));
    await page.addInitScript(() => { localStorage.setItem('liftlog.v1.one-set-view','0'); });
    await page.goto('https://liftlog.test/');
    await page.evaluate(() => {
      const t = window.testAPI;
      const def = (id, name) => ({ id, name, category:'Legs', unit:'kg' });
      const item = { sets:3, repsMin:5, repsMax:8, weight:60, targetRir:2 };
      t.state.exercises = [def('a', 'Squat'), def('b', 'Leg Press')]; t.state.workouts = [];
      const plan = [{ type:'warmup', weight:20, reps:5 }, { type:'working', weight:60, repsMin:5, repsMax:8, targetRir:2 }];
      t.state.routines = [{ id:'r1', name:'Legs', items:[{ ...item, id:'i0', exerciseId:'a' }, { ...item, id:'i1', exerciseId:'b', setPlan:plan }] }];
      t.navigate('today'); t.ui.routineDraft = t.newRoutineDraft(t.state.routines[0]); t.render();
    });
    const pads = root => page.locator(root).locator('input[type="number"], [data-range], [data-sp="reps"]').evaluateAll(all => all.map(i => i.inputMode));

    /* 1. The template editor. */
    assert.deepEqual(await pads('#routine-form'), ['numeric', 'decimal', 'numeric', 'decimal'], 'sets, reps, RIR and weight open the number pad');
    assert.equal(await page.locator('#routine-form .range-tip').isVisible(), true, 'a phone shows how to type a range');
    const reps = page.locator('#routine-form [data-range]');
    const item = () => page.evaluate(() => { const i = window.testAPI.ui.routineDraft.items[0]; return [i.repsMin, i.repsMax]; });
    for (const key of ['.', ',', '-']){
      await reps.fill(''); await reps.pressSequentially('8' + key + '12');
      assert.deepEqual(await item(), [8, 12], '8' + key + '12 is the range 8 to 12');
      assert.equal(await reps.inputValue(), key === '-' ? '8-12' : '8–12');
      assert.equal(await reps.evaluate(i => i.checkValidity()), true);
    }
    await reps.fill('812'); await reps.evaluate(i => i.setSelectionRange(1, 1)); await page.keyboard.type('.');
    assert.deepEqual(await reps.evaluate(i => [i.value, i.selectionStart]), ['8–12', 2], 'the cursor stays after the dash');
    await reps.fill('10');
    assert.deepEqual(await item(), [10, 10], 'a single count still works');

    /* 2. The set plan editor. */
    await page.locator('#ri-plan-1').tap();
    const sets = page.locator('dialog.set-plan-editor');
    assert.deepEqual(await pads('dialog.set-plan-editor'), ['decimal', 'numeric', 'decimal', 'decimal', 'numeric'], 'a warm-up takes one count, a working set a range');
    const range = sets.locator('[data-range]');
    await range.fill(''); await range.pressSequentially('6,10');
    await sets.getByRole('button', { name:'Save sets' }).tap();
    await page.waitForFunction(() => !document.querySelector('dialog.set-plan-editor'));
    assert.deepEqual(await page.evaluate(() => { const e = window.testAPI.ui.routineDraft.items[1].setPlan[1]; return [e.repsMin, e.repsMax]; }), [6, 10]);

    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'nothing overflows a phone');
    assert.deepEqual(errors, []);
    if (process.env.SHOT) await page.screenshot({ path:process.env.SHOT, fullPage:true });
    console.log('number-pad: ok');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
