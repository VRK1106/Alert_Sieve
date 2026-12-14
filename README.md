# AlertSieve

**Turns an alert storm into a few incidents, and tells you which alert rules to fix.**

When one thing breaks in production (say, the orders database), every service that depends on it starts failing too, and Prometheus Alertmanager sends dozens or hundreds of alerts about the same problem. On-call engineers get buried, start ignoring alerts, and miss the one that matters. This is called *alert fatigue*.

AlertSieve is a MERN app that receives Alertmanager webhooks, stores each alert once, groups related alerts into incidents, detects flapping alerts, and ranks the noisiest alert rules with a suggested fix for each (for example, "add `for: 5m`"). In the sample outage, 1,247 webhook alert entries become 174 stored alerts and 17 incidents.

> New to alerting? Read [docs/HOW-ALERTS-WORK.md](docs/HOW-ALERTS-WORK.md) first.

## Features

- **Webhook ingest** for Prometheus Alertmanager (payload version 4), with validation and clear 400 errors.
- **Idempotent storage**: Alertmanager re-sends the same alerts every few minutes; each alert occurrence is stored once (unique on fingerprint + startsAt).
- **Incident grouping**: alerts from the same service within 5 minutes of an open incident join it. Grouping alone takes the sample storm from 174 alerts to 31 incidents; with flap detection it is 17 incidents (90.2% less noise). How it works: [docs/HOW-GROUPING-WORKS.md](docs/HOW-GROUPING-WORKS.md).
- **Flap detection**: an alert that resolves and fires again 3+ times in 30 minutes is marked flapping and stops opening incidents (14 alerts in the sample storm).
- **Noisy-rule report**: per rule, fires, share that resolved by itself within 2 minutes, flap count, acknowledgement rate, a color-coded noise score, a suggested fix, and the Prometheus rule lines that apply it, with a Copy button.
- **Incident lifecycle**: acknowledge and resolve from the UI, one at a time or in bulk; invalid moves return 409. Filter by status and service; each alert shows its summary annotation, so you see why it fired. MTTA and MTTR are computed on the server from human responses only (incidents the model acknowledged are left out).
- **Learned model**: when humans resolve an alert type as "noise" 3 times in a row (and 80% of the last 10), the model acknowledges future incidents of that type and resolves them when their alerts clear. It never handles critical incidents, hands an incident back when an unknown or critical alert joins it, and is demoted by one "fixed" resolve. Each decision shows its reason. How it works: [docs/HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md).
- **Overview**: a triage funnel (raw alerts, flapping suppressed, incidents, handled by the model, needs a human), the % of noise removed, MTTA, MTTR and an alerts-per-minute chart.
- **Demo storm**: a realistic 174-alert database outage you can replay in one click.

## Screenshots

**Overview**: the sample storm as a triage funnel. 174 alerts become 17 incidents, and 16 still need a human.

![Overview](docs/screenshots/overview.png)

**Incidents**: open incidents, one per service for the database cascade. Click a service to filter.

![Incidents](docs/screenshots/incidents.png)

**Incident detail**: the alert timeline shows why each alert fired.

![Incident detail](docs/screenshots/incident-detail.png)

**Noisy rules**: the noisiest rules first, each with a fix and the Prometheus rule lines to copy.

![Noisy rules](docs/screenshots/noisy-rules.png)

**Learned model**: after three "noise" resolves, the model handles the next `NodeHighCPU` incident and says why.

![Incident handled by the model](docs/screenshots/model-incident.png)

![Learned model](docs/screenshots/learned-model.png)

## Tech stack

| Layer | Tools |
|---|---|
| Database | MongoDB 7, Mongoose 9 (indexes, aggregation pipelines, TTL index) |
| API | Node.js 22, Express 5, zod (request validation) |
| Frontend | React 19, React Router 7, Vite 7 |
| Testing | Node's built-in test runner, Supertest, mongodb-memory-server |
| Dev tooling | Docker Compose (local MongoDB), Code0 VS Code extension |

## Architecture

```
Prometheus ──alerts──> Alertmanager ──webhook POST──> Express API ──> MongoDB
                                                         │              (alerts, alertEvents, incidents, learnedpolicies)
                                                         └── REST ──> React dashboard
```

```
alertsieve/
├── server/
│   ├── src/
│   │   ├── app.js               # builds the Express app (used by server.js and tests)
│   │   ├── server.js            # connects to MongoDB and starts listening
│   │   ├── config/              # env settings, DB connection
│   │   ├── models/              # Alert, AlertEvent, Incident, LearnedPolicy (Mongoose)
│   │   ├── validation/          # zod schemas: Alertmanager payload, query params
│   │   ├── middleware/          # validate(), notFound, central errorHandler
│   │   ├── routes/              # ingest, incidents, reports/stats, learning, demo (dev only)
│   │   └── services/            # the logic: ingest, grouping, flap, noisyRules, stats, incidents, learningModel
│   ├── scripts/                 # generate-storm.js, replay.js
│   └── tests/                   # API tests (Supertest)
├── client/                      # React + Vite app (Overview, Incidents, Noisy rules, Learned model)
├── data/sample-storm.json       # 203 Alertmanager webhooks from a simulated outage
├── docs/                        # how alerts, grouping and the learned model work; screenshots
└── docker-compose.yml           # local MongoDB
```

