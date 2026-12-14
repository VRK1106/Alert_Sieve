# What's built, what you build, and where Code0 fits

The assessment gives 15% for how you use the Code0 VS Code extension and 5% for explaining your own code, and it says AI code you can't explain won't count. So the starter gives you the plumbing, and leaves the four parts that make AlertSieve interesting for you to build with Code0.

Install Code0 first: VS Code → Extensions → search "Code0" (publisher Frigga), or https://marketplace.visualstudio.com/items?itemName=frigga.code0

## Already working in the starter

- Grouping engine (`server/src/services/grouping.js`), explained in HOW-GROUPING-WORKS.md.
- Express API: health check, webhook ingest with validation (zod), idempotent storage, incident list/detail, acknowledge/resolve with 409 on invalid moves, stats, noisy-rules endpoint skeleton, dev-only replay/reset.
- Central error handling: every error comes back as `{ error: { message, details? } }`.
- Mongoose models with indexes: `alerts`, `alertEvents` (auto-deleted after 30 days), `incidents`.
- Sample storm generator + replay script.
- React app: Overview, Incidents, Incident detail with timeline and buttons, Noisy rules.
- 21 API tests (ingest, idempotency, validation, incident lifecycle, grouping) plus 3 flap tests marked todo. Run `npm test` in `server/`.

Grouping is now built (part 2, see [HOW-GROUPING-WORKS.md](HOW-GROUPING-WORKS.md)): the sample storm goes from 174 incidents to 31, **82.2% noise removed**. Flap detection is the next big win: most of the 31 left are the flapping NodeHighCPU rule.

## What you build (in this order)

Each part still to do is marked `TODO (RK, build with Code0)` in the code with the rule and an approach.

| # | Part | File | Time | Done when |
|---|---|---|---|---|
| 1 | Read the codebase | whole repo | 45 min | You can explain each folder and the path of one webhook from route to database. |
| 2 | ~~Grouping engine~~ **Done** | `server/src/services/grouping.js` | done | Replay gives 31 incidents instead of 174 (82.2% removed). Read HOW-GROUPING-WORKS.md until you can explain every line. |
| 3 | Flap detection | `server/src/services/flap.js` | 1 h | `NodeHighCPU` alerts get marked flapping (its 17 incidents drop to a few); `ContainerMemoryNearLimit` doesn't. |
| 4 | Flap tests | `server/tests/flap.test.js` | 45 min | The 3 `todo` tests have bodies and pass. (The 10 grouping tests are done.) |
| 5 | Noisy-rule scoring + suggestions | `server/src/services/noisyRules.js` | 2 h | `NodeHighCPU` and `ContainerMemoryNearLimit` top the Noisy rules page, each with a fix. |
| 6 | MTTA / MTTR | `server/src/services/stats.js` | 45 min | Ack and resolve an incident, the Overview shows both times. |
| 7 | Polish + README | `README.md` | 2 h | Screenshots or a GIF, your Code0 log, known limitations filled in. |

About 8 hours left. Commit after each part with a clear message (reviewers look at the history, and one giant commit looks copied).

## Where to use Code0 (pick 3 to 5 for the README log)

For each one, write down: what you asked Code0, what it gave you, **what you checked yourself**, and the result. The "checked yourself" part is what they score.

1. **Part 1, understand the repo:** ask Code0 to map how `POST /api/ingest/alertmanager` flows through `validate` → `ingestWebhook` → models. Check it against the code by adding one `console.log` and replaying.
2. **Part 2, grouping (already written, not by Code0):** ask Code0 to explain `grouping.js` or to find edge cases it misses. Check its answer by writing a test for any case it raises. Don't log the grouping code itself as a Code0 task.
3. **Part 3 and 4, flap detection and tests:** ask Code0 to draft the `isFlapping` window query and the flap tests. Check every expected number by hand before trusting a green test, and count flapping alerts in MongoDB after a replay (`db.alerts.countDocuments({ flapping: true })`).
4. **Part 5, aggregation:** ask Code0 to refactor the noisy-rules pipeline to add `autoResolvedShare` and the `$lookup` for `ackRate`. Check one rule by hand: count NodeHighCPU fires and short ones yourself.
5. **Debugging:** when something looks wrong (for example, an incident count that changes if you replay twice), ask Code0 to help find why, then write a test that would have caught it.

## README log template (paste into README and fill in)

```markdown
### Code0 task 1: <short title>
- **What I asked:** ...
- **What Code0 suggested:** ...
- **What I verified myself:** ...
- **Outcome:** ... (link to the commit)
```

## Before you submit

- [ ] `npm test` passes in `server/` (no `todo` left, or say why in Known limitations)
- [ ] `npm run build` works in `client/`
- [ ] Screenshots or a short GIF in `docs/screenshots/` and linked from the README
- [ ] 3 to 5 Code0 entries in the README
- [ ] Known limitations section filled in
- [ ] Repo is public, and the link opens when you are logged out
