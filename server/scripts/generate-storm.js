// Writes data/sample-storm.json: a realistic "alert storm" as the list of webhook
// payloads that Prometheus Alertmanager would have POSTed, in the order it sent them.
//
// The story (times are minutes from T0 = when the orders database dies):
//   -60 .. +45  NodeHighCPU on node-7 keeps firing for ~2 minutes every ~6 minutes (a flapping rule)
//   -90 .. +40  ContainerMemoryNearLimit on reports-service fires briefly every ~25 minutes (a noisy rule)
//     0         orders-db goes down
//    +1 .. +12  every service that depends on it starts failing (the cascade)
//   +38 .. +42  the database is back and everything resolves
//   plus three unrelated one-off warnings
//
// Run: npm run generate:storm   (the output is deterministic, so the file never changes by itself)

import { createHash } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../data/sample-storm.json');

const T0 = Date.parse('2026-12-15T09:00:00Z');
const MIN = 60 * 1000;
const at = (minutes) => new Date(T0 + Math.round(minutes * MIN));

const GROUP_WAIT = 0.5; // minutes Alertmanager waits before the first notification of a group
const GROUP_INTERVAL = 5; // minutes between repeat notifications for the same group

// Small deterministic pseudo-random generator so the file is the same on every run.
let seed = 42;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const jitter = (spread) => rand() * spread;

