const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {appWithTestAPI}=require('../../apps/liftlog/tests/harness.cjs');
const {navigate}=require('./ui-navigation.cjs');
const root=path.resolve(__dirname,'../..');
(async()=>{
 const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
 try{
  for(const app of ['liftlog','bike-cardio']){
   const errors=[];
   const html=app==='liftlog'?appWithTestAPI('{backupPayload,prepareBackup,newWorkout,render,flushSave,save, get state(){return state},set state(v){state=v},timer}'):
    fs.readFileSync(path.join(root,'dist/bike-cardio/index.html'),'utf8').replace('appUpdates.refresh();updateShell();','appUpdates.refresh();updateShell();window.testAPI={storage,showHistory,showSummary,get state(){return storage.state},get records(){return records},set records(v){records=v}};');
   const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'}),page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
   await page.route('https://features.test/**',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto('https://features.test/'+app);
   // OS preference and selected theme use one surface-colour hint in both apps.
   for(const colour of ['light','dark']){
    await page.emulateMedia({colorScheme:colour});await navigate(page,'settings');
    for(const theme of ['light','dark','nord','system']){
     await page.selectOption('#themeChoice',theme);
     assert.equal(await page.evaluate(()=>{const nodes=document.querySelectorAll('meta[name="theme-color"]');return nodes.length===1&&nodes[0].content===getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()&&!document.documentElement.hasAttribute('data-statusbar');}),true,app+' bar policy '+colour+'/'+theme);
    }
   }
   if(app==='liftlog'){
    await navigate(page,'today');await page.locator('[data-action="routine-start"]').first().click();
    await page.evaluate(()=>{const api=window.testAPI,active=api.state.activeWorkout;const a=structuredClone(active),b=structuredClone(active);a.id='earlier';a.startedAt-=86400000;a.finishedAt=a.startedAt+60000;b.id='later';b.finishedAt=b.startedAt+120000;a.exercises.forEach(ex=>ex.sets.forEach(s=>{s.reps=5;s.completed=true;}));b.exercises.forEach(ex=>ex.sets.forEach(s=>{s.reps=6;s.completed=true;}));api.state.activeWorkout=null;api.state.workouts=[b,a];api.state=api.prepareBackup(api.state);api.save({immediate:true});api.render();});
   }else{
    await page.evaluate(()=>{const api=window.testAPI,s=WorkoutCore.create({},Date.now()-1000,'earlier');WorkoutCore.end(s,Date.now());const a=WorkoutCore.record(s),b=structuredClone(a);a.startedAt-=86400000;a.endedAt-=86400000;a.metrics={averageWatts:'100'};b.id='later';b.metrics={averageWatts:'115'};api.storage.write('bike-cardio.active.v1',null);api.storage.write('bike-cardio.history.v1',[b,a]);api.records=api.state.history;});
   }
   await navigate(page,'history');if(app==='liftlog')await page.locator('[data-action="history-tab"][data-tab="compare"]').click();assert(await page.locator('#compareFirst').isVisible());assert.match(await page.locator('.comparison-table').textContent(),/Difference/);
   assert.match(await page.locator('.comparison-table').textContent(),app==='liftlog'?/\+/:/\+15/);
   for(const width of [320,390,1024]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,app+' comparison fits '+width);}
   await page.setViewportSize({width:390,height:844});await page.locator('#workout-comparison').scrollIntoViewIfNeeded();await page.locator('#workout-comparison').screenshot({path:'/tmp/wellbeing-'+app+'-comparison.png',animations:'disabled'});
   assert.deepEqual(errors,[]);await context.close();console.log('PASS '+app+': comparisons and mobile bar/theme matrix');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
