import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import {serve} from '../scripts/serve.mjs';

const artifact = new URL('../artifacts/', import.meta.url);
await mkdir(artifact, {recursive: true});
const running = await serve({port: 0});
const browser = await chromium.launch({headless: true,
  executablePath: process.env.CHROME_EXECUTABLE || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
const context = await browser.newContext({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
const page = await context.newPage();
const evidence = [];
const errors = [];
const external = [];
page.on('pageerror', error => errors.push(error.message));
page.on('request', request => {
  const url = new URL(request.url());
  if (/^https?:$/.test(url.protocol) && !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) external.push(request.url());
});
const state = () => page.evaluate(() => window.RepairRelay.App.page.snapshot());
const waitState = value => page.waitForFunction(value => window.RepairRelay.App.page.snapshot().state === value, value);
const waitIdle = () => page.locator('#agent-read-tool').waitFor({state: 'visible'}).then(() => page.waitForFunction(() => !document.querySelector('#agent-read-tool').disabled));
const acceptWrite = async () => {await page.locator('#write-dialog[open]').waitFor();await page.getByRole('button',{name:'Allow action',exact:true}).click();};
const next = async value => {const tool=await page.locator('#agent-next-tool').getAttribute('data-tool');await page.locator('#agent-next-tool').click();if (['find_complete_kit','hold_complete_kit','release_demo_kit'].includes(tool)) await acceptWrite();await waitState(value);await waitIdle();};
const openAgent = async () => {
  await page.locator('#agent-panel > summary').click();
  await page.waitForFunction(() => window.RepairRelay.agent?.engine && document.querySelector('.agent-record'));
};
const axe = async label => {
  const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  await writeFile(new URL(`assistant-axe-${label}.json`, artifact), JSON.stringify(result.violations, null, 2));
  assert.equal(result.violations.length, 0, `${label}: ${result.violations.map(v => `${v.id} ${v.nodes.map(n => n.target)}`).join('\n')}`);
};
try {
  await page.goto(running.url);
  await page.waitForFunction(() => window.RepairRelay && !window.RepairRelay.App.loading);
  await openAgent();
  assert.equal(await page.locator('.agent-record').getAttribute('data-state'), 'draft');
  await page.getByText('Try actions without AI', {exact: true}).click();
  await waitIdle();
  await page.waitForFunction(() => document.querySelector('#agent-tool-result').textContent.includes('get_repair_state · succeeded'));
  assert.match(await page.locator('#agent-tool-receipt').textContent(), /"model": "Orbit 02"/);
  assert.equal(await page.evaluate(() => [...window.RepairRelay.agent.trace.spans.values()].filter(s => s.kind === 'model_call').length), 0);
  await next('ready');
  assert.match(await page.locator('#agent-record-title').textContent(), /Proposed · nothing held/);
  assert.equal((await state()).leaseId, null);
  await page.screenshot({path: new URL('assistant-proposed-desktop.png', artifact).pathname, fullPage: true});
  await axe('proposed');
  await next('held');
  assert.match(await page.locator('#agent-record-title').textContent(), /Held · review still required/);
  assert.equal((await state()).receipt, null);
  await page.locator('#agent-next-tool').click();
  await page.locator('#review-dialog[open]').waitFor();
  await page.keyboard.press('Escape');
  await waitIdle();
  assert.equal((await state()).state, 'held');
  assert.match(await page.locator('#agent-tool-result').textContent(), /cancelled/);
  await page.locator('#agent-next-tool').click();
  await page.getByRole('button', {name: 'Confirm demo session', exact: true}).click();
  await waitState('confirmed'); await waitIdle();
  const confirmed = await state();
  assert.equal(confirmed.receipt.bookings.length, 3);
  assert.match(await page.locator('#agent-record-title').textContent(), /Confirmed demo session/);
  assert.ok((await page.locator('#agent-record-detail').textContent()).includes(confirmed.receipt.reference));
  await page.locator('#agent-release-tool').click(); await acceptWrite(); await waitState('cancelled'); await waitIdle();
  assert.match(await page.locator('#agent-record-title').textContent(), /Released · no active reservations/);
  evidence.push('Registered tools perform read, proposal, hold, cancelled review, confirmation and release with actual receipts, without a model.');
  await next('ready'); await next('held');
  await page.evaluate(() => {window.RepairRelay.App.page.expiresAt = Date.now() - 1;});
  await waitState('expired');
  await page.waitForFunction(() => document.querySelector('.agent-record').dataset.state === 'expired');
  assert.match(await page.locator('#agent-record-title').textContent(), /Hold expired/);
  assert.equal(await page.locator('#agent-next-tool').getAttribute('data-tool'), 'find_complete_kit');
  evidence.push('Expired holds remove confirmation from the chat actions.');
  await page.evaluate(async () => {await window.RepairRelay.loadScenario('tool-race'); window.RepairRelay.App.page.providers.parts.failRelease = true;});
  await next('ready'); await next('needs-review');
  assert.match(await page.locator('#agent-record-title').textContent(), /Outcome needs a check/);
  assert.equal(await page.locator('#agent-next-tool').getAttribute('data-tool'), 'release_demo_kit');
  assert.match(await page.locator('#agent-tool-result').textContent(), /incomplete/);
  evidence.push('A real injected provider-release failure is shown as unverified, with no confirmation action.');
  await axe('uncertain');
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({width, height: 780});
    await page.locator('#agent-app .ns-chat').scrollIntoViewIfNeeded();
    await page.locator('#ns-input').focus();
    await page.evaluate(() => {const e = document.querySelector('#ns-msgs'); e.scrollTop = e.scrollHeight;});
    const layout = await page.evaluate(() => {
      const strip = document.querySelector('.agent-record').getBoundingClientRect();
      const chat = document.querySelector('.ns-chat').getBoundingClientRect();
      return {scroll: document.documentElement.scrollWidth, width: innerWidth,
        stripInside: strip.top >= chat.top && strip.bottom < chat.bottom,
        stripOnScreen: strip.top >= 0 && strip.bottom <= innerHeight,
        stripWidth: strip.width, chatWidth: chat.width};
    });
    assert.ok(layout.scroll <= width, `${width}px has horizontal overflow`);
    assert.ok(layout.stripInside && layout.stripWidth <= layout.chatWidth, `${width}px record must remain inside chat`);
    assert.ok(layout.stripOnScreen, `${width}px record must stay visible while the message field has focus`);
    if (width === 320) {
      await axe('mobile-open');
      await page.screenshot({path: new URL('assistant-mobile-320.png', artifact).pathname, fullPage: true});
      await page.locator('#agent-app .ns-chat').screenshot({path: new URL('assistant-chat-mobile-320.png', artifact).pathname});
    }
  }
  evidence.push('Record stays outside the scrolling message area at 320, 375 and 768px. Open chat and action tray pass axe A/AA.');
  if (process.argv.includes('--live')) {
    await context.close();
    const liveContext = await browser.newContext({viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'});
    const livePage = await liveContext.newPage();
    await livePage.goto(running.url);
    await livePage.waitForFunction(() => window.RepairRelay);
    await livePage.locator('#agent-panel > summary').click();
    await livePage.waitForFunction(() => window.RepairRelay.agent?.engine);
    await livePage.locator('#ns-key').fill('ollama-local');
    if (!await livePage.locator('.ns-settings-advanced').evaluate(element => element.open)) {
      await livePage.getByText('Advanced settings (optional)', {exact: true}).click();
    }
    await livePage.locator('#ns-router').fill('http://127.0.0.1:11976/v1');
    await livePage.locator('#ns-model').fill('repair-relay-small:latest');
    await Promise.all([livePage.waitForEvent('load'), livePage.locator('#ns-apply').click()]);
    await livePage.waitForFunction(() => window.RepairRelay);
    await livePage.locator('#agent-panel > summary').click();
    await livePage.waitForFunction(() => window.RepairRelay.agent?.engine?.modelOverride === 'repair-relay-small:latest');
    await livePage.locator('#ns-input').fill('Call website_get_repair_state with the empty arguments object {}. The ticket is already stored by the workbench, so supply no model, revision or other argument. From its actual result, tell me the device model, revision and required part code. Do not book, hold, release, contact partners or change anything.');
    const started = Date.now();
    await livePage.locator('#ns-send').click();
    await livePage.waitForFunction(() => [...window.RepairRelay.agent.trace.spans.values()].filter(s => s.kind === 'model_call' && s.status === 'ok').length >= 2, null, {timeout: 95000});
    await livePage.waitForFunction(() => [...window.RepairRelay.agent.trace.spans.values()].some(s => s.kind === 'agent' && s.status === 'ok'), null, {timeout: 10000});
    const live = await livePage.evaluate(() => ({
      answers: [...document.querySelectorAll('#ns-msgs .ns-msg.bot')].map(e => e.textContent),
      trace: window.RepairRelay.agent.trace.export(),
      state: window.RepairRelay.App.page.snapshot(),
      record: document.querySelector('#agent-record-title').textContent,
    }));
    live.seconds = (Date.now() - started) / 1000;
    assert.match(live.answers.at(-1), /Orbit 02/);
    assert.match(live.answers.at(-1), /DIAL-B/);
    assert.equal(live.state.state, 'draft');
    assert.match(live.record, /No kit proposed/);
    await writeFile(new URL('assistant-live-local.json', artifact), JSON.stringify(live, null, 2));
    await livePage.screenshot({path: new URL('assistant-live-local.png', artifact).pathname, fullPage: true});
    evidence.push(`Actual browser chat with local Ollama returned the stored ticket in ${live.seconds}s. No reservation was created.`);
    await liveContext.close();
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  await writeFile(new URL('assistant-browser-results.json', artifact), JSON.stringify({checkedAt: new Date().toISOString(), evidence, errors, external}, null, 2));
  console.log(evidence.join('\n'));
} finally {await browser.close(); await running.close();}
