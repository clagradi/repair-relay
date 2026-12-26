import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {serve} from '../scripts/serve.mjs';

await mkdir('artifacts',{recursive:true});
const live=process.argv.includes('--public');
const local=live?null:await serve({port:0});
const base=live?'https://clagradi.github.io/repair-relay/':local.url;
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE ||
  (process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':undefined)});
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
const page=await context.newPage();
const observations={base,issues:[],checks:[],views:[]};
page.on('pageerror',error=>observations.issues.push(error.message.slice(0,200)));
page.on('console',message=>{if(message.type()==='error')observations.issues.push(message.text().slice(0,200));});
page.on('response',response=>{if(response.status()>=400)observations.issues.push(response.status()+' '+response.url());});
const screen=async label=>page.screenshot({path:'artifacts/drill-'+(live?'live-':'')+label+'.png',fullPage:true});
const check=async label=>{
  const result=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  observations.checks.push({label,violations:result.violations.map(v=>[v.id,v.nodes.slice(0,5).map(n=>n.target)])});
};
const action=name=>page.getByRole('button',{name});
const tool=page.locator('#states .ledger:nth-child(2) strong');
try {
  await page.goto(base);
  const external=page.locator('.drill-link');
  assert.equal(await external.getAttribute('target'),'_blank');
  const target=new URL(await external.getAttribute('href'),base);
  assert.equal(target.href,base+'drill/');
  page.on('request',req=>{
    if (!req.url().startsWith(base) || req.method()!=='GET') observations.issues.push('Unexpected request '+req.url());
  });
  await page.goto(target.href);
  await page.locator('#known',{hasText:'Release unconfirmed'}).waitFor({timeout:5000});
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await tool.innerText(),'Booked');
  assert.equal(await page.locator('#timeline li.fault').count(),2);
  const statement=await page.locator('.caller').innerText();
  await screen('wide');
  await check('request lost');
  await action('On the way back').click();
  assert.equal(await tool.innerText(),'Free');
  assert.equal(await page.locator('.caller').innerText(),statement);
  await page.locator('#connector').selectOption('parts');
  assert.equal(await page.locator('#timeline li.fault').count(),0);
  await page.locator('#connector').selectOption('volunteers');
  assert.equal(await page.locator('#timeline li').count(),3);
  await page.locator('#connector').selectOption('tools');
  await action('Retry the release').click();
  assert.equal(await page.locator('#known').innerText(),'Released');
  assert.match(await page.locator('#timeline li').last().innerText(),/Free → Free/);
  await action('Run all 211').click();
  await page.locator('#export').waitFor();
  assert.match(await page.locator('#summary').innerText(),/211 of 211 cases passed/);
  const [file]=await Promise.all([page.waitForEvent('download'),action('Download results').click()]);
  const report=JSON.parse(await readFile(await file.path(),'utf8'));
  assert.equal(report.rows.length,211);
  assert.equal(report.summary.passed,211);
  observations.summary=report.summary;
  await check('retried and exported');
  for(const width of [1152,1024,874,787,645,390,320]) {
    await page.setViewportSize({width,height:900});
    const layout=await page.evaluate(()=>({
      viewport:innerWidth,scrollWidth:document.documentElement.scrollWidth,
      clipped:[...document.querySelectorAll('h1,h2,.ledger,.button,.where,#timeline li,.answer,.effect,.report,.sub')].filter(el=>el.clientWidth>0 && el.scrollWidth-el.clientWidth>1).map(el=>el.className),
    }));
    observations.views.push(layout);
    if(width===390) {await screen('phone');await check('small screen');}
  }
  await action('Reset this case').click();
  await action('Before delivery').click();
  assert.equal(await tool.innerText(),'Booked');
  await action('Retry the release').click();
  assert.match(await page.locator('#timeline li').last().innerText(),/Booked → Free/);
  assert.equal(await tool.innerText(),'Free');
  console.log(JSON.stringify(observations));
  assert.deepEqual(observations.issues,[]);
  for(const item of observations.checks) assert.deepEqual(item.violations,[]);
  assert.ok(observations.views.every(item=>item.scrollWidth===item.viewport && !item.clipped.length));
} finally { await browser.close(); await local?.close(); }
