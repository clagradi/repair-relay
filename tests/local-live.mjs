/** Optional manual smoke against a real, local Ollama model. No paid API is used. */
import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {ActionRegistry} from '../runtime/actions.js';
import {AgentNetwork, validateNetwork} from '../runtime/kernel.js';
import {LlmClient} from '../runtime/llm.js';
import {runAgent} from '../runtime/runner.js';
import {TraceBus} from '../runtime/trace.js';
import {App} from '../app.js';
import {registerActions} from '../site-actions.js';
import {createDemo} from '../lib/engine.mjs';

const endpoint = new URL(process.env.RELAY_LOCAL_MODEL_URL || 'http://127.0.0.1:11976/v1');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpoint.hostname), 'The manual smoke accepts loopback inference only.');
assert.equal(endpoint.protocol, 'http:');
assert.equal(endpoint.username + endpoint.password + endpoint.search + endpoint.hash, '');
const model = process.env.RELAY_LOCAL_MODEL || 'repair-relay-small:latest';
const scenario = process.argv.includes('--find-kit') ? 'find-kit' : 'read-only';
const base = 'https://clagradi.github.io/repair-relay';
const trace = new TraceBus();
const config = JSON.parse(await readFile(new URL('../repair_relay.network.json', import.meta.url), 'utf8'));
const manifest = JSON.parse(await readFile(new URL('../agent-manifest.json', import.meta.url), 'utf8'));
const network = new AgentNetwork(config, 'repair_relay');
assert.deepEqual(validateNetwork(network).errors, []);
App.page = createDemo();
const actions = new ActionRegistry();
registerActions({register: actions.register.bind(actions, {base, network: 'repair_relay'})});
// Ollama ignores this literal. It is not a credential and is sent only to loopback.
const llm = new LlmClient({baseUrl: endpoint.href, apiKey: 'ollama-local', trace});
const ctx = {network, manifest, actions, baseOrigin: base, displayOrigin: new URL(base).host,
  trace, llm, isTop: true, frontMan: network.findFrontMan(), history: [],
  modelOverride: model, maxSteps: 5,
  composition: {clock: {signal: AbortSignal.timeout(90000), isUp: () => false},
    agentCalls: 0, maxAgentCalls: 1, remoteCalls: 0, maxRemoteCalls: 0,
    maxCallsPerPeer: 0, peerCalls: new Map()},
  confirmWebsiteActions: async () => false,
  requestRemoteApproval: async () => false};
const prompt = scenario === 'read-only'
  ? 'Call website_get_repair_state with the empty arguments object {}. The ticket is already stored by the workbench, so supply no model, revision or other argument. From its actual result, tell me the device model, revision and required part code. Do not book, hold, release, contact partners or change anything.'
  : 'Use website_get_repair_state with empty arguments {} to read the stored repair ticket, then website_find_complete_kit with empty arguments {} to search. Both functions take zero arguments. Answer in one sentence with the exact selected part code and whether the kit is proposed or held. Availability alone is not a hold. Do not hold, confirm or release anything, and do not contact partners for this request.';
const startedAt = new Date().toISOString();
const start = performance.now();
let answer, failure;
try { answer = await runAgent(ctx, ctx.frontMan, prompt, null, []); }
catch (error) { failure = {name: error.name, message: error.message}; }
const seconds = Math.round((performance.now() - start) / 10) / 100;
const state = App.page.snapshot();
const modelCalls = [...trace.spans.values()].filter(s => s.kind === 'model_call');
const results = trace.events.filter(e => e.kind === 'tool_result');
const toolNames = [...new Set(results.map(e => e.tool))];
const report = {startedAt, seconds, model, endpoint: endpoint.href,
  transport: 'official-openai-client', scenario,
  input: prompt, answer, failure, toolNames,
  modelCalls: modelCalls.map(s => ({model: s.respModel, verifiedReal: s.verifiedReal,
    mock: s.mock, finishReason: s.finishReason, usage: s.usage, status: s.status})),
  state, trace: trace.events};
const outIndex = process.argv.indexOf('--out');
if (outIndex >= 0) {
  assert.ok(process.argv[outIndex + 1], '--out needs a file path');
  await writeFile(process.argv[outIndex + 1], JSON.stringify(report, null, 2) + '\n');
}
console.log(JSON.stringify({startedAt, seconds, model, scenario, answer, failure, toolNames,
  state: state.state, part: state.plan?.items?.[0]?.partCode, modelCalls: report.modelCalls}, null, 2));
assert.equal(failure, undefined, failure?.message);
assert.ok(modelCalls.length >= 2, 'The model must receive and interpret a real action result.');
assert.ok(modelCalls.every(s => s.verifiedReal && !s.mock), 'Every inference must be a real model response.');
assert.ok(modelCalls.every(s => s.finishReason !== 'length'), 'A truncated answer cannot pass.');
assert.ok(toolNames.includes('website_get_repair_state'), 'The model must read the actual ticket.');
const succeeded = name => [...trace.spans.values()].some(s => s.kind === 'tool' &&
  s.tool === name && s.status === 'ok' && s.resultPreview.includes('"status":"succeeded"'));
assert.ok(succeeded('website_get_repair_state'), 'The ticket read must succeed.');
assert.equal(state.leaseId, null, 'The smoke must not reserve resources.');
assert.equal(state.receipt, null, 'The smoke must not confirm a session.');
if (scenario === 'find-kit') {
  assert.ok(toolNames.includes('website_find_complete_kit'), 'The model must invoke the real kit search.');
  assert.ok(succeeded('website_find_complete_kit'), 'The kit search must succeed.');
  assert.equal(state.state, 'ready');
  assert.equal(state.plan.items[0].partCode, 'DIAL-B');
  assert.match(JSON.stringify(answer), /DIAL-B/);
  assert.match(JSON.stringify(answer), /proposed/i);
  assert.doesNotMatch(JSON.stringify(answer), /\b(?:is|are|has been)\s+(?:on hold|held|confirmed|reserved)\b/i);
} else {
  assert.equal(state.state, 'draft');
  assert.match(JSON.stringify(answer), /revision.{0,12}B/i);
  assert.match(JSON.stringify(answer), /Orbit 02/);
  assert.match(JSON.stringify(answer), /DIAL-B/);
}
console.log('PASS — real local inference through the unmodified official runner and action registry.');
