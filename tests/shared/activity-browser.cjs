// Cross-app activity on one device: Liftlog and Check-in on the same origin under their production CSPs.
// Liftlog's sheet for a workout finished today says "No check-in today" and links to Check-in, and
// Check-in shows workouts and rides from Liftlog and Bike Cardio as plain times in its symptom dialogs.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const headers=require('./site-headers.cjs');
const {openOverview,finishWorkout}=require('./ui-navigation.cjs');
const root=path.resolve(__dirname,'../..'),html=app=>fs.readFileSync(path.join(root,'dist',app,'index.html'),'utf8');
const at=iso=>new Date(iso).getTime();
(async()=>{
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block',timezoneId:'Europe/Stockholm'}),errors=[];
    for(const app of ['liftlog','checkin']){
      const body=html(app);
      await context.route('https://site.test/'+app+'/**',route=>route.fulfill({contentType:'text/html',body,headers:{'Content-Security-Policy':headers.csp(app)}}));
    }
    const open=async app=>{
      const page=await context.newPage();page.on('pageerror',e=>errors.push(app+': '+e.message));
      page.on('console',m=>{if(m.type()==='error'||/Content Security Policy/i.test(m.text()))errors.push(app+': '+m.text());});
      await page.clock.install({time:new Date('2026-01-21T09:00:00+01:00')});await page.goto('https://site.test/'+app+'/');return page;
    };

    // Liftlog: the workout screen carries no reminder; the saved workout's sheet does, on a day without a check-in.
    const lift=await open('liftlog'),reminder=lift.locator('.checkin-reminder');
    await lift.locator('[data-action="start-empty"]').first().click();
    // An empty session opens the add-exercise sheet first.
    if(await lift.locator('dialog[open]').count())await lift.keyboard.press('Escape');
    assert.equal(await reminder.count(),0,'no reminder on the workout screen');
    // Finish shows once the session holds an exercise; with no set logged it asks before saving.
    await openOverview(lift);await lift.locator('#session-add-open').click();
    await lift.getByRole('dialog',{name:'Add exercise'}).getByRole('button',{name:'Add',exact:true}).click();
    await finishWorkout(lift);
    await lift.getByRole('button',{name:'Save anyway'}).click();
    await reminder.waitFor();
    assert.equal(await reminder.locator('xpath=ancestor::dialog').count(),1,'the line is in the saved workout\u2019s sheet');
    assert.equal((await reminder.textContent()).trim(),'No check-in today. Open Check-in');
    assert.equal(await reminder.getByRole('link').getAttribute('href'),'/checkin/');
    console.log('PASS Liftlog: a finished workout\u2019s sheet says "No check-in today" and links to /checkin/');

    // A check-in saved in Check-in clears the line.
    const check=await open('checkin');
    await check.locator('#scaleBox fieldset',{has:check.locator('legend',{hasText:'Mood'})}).locator('.score').nth(2).click();
    await lift.locator('.checkin-reminder').waitFor({state:'detached'});
    console.log('PASS Liftlog: a check-in saved in Check-in removes the line');
    await lift.close();

    // Check-in: workouts and rides as plain times next to symptoms.
    await check.evaluate(({y1810,y1900,t0730,t0800,d19})=>{
      const lift=JSON.parse(localStorage.getItem('liftlog.v1'));lift.workouts=[{id:'w-yesterday',startedAt:y1810,finishedAt:y1900,routineName:'Push',exercises:[]},...lift.workouts.filter(w=>w.startedAt>y1900)];// keep the workout finished above, drop sample history
      localStorage.setItem('liftlog.v1',JSON.stringify(lift));
      localStorage.setItem('bike-cardio.state.v1',JSON.stringify({app:'bike-cardio',history:[{startedAt:d19,config:{mode:'sprint'}},{startedAt:t0730,endedAt:t0800,config:{mode:'zone2'}}]}));
    },{y1810:at('2026-01-20T18:10:00+01:00'),y1900:at('2026-01-20T19:00:00+01:00'),t0730:at('2026-01-21T07:30:00+01:00'),t0800:at('2026-01-21T08:00:00+01:00'),d19:at('2026-01-19T20:00:00+01:00')});
    await check.locator('#symptomChips .symptom',{hasText:'Headache'}).click();
    await check.getByRole('button',{name:'Headache history'}).click({button:'right'});
    assert.equal(await check.isVisible('#timelineDialog'),true);
    assert.deepEqual(await check.locator('#timelineContext li').allTextContents(),['Lift workout 18:10 yesterday','Zone 2 ride 07:30','Lift workout 09:00'],
      'the day’s list shows sessions on the day and the day before, oldest first');
    await check.click('#timelineClose');
    await check.click('#prevDay');await check.locator('#symptomChips .symptom',{hasText:'Headache'}).click();await check.click('#backToToday');
    await check.getByRole('button',{name:'Headache history'}).click();
    assert.deepEqual(await check.locator('#historyBody .history-context').allTextContents(),
      ['Lift workout 18:10 yesterday · Zone 2 ride 07:30 · Lift workout 09:00','Sprint ride 20:00 the day before · Lift workout 18:10'],'each history day shows its sessions');
    const text=await check.locator('#historyDialog').textContent();
    assert.doesNotMatch(text,/caus|because|trigger|after (a|your) workout/i,'no link between a session and a symptom is claimed');
    assert.equal(await check.evaluate(()=>document.getElementById('historyDialog').scrollWidth<=document.getElementById('historyDialog').clientWidth),true,'fits the dialog');
    await check.click('#historyClose');
    console.log('PASS Check-in: symptom history and the day’s list show workouts and rides as plain times');

    // Without other apps' data the dialogs show no workout lines.
    await check.evaluate(()=>{localStorage.removeItem('liftlog.v1');localStorage.removeItem('bike-cardio.state.v1');});
    await check.getByRole('button',{name:'Headache history'}).click({button:'right'});
    assert.equal(await check.isVisible('#timelineContext'),false,'no sessions, no lines');
    console.log('PASS Check-in: no workout lines without workout data');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
