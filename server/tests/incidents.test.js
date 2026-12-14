import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Incident } from '../src/models/index.js';
import { startDb, stopDb, clearDb } from './helpers.js';

const app = createApp();
before(startDb);
after(stopDb);
beforeEach(clearDb);

const makeIncident = (status = 'open') =>
  Incident.create({ title: 'orders-db: PostgresDown', service: 'orders-db', status,
    firstSeen: new Date(), lastSeen: new Date(), alertCount: 1 });

test('lists incidents with paging info', async () => {
  await makeIncident();
  const res = await request(app).get('/api/incidents?status=open');
  assert.equal(res.status, 200);
  assert.equal(res.body.total, 1);
  assert.equal(res.body.items.length, 1);
});

test('rejects an unknown status filter', async () => {
  const res = await request(app).get('/api/incidents?status=burning');
  assert.equal(res.status, 400);
});

test('acknowledges then resolves an incident', async () => {
  const incident = await makeIncident();
  const ack = await request(app).patch(`/api/incidents/${incident._id}/ack`);
  assert.equal(ack.status, 200);
  assert.equal(ack.body.status, 'acknowledged');
  assert.ok(ack.body.ackedAt);
  const resolved = await request(app).patch(`/api/incidents/${incident._id}/resolve`);
  assert.equal(resolved.body.status, 'resolved');
});

test('returns 409 when acknowledging a resolved incident', async () => {
  const incident = await makeIncident('resolved');
  const res = await request(app).patch(`/api/incidents/${incident._id}/ack`);
  assert.equal(res.status, 409);
});

test('returns 400 for a bad id and 404 for a missing one', async () => {
  assert.equal((await request(app).get('/api/incidents/not-an-id')).status, 400);
  assert.equal((await request(app).get('/api/incidents/64b7f0c2a1b2c3d4e5f60718')).status, 404);
});
