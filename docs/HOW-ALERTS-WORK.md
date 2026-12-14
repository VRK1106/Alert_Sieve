# How alerts work, in plain words

You need this to explain AlertSieve in the interview. It takes about 15 minutes to read.

## The pieces

1. **An app or server exposes numbers** ("metrics"), like "requests per second", "errors per second", "CPU used". Each number has labels, e.g. `service="orders-api", pod="orders-api-7037"`.
2. **Prometheus** collects those numbers every 15 seconds or so and stores them.
3. **Alert rules** live in Prometheus. A rule is a question asked over and over:
   ```yaml
   - alert: HighErrorRate
     expr: rate(http_requests_errors_total[5m]) / rate(http_requests_total[5m]) > 0.05
     for: 2m
     labels: { severity: critical }
     annotations: { summary: "More than 5% of requests are failing" }
   ```
   "If more than 5% of requests fail, *for 2 minutes in a row*, raise an alert."
   - `expr` is the condition.
   - `for` is how long the condition must stay true before the alert fires. Without it, a one-second spike fires an alert. This is the first fix AlertSieve suggests for noisy rules.
4. **Alertmanager** receives the alerts from Prometheus and decides who to tell. It groups alerts (for example by `alertname` and `service`), waits a little (`group_wait`, e.g. 30 s) to collect more, then sends **one notification** to a receiver: Slack, PagerDuty, email, or a **webhook** (an HTTP POST with JSON). It re-sends the group every `group_interval` (e.g. 5 min) while it is still firing, and once more when the alerts resolve.
5. **AlertSieve is a webhook receiver.** Alertmanager POSTs to `/api/ingest/alertmanager`.

## Words you will use

| Word | Meaning |
|---|---|
| Alert | One rule firing for one set of labels, e.g. HighErrorRate on pod orders-api-7037. |
| Firing / resolved | The condition is true / it stopped being true. |
| Fingerprint | A short hash of an alert's labels. Same labels = same fingerprint. Alertmanager sends it. |
| `startsAt` / `endsAt` | When this firing started / ended. While firing, `endsAt` is `0001-01-01T00:00:00Z` (means "no end yet"). |
| Occurrence | One firing period. A fingerprint that fires, resolves and fires again has two occurrences with different `startsAt`. That is why AlertSieve stores alerts unique on (fingerprint, startsAt). |
| Severity | A label set by the rule: `critical` (wake someone up), `warning` (look soon), `info`. |
| Incident | What a human actually deals with: "orders database is down". Many alerts belong to one incident. |
| Alert storm | One real problem making dozens or hundreds of alerts at once, because everything that depends on it also breaks. |
| Alert fatigue | On-call engineers get so many alerts that they start ignoring them and miss the real one. |
| Flapping | An alert that switches firing → resolved → firing again and again, because the value hovers around the threshold. |
| Noisy rule | A rule that fires a lot but rarely matters: it resolves by itself within a minute, flaps, or nobody ever acknowledges it. |
| Acknowledge (ack) | A human says "I'm on it". Stops the paging. |
| MTTA | Mean time to acknowledge: average time from an incident starting to someone acking it. |
| MTTR | Mean time to resolve: average time from start to fixed. |

## What AlertSieve does with that

1. **Ingest** the webhook, validate it, store each alert once (Alertmanager re-sends the same alerts every few minutes, so most entries are duplicates).
2. **Group** alerts into incidents: same service within 5 minutes = same incident. 174 alerts become 31 incidents (see HOW-GROUPING-WORKS.md).
3. **Spot flapping**: 3 or more firing → resolved changes in 30 minutes. Flapping alerts are recorded but don't open incidents.
4. **Rank noisy rules** and suggest a fix for each: add `for: 5m`, add hysteresis / raise the threshold, lower the severity, or route to a ticket instead of a page.
5. **Track incidents**: acknowledge, resolve, and compute MTTA and MTTR.

## The sample storm (`data/sample-storm.json`)

A made-up but realistic morning, as the 203 webhooks Alertmanager would have sent:

- **The real problem:** the `orders-db` database goes down. Within 12 minutes every service that depends on it is failing: `orders-api`, `payments-api`, `checkout-web`, `inventory-api`, `notification-worker`, plus synthetic checks from five regions. About 150 alerts for one root cause. Everything resolves about 40 minutes later.
- **A flapping rule:** `NodeHighCPU` on `node-7` fires for ~2 minutes every ~6 minutes, all morning.
- **A noisy rule:** `ContainerMemoryNearLimit` on `reports-service` fires for about a minute every ~25 minutes and fixes itself every time.
- **Three unrelated warnings:** a certificate expiring soon, a slow backup job, high disk use on the logging server.

In total: 1,247 alert entries across the webhooks, but only 174 real alert occurrences (154 different fingerprints). The rest are repeats.

## Interview questions to be ready for

- Why is the unique key (fingerprint, startsAt) and not just fingerprint?
- What happens if Alertmanager sends the same webhook twice? (Nothing new is stored: show the idempotency test.)
- Why 5 minutes for grouping? What breaks if it's 30 seconds? 2 hours?
- What does `for: 5m` change, and what's the cost? (Fewer false alerts, but real problems page 5 minutes later.)
- How would you group the whole database cascade into ONE incident? (Shared `cluster` label + time window, or a service dependency map.)
- Where does this stop scaling? (One `findOne` per alert; would batch with `bulkWrite` and use a queue.)
