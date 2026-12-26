// Bike Cardio layout: the ride leads the Workout screen, rides lead History, and the first backup reminder waits for three rides.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {navigate}=require('./ui-navigation.cjs');
const root=path.join(__dirname,'..','..');
(async()=>{
 const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
 try{
  const html=fs.readFileSync(path.join(root,'dist/bike-cardio/index.html'),'utf8').replace('appUpdates.refresh();updateShell();','appUpdates.refresh();updateShell();window.testAPI={storage,showHistory,set records(v){records=v}};');
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('https://layout.test/**',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto('https://layout.test/');
  const top=id=>page.locator(id).evaluate(node=>node.getBoundingClientRect().top+scrollY);
  const inOrder=async(ids,where)=>{const tops=[];for(const id of ids)tops.push(await top(id));assert.deepEqual(tops,[...tops].sort((a,b)=>a-b),where+': '+tops);};

  await inOrder(['#modeChoice','#planTitle','#plansCard','#rideSetup','#rideAdjustments','#saved-setups'],'Workout order');
  assert.equal(await page.locator('#rideSetup').getAttribute('open'),null,'Ride setup starts closed');
  assert.equal(await page.textContent('#rideSetupState'),'Levels · Fresh legs · No sensors');
  await page.locator('#rideSetup > summary').click();await page.fill('#bikeId','Window');await page.selectOption('#context','post-lifting');
  assert.equal(await page.textContent('#rideSetupState'),'Window · Levels · After lifting · No sensors','the closed section names the setup');

  await navigate(page,'history');
  for(const id of ['#historyFilters','#historyCount','#historyProgress'])assert.equal(await page.isVisible(id),false,id+' waits for a ride');
  await navigate(page,'setup');

  // Three rides without a backup: only the third reminds.
  for(let ride=1;ride<=3;ride++){
    await page.evaluate(()=>{document.getElementById('toast').hidden=true;});
    await page.click('#start');await page.click('#pause');await page.click('#end');await page.locator('#summary').waitFor();
    const text=await page.locator('#toast').isVisible()?await page.textContent('#toast'):'';
    if(ride<3)assert.doesNotMatch(text,/backup/i,'no reminder after ride '+ride);else assert.match(text,/^No backup yet\./);
    if(ride===1)await inOrder(['#logForm','#summaryHistory','#deleteSession'],'Delete comes last');
    await page.click('#again');
  }

  await page.evaluate(()=>{const t=window.testAPI,base=t.storage.state.history[0];t.records=Array.from({length:12},(_,n)=>({...base,id:'ride-'+n,startedAt:base.startedAt-n*86400000}));t.showHistory();});
  await inOrder(['#historyFilters','#historyList','#historyProgress'],'History order');
  assert.equal(await page.locator('.history-item').count(),10);assert.equal(await page.textContent('#historyMore'),'Show all 12 rides');
  await page.click('#historyMore');assert.equal(await page.locator('.history-item').count(),12);assert.equal(await page.isVisible('#historyMore'),false);
  await page.locator('#historyFilters > summary').click();await page.selectOption('#historyMode','sprint');
  assert.equal(await page.textContent('#historyFilterState'),'1 active','a closed filter section still says it filters');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'no side scroll');
  assert.deepEqual(errors,[]);console.log('bike-layout: ok');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
