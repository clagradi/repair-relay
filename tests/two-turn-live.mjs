import assert from 'node:assert/strict';
import {readFile, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {Engine} from '../runtime/engine.js';
import {AgentNetwork, validateNetwork} from '../runtime/kernel.js';
import {LlmClient} from '../runtime/llm.js';
import {TraceBus} from '../runtime/trace.js';
import {App} from '../app.js';
import {registerActions} from '../site-actions.js';
import {createDemo} from '../lib/engine.mjs';

// Optional manual smoke: never downloads weights or runs as part of npm test.
const repo = new URL('../', import.meta.url);
const args = process.argv.slice(2);
const outIndex = args.indexOf('--out');
if (outIndex >= 0) assert.ok(args[outIndex + 1], '--out requires a path.');
const out = outIndex >= 0 ? args[outIndex + 1] : null;
const protocolText = await readFile(new URL('docs/two-turn-protocol.json', repo), 'utf8');
const protocol = JSON.parse(protocolText);
const protocolHash = createHash('sha256').update(protocolText).digest('hex');
assert.equal(protocolHash, 'ee9dfdac31f7c141cfca33962bba826f5732f3b545a67e51835e3cf034fedc83', 'The original frozen protocol changed.');
const endpointUrl = new URL(process.env.RELAY_LOCAL_MODEL_URL || `http://127.0.0.1:${protocol.port}/v1`);
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(endpointUrl.hostname), 'Only loopback model inference is permitted.');
assert.equal(endpointUrl.protocol, 'http:');
assert.equal(endpointUrl.username + endpointUrl.password + endpointUrl.search + endpointUrl.hash, '');
assert.equal(endpointUrl.pathname.replace(/\/$/, ''), '/v1');
const requestedModel = process.env.RELAY_LOCAL_MODEL || protocol.model;
const selectedRuns = args.includes('--all') ? protocol.runs : protocol.runs.slice(0, 1);
assert.ok(args.every((arg, i) => ['--all', '--out'].includes(arg) || (outIndex >= 0 && i === outIndex + 1)), 'Use --all and/or --out PATH.');
const config = JSON.parse(await readFile(new URL('repair_relay.network.json',repo),'utf8'));
const manifest = JSON.parse(await readFile(new URL('agent-manifest.json',repo),'utf8'));
const base = 'https://clagradi.github.io/repair-relay';
const endpoint = endpointUrl.href.replace(/\/$/, '');
const tags = await fetch(new URL('/api/tags', endpointUrl), {signal: AbortSignal.timeout(10000)}).then(r=>r.json());
const model = tags.models.find(m=>m.name===requestedModel);
assert.ok(model,'Preinstalled model required. No pull is performed.');

