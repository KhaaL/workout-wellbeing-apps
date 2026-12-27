// With the on-screen keyboard open, a tap on a dialog's button reaches that button in every app, and the keyboard layout ends after the tap.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
(async()=>{
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    for(const app of ['liftlog','bike-cardio','tabata','checkin']){
      const context=await browser.newContext({viewport:{width:343,height:667},isMobile:true,hasTouch:true,serviceWorkers:'block'}),page=await context.newPage();
      const html=fs.readFileSync(path.join(root,'dist',app,'index.html'),'utf8');
      await page.route('https://keyboard.test/**',route=>route.fulfill({contentType:'text/html',body:html}));
      await page.goto('https://keyboard.test/');
      // A full-height sheet with its buttons at the foot, as the editors have.
      await page.evaluate(()=>{
        const dlg=document.createElement('dialog');dlg.id='probe';dlg.style.cssText='height:100%;width:100%;max-height:none;margin:0;padding:0;border:0;box-sizing:border-box';
        dlg.innerHTML='<div style="display:flex;flex-direction:column;height:100%"><input id="probe-field"><div style="flex:1"></div><button type="button" id="probe-save" style="height:48px;flex:none">Save</button></div>';
        document.body.append(dlg);window.hits=[];dlg.addEventListener('click',e=>window.hits.push(e.target.id));dlg.showModal();
      });
      await page.locator('#probe-field').tap();
      await page.evaluate(()=>{Object.defineProperty(visualViewport,'height',{configurable:true,get:()=>innerHeight-280});visualViewport.dispatchEvent(new Event('resize'));window.hits.length=0;});
      const open=()=>page.evaluate(()=>document.documentElement.classList.contains('keyboard-open'));
      assert.equal(await open(),true,app+': the keyboard layout applies');
      await page.locator('#probe-save').tap();
      assert.deepEqual(await page.evaluate(()=>window.hits),['probe-save'],app+': the tap reaches the button');
      await page.waitForFunction(()=>!document.documentElement.classList.contains('keyboard-open'));
      await context.close();
    }
    console.log('PASS all apps: a dialog button keeps its place under the finger while the keyboard is open');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
