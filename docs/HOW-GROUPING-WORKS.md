# How grouping works

Code: `server/src/services/grouping.js`. Tests: `server/tests/grouping.test.js`.

## What it does

When the orders database goes down, 149 alerts fire across 6 services within about 12 minutes. Nobody needs 149 pages. Grouping turns each service's burst of alerts into **one incident** that a human looks at once.

Every new alert goes through one function, `assignToIncident(alert)`:

1. **Look for an incident to join.** It must be for the **same service**, **not resolved**, and the alert must have started **within 5 minutes** of the incident's time span (between `firstSeen - 5 min` and `lastSeen + 5 min`). If several match, take the one seen most recently.
2. **If one is found, join it.** Add 1 to `alertCount`, push `lastSeen` forward or `firstSeen` back if this alert is outside the span, and raise the incident's severity if this alert is worse (info < warning < critical).
3. **If none is found, open a new incident** named after the alert, e.g. `orders-db: PostgresDown`.
4. **Link the alert** to the incident (`alert.incidentId`) so the incident page can show its timeline.

Because the window is checked against `lastSeen`, a steady stream of alerts keeps one incident going: alerts at minute 0, 4, 8 and 12 all land in one incident, even though 0 and 12 are 12 minutes apart. A gap of more than 5 minutes starts a new incident.

## Result on the sample storm

| | Before (one incident per alert) | After grouping |
|---|---|---|
| Alerts stored | 174 | 174 |
| Incidents | 174 | 31 |
| Noise removed | 0% | 82.2% |

The 149 database-outage alerts became 6 incidents, one per service (orders-db 4 alerts, orders-api 56, checkout-web 33, payments-api 24, notification-worker 20, inventory-api 12). Most of the 31 left are the flapping `NodeHighCPU` rule (17 incidents) and the noisy `ContainerMemoryNearLimit` rule (5). Those fire more than 5 minutes apart, so grouping correctly keeps them apart; flap detection is the part that will quiet them.

## Decisions, and why

- **Same service + 5-minute window.** Simple to explain and matches how a cascade shows up: one service fails many ways at once. 5 minutes is Alertmanager's default repeat interval, so a still-active problem keeps refreshing the incident. Shorter (30 s) would split one outage into many incidents; longer (2 h) would merge unrelated problems.
- **The window covers both ends of the span, not just after `lastSeen`.** Alertmanager sends alerts in batches, so an alert that started at 09:07 can arrive after one that started at 09:10. Checking `firstSeen - 5 min` too lets that late alert join, and `$min` moves `firstSeen` back to 09:07. (Test: "a late alert that started earlier still joins".)
- **Alerts that arrive already resolved are still grouped.** An alert can start and stop between two Alertmanager notifications, so the first time we see it, it's already resolved. It still happened and belongs in the incident's timeline. (Test: "an alert that arrives already resolved is still grouped".)
- **A resolved incident is never reused.** Once a human closes it, a new alert for that service opens a fresh incident, so the old incident's MTTR stays correct.
- **The counters change inside MongoDB in one step** (`$inc`, `$max`, `$min`), not by reading the incident, changing it in JavaScript and saving it. If two alerts join at the same moment, both increments count.
- **Duplicates never reach grouping.** Ingest stores each (fingerprint, startsAt) once and only calls grouping for new alerts, so a re-sent webhook can't inflate `alertCount`.

## Known limitations

- **Race condition when opening incidents.** If two alerts for a service with no open incident arrive at exactly the same moment (two webhook requests in parallel), both can find nothing and both create an incident, giving two incidents for one problem. Alertmanager usually sends one group at a time, so it's rare. A fix would be a unique "open incident per service" key, or processing webhooks one at a time through a queue.
- **One incident per service, not per outage.** The database cascade is 6 incidents, not 1. Grouping across services that share a `cluster` label inside the window, or using a service dependency map, would merge them.
- **Time comes from the alert, not the clock.** Grouping uses `startsAt`, so if Prometheus servers have wrong clocks, grouping is wrong too.
- **One database query per alert.** Fine for hundreds of alerts per minute; at larger scale ingest should batch alerts.
