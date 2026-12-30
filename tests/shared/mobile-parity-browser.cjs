// Phone layout shared by all four apps: title position, margins, top bar, text sizes, switches, chosen options, tap heights and messages.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..','..'),{appWithTestAPI}=require(path.join(root,'apps/liftlog/tests/harness.cjs'));
const APPS=['liftlog','bike-cardio','tabata','checkin'];
(async()=>{
 const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
 const open=async(app,width=390,height=844)=>{
  const context=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,serviceWorkers:'block'}),page=await context.newPage();
  page.errors=[];page.on('pageerror',error=>page.errors.push(error.message));
  const html=app==='liftlog'?appWithTestAPI('{toast,navigate,startRoutine,get state(){return state}}'):fs.readFileSync(path.join(root,'dist',app,'index.html'),'utf8');
  await page.route('https://parity.test/**',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto('https://parity.test/');
  return page;
 };
 const done=async page=>{assert.deepEqual(page.errors,[]);await page.context().close();};
 const style=(page,selector,...names)=>page.locator(selector).first().evaluate((node,names)=>names.map(name=>getComputedStyle(node)[name]),names);
 const height=(page,selector)=>page.locator(selector).first().evaluate(node=>node.getBoundingClientRect().height);
 try{
  await Promise.all(APPS.map(async app=>{
   const page=await open(app);
   // Opening an app moves focus without drawing a ring around the page.
   assert.equal(await page.evaluate(()=>{const node=document.activeElement;return node===document.body||getComputedStyle(node).outlineStyle==='none';}),true,app+' opens without a focus ring');
   await page.locator('.nav-btn[data-view="settings"]').first().tap();
   await page.evaluate(()=>{for(const node of document.querySelectorAll('main details'))node.open=true;scrollTo(0,0);});
   const view=await page.evaluate(()=>{
    const shown=node=>node.getClientRects().length>0,main=document.querySelector('main'),h1=[...main.querySelectorAll('h1')].find(shown).getBoundingClientRect();
    return {left:h1.left,gap:h1.top-document.querySelector('.app-header').getBoundingClientRect().bottom,overflow:document.documentElement.scrollWidth-innerWidth,
     hints:[...new Set([...main.querySelectorAll('.hint,.cap')].filter(shown).map(node=>getComputedStyle(node).fontSize+' '+getComputedStyle(node).textTransform))],
     // Checkboxes left in Settings belong to a form with its own Save button.
     boxes:[...main.querySelectorAll('input[type=checkbox]:not(.switch)')].filter(shown).map(node=>node.id),
     switches:[...main.querySelectorAll('input.switch')].filter(shown).map(node=>{const box=node.getBoundingClientRect();return box.width+'x'+box.height;})};
   });
   assert.equal(view.left,16,app+' side margin');assert.equal(view.gap,20,app+' space above the title');assert.equal(view.overflow,0,app+' has no side scroll');
   assert.deepEqual(view.hints,['13px none'],app+' label and hint size');
   assert.deepEqual(view.boxes,['cloudPathStyle'],app+' uses switches for settings that save at once');
   assert.ok(view.switches.length>1);assert.deepEqual([...new Set(view.switches)],['44x25'],app+' switch size');
   await done(page);
  }));

  // The chosen option looks the same, and the menu button and top bar match during a session.
  const chosen=[];
  for(const [app,selector] of [['bike-cardio','#modeChoice input:checked+span'],['tabata','.mode-choice input:checked+span']]){
   const page=await open(app),bar=await height(page,'.app-header');chosen.push(await style(page,selector,'backgroundColor','color','borderColor'));
   await page.click('#start');assert.equal(await height(page,'.app-header'),bar,app+' top bar keeps its height in a session');
   assert.deepEqual(await style(page,'.shell-menu-button','borderColor','height'),['rgba(0, 0, 0, 0)','48px'],app+' menu button');await done(page);
  }
  assert.deepEqual(chosen[0],chosen[1]);

  // A ride fits the smallest supported phone, and a closed Bike section is one row.
  let page=await open('bike-cardio');assert.equal(await height(page,'#rideAdjustments'),50);await done(page);
  page=await open('bike-cardio',320,568);await page.click('#start');
  await page.waitForFunction(()=>document.documentElement.style.getPropertyValue('--action-h')===Math.ceil(document.querySelector('#run .workout-actions').getBoundingClientRect().height)+'px');
  assert.equal(await page.evaluate(()=>{scrollTo(0,1e5);return scrollY;}),0,'the ride screen does not scroll at 320 by 568');
  const edges=await page.evaluate(()=>[document.querySelector('.run-foot').getBoundingClientRect().bottom,document.querySelector('#run .workout-actions').getBoundingClientRect().top]);
  assert.ok(edges[0]<=edges[1],'the last ride lines clear the action bar: '+edges);await done(page);

  // Liftlog: messages stay above the navigation, and Recent changes is a full-height row.
  page=await open('liftlog');await page.locator('.nav-btn[data-view="history"]').tap();assert.equal(await height(page,'#recent-changes summary'),48);
  await page.evaluate(()=>window.testAPI.toast('Saved'));await page.locator('.toast.show').waitFor();await page.waitForTimeout(300);
  const [toast,nav]=await page.evaluate(()=>[document.querySelector('.toast').getBoundingClientRect().bottom,document.querySelector('.header-inner').getBoundingClientRect().top]);
  assert.ok(toast<=nav,'the message ends above the navigation: '+toast+' and '+nav);await done(page);

  // Check-in: rows and the time button are full height.
  page=await open('checkin',320,568);await page.locator('#symptomChips button').first().click();assert.equal(await height(page,'.start-btn'),48);
  await page.locator('.nav-btn[data-view="history"]').tap();assert.equal(await height(page,'button.trend-row'),48);await done(page);
  console.log('mobile-parity: ok');
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
