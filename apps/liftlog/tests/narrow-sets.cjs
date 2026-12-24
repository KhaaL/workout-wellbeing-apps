// Narrow screens: at 320 and 359 px the open set row shows "102.5" and "10–12" whole, stays inside its card and keeps 44 px buttons. node apps/liftlog/tests/narrow-sets.cjs after npm run build.
const assert = require('node:assert/strict');
const { appWithTestAPI, launchBrowser } = require('./harness.cjs');

(async () => {
  const browser = await launchBrowser();
  let checks = 0;
  try {
    for (const width of [320, 359]) for (const effort of ['rir', 'none']) {
      const page = await browser.newPage({ viewport:{ width, height:700 } });
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.route('https://liftlog.test/**', r => r.fulfill({ contentType:'text/html', body:appWithTestAPI(`{ navigate, render, startRoutine, get state(){return state} }`) }));
      await page.goto('https://liftlog.test/');
      await page.evaluate(effort => { const t = window.testAPI; t.state.settings.effortMetric = effort;
        t.state.exercises = [{ id:'lp', name:'Leg Press', category:'Legs', unit:'kg', loadMode:'total', equipmentKey:'', movementFamily:'squat', archived:false, notes:'', url:'' }];
        t.state.routines = [{ id:'r', name:'Legs', items:[{ id:'i', exerciseId:'lp', sets:2, repsMin:10, repsMax:12, weight:102.5 }] }];
        t.startRoutine('r'); t.navigate('today'); }, effort);
      const v = await page.evaluate(() => {
        const row = document.querySelectorAll('#main .set-row')[1], panel = document.querySelector('#main .ex-panel').getBoundingClientRect();
        const ctx = document.createElement('canvas').getContext('2d');
        const fits = [...row.querySelectorAll('input')].map(i => { const cs = getComputedStyle(i);
          /* a target range is a placeholder, which is drawn smaller than a typed value */
          ctx.font = cs.fontWeight + ' ' + getComputedStyle(i, i.value ? null : '::placeholder').fontSize + ' ' + cs.fontFamily;
          const text = i.value || i.placeholder; return text + ':' + (ctx.measureText(text).width <= i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)); });
        const btns = [...row.querySelectorAll('button')].map(b => b.getBoundingClientRect());
        return { fits, inside:[...row.children].every(c => c.getBoundingClientRect().right <= panel.right + 0.5),
          tappable:btns.every(b => b.width >= 44 && b.height >= 44) };
      });
      const want = effort === 'rir' ? ['102.5:true', '10–12:true', '–:true'] : ['102.5:true', '10–12:true'];
      assert.deepEqual(v, { fits:want, inside:true, tappable:true }, width + ' px, effort ' + effort);
      assert.deepEqual(errors, []);
      checks += 2;
      await page.close();
    }
    console.log('narrow-sets: ' + checks + ' checks passed');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
