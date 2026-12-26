// Check-in at phone width under its production CSP: tap counts for common check-ins, one
// check-in per day, browsing and editing earlier days, 1 to 5 scores with colors, copying today's state, undo, notes, the History grid with archived items behind a checkbox, the month calendar, tracked items, timing settings,
// deleting all check-ins with a recovery copy, backup restore and 320 px layouts.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const {confirmAction}=require('./shared/confirm-dialog.cjs');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'dist/checkin/index.html'),'utf8');
const csp=require('./shared/site-headers.cjs').csp('checkin');
(async()=>{
  const browser=await chromium.launch({headless:true,...process.env.BROWSER_PATH?{executablePath:process.env.BROWSER_PATH}:{}});
  try{
    const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,acceptDownloads:true,serviceWorkers:'block',timezoneId:'Europe/Stockholm'});
    await context.grantPermissions(['clipboard-read','clipboard-write'],{origin:'https://checkin.test'});
    const page=await context.newPage(),errors=[];
    page.on('pageerror',error=>errors.push(error.message));page.on('console',m=>{if(m.type()==='error'||/Content Security Policy/i.test(m.text()))errors.push(m.text());});
    await page.route('https://checkin.test/**',route=>route.fulfill({contentType:'text/html',body:html,headers:{'Content-Security-Policy':csp}}));
    await page.clock.install({time:new Date('2026-01-20T09:00:00+01:00')});
    await page.goto('https://checkin.test/');
    const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('checkin.state.v1')));
    const nav=view=>page.locator('.nav-btn[data-view="'+view+'"]').click();
    const fits=async where=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,where+' fits the screen width');
    const scale=name=>page.locator('#scaleBox fieldset',{has:page.locator('legend',{hasText:name})});
    const score=(name,n)=>scale(name).locator('.score').nth(n-1);
    const mood=n=>score('Mood',n);
    const fill=locator=>locator.evaluate(node=>getComputedStyle(node).backgroundColor);
    const symptom=name=>page.locator('#symptomChips .symptom',{hasText:name});
    const row=name=>page.locator('#symptomRows .ongoing',{has:page.locator('strong',{hasText:name})});
    const level=(name,label)=>row(name).getByRole('button',{name:name+' '+label,exact:true});
    // The day's check-in as History describes it.
    const summary=async day=>(await saved()).entries.find(e=>e.day===day);
    // Taps counted from an app already open on Today.
    let taps=0;const tap=async locator=>{taps++;await locator.click();};

    assert.equal(await page.textContent('#todayTitle'),'Today');
    assert.match(await page.textContent('#dayEmpty'),/Nothing recorded for this day/);
    assert.equal(await page.isDisabled('#nextDay'),true,'no future days');assert.equal(await page.isVisible('#backToToday'),false);
    assert.deepEqual(await page.locator('#scaleBox legend').allTextContents(),['Sleep hours (h)','Sleep quality','Mood','Soreness','Fatigue']);
    assert.equal(await page.locator('#scaleBox .score').count(),25,'5 scores per scale');
    assert.deepEqual(await scale('Sleep hours').locator('.score strong').allTextContents(),['<4','4-5','5-6','6-7','>7']);
    assert.deepEqual(await page.locator('#symptomChips .symptom').allTextContents(),['Headache','Anxiety','Low mood','Nausea','+ Other']);
    assert.equal(await page.locator('#symptomRows li').count(),0,'nothing is recorded or ongoing on a fresh start');
    assert.equal(await page.isVisible('#copyToday'),false,'nothing to copy yet');
    console.log('PASS Today opens with five 1 to 5 scales and the default symptoms');

    await tap(mood(3));
    assert.equal(taps,1,'mood only takes 1 tap');
    let state=await saved();assert.equal(state.entries.length,1);assert.deepEqual(state.entries[0].values,{mood:3});
    assert.equal(await mood(3).getAttribute('aria-pressed'),'true');
    assert.equal((await summary('2026-01-20')).values.mood,3);
    console.log('PASS mood takes 1 tap and saves at once');

    taps=0;await page.clock.fastForward('05:00');
    await tap(symptom('Headache'));
    state=await saved();assert.equal(state.entries.length,1,'every tap on a day edits its one check-in');
    assert.deepEqual(state.entries[0].values,{mood:3,headache:1});
    assert.equal(await symptom('Headache').count(),0,'a recorded symptom leaves the chips');
    assert.equal(await level('Headache','1').getAttribute('aria-pressed'),'true');
    assert.equal(await row('Headache').locator('.level-btn').count(),5,'a new symptom shows scores 1 to 5');assert.equal(await row('Headache').locator('.hint').count(),0,'a row names no earlier day');
    assert.equal(await row('Headache').getByRole('button',{name:'Headache gone'}).count(),0,'a new symptom has no Gone level');
    await tap(symptom('Nausea'));await tap(level('Nausea','5'));
    assert.equal(taps,3);assert.equal((await saved()).entries[0].values.nausea,5,'a score of 5 takes 2 taps');
    assert.equal(await fill(level('Nausea','5')),'rgb(190, 18, 60)','a chosen symptom score of 5 is rose');
    assert.equal(await fill(level('Headache','1')),'rgb(59, 130, 246)','a chosen symptom score of 1 is blue');
    console.log('PASS a chip records 1 and opens a row of scores; 5 takes 2 taps');

    for(const label of ['1','3','5','5','1','1']){
      await level('Nausea',label).click();
      assert.equal(await row('Nausea').count(),1,'the row stays after '+label);
    }
    assert.equal((await saved()).entries[0].values.nausea,1,'trying scores keeps the last one chosen; tapping the chosen one changes nothing');
    await row('Nausea').getByRole('button',{name:'Remove Nausea from this day'}).click();
    assert.equal('nausea' in (await saved()).entries[0].values,false,'× removes it');
    assert.equal(await symptom('Nausea').count(),1,'and the chip returns');
    await page.click('#toastAction');assert.equal((await saved()).entries[0].values.nausea,1,'Undo brings it back');
    await row('Nausea').getByRole('button',{name:'Remove Nausea from this day'}).click();
    console.log('PASS trying scores never removes a symptom; only × does, with Undo');

    await tap(mood(4));assert.equal((await saved()).entries[0].values.mood,4,'another mood replaces the first');
    await page.click('#toastAction');assert.equal((await saved()).entries[0].values.mood,3,'Undo restores the previous mood');
    assert.match(await page.textContent('#toastText'),/Undone/);
    await tap(mood(3));assert.equal('mood' in (await saved()).entries[0].values,false,'tapping the chosen mood clears it');
    await page.click('#toastAction');
    console.log('PASS Undo reverses a tap, and tapping the chosen mood clears it');

    // Scales: one tap each, colored by which end is good. Tone 4 is teal.
    taps=0;await tap(score('Sleep hours',4));await tap(score('Sleep quality',4));await tap(score('Soreness',2));await tap(score('Fatigue',5));
    assert.equal(taps,4,'each scale takes 1 tap');
    assert.deepEqual((await saved()).entries[0].values,{mood:3,headache:1,'sleep-hours':4,'sleep-quality':4,soreness:2,fatigue:5});
    assert.equal(await fill(score('Sleep quality',4)),'rgb(20, 184, 166)','quality 4 is teal');
    assert.equal(await fill(score('Soreness',2)),'rgb(20, 184, 166)','soreness 2 is teal, because low soreness is good');
    assert.equal(await fill(score('Fatigue',5)),'rgb(190, 18, 60)','fatigue 5 is rose');
    assert.equal(await score('Soreness',5).getAttribute('data-tone'),'1');assert.equal(await score('Mood',5).getAttribute('data-tone'),'5');
    assert.equal(await fill(score('Soreness',1)),'rgb(239, 246, 255)','an unchosen score shows its soft tint');
    console.log('PASS scales take 1 tap each and color by which end is good');

    await page.click('#noteBox summary');await page.fill('#note','Slept 5 hours');await page.locator('#note').blur();
    assert.equal((await saved()).entries[0].note,'Slept 5 hours');
    console.log('PASS a note joins the open check-in');

    await page.click('#copyToday');await page.locator('#toastText',{hasText:'copied'}).waitFor();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),['2026-01-20','Sleep hours: 6-7 h','Sleep quality: 4/5 Good','Mood: 3/5 Okay',
      'Soreness: 2/5 Mild','Fatigue: 5/5 Severe','Symptoms: Headache 1/5 from 09:05','Note: Slept 5 hours'].join('\n'));
    console.log('PASS Copy today’s state puts the day’s latest scores on the clipboard');

    await page.clock.fastForward('05:00:00');
    taps=0;await tap(mood(2));
    state=await saved();assert.equal(state.entries.length,1,'a tap later the same day edits the same check-in');assert.equal(state.entries[0].values.mood,2);
    await page.click('#copyToday');await page.locator('#toastText',{hasText:'copied'}).waitFor();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/^Mood: 2\/5 Low$/m,'the copy holds the latest mood of the day');
    console.log('PASS one check-in per day: a later tap edits it');

    await page.clock.fastForward('24:00:00');
    assert.equal(await page.textContent('#todayTitle'),'Today','Today follows the day change');assert.match(await page.textContent('#todayDate'),/21/);
    assert.equal(await mood(2).getAttribute('aria-pressed'),'false');assert.equal(await page.inputValue('#note'),'');
    assert.equal(await row('Headache').getByRole('button',{name:'Headache gone'}).count(),1,'yesterday’s headache is ongoing, with Gone');
    assert.equal(await row('Headache').locator('[aria-pressed="true"]').count(),0,'and nothing chosen for today');
    assert.equal(await row('Headache').locator('.hint').count(),0,'the row names no earlier day');
    taps=0;await tap(mood(4));await tap(symptom('Anxiety'));await tap(level('Anxiety','3'));
    assert.equal(taps,3);state=await saved();assert.equal(state.entries.length,2);
    assert.deepEqual(state.entries[1].values,{mood:4,anxiety:3});
    console.log('PASS a new day starts a new check-in; ongoing symptoms carry over without a reference to the day before');

    // Browsing back: earlier days open with their own values and take edits and new symptoms.
    await page.click('#prevDay');
    assert.equal(await page.textContent('#todayTitle'),'Yesterday');assert.equal(await page.isDisabled('#nextDay'),false);assert.equal(await page.isVisible('#backToToday'),true);
    assert.equal(await mood(2).getAttribute('aria-pressed'),'true');assert.equal(await page.inputValue('#note'),'Slept 5 hours');
    assert.equal(await row('Headache').locator('.level-btn').count(),5,'on its first day the headache is new, so no Gone');
    assert.equal(await row('Anxiety').count(),0,'today’s symptoms stay on today');
    await mood(3).click();await symptom('Nausea').click();await level('Nausea','4').click();
    state=await saved();assert.deepEqual(state.entries[0].values,{...state.entries[0].values,mood:3,nausea:4});assert.equal(state.entries[0].day,'2026-01-20');
    assert.equal(state.entries.length,2,'edits land on yesterday’s check-in');
    assert.equal(await page.textContent('#copyToday'),'Copy this day’s state');
    await page.click('#copyToday');await page.locator('#toastText',{hasText:'copied'}).waitFor();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/^2026-01-20\n[\s\S]*Mood: 3\/5 Okay[\s\S]*Nausea 4\/5/);
    await page.click('#prevDay');
    assert.equal(await page.isVisible('#dayEmpty'),true,'a day with nothing recorded is empty');
    await score('Sleep hours',3).click();state=await saved();
    assert.deepEqual(state.entries.map(e=>e.day),['2026-01-19','2026-01-20','2026-01-21'],'an earlier day slots in by date');
    await score('Sleep hours',3).click();assert.equal((await saved()).entries.length,2,'clearing its only value removes it');
    await page.click('#backToToday');
    assert.equal(await page.textContent('#todayTitle'),'Today');assert.equal(await page.isDisabled('#nextDay'),true);
    assert.deepEqual(await page.locator('#symptomRows strong').allTextContents(),['Headache','Anxiety','Nausea'],'yesterday’s added symptom now carries into today');
    console.log('PASS earlier days open with their values, take edits and new symptoms, and Back to today returns');

    await nav('history');
    assert.equal(await page.locator('#history .day-open, #dayList').count(),0,'History holds no list of days in text');
    console.log('PASS History shows the grid and no list of days');

    // Trends: the last 4 weeks as rows of day cells, and a month calendar per item.
    await page.evaluate(()=>localStorage.setItem('liftlog.v1',JSON.stringify({workouts:[{startedAt:new Date('2026-01-20T18:10:00+01:00').getTime()}]})));
    await nav('today');await nav('history');
    const trendRow=name=>page.locator('#trendGrid button.trend-row',{has:page.locator('.trend-name',{hasText:name})});
    assert.deepEqual(await page.locator('#trendGrid .trend-name').allTextContents(),['Workouts','Sleep hours','Sleep quality','Mood','Soreness','Fatigue','Headache','Anxiety','Nausea'],'recorded items in list order, under a plain workouts row');
    assert.equal(await page.locator('#trendGrid .trend-row').first().getAttribute('aria-label'),'Workouts or rides on 1 day of the last 28');
    assert.equal(await trendRow('Mood').locator('.trend-cell').count(),28);
    assert.deepEqual(await trendRow('Mood').locator('.trend-cell').evaluateAll(n=>n.slice(-3).map(c=>c.dataset.tone||'')),['','3','4'],'today on the right, a blank day before');
    assert.equal(await trendRow('Headache').locator('.trend-cell').nth(26).getAttribute('data-tone'),'5','headache 1 on the 20th');
    assert.equal(await trendRow('Mood').getAttribute('aria-label'),'Mood, recorded on 2 days of the last 28. Open its calendar');
    await fits('trend grid');
    await trendRow('Mood').click();
    assert.equal(await page.isVisible('#calendarDialog'),true);assert.equal(await page.textContent('#calendarTitle'),'Mood');
    assert.equal(await page.locator('#calendarBody .calendar-month').count(),3,'three months to start');
    const jan=page.locator('#calendarBody .calendar-month').first();
    assert.equal(await jan.locator('h3').textContent(),'January 2026');assert.equal(await jan.locator('.hint').textContent(),'2 days · average 3.5/5');
    const calDay=n=>jan.locator('.calendar-day').nth(n-1);
    assert.equal(await calDay(21).locator('strong').textContent(),'4');assert.match(await calDay(21).getAttribute('class'),/today/);
    assert.equal(await calDay(22).isDisabled(),true,'future days are disabled');
    assert.equal(await page.isVisible('#calendarEarlier'),false,'no earlier records');
    await fits('calendar');
    await calDay(20).click();
    assert.equal(await page.isVisible('#calendarDialog'),false);assert.equal(await page.textContent('#todayTitle'),'Yesterday','a calendar day opens on Today');
    await nav('history');await trendRow('Sleep hours').click();
    assert.equal(await page.locator('#calendarBody .calendar-month .hint').first().textContent(),'1 day · most often 6-7 h');
    assert.equal(await page.locator('#calendarBody .calendar-day').nth(19).locator('strong').textContent(),'6-7','an option prints in its cell');
    await page.click('#calendarClose');await trendRow('Nausea').click();
    assert.equal(await page.locator('#calendarBody .calendar-month .hint').first().textContent(),'1 day with it · worst 4/5');
    await page.click('#calendarClose');await page.evaluate(()=>localStorage.removeItem('liftlog.v1'));
    await nav('today');await page.click('#backToToday');
    console.log('PASS the 4-week grid shows recorded items by day and opens a month calendar per item');

    // Scores through the day: a tap adds a timed score, a long-press on a score picks its time,
    // a long-press on the name lists the day's scores.
    const hold=async locator=>{await locator.scrollIntoViewIfNeeded();await page.evaluate(()=>{document.getElementById('toast').hidden=true;});const box=await locator.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await page.clock.runFor(600);await page.mouse.up();};
    const readings=async()=>(await summary('2026-01-21')).readings.anxiety;
    assert.deepEqual(await readings(),[{time:'14:05',value:3}],'a tap on today is timed');
    assert.equal(await row('Anxiety').locator('.start-btn').textContent(),'14:05 · Edit time');
    await hold(level('Anxiety','4'));
    assert.equal(await page.isVisible('#startDialog'),true,'a 500 ms hold opens the time');
    assert.equal(await page.textContent('#startTitle'),'Anxiety 4/5 at');assert.equal(await page.textContent('#startDay'),'Today');
    assert.equal((await readings()).length,1,'nothing is recorded before Save');
    await page.fill('#startTime','12:00');await page.click('#startForm button[type=submit]');
    assert.deepEqual(await readings(),[{time:'12:00',value:4},{time:'14:05',value:3}],'the held score is added at its time');
    assert.equal((await summary('2026-01-21')).values.anxiety,3,'the latest score stays chosen');
    assert.equal(await level('Anxiety','3').getAttribute('aria-pressed'),'true');
    assert.equal(await row('Anxiety').locator('.start-btn').textContent(),'12:00 · 2 scores','the row says the day holds more than one score');
    assert.equal(await row('Headache').locator('.start-btn').count(),0,'an ongoing symptom with nothing today has no chip');
    await page.clock.fastForward('20:00');
    await level('Anxiety','5').click();await level('Anxiety','2').click();
    assert.deepEqual(await readings(),[{time:'12:00',value:4},{time:'14:05',value:3},{time:'14:25',value:2}],'a later tap adds a score; a second tap within 10 minutes corrects it');
    await level('Anxiety','2').click({button:'right'});
    assert.equal(await page.isVisible('#startDialog'),true,'the context menu opens it too');assert.equal(await page.inputValue('#startTime'),'14:25','the latest score’s time');
    await page.click('#startCancel');assert.equal((await readings()).length,3,'Cancel records nothing');

    await hold(row('Anxiety').getByRole('button',{name:'Anxiety history'}));
    assert.equal(await page.isVisible('#timelineDialog'),true,'a long-press on the name opens the day’s scores');assert.equal(await page.isVisible('#historyDialog'),false);
    assert.equal(await page.textContent('#timelineTitle'),'Anxiety · Today');
    const times=()=>page.locator('#timelineList input[type=time]').evaluateAll(nodes=>nodes.map(n=>n.value));
    assert.deepEqual(await times(),['12:00','14:05','14:25']);
    await page.getByLabel('Score 1',{exact:true}).selectOption('5');
    assert.equal((await readings())[0].value,5,'a score saves on change');
    await page.getByRole('button',{name:'Delete score 2'}).click();
    assert.deepEqual(await times(),['12:00','14:25']);
    await page.fill('#timelineTime','13:00');await page.selectOption('#timelineScore','1');await page.click('#timelineAdd button[type=submit]');
    assert.deepEqual(await times(),['12:00','13:00','14:25'],'an added score takes its place in time order');
    await page.click('#toastAction');assert.deepEqual(await times(),['12:00','14:25'],'Undo works inside the list');
    await page.locator('#timelineList input[type=time]').nth(1).fill('15:10');
    assert.deepEqual((await readings()).map(r=>r.time),['12:00','15:10'],'a time saves on change');
    await page.click('#timelineClose');
    await row('Anxiety').locator('.start-btn').click();assert.equal(await page.isVisible('#timelineDialog'),true,'the chip opens the list too');await page.click('#timelineClose');
    await page.click('#copyToday');await page.locator('#toastText',{hasText:'copied'}).waitFor();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/^Symptoms: Anxiety peak 5\/5: 12:00 5, 15:10 2/m,'the copy reports the worst score and the sequence');
    console.log('PASS scores through the day: timed taps, long-press times, and the day’s list from a long-press on the name');

    // Symptom history: a symptom's name opens its days, the Symptoms heading opens all.
    await row('Headache').getByRole('button',{name:'Headache history'}).click();
    assert.equal(await page.isVisible('#historyDialog'),true);assert.equal(await page.textContent('#symptomHistoryTitle'),'Headache');assert.equal(await page.textContent('#historyTitle'),'History','the History heading keeps its name');
    assert.deepEqual(await page.locator('#historyBody .history-score').allTextContents(),['1/5'],'one day, yesterday');
    assert.match(await page.textContent('#historyBody .hint'),/1 day with symptoms/);
    await page.locator('#historyBody .history-day').first().click();
    assert.equal(await page.isVisible('#historyDialog'),false);assert.equal(await page.textContent('#todayTitle'),'Yesterday','a history row opens its day');
    await page.click('#backToToday');
    await page.click('#historyAll');
    assert.deepEqual(await page.locator('#historyBody h3').allTextContents(),['Headache','Anxiety','Nausea']);
    assert.equal(await page.locator('#historyBody .history-score',{hasText:'4/5'}).getAttribute('data-tone'),'2','scores keep their colors');
    await fits('symptom history');await page.click('#historyClose');
    console.log('PASS a symptom name or the Symptoms heading opens the symptom history');

    await nav('settings');
    await page.fill('#newItemName','Dizziness');await page.getByRole('button',{name:'Add symptom'}).click();
    assert.match(await page.textContent('#itemsStatus'),/Dizziness added to Today/);assert.equal(await page.inputValue('#newItemName'),'');
    await page.fill('#newItemName','headache');await page.getByRole('button',{name:'Add symptom'}).click();
    assert.match(await page.textContent('#itemsStatus'),/already tracked/);
    await page.getByRole('button',{name:'Archive Nausea'}).click();
    assert.equal(await page.isVisible('#archivedBox'),true);
    await page.getByLabel('Name of Headache').fill('Migraine');await page.getByLabel('Name of Headache').press('Enter');await page.locator('#itemsStatus').filter({hasText:'Renamed to Migraine'}).waitFor();
    await page.locator('.item-row',{has:page.getByLabel('Name of Low mood')}).getByRole('checkbox').uncheck();
    await nav('today');
    assert.deepEqual(await page.locator('#symptomChips .symptom').allTextContents(),['Dizziness','+ Other']);
    assert.deepEqual(await page.locator('#symptomRows strong').allTextContents(),['Migraine','Anxiety'],'the ongoing headache under its new name, and Anxiety from the open check-in');
    await nav('history');
    const names=()=>page.locator('#trendGrid button.trend-row .trend-name').allTextContents();
    assert.deepEqual(await names(),['Sleep hours','Sleep quality','Mood','Soreness','Fatigue','Migraine','Anxiety'],'the grid follows the rename and leaves archived Nausea out');
    assert.equal(await page.isVisible('#trendArchivedBox'),true);assert.equal(await page.isChecked('#trendArchived'),false,'archived items are off by default');
    await page.check('#trendArchived');
    assert.deepEqual((await names()).at(-1),'Nausea','the checkbox adds archived items');
    assert.match(await page.locator('#trendGrid button.trend-row.archived').getAttribute('aria-label'),/^Nausea \(archived\)/);
    await page.uncheck('#trendArchived');assert.equal((await names()).includes('Nausea'),false);
    console.log('PASS Settings add, rename, hide and archive symptoms; Today and history follow');

    await nav('settings');
    await page.fill('#dayStart','03:00');await page.locator('#dayStart').blur();
    state=await saved();assert.equal(state.settings.dayStart,'03:00');assert.equal('mergeMinutes' in state.settings,false);
    console.log('PASS timing settings save on change');

    await page.click('text=Backups & cloud storage');
    const backupEvent=page.waitForEvent('download');await page.click('#exportBackup');const backupFile=await backupEvent;
    const backupPath=await backupFile.path(),backup=JSON.parse(fs.readFileSync(backupPath,'utf8'));
    assert.equal(backup.app,'checkin');assert.equal(backup.entries.length,2);

    await page.click('#dangerBox summary');
    await confirmAction(page,()=>page.click('#deleteAll'));
    await page.waitForFunction(()=>/Check-ins deleted/.test(document.getElementById('toastText').textContent));
    state=await saved();assert.equal(state.entries.length,0);assert.equal(state.items.some(i=>i.name==='Dizziness'),true,'tracked items are kept');
    const recovery=await page.evaluate(()=>JSON.parse(localStorage.getItem('checkin.v1.before-remote-restore')));
    assert.equal(recovery.entries.length,2,'a recovery copy holds the deleted check-ins');
    console.log('PASS Delete all check-ins confirms, keeps items and saves a recovery copy');

    await confirmAction(page,async()=>{await page.setInputFiles('#importBackup',backupPath);await page.locator('#dlg[open]').waitFor();
      assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('checkin.v1.remote-paused')||'null')?.reason),'Local restore in progress','cloud sync pauses before the restore confirmation opens');});
    await page.waitForFunction(()=>/Backup restored/.test(document.getElementById('toast').textContent));
    await page.reload();
    assert.equal((await saved()).entries.length,2);assert.equal(await mood(4).getAttribute('aria-pressed'),'true','check-ins survive a reload');
    console.log('PASS a backup file restores and survives a reload');

    // A symptom that lasts days: added on Today, then one tap per day in the Ongoing row.
    await page.clock.fastForward('15:00');
    taps=0;await tap(page.locator('.add-symptom'));await page.fill('#quickName','Runny nose');taps++;await page.press('#quickName','Enter');
    assert.equal(taps,2,'a new symptom takes + Other and Enter');
    state=await saved();let runny=state.items.find(i=>i.name==='Runny nose');
    assert.equal(runny.pinned,false,'added from Today, so it shows only while recorded or ongoing');
    assert.equal(state.entries.at(-1).values[runny.id],1);assert.equal(await level('Runny nose','1').getAttribute('aria-pressed'),'true');
    await page.click('#toastAction');state=await saved();
    assert.equal(state.items.some(i=>i.name==='Runny nose'),false,'Undo removes the new item too');assert.equal(state.entries.length,2);
    await tap(page.locator('.add-symptom'));await page.fill('#quickName','Runny nose');await page.press('#quickName','Enter');
    runny=(await saved()).items.find(i=>i.name==='Runny nose');
    for(const label of ['3','5','1'])await level('Runny nose',label).click();
    assert.equal(await row('Runny nose').count(),1,'a symptom added from Today stays while trying every score');
    await page.clock.fastForward('24:00:00');
    assert.deepEqual(await page.locator('#symptomRows strong').allTextContents(),['Migraine','Anxiety','Runny nose']);
    assert.equal(await row('Runny nose').locator('.hint, [data-last]').count(),0,'no reference to the day before');
    assert.equal(await row('Runny nose').locator('.level-btn').count(),6,'an ongoing symptom adds Gone to scores 1 to 5');
    assert.equal(await symptom('Runny nose').count(),0,'an ongoing symptom leaves the chips');
    taps=0;await tap(row('Runny nose').getByRole('button',{name:'Runny nose 3',exact:true}));
    assert.equal(taps,1,'updating an ongoing symptom takes 1 tap');
    state=await saved();assert.equal(state.entries.at(-1).values[runny.id],3);assert.equal(state.entries.at(-1).day,'2026-01-22');
    assert.equal(await row('Runny nose').locator('[aria-pressed="true"]').textContent(),'3');
    await page.clock.fastForward('24:00:00');
    await tap(row('Runny nose').getByRole('button',{name:/Runny nose gone/}));
    assert.equal((await saved()).entries.at(-1).values[runny.id],0);
    await page.clock.fastForward('24:00:00');
    assert.equal(await row('Runny nose').count(),0,'gone ends it');assert.equal(await symptom('Runny nose').count(),0,'and it leaves Today');
    console.log('PASS a lasting symptom: added from Today in 2 taps, then 1 tap a day in Ongoing until marked gone');

    // An archived symptom comes back: + Other suggests it and restores it under its old ID.
    await nav('today');
    assert.deepEqual(await page.locator('#otherSymptoms option').evaluateAll(o=>o.map(x=>x.value)),['Low mood','Nausea','Runny nose'],'+ Other suggests archived Nausea and the off-Today Low mood and Runny nose');
    await page.locator('.add-symptom').click();await page.fill('#quickName','nausea');await page.press('#quickName','Enter');
    assert.match(await page.textContent('#toast'),/restored from the archive and recorded as 1\/5/);
    state=await saved();const nausea=state.items.find(i=>i.id==='nausea');
    assert.equal(nausea.archived,false);assert.equal(nausea.pinned,false,'restored from Today, so it shows only while recorded or ongoing');
    assert.equal(state.entries.at(-1).values.nausea,1,'recorded under its old ID, so its history continues');
    assert.equal(await page.locator('#otherSymptoms option[value="Nausea"]').count(),0,'recorded today, so no longer suggested');
    console.log('PASS + Other suggests an archived symptom and restores it with its history');

    await page.setViewportSize({width:320,height:640});
    for(const view of ['today','history','settings']){await nav(view);await fits(view);}
    await nav('today');await page.locator('.add-symptom').click();await fits('quick add form');
    console.log('PASS every screen fits 320 px');
    assert.deepEqual(errors,[]);await context.close();
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