### Data model

| Collection | Key fields | Indexes |
|---|---|---|
| `alerts` | fingerprint, alertname, service, severity, labels, status, startsAt, endsAt, incidentId, flapping | unique (fingerprint, startsAt); (service, startsAt); (alertname, startsAt) |
| `alertEvents` | fingerprint, alertname, status, at | (fingerprint, at); TTL 30 days on `at` |
| `incidents` | title, service, severity, status, firstSeen, lastSeen, alertCount, ackedAt, resolvedAt, handledBy, humanTouched, resolveReason, modelReason, modelOverridden | (status, lastSeen); (service, status, lastSeen) |
| `learnedpolicies` | signature, service, alertname, status, recentOutcomes, noiseCount, fixedCount, timesApplied | unique (signature); (service, alertname) |

### API

| Method & path | What it does |
|---|---|
| `POST /api/ingest/alertmanager` | Receives a webhook. 202 with counts `{ received, new, updated, duplicate, grouped, flapping }`; 400 with field errors. |
| `GET /api/incidents?status=&service=&page=&limit=` | Lists incidents, newest first, with paging. |
| `GET /api/incidents/:id` | One incident with its alert timeline. |
| `PATCH /api/incidents/:id/ack` | open → acknowledged. 409 otherwise. |
| `PATCH /api/incidents/:id/resolve` | open/acknowledged → resolved. Body `{ "reason": "noise" \| "fixed" }`, default `fixed`. 409 if already resolved. |
| `POST /api/incidents/bulk-ack`, `bulk-resolve` | Body `{ "ids": [...] }` (1 to 100, required), plus `reason` for resolve. |
| `GET /api/learning/policies` | Learned policies with status and recent noise share. |
| `DELETE /api/learning/policies/:id` | Forget a policy. |
| `GET /api/reports/noisy-rules?from=&to=` | Noisy-rule report, with a suggested fix and a Prometheus rule snippet (`ruleFix`) for each rule. |
| `GET /api/stats/summary` | Raw alerts, flapping alerts, incidents, model-handled and unacknowledged incidents, reduction %, MTTA, MTTR. |
| `GET /api/stats/alerts-per-minute` | Data for the Overview chart. |
| `GET /api/health` | API and database status. |
| `POST /api/demo/replay`, `DELETE /api/demo/data` | Development only: replay the sample storm, clear all data. |

Errors always look like `{ "error": { "message": "...", "details": [ ... ] } }`.

## Setup

You need **Node.js 22.12 or newer** and **MongoDB** (Docker, a local install, or a free MongoDB Atlas cluster).

```bash
# 1. MongoDB (skip if you use Atlas or a local install)
docker compose up -d

# 2. API
cd server
cp .env.example .env          # change MONGODB_URI if you use Atlas
npm ci
npm run dev                   # http://localhost:4000

# 3. Frontend (new terminal)
cd client
npm ci
npm run dev                   # http://localhost:5173
```

On Windows PowerShell, use `Copy-Item .env.example .env` in the server directory.

## Run the demo

1. Open http://localhost:5173 and click **Replay demo storm** on the Overview page. Or, from `server/`, send it over real HTTP like Alertmanager would: `npm run replay -- --reset`
2. Watch 1,247 alert entries collapse into 174 stored alerts and 17 incidents. The funnel's **Needs a human** box links to the open ones.
3. Open **Incidents**, open the `orders-db` incident, read why each alert fired, then acknowledge it and **Resolve: fixed**.
4. Open **Noisy rules** to see which rules to fix, and copy the rule lines for the top ones.
5. To see the learned model act, resolve the three `batch-runner: NodeHighCPU` incidents with **Resolve: noise**, then click **Replay demo storm** again (without clearing data). The new `NodeHighCPU` incidents are handled by the model: acknowledged on arrival and resolved when their alerts clear, and each incident page shows why.

To point a real Alertmanager at it:

```yaml
receivers:
  - name: alertsieve
    webhook_configs:
      - url: http://<your-host>:4000/api/ingest/alertmanager
```

## Tests

```bash
cd server
npm test
```

The tests start a throwaway MongoDB instance (they download a MongoDB binary the first time). If that download is blocked, point `TEST_MONGODB_URI` at a dedicated test database, such as `mongodb://localhost:27017/alertsieve-test`. The tests delete everything in that database.

To check that Vite can compile and bundle the React dashboard, run `npm run build` from `client/`.

An Edge browser check used 21 incidents in a disposable MongoDB instance. Select-all picked the 20 visible rows. Moving to page 2, changing the status filter, and using browser Back each cleared the selection. A subsequent bulk acknowledgement sent only the selected incident ID, returned HTTP 200, and changed exactly one MongoDB document.

