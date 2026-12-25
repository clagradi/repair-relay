# Problem, precedents and the contribution being tested

Research checked on 25 December 2026. Product descriptions below reflect the sources' published claims. No competitor product was installed or independently benchmarked.

## A coordination failure with measurable evidence

Repair Café International's [2024 RepairMonitor factsheet](https://www.repaircafe.org/wp-content/uploads/2025/04/Factsheet_RepairMonitor_2024_EN.pdf) lists 1,314 unsuccessful repairs where spare parts were absent from the session and 222 where equipment was missing. These are recorded cases in its dataset, not estimates of worldwide failures. Desk lamps were among the commonly recorded product categories.

The first audience is an organiser coordinating a community repair session with a parts bank and a tool library. The question is whether a complete, compatible kit can arrive with the right person in one time window. We have not interviewed an organiser or measured avoided trips. That validation remains to be done.

## Direct comparisons

| Existing solution | What its published material already supports | Repair Relay's focused experiment |
| --- | --- | --- |
| [Repair Connects](https://www.repaircafe.org/en/repair-connects-links-repairs-to-repairers/) | Matching people with broken devices to local repair volunteers and supporting repair groups | Coordinate an exact part, a toolkit and a volunteer together, and expose why a proposed kit fails |
| [FixFirst Catalog & Parts](https://fixfirst.io/features/catalog-parts) | Parts and service catalogues with durations and skills, inventory, supplier feeds and repair operations | A small open reference implementation of complete-kit matching and compensating release, with explicit uncertainty cases |
| [Open Neighborhood Agent Network](https://devpost.com/software/open-neighborhood-agent-network) | An entry in this same challenge with local commerce, repair services, capacity-aware holds and tool rentals across four sites | A device-revision mismatch plus loss of a required toolkit during a coordinated hold, followed by full release and a later-time recovery |

These precedents prevent a credible claim that repair matchmaking, time-slot holds, agentic neighbourhoods or version checks are themselves new. The proposed differentiation is the concrete dependency between three resource types and a short, falsifiable recovery demonstration. That differentiation still needs user feedback and comparison against working alternatives.

## A demonstration that can fail

The device is a fictional Orbit 02 revision B lamp. A similar-looking revision A dial is deliberately present. A kit passes only when the exact part, tool and skill are available in the same window. Removing the toolkit during the hold must release the earlier part hold. An unconfirmed release must leave the request unresolved. A repeated confirmation must reuse its existing receipt.

The independent test can inspect provider stores and the event record. It does not rely on an assistant's statement that it finished. Test fixtures can disprove each claim by producing an incompatible selection, a leftover hold, an invented success or duplicate reservations.

The demo has no real supplier integration. It demonstrates application rules and read-only interoperability. It does not establish reliability for real distributed bookings, electrical repair safety or the quality of an untested model.

## Competition fit

The [Open Agentic Web Challenge](https://cognizant-agenticweb.devpost.com/) asks for a public browser-executable agent website, its network JSON, a runtime, an interface and screenshots. Its [resources](https://cognizant-agenticweb.devpost.com/resources) allow any model and backend services while requiring the agents to run in the browser. The [rules](https://cognizant-agenticweb.devpost.com/rules) weight implementation, product design, potential impact and idea quality equally. Submission closes on 11 January 2027 at 17:00 Europe/Rome.

The main page specifically asks for the entrant's own explanation in the public demonstration video. A synthetic narrator has not been supplied. The rules reference the specification at the competition's start, while the repository has since evolved. This prototype pins and records the current reference implementation and exposes its generated artefacts for inspection.
