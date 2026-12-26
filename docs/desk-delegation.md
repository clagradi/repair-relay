# One optional public-catalogue delegation

Saturday Desk's regular **Check both slots** workflow still requires no model,
account or key. Its four public receipts and deterministic capacity solver are
unchanged. The optional conversation cannot populate, edit or verify that report.

**Open the optional assistant** lazily starts the normal browser SDK. Opening it
does not make a model request or contact a publisher. After configuration,
**Ask about the shared dial** submits this plain-language request through the
native chat:

> Please ask Moss Parts Bank which public replacement dial matches Orbit 02 revision B, how many it has, and whether that is enough to repair two lamps. Just inspect the public catalogue; do not reserve or change anything.

The caller network offers only the published `parts_supply` peer. Its address is
bound by the standalone Desk builder, so the same sources work with the public
publisher or two separate loopback origins. The model chooses whether to call
that peer. The normal SDK shows its consent card before fetching the peer's
manifest, network or bridge. The runtime permits one call to that peer per turn.
The parts agent's only website tool is `website_get_catalog`, backed by the
publisher's `get_catalog` read action. It cannot reserve or change stock.

Both agents run in the visitor's browser using the visitor's chosen router and
model. The publisher contributes its network definition and public catalogue;
its declared hosted model does not replace the caller's configuration. No model
key is sent to the publisher. There is no private ticket or booking state in this
conversation. As with other chat interfaces, do not type private information into
the optional public-catalogue question. A hosted model may charge and receives
the conversation; no hosted inference was used for the test below.

## Repeat with local Qwen

Use the already installed Qwen3 4B Instruct 2507 alias documented in
[the two-turn setup](two-turn.md#setup). No subscription, account or real API key
is needed. No model download is performed by either test script.

Start a dedicated Ollama process on an unused loopback port, using the directory
that already contains those weights. Keep unrelated Ollama processes intact:

```sh
OLLAMA_MODELS=/your/existing/model-directory \
OLLAMA_HOST=127.0.0.1:11979 \
OLLAMA_NO_CLOUD=1 \
OLLAMA_CONTEXT_LENGTH=8192 \
OLLAMA_NUM_PARALLEL=1 \
OLLAMA_MAX_LOADED_MODELS=1 \
OLLAMA_KEEP_ALIVE=3m \
ollama serve
```

In a second terminal, run `node scripts/desk.mjs --local` and open its Desk URL.
Open the optional assistant and its AI model settings. Set the API key field to
the literal `ollama-local`, provider URL to `http://127.0.0.1:11979/v1`, and model
to `repair-relay-instruct:round2`. The literal is a client-required placeholder
with no authority. Save and start reloads the page; reopen the assistant, then
choose **Ask about the shared dial**. Allow or decline the native consent card.
The main capacity check remains separate.

Serving both sites locally avoids relying on HTTPS-to-loopback browser policy.
A published HTTPS page may block the HTTP local model or require a local-network
permission. Do not expose Ollama through a public tunnel. Stop the dedicated
servers when finished.

With existing project dependencies and Chromium available:

```sh
node tests/desk-delegation-browser.mjs
```

This optional smoke is outside `npm test` and CI. It uses two loopback origins,
fresh browser contexts and actual streamed Ollama responses. It blocks other HTTP
origins and checks authorization headers and observed bridge payloads. Transparent
observers copy the actual action receipts and preserve the original executor and
MessagePort transport. They do not select tools, inject tool results or replace
model answers. `RELAY_LOCAL_MODEL` and `RELAY_LOCAL_MODEL_URL` may select another
preinstalled model and loopback `/v1` endpoint. Individual case names `accepted`,
`declined` and `unavailable` can be passed as arguments.

## Observed local results, 26 December 2026

Qwen3 4B Instruct 2507, alias `repair-relay-instruct:round2`, digest
`0a55f00f9192d552131a91205719b6fef6a519497f48ecb0686caa1357572e8b`.
These are elapsed times on one local Mac, not latency benchmarks.

| Case | Seconds | Real model responses | Observed outcome |
| --- | ---: | ---: | --- |
| Allow | 19.39 | 4 | Model selected `repair_relay_providers_parts_parts_supply`, then the peer selected `website_get_catalog`. One successful catalogue receipt. Answer: DIAL-B, stock 1, insufficient for two lamps; fictional baseline. |
| Decline | 5.77 | 2 | Model selected the peer; visitor declined. Zero publisher requests, peer sessions or receipts. Answer reported the check unavailable. |
| Catalogue unavailable | 11.27 | 4 | Model selected the peer and its catalogue read. A deliberate local HTTP 503 produced an `unknown` read receipt. Answer reported unavailable data and made no availability claim. |

Every publisher request followed consent; none carried an authorization header.
Observed bridge payloads contained no model placeholder or private-state sentinel.
The sentinel also stayed out of inference bodies and traces. No writes or
reservation actions ran. Decline and missing data left the capacity report empty.
After the successful conversation, the original model-free workflow still
returned four verified receipts and capacity one.

The smoke checked horizontal layout at 320, 390, 768 and 1280 px before and after
inference. The final three cases had no page errors, unexpected HTTP origins or
axe WCAG A/AA violations. The host gives the SDK's scrolling conversation keyboard
focus; no shared runtime source was changed.

Two earlier allow attempts are retained separately in the local evidence: the
first had a harness assertion using `remote` instead of the SDK's actual
`remote network` trace label; the second exposed the scrollable conversation's
missing keyboard focus. Both had correct real delegations and answers. The test
and host integration were corrected before the final three-case sequence.

Sanitized traces, receipts, screenshots, source hashes and attempt records are
written outside the repository to
`../notes/iteration-26/judges/desk-delegation/`. They are local evidence and are
not included in the public static site by this change. This proves one bounded
delegation with fictional stock; it does not demonstrate live reservations,
general model reliability or inference on the deployed public Desk.
