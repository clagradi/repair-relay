import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {serve} from '../scripts/serve.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
await mkdir(new URL('../artifacts/',import.meta.url),{recursive:true});
const running=await serve({port:0});
const browser=await chromium.launch({executablePath:process.env.CHROME_EXECUTABLE||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true});
const context=await browser.newContext({viewport:{width:1440,height:1000},reducedMotion:'reduce'});
const page=await context.newPage();
const evidence=[];
try{
  await page.goto(running.url);await page.waitForFunction(()=>window.RepairRelay);
  await page.locator('#agent-panel > summary').click();await page.waitForFunction(()=>window.RepairRelay.agent?.engine);
  const a=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  await writeFile(new URL('../artifacts/accessibility-agent-expanded.json',import.meta.url),JSON.stringify(a.violations,null,2));
  assert.equal(a.violations.length,0,a.violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target).join(', ')}`).join('\n'));
  evidence.push('Expanded official agent panel has no axe A/AA violations in its unconnected state.');
  await page.screenshot({path:new URL('../artifacts/desktop-agent-expanded.png',import.meta.url).pathname,fullPage:true});
  await page.locator('#agent-panel > summary').click();
  for(const width of [320,375,768,1024]){
    await page.setViewportSize({width,height:900});
    const layout=await page.evaluate(()=>({width:innerWidth,scrollWidth:document.documentElement.scrollWidth,selectRight:document.querySelector('#scenario').getBoundingClientRect().right}));
    assert.ok(layout.scrollWidth<=width,`Horizontal overflow at ${width}px`);
    assert.ok(layout.selectRight<=width,`Scenario select outside the viewport at ${width}px`);
    evidence.push(`Workbench and scenario selector fit the ${width}px viewport.`);
    if(width===375)await page.screenshot({path:new URL('../artifacts/mobile-start.png',import.meta.url).pathname,fullPage:true});
  }
  await page.setViewportSize({width:320,height:780});
  await page.screenshot({path:new URL('../artifacts/mobile-320.png',import.meta.url).pathname,fullPage:true});
  await page.getByRole('button',{name:'Find a complete kit'}).click();await page.waitForFunction(()=>window.RepairRelay.App.page.state==='ready');
  await page.getByRole('button',{name:'Hold the whole kit'}).click();await page.waitForFunction(()=>window.RepairRelay.App.page.state==='held');
  await page.getByRole('button',{name:'Review & confirm'}).click();
  const mobileDialog=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze();
  await writeFile(new URL('../artifacts/accessibility-mobile-dialog.json',import.meta.url),JSON.stringify(mobileDialog.violations,null,2));
  assert.equal(mobileDialog.violations.length,0,mobileDialog.violations.map(v=>`${v.id}: ${v.nodes.map(n=>n.target).join(', ')}`).join('\n'));
  assert.equal(await page.evaluate(()=>document.activeElement.id),'review-title');
  await page.keyboard.press('Escape');assert.equal(await page.evaluate(()=>window.RepairRelay.App.page.state),'held');
  evidence.push('320px review dialog has no axe A/AA violations, receives focus and cancels with Escape.');
  await writeFile(new URL('../artifacts/accessibility-results.json',import.meta.url),JSON.stringify({checkedAt:new Date().toISOString(),results:evidence},null,2));
  console.log(evidence.join('\n'));
}finally{await browser.close();await running.close();}
