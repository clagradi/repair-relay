// Optional manual check. It requires a local Ollama model (see docs/two-turn.md).
// Both requests go through the visible chat. No scripted responses or tool hints.
import { strict as assert } from 'node:assert';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { serve } from '../scripts/serve.mjs';

const protocol = JSON.parse(await readFile(new URL('../docs/two-turn-protocol.json', import.meta.url), 'utf8'));
const model = process.env.RELAY_LOCAL_MODEL || protocol.model;
const endpoint = 'http://127.0.0.1:' + protocol.port;
const tags = await fetch(endpoint + '/api/tags', {
  signal: AbortSignal.timeout(6000),
}).then(r => r.json());
const details = tags.models.find(m => m.name === model);
assert.ok(details, 'Preinstall the documented model on the isolated local server.');
const guided = process.argv.includes('--guided');
const out = new URL(guided ? '../artifacts/guided-conversation/' : '../artifacts/conversation/', import.meta.url);
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROME_EXECUTABLE ? { executablePath: process.env.CHROME_EXECUTABLE } : {}),
});
const site = await serve({ port: 0 });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
const allowed = [endpoint, new URL(site.url).origin];
const blocked = [];
const errors = [];
const modelRequests = [];
page.on('pageerror', e => errors.push(e.message));
await page.route('**/*', route => {
  const request = route.request();
  const url = new URL(request.url());
  if (!['http:', 'https:'].includes(url.protocol)) return route.continue();
  if (!allowed.includes(url.origin)) {
    blocked.push(url.hostname);
    return route.abort();
  }
  if (url.origin === endpoint && request.method() === 'POST') modelRequests.push(url.pathname);
  return route.continue();
});
const turns = [];
try {
  await page.goto(site.url);
  await page.waitForFunction(() => window.RepairRelay);
  await page.locator('#agent-panel > summary').click();
  await page.waitForFunction(() => window.RepairRelay.agent?.engine);
  await page.locator('#ns-key').fill('ollama-local');
  if (!await page.locator('.ns-settings-advanced').evaluate(element => element.open)) {
    await page.getByText('Advanced settings (optional)', { exact: true }).click();
  }
  await page.locator('#ns-router').fill(endpoint + '/v1');
  await page.locator('#ns-model').fill(model);
  await Promise.all([page.waitForEvent('load'), page.locator('#ns-apply').click()]);
  await page.waitForFunction(() => window.RepairRelay);
  await page.locator('#agent-panel > summary').click();
  await page.waitForFunction(name => window.RepairRelay.agent?.engine?.modelOverride === name, model);
  assert.equal(await page.evaluate(() => window.RepairRelay.agent.engine.mockLLM), false);

  for (const prompt of protocol.prompts) {
    const start = await page.evaluate(() => window.RepairRelay.agent.trace.events.length);
    const button = guided ? (turns.length ? '#agent-guide-propose' : '#agent-guide-read') : '#ns-send';
    if (guided) {
      assert.equal(await page.locator('#agent-guide-propose').isEnabled(), !!turns.length);
      assert.equal(await page.locator(button).isEnabled(), true);
    } else await page.locator('#ns-input').fill(prompt);
    const clock = performance.now();
    await page.locator(button).click();
    if (turns.length) {
      await page.locator('#write-dialog[open]').waitFor({timeout:125000});
      assert.match(await page.locator('#write-details').innerText(),/find_complete_kit/);
      await page.getByRole('button',{name:'Allow action',exact:true}).click();
    }
    await page.waitForFunction(pos => window.RepairRelay.agent.trace.events.slice(pos)
      .some(e => e.kind === 'run' && e.phase === 'end'), start, { timeout: 125000 });
    const data = await page.evaluate(pos => {
      const state = window.RepairRelay.App.page.snapshot();
      const spans = window.RepairRelay.agent.trace.events.slice(pos).filter(e => e.phase === 'end');
      return {
        response: [...document.querySelectorAll('#ns-msgs .ns-msg.bot')].at(-1)?.textContent,
        visibleRecord: document.querySelector('#agent-record-title')?.textContent,
        state: state.state, slot: state.plan?.slot, items: state.plan?.items.map(i => i.id),
        unreserved: state.leaseId === null && state.receipt === null,
        tools: spans.filter(e => e.kind === 'tool').map(e => ({ name: e.tool, status: e.status })),
        inferences: spans.filter(e => e.kind === 'model_call').map(e =>
          ({ ok: e.status === 'ok', real: e.verifiedReal === true, mock: !!e.mock })),
      };
    }, start);
    data.seconds = Math.round((performance.now() - clock) / 10) / 100;
    if (guided) {
      data.guide = await page.locator('.agent-guide').getAttribute('data-step');
      assert.equal(data.guide, turns.length ? 'proposed' : 'read');
      const sent = page.locator('#ns-msgs').getByText(prompt, {exact: true});
      assert.ok(await sent.count() > 0, 'The same spoken request must be visible in chat.');
    }
    turns.push(data);
    console.log(data.state, data.visibleRecord, data.tools, data.seconds);
    await page.locator('#agent-app .ns-chat').screenshot({ path: new URL('chat-' + turns.length + '.png', out).pathname });
    await writeFile(new URL('results.json', out), JSON.stringify({
      model, guided, digest: details.digest, recorded: new Date().toISOString(),
      turns, network: { modelRequests, blocked }, errors,
    }, null, 2));
  }
  const [ticket, kit] = turns;
  assert.deepEqual(blocked, []);
  assert.deepEqual(errors, []);
  assert.equal(ticket.state, 'draft');
  assert.match(ticket.response, /Orbit 02/i);
  assert.match(ticket.response, /DIAL-B/i);
  assert.deepEqual(ticket.tools, [{ name: 'website_get_repair_state', status: 'ok' }]);
  assert.deepEqual(kit.tools, [{ name: 'website_find_complete_kit', status: 'ok' }]);
  assert.equal(kit.state, 'ready');
  assert.equal(kit.slot.id, 'sat-1000');
  assert.equal(kit.items.length, 3);
  assert.ok(kit.items.includes('dial-b') && kit.items.includes('t8-early'));
  assert.match(kit.response, /DIAL-B/i);
  assert.match(kit.response, /10:00/);
  assert.match(kit.response, /10:45/);
  assert.ok(turns.every(turn => turn.unreserved && turn.inferences.length >= 2 &&
    turn.inferences.every(i => i.ok && i.real && !i.mock)));
  assert.equal(modelRequests.length, turns.flatMap(t => t.inferences).length);
  assert.ok(modelRequests.every(path => path === '/v1/chat/completions'));
  console.log('Two browser turns passed. Review the saved answers for consistency before reporting.');
} finally {
  await browser.close();
  await site.close();
}
