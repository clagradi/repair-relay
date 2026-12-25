# Running a real local model

Repair Relay's optional manual smoke sends its fictional repair ticket to a local Ollama server through the unchanged Cognizant `LlmClient`, `runAgent` and `ActionRegistry`. The runner receives actual model-generated tool calls, invokes the registered workbench actions and passes their receipts back to the model. The script accepts loopback inference only, aborts inference after 90 seconds and refuses reservation confirmation.

The upstream [Ollama listing](https://ollama.com/library/qwen2.5:1.5b) identifies Qwen2.5 1.5B as a tool-capable Q4_K_M model, approximately 986 MB on disk and Apache 2.0 licensed. Ollama's [OpenAI-compatible endpoint](https://docs.ollama.com/api/openai-compatibility) accepts tool definitions and streaming chat completions. The local alias below uses the same downloaded weights with temperature zero and a bounded response length.

## Start an isolated local server

Use a task-owned model directory and an unused loopback port. The following example permits only one active model and one inference request at a time. `OLLAMA_NO_CLOUD=1` disables remote inference and web search. No Ollama login or API key is needed.

```sh
mkdir -p /your/task-directory/models
OLLAMA_HOST=127.0.0.1:11976 \
OLLAMA_MODELS=/your/task-directory/models \
OLLAMA_NO_CLOUD=1 \
OLLAMA_NUM_PARALLEL=1 \
OLLAMA_MAX_LOADED_MODELS=1 \
OLLAMA_CONTEXT_LENGTH=8192 \
OLLAMA_KEEP_ALIVE=15m \
ollama serve
```

In a second terminal, pull and run the smoke from this repository.

```sh
OLLAMA_HOST=127.0.0.1:11976 ollama pull qwen2.5:1.5b
printf 'FROM qwen2.5:1.5b\nPARAMETER temperature 0\nPARAMETER num_ctx 8192\nPARAMETER num_predict 384\n' > /your/task-directory/Modelfile
OLLAMA_HOST=127.0.0.1:11976 ollama create repair-relay-small -f /your/task-directory/Modelfile
node tests/local-live.mjs --out /your/task-directory/read-ticket.json
```

The default case reads the ticket. Its assertions require two or more real inferences, a successful tool receipt, the actual model name and revision in the answer, and no held resources or confirmed appointment. `RELAY_LOCAL_MODEL` and `RELAY_LOCAL_MODEL_URL` select a different local model and loopback endpoint. The exact user prompt is recorded in the output JSON. It explicitly tells the model that the ticket reader takes the empty arguments object `{}`.

The experimental `--find-kit` case additionally asks for a real kit search and checks that the returned part and proposed state match the workbench. That broader scenario did not pass the response-quality checks during the initial local evaluation. It remains available as a failing diagnostic, separate from the verified ticket read.

A separate [two-turn local demonstration](two-turn.md) now records real ticket-read and kit-search actions through the official Node `Engine`, using Qwen3 4B Instruct 2507. Three complete-kit repetitions and two blocked cases were observed. Its manual smoke is `node tests/two-turn-live.mjs`; it is not part of CI. This Node registry evidence does not establish browser iframe traffic or repair the failing one-turn diagnostic.

The optional JSON record includes the synthetic ticket, final answer, execution trace and response model names. It includes no credential. These are one-run integration checks. They do not measure performance across arbitrary user requests or prove that a model never hallucinates.

## Observed results on 25 December 2026

With Ollama 0.40.16 and the model already loaded, the final default smoke completed in 1.02 seconds on the local Mac. It performed two real model calls through the original streaming client. `website_get_repair_state` returned a successful receipt. The final answer correctly reported Orbit 02, revision B and DIAL-B. The workbench remained in `draft`, with no lease or reservation receipt. Earlier equivalent temperature-zero runs completed in 1.06 and 1.11 seconds. The final harness also sets the remote-partner budget to zero.

The actual browser chat was also verified in a fresh temporary Chrome context. The test entered the model and loopback provider in the runtime's settings UI, saved and reloaded the page, then sent the same explicit ticket-read request. It received the correct ticket answer in 2.018 seconds for that warm run. The workbench record remained `draft` and no reservation was created. This is an observed integration run, not a general latency benchmark.

The initial broad ticket request generated unexpected tool arguments and was rejected by the schema validator. The explicit empty-object instruction resolved that tested request. A broader kit request did invoke both real tools successfully and produced the correct proposed DIAL-B plan in 6.3 seconds, but its final prose incorrectly claimed a hold. Later kit wording also failed to invoke tools. Those attempts do not count as successful demonstrations. Qwen3 4B and its no-thinking experiments did not complete a correct grounded answer within the tested constraints.

## Browser configuration

Open the application's agent panel and then its AI model settings. Set the router to `http://127.0.0.1:11976/v1`, the model to `repair-relay-small:latest` and the API key field to the literal `ollama-local`. That value is a placeholder required by the reference client. Ollama ignores it, and it has no authority anywhere. The verified request is the following.

> Call website_get_repair_state with the empty arguments object {}. The ticket is already stored by the workbench, so supply no model, revision or other argument. From its actual result, tell me the device model, revision and required part code. Do not book, hold, release, contact partners or change anything.

Use `node tests/assistant-browser.mjs --live` to repeat the browser check. The test also exercises the model-free registered actions, human review and the workbench record at mobile widths. The record's source is the actual coordinator state. It stays above the scrolling message area, so a model's prose is never used as evidence of a hold or confirmation.

For recording, use the local site in a temporary browser context. A published HTTPS page may block an HTTP loopback provider or require a local-network permission. Serving the app locally avoids relying on that browser policy. The local model endpoint must stay on loopback. Do not expose it through a public tunnel.

Close the dedicated `ollama serve` terminal with Ctrl+C when finished. Do not terminate an unrelated Ollama process.
