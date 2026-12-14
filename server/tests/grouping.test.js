// Tests for the grouping engine (src/services/grouping.js).
// Each test sends real webhooks through the API, then checks the incidents in MongoDB.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Alert, Incident } from '../src/models/index.js';
import { ingestWebhook } from '../src/services/ingest.js';
import { loadStorm } from '../src/services/replay.js';
import { startDb, stopDb, clearDb, webhook } from './helpers.js';

const app = createApp();
before(startDb);
after(stopDb);
beforeEach(clearDb);

// Sends one alert. `minute` is minutes after 09:00 UTC on 15 Dec 2026.
let counter = 0;
async function sendAlert({ service = 'orders-api', minute = 0, severity = 'warning', status = 'firing', endMinute } = {}) {
  counter += 1;
  const startsAt = new Date(Date.UTC(2026, 11, 15, 9, 0) + minute * 60_000).toISOString();
  const endsAt = endMinute == null
    ? '0001-01-01T00:00:00Z'
    : new Date(Date.UTC(2026, 11, 15, 9, 0) + endMinute * 60_000).toISOString();
  const res = await request(app)
    .post('/api/ingest/alertmanager')
    .send(webhook({ fingerprint: `fp-${counter}`, startsAt, endsAt, status, labels: { service, severity } }));
  assert.equal(res.status, 202);
  return res.body;
}

test('two alerts of the same service 2 minutes apart join one incident', async () => {
  await sendAlert({ minute: 0 });
  await sendAlert({ minute: 2 });
  const incidents = await Incident.find();
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].alertCount, 2);
  assert.equal(incidents[0].lastSeen.toISOString(), '2026-12-15T09:02:00.000Z');
});

test('an alert of the same service 10 minutes later opens a new incident', async () => {
  await sendAlert({ minute: 0 });
  await sendAlert({ minute: 10 });
  assert.equal(await Incident.countDocuments(), 2);
});

test('a chain of alerts each under 5 minutes apart stays one incident', async () => {
  for (const minute of [0, 4, 8, 12]) await sendAlert({ minute });
  const incidents = await Incident.find();
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].alertCount, 4);
});

test('alerts of different services open different incidents', async () => {
  await sendAlert({ service: 'orders-api', minute: 0 });
  await sendAlert({ service: 'payments-api', minute: 1 });
  assert.equal(await Incident.countDocuments(), 2);
});

test('incident severity becomes the highest severity of its alerts', async () => {
  await sendAlert({ minute: 0, severity: 'warning' });
  await sendAlert({ minute: 1, severity: 'critical' });
  await sendAlert({ minute: 2, severity: 'info' });
  const incident = await Incident.findOne();
  assert.equal(incident.severity, 'critical');
});

test('a late alert that started earlier still joins and moves firstSeen back', async () => {
  await sendAlert({ minute: 10 });
  await sendAlert({ minute: 7 }); // arrives second, but started 3 minutes earlier
  const incidents = await Incident.find();
  assert.equal(incidents.length, 1);
  assert.equal(incidents[0].firstSeen.toISOString(), '2026-12-15T09:07:00.000Z');
  assert.equal(incidents[0].lastSeen.toISOString(), '2026-12-15T09:10:00.000Z');
});

test('an alert that arrives already resolved is still grouped', async () => {
  await sendAlert({ minute: 0 });
  await sendAlert({ minute: 1, status: 'resolved', endMinute: 2 });
  const incident = await Incident.findOne();
  assert.equal(incident.alertCount, 2);
  assert.equal(await Alert.countDocuments({ incidentId: incident._id }), 2);
});

test('a resolved incident is never reused', async () => {
  await sendAlert({ minute: 0 });
  const first = await Incident.findOne();
  await request(app).patch(`/api/incidents/${first._id}/resolve`).expect(200);
  await sendAlert({ minute: 1 });
  assert.equal(await Incident.countDocuments(), 2);
});

test('a duplicate webhook does not count the same alert twice', async () => {
  const payload = webhook({ fingerprint: 'same', labels: { service: 'orders-api' } });
  await request(app).post('/api/ingest/alertmanager').send(payload).expect(202);
  await request(app).post('/api/ingest/alertmanager').send(payload).expect(202);
  const incident = await Incident.findOne();
  assert.equal(incident.alertCount, 1);
});

test('replaying the sample storm gives far fewer incidents than alerts', async () => {
  for (const payload of await loadStorm()) await ingestWebhook(payload);
  const alerts = await Alert.countDocuments();
  const incidents = await Incident.countDocuments();
  assert.equal(alerts, 174);
  assert.ok(incidents < alerts / 4, `expected far fewer incidents than ${alerts} alerts, got ${incidents}`);
  // The database outage cascade: one incident per affected service, not one per alert.
  for (const service of ['orders-db', 'orders-api', 'payments-api', 'checkout-web', 'inventory-api', 'notification-worker']) {
    assert.equal(await Incident.countDocuments({ service }), 1, `${service} should have exactly one incident`);
  }
  // Every non-flapping stored alert belongs to an incident.
  assert.equal(await Alert.countDocuments({ incidentId: null, flapping: false }), 0);
});
