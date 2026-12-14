import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Alert, AlertEvent } from '../src/models/index.js';
import { startDb, stopDb, clearDb, webhook } from './helpers.js';

const app = createApp();
before(startDb);
after(stopDb);
beforeEach(clearDb);

test('accepts a valid webhook and stores the alert', async () => {
  const res = await request(app).post('/api/ingest/alertmanager').send(webhook());
  assert.equal(res.status, 202);
  assert.equal(res.body.new, 1);
  assert.equal(await Alert.countDocuments(), 1);
  const alert = await Alert.findOne();
  assert.equal(alert.service, 'orders-api');
  assert.equal(alert.endsAt, null, 'year-1 endsAt means "still firing"');
});

test('falls back to warning for a severity that matches an inherited property', async () => {
  const res = await request(app)
    .post('/api/ingest/alertmanager')
    .send(webhook({ labels: { severity: 'constructor' } }));
  assert.equal(res.status, 202);
  assert.equal((await Alert.findOne()).severity, 'warning');
});

test('is idempotent: the same alert sent twice is stored once', async () => {
  await request(app).post('/api/ingest/alertmanager').send(webhook());
  const res = await request(app).post('/api/ingest/alertmanager').send(webhook());
  assert.equal(res.status, 202);
  assert.equal(res.body.duplicate, 1);
  assert.equal(await Alert.countDocuments(), 1);
});

test('marks a firing alert resolved and logs the change', async () => {
  await request(app).post('/api/ingest/alertmanager').send(webhook());
  const res = await request(app)
    .post('/api/ingest/alertmanager')
    .send(webhook({ status: 'resolved', endsAt: '2026-12-15T09:04:00Z' }, { status: 'resolved' }));
  assert.equal(res.body.updated, 1);
  const alert = await Alert.findOne();
  assert.equal(alert.status, 'resolved');
  assert.equal(alert.endsAt.toISOString(), '2026-12-15T09:04:00.000Z');
  assert.equal(await AlertEvent.countDocuments({ status: 'resolved' }), 1);
});

test('rejects a payload with missing fields with 400 and field errors', async () => {
  const bad = webhook();
  delete bad.alerts[0].fingerprint;
  const res = await request(app).post('/api/ingest/alertmanager').send(bad);
  assert.equal(res.status, 400);
  assert.ok(res.body.error.details.some((d) => d.path === 'alerts.0.fingerprint'));
});

test('rejects an unsupported payload version', async () => {
  const res = await request(app).post('/api/ingest/alertmanager').send(webhook({}, { version: '3' }));
  assert.equal(res.status, 400);
});

test('rejects malformed JSON with 400', async () => {
  const res = await request(app)
    .post('/api/ingest/alertmanager')
    .set('content-type', 'application/json')
    .send('{"version": "4",');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.message, 'Request body is not valid JSON');
});
