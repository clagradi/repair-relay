# The Saturday Desk

How many neighbours should a repair café invite if two time slots show the same spare part?

This is a second website, built from the same repository as Repair Relay. Serve it at a different origin from the workbench. Its sources contain no copy of the stock, example ticket, provider bridges or reservation engine. Both demo sites are operated by the author.

## Use it

From the repository root with Node.js 22 or later, run `node scripts/desk.mjs --local` and open the first URL. It serves a reader on localhost and a publisher on 127.0.0.1. No API key, account or model is required. Stop both servers with Control-C.

1. Choose **Check both slots**. Inspect the four receipts on the page. A failed, missing or inconsistent source leaves the desk without a schedule.
2. With the supplied example, both times look viable individually. Only one revision B dial exists. Give the kit to the later visitor. The earlier table loses the part.
3. Try adding a second compatible dial. Both slots fit. Compare the receipts before and after the experiment. No stock has changed at the publisher.

## How it works

The unchanged [Cognizant runtime](https://github.com/cognizant-ai-labs/agentic-web) loads the reader's own network, then resolves the coordinator and three providers from their named, published networks. A human click dispatches exactly four public read tools through the action registry. Each tool executes in a bridge on the publisher’s site. The top-level manifest declares the router needed by the network compiler. This workflow makes no model request, collects no key and calls no booking action.

The independent planner uses the example ticket from `get_repair_state` and the three inventories from `get_catalog`. It checks them against the coordinator’s published snapshot. It never uses the snapshot in place of a direct read. Receipts show a fictional baseline. Private changes in another visitor’s tab are invisible. Matching four snapshots does not prove a live reservation.

The solver enumerates assignments for the two named Saturday shifts. The café has one table. Each session consumes one compatible part permanently. A tool or volunteer can serve another shift when listed for both. The counterfactual adds one unit of an existing compatible part in memory. This is a deliberately bounded example, with no claim of estimating actual demand.

## Optional model delegation

**Open the optional assistant** starts the normal browser SDK only after that click. Opening it makes no model request and does not contact a publisher. After configuring a model, **Ask about the shared dial** sends a public parts question through the native chat. The model may select the single published `parts_supply` network; the SDK asks for consent before fetching it. Its only website tool reads the fictional public catalogue. Declining keeps the publisher untouched for this conversation.

The model's answer cannot fill the capacity report or replace any of its four receipts. The regular check still needs no model or account. The assistant uses the visitor's selected router and model for both agents; no model key is sent to the publisher. [Local Qwen setup and the limits of the recorded test](../docs/desk-delegation.md).

## Reproduce the checks

- `node --test tests/capacity.test.mjs` compares the solver against an independent enumeration over 2,304 inventory combinations, including constrained matches.
- After `npm ci` and `npx playwright install chromium webkit`, run `node tests/desk-browser.mjs`. It uses two local origins, rejects a conflicting catalogue, checks recovery, verifies that toggles cause no extra requests and exercises a 320–1440 px range. Chromium also runs automated axe checks.
- `node scripts/desk.mjs` builds the stand-alone reader under `artifacts/desk/` with a closed peer policy for the public Repair Relay origin. Deploy that folder at the root of a different HTTPS site. No functions, package install or framework are needed. The public reader is separate from the workbench’s Pages bundle.
