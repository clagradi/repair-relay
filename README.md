# Repair Relay

[Try the live workbench](https://clagradi.github.io/repair-relay/) · [Agent manifest](https://clagradi.github.io/repair-relay/agent-manifest.json) · [Local model test](docs/local-model.md) · [Run the booking drill](https://clagradi.github.io/repair-relay/drill/)

Get the matching replacement part, a borrowed tool and an assembly volunteer to the same repair table. Repair Relay is an English-language, browser-executable prototype for the Open Agentic Web Challenge.

The demonstration solves a small but costly coordination problem. A repair appointment is useful only when the exact compatible part, the right equipment and an available volunteer overlap. The app checks those dependencies, holds the complete kit for five minutes and releases earlier holds if another provider withdraws its offer.

**All providers, people, devices, stock and reservations in this repository are fictional.** The reservation coordinator runs in the current browser tab. It does not book a real service, diagnose a real appliance or process payments. Reloading resets the simulation.

## When the toolkit goes missing

[Try the guided repair](https://clagradi.github.io/repair-relay/#chain-reaction). Ask for the 10:00 kit. Watch the dial return to Moss when the tool library pulls its offer. Look for a later slot and read the three holds before you decide whether to confirm. The guide uses the same workbench, provider records and review dialog as the manual route. No model or account needed. Exit at any point to keep the current ticket.

## One dial, two invitations

[Open the Saturday Desk](https://repair-relay-desk.vercel.app/) on a separate domain. Choose **Check both slots**. Both sessions have a part, a tool and a volunteer. The two matches rely on the same physical dial. Move the part from 10:00 to 11:00, then try one extra dial. The first move changes who could come. Only the second increases capacity.

The desk requests the ticket and the three catalogues in parallel using the original runtime. It reads through the publishing sites’ action bridges and computes the joint schedule in its own tab. Four matching public receipts are required. No private plan, browser credential, model call or reservation crosses over. [Reproduce the two-site check](desk/README.md).

For a separate experiment, choose **Open the optional assistant** on the Desk. With a model configured, ask the parts bank whether it has enough dials for both visitors. The model can ask for one read-only delegation. Declining keeps the publisher out of the conversation. The answer cannot change capacity. [See the Qwen3 4B run, consent refusal and unavailable catalogue](docs/desk-delegation.md).

## Run locally

Node.js 22 or later is required. The published application has no framework or production package dependency. Fonts, illustrations and the official agent runtime are included locally.

```bash
npm ci
npm start
```

Open `http://127.0.0.1:4173/repair-relay/`. Use `npm start -- --port 4183` for another port. The local server remaps this application's published peer URLs to its loopback origin in memory. It does not change the production bundle.

The workbench runs without an AI account. Open **Work with the repair agent** for free-form requests. The official Cognizant runtime uses the model and credentials chosen in its settings. Chat content and the demo records read by the agent reach that model provider. A provider may charge for use. No model key is included in this repository.

Inside the opened chat, **Start with two requests** offers the two [recorded conversation prompts](docs/two-turn.md#visible-browser-chat). Each click sends one request to your configured model. A current tool receipt unlocks the second request; model prose cannot. Without a model, the same panel links to the recorded replies and offers real registered actions without AI.

## Try the important cases

| Situation | What to try | Observable outcome |
| --- | --- | --- |
| Everything lines up | Find, hold, review, confirm | Three matching fictional reservations and a downloadable record |
| Same lamp. Wrong part. | Find a kit | Revision A is refused for the revision B device |
| A tool disappears | Find, then hold | The toolkit is withdrawn during reservation, earlier holds are released, then the later slot can be planned |
| No shared time | Find a kit | Individually available resources never form a complete kit |
| A missing detail | Find a kit, compare the code on the lamp base, then submit A or B | A conflicting transcription leaves the record unchanged. The matching revision allows a new proposal |
| Expired hold | Wait five minutes after holding | The resources are released and confirmation is refused |

The **Repair record** exposes the outcome of each step. **Why this kit fits** shows the exact matching rules. The record download contains the ticket, rules, events and any demonstration reservation references. It contains no model credentials.

## What if a confirmation gets lost?

[Drop the connection](https://clagradi.github.io/repair-relay/drill/) on either side of the tool library. The agent sees the same error both times. You can inspect the provider stores to see why it must not offer a fresh kit yet. Retry the release, then run all 211 cases in the browser.

The [reusable MIT test harness](docs/booking-drill.md) runs against disposable in-memory providers. Of 30 deliberately broken exchanges, the earlier coordinator reported 12 unsupported confirmations. The current version reported zero in that set. Try your own fakes with a [single ES module](drill/faults.mjs). No account, package install or model needed.

## Open Agentic Web implementation

The [official Cognizant agentic-web implementation](https://github.com/cognizant-ai-labs/agentic-web) is vendored at commit `2775370b561495317472a1edaf879d1dbf28f353`. Its browser runtime is copied unchanged under `runtime/` and each provider. Its compiler creates the network JSON, discovery files and action bridge pages.

The main network `repair_relay` has one coordinator agent and five website actions. It uses the same domain methods as the manual interface.

The **Workbench record** stays above the scrolling chat messages, including on mobile. Its proposed, held, confirmed, expired, released and uncertain states come directly from the coordinator. A confirmation label requires all three reservation references. Chat prose cannot change this record. The **Try actions without AI** drawer invokes the registered website actions directly and displays their actual receipts. Confirmation still opens the same human review dialog. A successful tool invocation with an unsuccessful business result is shown as incomplete.

| Action | Effect | Scope |
| --- | --- | --- |
| `get_repair_state` | Read | Current tab's fictional ticket, plan, holds and events |
| `find_complete_kit` | Reversible write | Propose an exact matching kit |
| `hold_complete_kit` | Reversible write | Hold three demo resources with offer-version checks |
| `confirm_demo_session` | Reviewed confirmation | Check current hold reference/version, show a browser dialog, create three fictional references |
| `release_demo_kit` | Reversible write | Release the current demo request's resources |

Three provider networks independently publish public baseline catalogues. Their read-only bridges share those public fixtures. The main bridge shares baseline capabilities only. **It never exposes a visitor's current ticket, holds or repair record to peers.** No remote bridge can change a visitor's reservations.

The compiled main network declares these provider peers, under the intended production base `https://clagradi.github.io/repair-relay/`.

- `providers/parts/parts_supply`
- `providers/tools/tools_supply`
- `providers/volunteers/volunteers_supply`

This delivery includes real browser-runtime orchestration and working read-only cross-origin bridges. Reservation writes are a local simulation of cooperating providers. A production integration needs actual provider APIs, durable storage and recovery after partial or uncertain writes. The project makes no global atomic-transaction guarantee across arbitrary websites.

## Build, inspect and test

```bash
npm run build
npm run check
npm test
npm run test:browser
node tests/assistant-browser.mjs
node tests/assistant-guide-browser.mjs
node tests/iteration26-browser.mjs
node tests/desk-browser.mjs
node tests/drill-browser.mjs
node scripts/drill.mjs
```

`build` regenerates four HOCON sources, their manifests and discovery files using the official compiler. `check` checks the same bundle without rewriting it. To target another production address use `npm run build -- --base https://your-host.example/repair-relay/` and pass the same base to `check`.

The compiler emits one advisory per network because the optional `cruse` generative UI feature is intentionally disabled. Repair Relay uses a fixed workbench and an explicit reservation review dialog. These are configuration advisories, not failed checks.

The upstream runtime documents additional limits in `runtime/README.md`. In particular, an unresponsive peer can leave a request waiting. Its optional agent conversation is not a background monitor, and it does not survive closing the tab. Those runtime behaviours have not been redesigned here.

Local verification on 25–26 December 2026 covered kit matching, provider acknowledgements, fault recovery, the workbench record, the guided conversation and the actual action registry, validator and agent runner. Scripted model responses drive those integration tests. They do not measure model reasoning quality.

The browser suite uses Playwright with a separate, temporary browser context. By default it launches macOS Chrome from `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. Set `CHROME_EXECUTABLE` to another Chromium executable when needed. It never uses the signed-in browser profile.

It checks the five scenarios, review cancellation, confirmation, downloadable receipts, hold expiry, a changing offer, one actual cross-origin provider read, desktop/mobile layout and axe WCAG A/AA checks. The assistant suite also exercises registered actions without a model, verifies the record throughout the reservation lifecycle and checks that it remains visible while the message field has focus on mobile. Evidence is written under `artifacts/`, which is ignored by Git.

**Real local inference has been verified for the ticket reader and proposal steps.** The original Cognizant streaming client and runner used a local Qwen2.5 1.5B model to read the actual ticket and answer Orbit 02, revision B, DIAL-B. The browser test applied the model through the real settings UI and received the correct response. Free-form kit search remains unreliable with this small model. One run invoked both real tools but incorrectly described a proposed kit as held. The authoritative workbench record and reviewed confirmation remain visible independently of those answers. See [the setup, observed results and limitations](docs/local-model.md).

With the documented loopback Ollama model running, `node tests/assistant-browser.mjs --live` repeats the actual browser inference. It uses a fresh temporary browser context and sends only the fictional demo ticket to that local model. No real provider reservation was tested.

[The guided approval run](docs/guided-reviewed.json) used four real responses from a local Qwen3 4B model. A reviewed proposal returned DIAL-B, a Torx T8 set and Jules at 10:00. No hold followed. [See the record](docs/guided-reviewed.png).

[Two requests in the browser chat](docs/two-turn.md#visible-browser-chat) took Qwen3 4B from a ticket to a compatible proposal. [See the screen](docs/kit-proposal.png) or [inspect the tool trace](docs/browser-conversation.json). A [separate Node check](docs/two-turn.md#node-observations) also covers a wrong part and incompatible slots. No real reservations were made.

## Publish

Run `npm run build:site` in a clean checkout and publish only `dist/`. The canonical base is [clagradi.github.io/repair-relay](https://clagradi.github.io/repair-relay/). The four networks have distinct paths on this single deployment. The tests also exercise separate HTTP origins.

A host must allow CORS on public manifests, network JSON, `links.json` and discovery files. Read bridges must be frameable. The reference coded-tool worker expects the CSP described in `runtime/README.md`. This project does not publish executable coded-tool bundles.

## Research and originality

See [the problem evidence and competitor comparison](docs/research.md). Community repair software and agentic neighbourhood networks already exist. The contribution pursued here is a narrowly demonstrated complete-kit workflow with exact revision matching, bounded holds, compensating release and visible uncertainty. Focused research cannot establish that no similar system exists anywhere.

## License and credits

Original Repair Relay application code, copy and SVG illustrations are MIT licensed. The unchanged Cognizant runtime and its build templates are Apache-2.0 licensed. The original source and commit are recorded under `vendor/agentify/`. Barlow Condensed and IBM Plex Sans are distributed under their included SIL Open Font Licenses. See `LICENSE`, `NOTICE` and `assets/fonts/`.
