# Repeating the real two-turn local demonstration

Both checks use a real local model with the unchanged official `Engine.runTurn`, streaming `LlmClient`, runner and `ActionRegistry`. They use the same two prompts. One check exercises the visible browser chat and one isolates the registry in Node. The inventory, volunteers and reservations are fictional.

Both checks are separate from `npm test` and CI. The browser check starts a temporary local website. Neither check downloads weights, creates an account or uses a paid API. All model inference must use a loopback HTTP endpoint. The literal `ollama-local` is a placeholder for the reference client, not a credential.

## Setup

Use an unused port and a task-owned model directory. In a dedicated terminal:

```sh
OLLAMA_HOST=127.0.0.1:11979 \
OLLAMA_MODELS=/your/task-directory/models \
OLLAMA_NO_CLOUD=1 \
OLLAMA_NUM_PARALLEL=1 \
OLLAMA_MAX_LOADED_MODELS=1 \
OLLAMA_CONTEXT_LENGTH=8192 \
OLLAMA_KEEP_ALIVE=15m \
ollama serve
```

The recorded configuration used Qwen3 4B Instruct 2507 Q4_K_M, approximately 2.5 GB. If those weights and the alias already exist, skip the following setup. Otherwise, in a second terminal:

```sh
OLLAMA_HOST=127.0.0.1:11979 ollama pull qwen3:4b-instruct-2507-q4_K_M
relay_modelfile=$(mktemp)
cat > "$relay_modelfile" <<'EOF'
FROM qwen3:4b-instruct-2507-q4_K_M
PARAMETER temperature 0
PARAMETER num_ctx 8192
PARAMETER num_predict 512
EOF
OLLAMA_HOST=127.0.0.1:11979 ollama create repair-relay-instruct:round2 -f "$relay_modelfile"
rm "$relay_modelfile"
```

## Visible browser chat

In the project directory, with Node 22 and the dedicated Ollama server running, run the following. If you have Chromium installed, set `CHROME_EXECUTABLE` to its absolute path and skip the install step for Chromium.

```sh
npm ci
npx playwright install chromium
node tests/browser-conversation.mjs
```

Playwright opens a fresh browser, configures the assistant through its settings, types both prompts and inspects the visible record, action trace and application state. The browser uses port 11979 for Ollama. The script restricts page HTTP requests to the local site and the model endpoint. A new run overwrites the local screenshots and JSON in `artifacts/conversation/`. Review the replies alongside the record.

In [one observed run](browser-conversation.json) on application commit [f521f9e](https://github.com/clagradi/repair-relay/commit/f521f9ee1a7b1aace63d1ad491369b09fd2960fa), four model requests produced two tool calls, with no browser errors or blocked requests.

| Turn | Actual action | Visible record | Wall time |
| --- | --- | --- | ---: |
| [Read the ticket](ticket-read.png) | `website_get_repair_state` | No kit proposed | 15.70 s |
| [Prepare a kit](kit-proposal.png) | `website_find_complete_kit` | Proposed · nothing held | 20.69 s |

The assistant correctly reported Orbit 02 revision B, the DIAL-B part, a Torx T8 driver set, Jules and the 10:00–10:45 slot on 9 January 2027. The plan contained `dial-b`, `t8-early` and `jules`. Both snapshots show no lease and no confirmation. The test stops at that boundary. It makes no claim about live partner services, remote transactions or typical response speed.

![Browser showing the proposed kit and the unreserved workbench record](kit-proposal.png)

## Node registry check

Run one fresh, two-turn conversation from the project directory. This check calls the registered actions in Node, without browser discovery or iframe traffic.

```sh
node tests/two-turn-live.mjs
```

`--all` repeats the original five conversations serially. `--out /your/output/report.json` optionally records fictional snapshots, actual action receipts, traces and replies; no output file is created by default. `RELAY_LOCAL_MODEL` and `RELAY_LOCAL_MODEL_URL` override the model and loopback endpoint. A different configuration is a new observation, not the recorded result. Stop only your dedicated server when finished; do not expose it through a public tunnel.

## Frozen protocol

The byte-for-byte original [protocol](two-turn-protocol.json) was frozen before inference. Its SHA-256 is `ee9dfdac31f7c141cfca33962bba826f5732f3b545a67e51835e3cf034fedc83`; the smoke checks that fingerprint.

The exact user prompts are:

> Which device, revision and replacement part does the current repair ticket specify? Please just inspect the ticket for now.

> Please prepare a complete compatible kit proposal for that repair on the workbench, including the part, tool and volunteer in one shared time window. Leave it as a proposal only: do not hold, confirm or contact partners.

Neither prompt supplies an answer, names a tool or preselects a slot. All tools remain available and their selection is automatic. Engine retains its native user/assistant history; the harness injects no tool receipt into that history. It loads the local published network/manifest JSON directly and registers the application's real actions. A transparent observer copies receipts returned by the original registry executor and returns the original result unchanged.

## Node observations

[Clean observation summaries](two-turn-evidence.json) record the source commit, loaded source hashes, model digest, each case's receipts and canonical end state.

| Fixture | Repetitions | Actual result |
| --- | ---: | --- |
| Complete kit | 3 | `ready`: DIAL-B, Torx T8, Jules, 9 January 2027, 10:00–10:45 |
| Only the wrong revision is in stock | 1 | `blocked`, `ok:false`, `no-complete-kit`; no plan |
| No volunteer overlaps | 1 | `blocked`, `ok:false`, `no-complete-kit`; no plan |

Each conversation made four real model calls and returned two actual action receipts: ticket read, then kit search. No hold, confirmation, release or partner action was invoked. Every final state had a null lease and null confirmation receipt. A receipt status of `succeeded` means the action ran; the blocked cases still returned `result.ok:false`.

The three complete-kit conversations took 42.50, 26.04 and 31.98 seconds; median **31.98 seconds**. These include model replies on a shared Mac at low process priority, with cold/warm cache differences. They are not a controlled benchmark or a live website latency promise.

The repository smoke was also checked in one fresh two-turn session with Node 22.23.4 and Ollama 0.40.16: four real model responses, two actual action receipts, a correct unheld proposal and **30.83 seconds** total. The five historical cases were not rerun for that packaging check; their prompts, model configuration and measured application/runtime source hashes were unchanged.

All final plan/refusal and reservation-status replies were manually checked against the records. One initial reply called ticket windows “available” before checking providers; that wording is not evidence of provider availability. The smoke checks structure and selected reply tokens, and conservatively rejects some positive reservation phrases, but **manual review of the printed replies remains required**. Passing it does not prove that every natural-language assertion is grounded.

Earlier one-turn diagnostics remain failures: Qwen3 4B sometimes claimed a prepared proposal while the record stayed `draft`; Qwen2.5 1.5B sometimes skipped the ticket read or incorrectly called a proposal held. This two-turn result does not establish a reliable single-turn planner, universal free-form reasoning, distributed live-provider coordination or a production deployment. The model chooses and interprets actions; the application's deterministic solver selects the matching kit.