function fingerprint(labels) {
  const canonical = Object.keys(labels)
    .sort()
    .map((key) => `${key}=${labels[key]}`)
    .join(',');
  return createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

const BASE_LABELS = { cluster: 'prod-ap-south-1', env: 'production' };
const occurrences = [];

// What each rule's alert says, as a Prometheus rule's `summary` annotation would.
const SUMMARIES = {
  PostgresConnectionsExhausted: 'All 200 database connections are in use',
  PostgresReplicationLag: 'Replica is more than 30 s behind the primary',
  DbConnectionErrors: 'Cannot open connections to orders-db',
  HighErrorRate: 'More than 5% of requests fail',
  HighLatencyP99: 'p99 latency above 2 s for 5 minutes',
  KubePodCrashLooping: 'Pod restarted more than 3 times in 10 minutes',
  UpstreamOrdersApiErrors: 'Calls to orders-api fail',
  Http5xxRate: 'More than 5% of page requests return 5xx',
  SlowPageLoad: 'Checkout page takes more than 4 s to load',
  QueueBacklog: 'More than 10,000 messages waiting in the queue',
  JobFailures: 'Notification jobs are failing',
  RetryQueueGrowing: 'Retry queue keeps growing',
  SyntheticCheckFailed: 'Synthetic checkout check failed',
  BackupJobSlow: 'Nightly backup is running 2x longer than usual',
  DiskUsageHigh: 'Disk is more than 85% full',
};

function addAlert({ alertname, service, severity, team, extra = {}, start, end, summary }) {
  const labels = { ...BASE_LABELS, alertname, service, severity, team, ...extra };
  occurrences.push({
    labels,
    annotations: {
      summary: summary || SUMMARIES[alertname] || `${alertname} on ${service}`,
      runbook_url: `https://runbooks.example.com/${alertname.toLowerCase()}`,
    },
    fingerprint: fingerprint(labels),
    startsAt: at(start),
    endsAt: end === null ? null : at(end),
  });
}

const pods = (service, count) => Array.from({ length: count }, (_, i) => `${service}-${7000 + i * 37}`);

// 1. The root cause: the orders database
addAlert({ alertname: 'PostgresDown', service: 'orders-db', severity: 'critical', team: 'platform',
  extra: { instance: 'orders-db-primary:5432' }, start: 0, end: 38, summary: 'Primary orders database is unreachable' });
addAlert({ alertname: 'PostgresConnectionsExhausted', service: 'orders-db', severity: 'critical', team: 'platform',
  extra: { instance: 'orders-db-primary:5432' }, start: 0.4, end: 38.5 });
for (const replica of ['orders-db-replica-1:5432', 'orders-db-replica-2:5432']) {
  addAlert({ alertname: 'PostgresReplicationLag', service: 'orders-db', severity: 'warning', team: 'platform',
    extra: { instance: replica }, start: 1 + jitter(0.5), end: 39 + jitter(1) });
}

// 2. The cascade: services that call the database (directly or through orders-api)
const cascade = [
  { service: 'orders-api', team: 'orders', pods: 14, startAt: 1, rules: [
    ['DbConnectionErrors', 'critical'], ['HighErrorRate', 'critical'], ['HighLatencyP99', 'warning'], ['KubePodCrashLooping', 'warning'] ] },
  { service: 'payments-api', team: 'payments', pods: 8, startAt: 2.5, rules: [
    ['UpstreamOrdersApiErrors', 'critical'], ['HighLatencyP99', 'warning'], ['KubePodCrashLooping', 'warning'] ] },
  { service: 'checkout-web', team: 'web', pods: 14, startAt: 3.5, rules: [
    ['Http5xxRate', 'critical'], ['SlowPageLoad', 'warning'] ] },
  { service: 'inventory-api', team: 'orders', pods: 6, startAt: 5, rules: [
    ['HighErrorRate', 'critical'], ['QueueBacklog', 'warning'] ] },
  { service: 'notification-worker', team: 'growth', pods: 10, startAt: 7, rules: [
    ['JobFailures', 'warning'], ['RetryQueueGrowing', 'warning'] ] },
];

for (const svc of cascade) {
  for (const [ruleIndex, [alertname, severity]] of svc.rules.entries()) {
    for (const pod of pods(svc.service, svc.pods)) {
      const start = svc.startAt + ruleIndex * 0.6 + jitter(3);
      addAlert({ alertname, service: svc.service, severity, team: svc.team,
        extra: { pod, namespace: svc.service }, start, end: 39 + jitter(3) });
    }
  }
}

// Synthetic checks from five regions also see checkout failing
for (const region of ['mumbai', 'singapore', 'frankfurt', 'virginia', 'sydney']) {
  addAlert({ alertname: 'SyntheticCheckFailed', service: 'checkout-web', severity: 'critical', team: 'web',
    extra: { probe_region: region }, start: 4 + jitter(2), end: 40 + jitter(2) });
}

// 3. A flapping rule: CPU on one node keeps crossing the threshold and dropping back
for (let minute = -60; minute <= 45; minute += 6 + jitter(1)) {
  addAlert({ alertname: 'NodeHighCPU', service: 'batch-runner', severity: 'warning', team: 'data',
    extra: { instance: 'node-7:9100' }, start: minute, end: minute + 1.5 + jitter(1),
    summary: 'CPU above 85% on node-7' });
}

// 4. A noisy rule that resolves by itself within a minute or two, a few times an hour
for (let minute = -90; minute <= 40; minute += 25 + jitter(4)) {
  addAlert({ alertname: 'ContainerMemoryNearLimit', service: 'reports-service', severity: 'warning', team: 'data',
    extra: { pod: 'reports-service-5521' }, start: minute, end: minute + 1 + jitter(0.8),
    summary: 'Container memory above 90% of its limit' });
}

// 5. Unrelated one-off warnings
addAlert({ alertname: 'CertificateExpiringSoon', service: 'api-gateway', severity: 'info', team: 'platform',
  extra: { domain: 'api.shop.example.com' }, start: -30, end: null, summary: 'TLS certificate expires in 12 days' });
addAlert({ alertname: 'BackupJobSlow', service: 'backup', severity: 'warning', team: 'platform',
  extra: { job: 'nightly-pg-dump' }, start: 20, end: 31 });
addAlert({ alertname: 'DiskUsageHigh', service: 'logging', severity: 'warning', team: 'platform',
  extra: { instance: 'loki-0:3100' }, start: 30, end: 44 });

// ---- Simulate Alertmanager: group by (alertname, service), send a notification
// GROUP_WAIT after the first alert, then every GROUP_INTERVAL while anything is
// firing or newly resolved. Resolved alerts are reported once, then dropped. ----

const toIso = (date) => (date ? date.toISOString() : '0001-01-01T00:00:00Z');
const groups = new Map();
for (const occ of occurrences) {
  const key = `${occ.labels.alertname}|${occ.labels.service}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(occ);
}

const END_OF_STORY = at(46);
const webhooks = [];

for (const [key, members] of groups) {
  const [alertname, service] = key.split('|');
  const reportedResolved = new Set();
  let sendAt = new Date(Math.min(...members.map((m) => m.startsAt.getTime())) + GROUP_WAIT * MIN);

  while (sendAt <= END_OF_STORY) {
    const included = [];
    for (const m of members) {
      if (m.startsAt > sendAt) continue;
      const id = `${m.fingerprint}@${m.startsAt.toISOString()}`;
      const resolved = m.endsAt !== null && m.endsAt <= sendAt;
      if (resolved && reportedResolved.has(id)) continue;
      if (resolved) reportedResolved.add(id);
      included.push({
        status: resolved ? 'resolved' : 'firing',
        labels: m.labels,
        annotations: m.annotations,
        startsAt: m.startsAt.toISOString(),
        endsAt: resolved ? toIso(m.endsAt) : '0001-01-01T00:00:00Z',
        generatorURL: `http://prometheus:9090/graph?g0.expr=${encodeURIComponent(alertname)}`,
        fingerprint: m.fingerprint,
      });
    }
    if (included.length > 0) {
      const anyFiring = included.some((a) => a.status === 'firing');
      webhooks.push({
        sentAt: sendAt.toISOString(),
        payload: {
          version: '4',
          groupKey: `{}:{alertname="${alertname}", service="${service}"}`,
          truncatedAlerts: 0,
          status: anyFiring ? 'firing' : 'resolved',
          receiver: 'alertsieve',
          groupLabels: { alertname, service },
          commonLabels: { ...BASE_LABELS, alertname, service, severity: members[0].labels.severity, team: members[0].labels.team },
          commonAnnotations: {},
          externalURL: 'http://alertmanager:9093',
          alerts: included,
        },
      });
    }
    sendAt = new Date(sendAt.getTime() + GROUP_INTERVAL * MIN);
  }
}

webhooks.sort((a, b) => a.sentAt.localeCompare(b.sentAt));

const alertEntries = webhooks.reduce((sum, w) => sum + w.payload.alerts.length, 0);
const output = {
  description: 'Sample Alertmanager webhook storm for AlertSieve. Replay with: npm run replay',
  storyStartedAt: at(-90).toISOString(),
  storyEndedAt: END_OF_STORY.toISOString(),
  stats: {
    webhooks: webhooks.length,
    alertEntriesAcrossWebhooks: alertEntries,
    uniqueAlertOccurrences: occurrences.length,
    uniqueFingerprints: new Set(occurrences.map((o) => o.fingerprint)).size,
  },
  webhooks,
};

mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, `${JSON.stringify(output, null, 2)}\n`);
console.log(`Wrote ${OUT}`);
console.log(output.stats);
