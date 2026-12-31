// Exercise the visible navigation: phone workouts expose it through Menu, and
// Liftlog's through its session overview.
async function openOverview(page){
  const sheet=page.locator('#overview-dlg');
  if(!await sheet.evaluate(d=>d.open))await page.locator('#overview-toggle-btn').click();
  return sheet;
}
async function finishWorkout(page){await openOverview(page);await page.locator('#overview-finish').click();}
async function navigate(page,view){
  const nav=page.locator('.nav-btn[data-view="'+view+'"]');
  if(await nav.isVisible()){await nav.click();return;}
  const label=await nav.locator('.nav-label').textContent();
  if(await page.locator('#overview-toggle-btn').count()){await openOverview(page);await page.locator('#overview-more').click();await page.getByRole('button',{name:'Go to '+label,exact:true}).click();return;}
  await page.getByRole('button',{name:'Menu',exact:true}).click();
  await page.getByRole('dialog',{name:'Workout menu'}).getByRole('button',{name:label,exact:true}).click();
}
// Discarding sits in the session menu, apart from Finish, which an empty session hides.
async function discardWorkout(page){
  await openOverview(page);await page.locator('#overview-more').click();
  await page.getByRole('button',{name:'Discard workout…',exact:true}).click();
  await page.getByRole('dialog',{name:'Discard workout?'}).getByRole('button',{name:'Discard workout',exact:true}).click();
}
module.exports={navigate,openOverview,finishWorkout,discardWorkout};
