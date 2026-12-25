import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {GUIDE_PROMPTS, receiptMatchesCurrent} from '../assistant-guide.js';
import {createDemo} from '../lib/engine.mjs';

test('guided requests preserve the original frozen protocol exactly', async () => {
  const protocol = JSON.parse(await readFile(new URL('../docs/two-turn-protocol.json', import.meta.url)));
  assert.deepEqual(GUIDE_PROMPTS, protocol.prompts);
});
test('only a successful current ticket receipt qualifies, never prose or stale evidence', () => {
  const state = createDemo().snapshot();
  const receipt = {action: 'https://example.test/#get_repair_state', status: 'succeeded', result: structuredClone(state)};
  assert.equal(receiptMatchesCurrent(receipt, state), true);
  for (const change of [r => r.status = 'unknown', r => r.action = 'x#find_complete_kit', r => r.result.version++,
    r => r.result.state = 'held', r => r.result.ticket.revision = 'wrong', r => r.result.demo = false,
    r => delete r.result.ticket, r => r.result = 'The ticket was read and the kit is held']) {
    const invalid = structuredClone(receipt); change(invalid);
    assert.equal(receiptMatchesCurrent(invalid, state), false);
  }
  assert.equal(receiptMatchesCurrent(null, state), false);
  assert.equal(receiptMatchesCurrent({}, {}), false);
});