The suite covers ingest, duplicate delivery, resolved updates, invalid payloads, severity fallback, malformed JSON, incident filters and lifecycle, grouping, full storm replay, flap detection, noisy-rule reports, response-time metrics, and learned-policy activation, demotion and handback.

### Bugs found and fixed

| Bug | How it was found | Fix | Regression test |
|---|---|---|---|
| In the first version of the learned model, `POST /api/incidents/bulk-resolve` with no ids resolved every open incident and taught the model to auto-handle each alert type, including the critical `PostgresDown`. | Reading the bulk endpoint: an empty `ids` list dropped the id filter. | Bulk actions need 1 to 100 explicit ids; the model never handles critical incidents and needs 3 "noise" resolves in a row. | `bulk actions require explicit ids`, `a critical alert of an active signature is never auto-handled` |
| The first version also took over incidents a human was already working on, as soon as any policy matched. | Tracing the auto-resolve path. | The model only acts on incidents no human has touched. | `an open manual incident is not taken over when its policy becomes active` |
| Incidents the model acknowledged counted in MTTA, so human response looked faster than it was. | Reviewing the stats query: a model ack happens the moment the incident opens, so its ack time is near zero. | MTTA and MTTR leave out model-acknowledged incidents. | `MTTA and MTTR leave out incidents the model acknowledged` |
| The noisy-rules report told critical rules (`DbConnectionErrors`, `HighErrorRate`) to drop to `severity: info`, only because nobody had acknowledged them yet. | Reviewing the Noisy rules page after a replay. | No "lower severity" suggestion for critical rules. | `a critical rule nobody acknowledged is never told to lower its severity` |
| The full storm replay test failed after flap detection was added: flapping alerts are stored but never join an incident. | Running `npm test`. | The test now expects every *non-flapping* alert to belong to an incident. | `replaying the sample storm gives far fewer incidents than alerts` |
| On the Learned model page, the Forget button cell broke the table row's layout. | Checking the page in the browser. | Removed a flex class from the table cell. | none (layout only) |
| A severity label such as `constructor` passed the normalization lookup and failed MongoDB schema validation. | Reviewing how arbitrary webhook labels map to supported severities. | Check for an explicit severity key and default unknown values to warning. | `falls back to warning for a severity that matches an inherited property` |
| Bulk actions could include incidents selected on a previous page. Browser navigation between filters could also retain pagination and selection. | Tracing React state through the page controls and URL changes. | Clear selections on page changes and start a fresh list when the filter URL changes. | Edge check with 21 incidents covering page changes, filter changes, browser Back, and the IDs sent to the API. |

## Code0 development experience

Three assessment checks used the Code0 VS Code extension's indexed views. The checks below record the extension's contribution and the independent verification for each task.

| Task | How Code0 helped | Independent verification and outcome |
|---|---|---|
| Find the replay and bulk-action endpoints | The Functions view surfaced the Express route inventory, including the sample replay and bulk acknowledgement endpoints. | Read `server/src/app.js` and the demo and incident routers to confirm their mounts and behavior. The full-storm integration test passed. The Edge check confirmed that bulk acknowledgement submitted one explicit ID, returned HTTP 200, and changed one document. |
| Check the dashboard and API boundaries | The Graph view displayed indexed AlertSieve module relationships and helped locate the frontend and backend entry points. | Read `client/src/api/client.js`, `client/vite.config.js`, and the Express routes to confirm that the dashboard calls relative `/api` paths and Vite forwards them to Express during development. The Vite build and the live browser-to-API check passed. |
| Review the assessment patch before publishing | Git Tree showed the working branch and the four changed files, including the severity fix and its regression test. | Compared the worktree against Git's diff and confirmed the default branch commit through GitHub. The patch covered documentation, paginated selection, and severity normalization. All 48 server tests and the frontend build passed. |

## Known limitations

- Grouping is by `service` and time only; a cascade across services shows as several incidents (one per service).
- Two alerts for the same service arriving at exactly the same moment, with no open incident, can open two incidents (race condition). Rare with Alertmanager; a queue or a unique open-incident key would fix it.
- Ingest handles alerts one by one; for very large volumes it should batch with `bulkWrite` and use a queue.
- Ingest writes the alert, events and incident updates separately. A database failure between writes can leave incomplete data, and duplicate delivery does not rebuild the missing records.
- No login: anyone who can reach the API can acknowledge incidents and post webhooks. Alertmanager supports basic auth / bearer tokens on webhooks; adding that is the next step.
- The "Lower severity or route to a ticket queue" suggestion is never made for critical rules, but it looks only at the acknowledgement rate, so it can still fire on warning-level symptom rules of a real outage (for example `HighLatencyP99` during the database cascade) that nobody acknowledged.
- The learned model matches alert types exactly by `service` and `alertname`, and trusts the human's "noise" label. Its other limits are listed in [docs/HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md).
