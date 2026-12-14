import mongoose from 'mongoose';
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/index.js';
import { startDb, stopDb, clearDb, webhook } from './helpers.js';

const app = createApp();
before(startDb);
after(stopDb);
beforeEach(clearDb);

function isoAt(minute) {
  return new Date(Date.UTC(2026, 11, 15, 9, 0) + minute * 60_000).toISOString();
}

test('noisy-rules report computes shares, flapCount, ackRate, score, and suggestions', async () => {
  // Rule A: NodeHighCPU - 4 short cycles (last one marked flapping, 3rd/4th cycles)
  for (const [idx, m] of [0, 6, 12, 18].entries()) {
    const startsAt = isoAt(m);
    await request(app)
      .post('/api/ingest/alertmanager')
      .send(webhook({
        fingerprint: 'cpu-fp',
        startsAt,
        endsAt: isoAt(m + 1),
        status: 'resolved',
        labels: { alertname: 'NodeHighCPU', service: 'batch-runner', severity: 'warning' },
      }))
      .expect(202);
  }

  // Rule B: PostgresDown - 1 long-lived alert, acknowledged
  await request(app)
    .post('/api/ingest/alertmanager')
    .send(webhook({
      fingerprint: 'pg-fp',
      startsAt: isoAt(30),
      status: 'firing',
      labels: { alertname: 'PostgresDown', service: 'orders-db', severity: 'critical' },
    }))
    .expect(202);

  const pgIncident = await Incident.findOne({ service: 'orders-db' });
  await request(app).patch(`/api/incidents/${pgIncident._id}/ack`).expect(200);

  const res = await request(app).get('/api/reports/noisy-rules').expect(200);
  const items = res.body.items;
  assert.equal(items.length, 2);

  // NodeHighCPU should rank first
  assert.equal(items[0].alertname, 'NodeHighCPU');
  assert.equal(items[0].fires, 4);
  assert.equal(items[0].autoResolvedShare, 1);
  assert.equal(items[0].flapCount, 1);
  assert.equal(items[0].ackRate, 0);
  assert.ok(items[0].noiseScore > items[1].noiseScore);
  assert.equal(items[0].suggestion, 'Add hysteresis or raise the threshold');
  assert.match(items[0].ruleFix, /^- alert: NodeHighCPU\n/);
  assert.match(items[0].ruleFix, /keep_firing_for: 5m/);

  // PostgresDown should rank second with ackRate = 1
  assert.equal(items[1].alertname, 'PostgresDown');
  assert.equal(items[1].fires, 1);
  assert.equal(items[1].autoResolvedShare, 0);
  assert.equal(items[1].flapCount, 0);
  assert.equal(items[1].ackRate, 1);
  assert.equal(items[1].ruleFix, null); // an actionable rule gets no rule change
});

test('stats summary computes avgMttaMinutes and avgMttrMinutes', async () => {
  await request(app)
    .post('/api/ingest/alertmanager')
    .send(webhook({
      fingerprint: 'fp-1',
      startsAt: isoAt(0),
      status: 'firing',
      labels: { alertname: 'PostgresDown', service: 'orders-db', severity: 'critical' },
    }))
    .expect(202);

  const inc = await Incident.findOne({ service: 'orders-db' });
  // Set deterministic timestamps relative to firstSeen (firstSeen + 5 min ack, firstSeen + 20 min resolve)
  await Incident.updateOne(
    { _id: inc._id },
    {
      $set: {
        status: 'resolved',
        ackedAt: new Date(inc.firstSeen.getTime() + 5 * 60_000),
        resolvedAt: new Date(inc.firstSeen.getTime() + 20 * 60_000),
      },
    }
  );

  const res = await request(app).get('/api/stats/summary').expect(200);
  assert.equal(res.body.avgMttaMinutes, 5);
  assert.equal(res.body.avgMttrMinutes, 20);
});

test('MTTA and MTTR leave out incidents the model acknowledged', async () => {
  await Incident.create([
    { title: 'human', service: 'a', firstSeen: new Date(0), lastSeen: new Date(0), status: 'resolved', ackedAt: new Date(10 * 60_000), resolvedAt: new Date(30 * 60_000) },
    { title: 'model', service: 'b', firstSeen: new Date(0), lastSeen: new Date(0), status: 'resolved', handledBy: 'model', learnedPolicyId: new mongoose.Types.ObjectId(), ackedAt: new Date(0), resolvedAt: new Date(2 * 60_000) },
  ]);

  const res = await request(app).get('/api/stats/summary').expect(200);
  assert.equal(res.body.avgMttaMinutes, 10);
  assert.equal(res.body.avgMttrMinutes, 30);
});

test('a critical rule nobody acknowledged is never told to lower its severity', async () => {
  for (const m of [0, 10, 20, 30, 40]) {
    await request(app)
      .post('/api/ingest/alertmanager')
      .send(webhook({
        fingerprint: `db-${m}`,
        startsAt: isoAt(m),
        endsAt: isoAt(m + 5),
        status: 'resolved',
        labels: { alertname: 'DbConnectionErrors', service: 'orders-api', severity: 'critical' },
      }))
      .expect(202);
  }

  const res = await request(app).get('/api/reports/noisy-rules').expect(200);
  const [rule] = res.body.items;
  assert.equal(rule.fires, 5);
  assert.equal(rule.ackRate, 0);
  assert.equal(rule.suggestion, 'Looks actionable — keep current rule settings');
  assert.equal(rule.ruleFix, null);
});
