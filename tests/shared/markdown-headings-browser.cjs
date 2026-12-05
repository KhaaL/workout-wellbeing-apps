// Markdown headings in every app that renders Markdown: # is larger than ## , ## is larger than the text around it, at phone and desktop width.
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../..');
const sample='# Setup\nBody text.\n\n## Cues\n- one\n- two\n\n### Tempo\nMore body text.';
// The wrapper classes match the markup each app puts around rendered Markdown.
const places=[
  ['Liftlog instructions','liftlog',{className:'detail-section'}],
  ['Liftlog workout notes','liftlog',{className:'small mt-3 md-note'}],
  ['Bike Cardio plan notes','bike-cardio',{className:'small'}],
  ['Tabata instructions','tabata',{id:'instructionsBody'}]
];
const viewports=[['phone',{width:390,height:844,isMobile:true,hasTouch:true}],['desktop',{width:1100,height:800}]];
(async()=>{
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    for(const [viewName,viewport] of viewports)for(const [label,app,host] of places){
      const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},isMobile:!!viewport.isMobile,hasTouch:!!viewport.hasTouch,serviceWorkers:'block'});
      const page=await context.newPage();
      await page.goto('file://'+path.join(root,'dist',app,'index.html'));
      const size=await page.evaluate(([sample,host])=>{
        const box=host.id?document.getElementById(host.id):document.body.appendChild(Object.assign(document.createElement('div'),{className:host.className}));
        box.innerHTML=WorkoutMarkdown.render(sample);
        const px=selector=>parseFloat(getComputedStyle(box.querySelector(selector)).fontSize);
        const weight=selector=>Number(getComputedStyle(box.querySelector(selector)).fontWeight);
        return {body:px('p'),h1:px('h3'),h2:px('h4'),h3:px('h5'),weights:[weight('h3'),weight('h4'),weight('h5')]};
      },[sample,host]);
      const where=label+' at '+viewName+' width ('+JSON.stringify(size)+')';
      assert.ok(size.h1>size.h2,where+': # is larger than ##');
      assert.ok(size.h2>size.body,where+': ## is larger than the text');
      assert.ok(size.h3>=size.body,where+': ### is at least the text size');
      assert.ok(size.weights.every(w=>w>=600),where+': headings are bold');
      await context.close();
    }
    console.log('PASS Markdown headings are larger than the text in Liftlog, Bike Cardio and Tabata at phone and desktop width');
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exit(1);});
