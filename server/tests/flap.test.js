// Tests for YOUR flap detection (src/services/flap.js). They are marked `todo` so they
// show up in the test output without failing. When you build flap.js, write the body
// of each test and remove `{ todo: true }`.
// Tip: ask Code0 to draft these, then check every expected number yourself.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Alert, Incident } from '../src/models/index.js';
import { startDb, stopDb, clearDb, webhook } from './helpers.js';

const app = createApp();
before(startDb);
after(stopDb);
beforeEach(clearDb);

function isoAt(minute) {
  return new Date(Date.UTC(2026, 11, 15, 9, 0) + minute * 60_000).toISOString();
}

async function sendCycle(fingerprint, startMinute, endMinute, service = 'batch-runner') {
  const startsAt = isoAt(startMinute);
  const fireRes = await request(app)
    .post('/api/ingest/alertmanager')
    .send(webhook({ fingerprint, startsAt, status: 'firing', labels: { alertname: 'NodeHighCPU', service } }));
  assert.equal(fireRes.status, 202);

  if (endMinute != null) {
    const resRes = await request(app)
      .post('/api/ingest/alertmanager')
      .send(webhook({
        fingerprint,
        startsAt,
        endsAt: isoAt(endMinute),
        status: 'resolved',
        labels: { alertname: 'NodeHighCPU', service },
      }));
    assert.equal(resRes.status, 202);
  }
  return fireRes.body;
}

test('a fingerprint that resolves 3 times in 30 minutes is marked flapping', async () => {
  await sendCycle('fp-flap', 0, 2);
  await sendCycle('fp-flap', 6, 8);
  await sendCycle('fp-flap', 12, 14);

  const fourth = await sendCycle('fp-flap', 18, null);
  assert.equal(fourth.flapping, 1);
  assert.equal(fourth.grouped, 0);

  const alert = await Alert.findOne({ fingerprint: 'fp-flap', startsAt: new Date(isoAt(18)) });
  assert.equal(alert.flapping, true);
  assert.equal(alert.incidentId, null);
});

test('a fingerprint that resolves 3 times over 2 hours is not flapping', async () => {
  await sendCycle('fp-slow', 0, 2);
  await sendCycle('fp-slow', 45, 47);
  await sendCycle('fp-slow', 90, 92);

  const fourth = await sendCycle('fp-slow', 100, null);
  assert.equal(fourth.flapping, 0);
  assert.equal(fourth.grouped, 1);

  const alert = await Alert.findOne({ fingerprint: 'fp-slow', startsAt: new Date(isoAt(100)) });
  assert.equal(alert.flapping, false);
  assert.ok(alert.incidentId);
});

test('flapping alerts do not open incidents', async () => {
  await sendCycle('fp-flap-inc', 0, 2);
  await sendCycle('fp-flap-inc', 6, 8);
  await sendCycle('fp-flap-inc', 12, 14);

  // Resolve any existing incident so a 4th non-flapping alert would otherwise open a new one.
  await Incident.updateMany({}, { $set: { status: 'resolved', resolvedAt: new Date(isoAt(15)) } });
  const beforeCount = await Incident.countDocuments();

  const fourth = await sendCycle('fp-flap-inc', 18, null);
  assert.equal(fourth.flapping, 1);
  assert.equal(fourth.grouped, 0);
  assert.equal(await Incident.countDocuments(), beforeCount);
  assert.equal(await Incident.countDocuments({ status: 'open' }), 0);
});