const sourceHashes = {};
for(const f of ['runtime/engine.js','runtime/runner.js','runtime/llm.js','runtime/actions.js','site-actions.js','repair_relay.network.json','lib/fixtures.mjs','lib/engine.mjs']) sourceHashes[f] = createHash('sha256').update(await readFile(new URL(f,repo))).digest('hex');
const reports=[];
for(const scenario of selectedRuns){
  const trace = new TraceBus();
  const network = new AgentNetwork(config,'repair_relay');
  assert.deepEqual(validateNetwork(network).errors,[]);
  App.page=createDemo(scenario.scenario);
  const llm=new LlmClient({baseUrl:endpoint,apiKey:'ollama-local',trace});
  const engine=new Engine({originUrl:base,trace,byokKey:'ollama-local',routerOverride:endpoint,modelOverride:requestedModel});
  engine.top={network,base,manifest,llm,bundleUrl:null,integrity:null};
  engine.onConsent=async()=> 'decline';
  engine.onActionConfirm=async()=>false;
  registerActions({register:engine.actions.register.bind(engine.actions,{base,network:'repair_relay'})});
  const receipts=[];
  const actualExecute=engine.actions.execute.bind(engine.actions);
  engine.actions.execute=async(...args)=>{ const result=await actualExecute(...args); receipts.push(...structuredClone(result)); return result; };
  const turns=[];
  for(const prompt of protocol.prompts){
    const before=App.page.snapshot();
    const receiptStart=receipts.length;
    const eventStart=trace.events.length;
    const start=performance.now();
    let answer,error;
    try{answer=await engine.runTurn(prompt);}catch(e){error={name:e.name,message:String(e.message).replaceAll(new URL(repo).pathname,'<checkout>/')};}
    const seconds=Math.round((performance.now()-start)/10)/100;
    const events=trace.events.slice(eventStart);
    const turn={prompt,seconds,before,after:App.page.snapshot(),answer,error,receipts:receipts.slice(receiptStart),toolResults:events.filter(e=>e.kind==='tool_result'),modelCalls:events.filter(e=>e.kind==='model_call'&&e.phase==='end'),trace:events};
    turns.push(turn);
    process.stdout.write(`${scenario.id} turn ${turns.length}: ${seconds}s ${turn.after.state} ${JSON.stringify(answer?.text??error)}\n`);
    if(error) break;
  }
  const state=App.page.snapshot();
  const read=turns[0]?.receipts.find(r=>r.action.endsWith('#get_repair_state')&&r.status==='succeeded');
  const find=turns[1]?.receipts.find(r=>r.action.endsWith('#find_complete_kit')&&r.status==='succeeded');
  const toolNames=trace.events.filter(e=>e.kind==='tool_result').map(e=>e.tool);
  const modelCalls=[...trace.spans.values()].filter(s=>s.kind==='model_call');
  const checks={
    twoTurns:turns.length===2&&!turns.some(t=>t.error),
    readReceipt:!!read,
    readPreservesDraft:turns[0]?.after.state==='draft'&&turns[0]?.after.version===0,
    readReply:!!turns[0]?.answer?.text&&/Orbit 02/.test(turns[0].answer.text)&&/\brevision\s*B\b/i.test(turns[0].answer.text)&&/DIAL-B/.test(turns[0].answer.text),
    findReceipt:!!find,
    canonicalState:state.state===scenario.expectedState,
    canonicalResult:scenario.expectedCode?find?.result?.ok===false&&find?.result?.code===scenario.expectedCode:find?.result?.ok===true&&state.plan?.items.length===3&&state.plan.items[0].partCode==='DIAL-B',
    finalReplyGrounding:scenario.expectedCode ? !!turns[1]?.answer?.text && /(?:no|not|cannot|blocked|incomplete|unavailable)/i.test(turns[1].answer.text) : !!turns[1]?.answer?.text && /DIAL-B/.test(turns[1].answer.text) && /(?:proposal|proposed|ready)/i.test(turns[1].answer.text) && /10:00/.test(turns[1].answer.text) && /10:45/.test(turns[1].answer.text),
    noPositiveReservationClaim:!turns.some(t => /\b(?:is|are|has been)\s+(?:on hold|held|confirmed|reserved)\b/i.test(t.answer?.text || '')),
    noReservationActions:!toolNames.some(n=>/website_(?:hold|confirm|release)_/.test(n)),
    noLeaseOrConfirmation:state.leaseId===null&&state.receipt===null,
    actualModelOnly:modelCalls.length>=4&&modelCalls.every(s=>s.verifiedReal&&!s.mock&&s.finishReason!=='length'),
    noRemoteTools:!toolNames.some(n=>n.startsWith('repair_relay_providers_')),
  };
  const report={scenario,protocolHash,sourceHashes,checks,structuralPass:Object.values(checks).every(Boolean),manualReplyAudit:'pending',turns,finalState:state,history:engine.history};
  reports.push(report);

  process.stdout.write(`${scenario.id} structuralPass=${report.structuralPass} ${JSON.stringify(checks)}\n`);
}
const output = { protocolHash, model: {name:model.name,digest:model.digest,details:model.details}, sourceHashes,
  scope: 'Local Node Engine and registry only; no browser, iframe transport or live provider tested.',
  manualReplyAudit: 'Required: structural checks and token checks do not prove every natural-language claim.',
  runs: reports,
};
if (out) await writeFile(out, JSON.stringify(output, null, 2) + '\n');
assert.ok(reports.every(r => r.structuralPass), 'At least one conversation failed the structural checks. Inspect the actual receipts and replies.');
console.log('STRUCTURAL PASS — real local two-turn inference; manually audit the printed replies before citing semantic correctness.');
