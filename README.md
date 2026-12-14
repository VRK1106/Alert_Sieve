# AlertSieve

**Turns an alert storm into a few incidents, and tells you which alert rules to fix.**

When one thing breaks in production (say, the orders database), every service that depends on it starts failing too, and Prometheus Alertmanager sends dozens or hundreds of alerts about the same problem. On-call engineers get buried, start ignoring alerts, and miss the one that matters. This is called *alert fatigue*.

AlertSieve is a MERN app that receives Alertmanager webhooks, stores each alert once, groups related alerts into incidents, detects flapping alerts, and ranks the noisiest alert rules with a suggested fix for each (for example, "add `for: 5m`").

> New to alerting? Read [docs/HOW-ALERTS-WORK.md](docs/HOW-ALERTS-WORK.md) first.

## Features

- **Webhook ingest** for Prometheus Alertmanager (payload version 4), with validation and clear 400 errors.
- **Idempotent storage**: Alertmanager re-sends the same alerts every few minutes; each alert occurrence is stored once (unique on fingerprint + startsAt).
- **Incident grouping**: alerts from the same service within 5 minutes of an open incident join it; the sample storm goes from 174 alerts to 31 incidents (82.2% less noise). How it works: [docs/HOW-GROUPING-WORKS.md](docs/HOW-GROUPING-WORKS.md).
- **Flap detection**: an alert that resolves and fires again 3+ times in 30 minutes is marked flapping and stops opening incidents. <!-- TODO (RK) -->
- **Noisy-rule report**: per rule, fires, share that resolved by itself within 2 minutes, flap count, acknowledgement rate, a noise score and a suggested fix. <!-- TODO (RK) -->
- **Incident lifecycle**: acknowledge and resolve from the UI; invalid moves return 409. MTTA and MTTR computed on the server, from human responses only (incidents the model acknowledged are left out). <!-- TODO (RK): MTTA/MTTR -->
- **Learned model**: when humans resolve an alert type as "noise" 3 times in a row (and 80% of the last 10), the model acknowledges future incidents of that type and resolves them when their alerts clear. It never handles critical incidents, hands an incident back when an unknown or critical alert joins it, and is demoted by one "fixed" resolve. Each decision shows its reason. How it works: [docs/HOW-THE-MODEL-WORKS.md](docs/HOW-THE-MODEL-WORKS.md).
- **Overview**: raw alerts vs incidents and the % of noise removed, plus an alerts-per-minute chart.
- **Demo storm**: a realistic 174-alert database outage you can replay in one click.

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
                                                         │              (alerts, alertEvents, incidents)
                                                         └── REST ──> React dashboard
```

```
alertsieve/
├── server/
│   ├── src/
│   │   ├── app.js               # builds the Express app (used by server.js and tests)
│   │   ├── server.js            # connects to MongoDB and starts listening
│   │   ├── config/              # env settings, DB connection
│   │   ├── models/              # Alert, AlertEvent, Incident (Mongoose)
│   │   ├── validation/          # zod schemas: Alertmanager payload, query params
│   │   ├── middleware/          # validate(), notFound, central errorHandler
│   │   ├── routes/              # ingest, incidents, reports/stats, demo (dev only)
│   │   └── services/            # the logic: ingest, grouping, flap, noisyRules, stats, incidents
│   ├── scripts/                 # generate-storm.js, replay.js
│   └── tests/                   # API tests (Supertest)
├── client/                      # React + Vite app (Overview, Incidents, Noisy rules)
├── data/sample-storm.json       # 203 Alertmanager webhooks from a simulated outage
├── docs/                        # alerting explainer, build order, screenshots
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

You need **Node.js 22.9 or newer** (22 LTS is fine) and **MongoDB** (Docker, a local install, or a free MongoDB Atlas cluster).

```bash
# 1. MongoDB (skip if you use Atlas or a local install)
docker compose up -d

# 2. API
cd server
cp .env.example .env          # change MONGODB_URI if you use Atlas
npm install
npm run dev                   # http://localhost:4000

# 3. Frontend (new terminal)
cd client
npm install
npm run dev                   # http://localhost:5173
```

## Run the demo

1. Open http://localhost:5173 and click **Replay demo storm** on the Overview page. Or, from `server/`, send it over real HTTP like Alertmanager would: `npm run replay -- --reset`
2. Watch 1,247 alert entries collapse into 174 stored alerts and 31 incidents.
3. Open **Incidents**, open the `orders-db` incident, acknowledge and resolve it.
4. Open **Noisy rules** to see which rules to fix.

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

The tests start a throwaway in-memory MongoDB (it downloads a MongoDB binary the first time). If that download is blocked, use a MongoDB you already run: `TEST_MONGODB_URI=mongodb://localhost:27017/alertsieve-test npm test`. The tests delete everything in that database.

Covered: ingest, idempotency, resolved updates, invalid payloads, bad JSON, incident list filters, ack/resolve, 409 on invalid moves, 400/404 on bad ids, and grouping (same service, 5-minute window, chains, severity, late and already-resolved alerts, resolved incidents not reused, duplicates, full storm replay). <!-- TODO (RK): add flap tests -->

## Screenshots

<!-- TODO (RK): add screenshots or a short GIF to docs/screenshots/ and link them here -->

## AI development experience: Code0

<!-- TODO (RK): 3 to 5 entries. Template in docs/BUILD-ORDER.md -->

## Known limitations

- Grouping is by `service` and time only; a cascade across services shows as several incidents (one per service).
- Two alerts for the same service arriving at exactly the same moment, with no open incident, can open two incidents (race condition). Rare with Alertmanager; a queue or a unique open-incident key would fix it.
- Ingest handles alerts one by one; for very large volumes it should batch with `bulkWrite` and use a queue.
- No login: anyone who can reach the API can acknowledge incidents and post webhooks. Alertmanager supports basic auth / bearer tokens on webhooks; adding that is the next step.
- <!-- TODO (RK): add anything you find while testing -->
