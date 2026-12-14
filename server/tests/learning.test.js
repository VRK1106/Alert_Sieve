import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { Incident, LearnedPolicy } from '../src/models/index.js';
import { evaluatePolicyStatus, decideForIncident } from '../src/services/learningModel.js';
import { startDb, stopDb, clearDb, webhook } from './helpers.js';

// ---------- Pure rules (no database) ----------

describe('evaluatePolicyStatus', () => {
  const status = (outcomes) => evaluatePolicyStatus({ recentOutcomes: outcomes });

  test('needs 3 noise outcomes in a row', () => {
    assert.equal(status([]), 'learning');
    assert.equal(status(['noise', 'noise']), 'learning');
    assert.equal(status(['noise', 'noise', 'noise']), 'active');
  });

  test('one fixed demotes at once', () => {
    assert.equal(status(['noise', 'noise', 'noise', 'fixed']), 'learning');
    // one noise after a real fix is not enough to win back trust
    assert.equal(status(['noise', 'noise', 'noise', 'fixed', 'noise']), 'learning');
  });

  test('needs at least 80% noise in the window', () => {
    assert.equal(status(['fixed', 'noise', 'noise', 'noise', 'noise']), 'active'); // 4/5 = 80%
    assert.equal(status(['fixed', 'fixed', 'noise', 'noise', 'noise']), 'learning'); // 3/5 = 60%
  });
});

describe('decideForIncident', () => {
  const active = (signature) => ({ _id: signature, signature, status: 'active', recentOutcomes: ['noise', 'noise', 'noise'] });
  const learning = (signature) => ({ _id: signature, signature, status: 'learning', recentOutcomes: ['noise'] });
  const incident = (over = {}) => ({ status: 'open', severity: 'warning', handledBy: 'manual', humanTouched: false, modelOverridden: false, ...over });
  const decide = (inc, policies) =>
    decideForIncident({
      incident: inc,
      signatures: policies.map((p) => p.signature),
      policiesBySignature: new Map(policies.map((p) => [p.signature, p])),
    });

  test('acks when every signature is active, with a reason', () => {
    const d = decide(incident(), [active('a::X'), active('a::Y')]);
    assert.equal(d.act, 'ack');
    assert.match(d.reason, /a::X was closed as noise 3 of the last 3 times/);
    assert.deepEqual(d.policyIds, ['a::X', 'a::Y']);
  });

  test('never acts on critical', () => {
    assert.equal(decide(incident({ severity: 'critical' }), [active('a::X')]).act, 'none');
  });

  test('does nothing when one signature is not active', () => {
    assert.equal(decide(incident(), [active('a::X'), learning('a::Y')]).act, 'none');
  });

  test('hands back a model incident that became critical or got an unknown alert', () => {
    const handled = { handledBy: 'model', status: 'acknowledged' };
    assert.equal(decide(incident({ ...handled, severity: 'critical' }), [active('a::X')]).act, 'handback');
    assert.equal(decide(incident(handled), [active('a::X'), learning('a::Y')]).act, 'handback');
  });

  test('leaves incidents a human touched or overrode alone', () => {
    assert.equal(decide(incident({ humanTouched: true }), [active('a::X')]).act, 'none');
    assert.equal(decide(incident({ modelOverridden: true }), [active('a::X')]).act, 'none');
  });
});

// ---------- Through the API ----------

const app = createApp();

describe('learned model through the API', () => {
  before(startDb);
  after(stopDb);
  beforeEach(clearDb);

  const isoAt = (minute) => new Date(Date.UTC(2026, 11, 15, 9, 0) + minute * 60_000).toISOString();
  const CPU = { alertname: 'NodeHighCPU', service: 'node-7', severity: 'warning' };

  async function fire(fingerprint, minute, labels = CPU) {
    await request(app).post('/api/ingest/alertmanager').send(webhook({ fingerprint, startsAt: isoAt(minute), labels })).expect(202);
    return Incident.findOne({ service: labels.service }).sort({ createdAt: -1 });
  }

  async function clear(fingerprint, minute, endMinute, labels = CPU) {
    await request(app)
      .post('/api/ingest/alertmanager')
      .send(webhook({ fingerprint, startsAt: isoAt(minute), endsAt: isoAt(endMinute), status: 'resolved', labels }))
      .expect(202);
  }

  const resolve = (id, reason) =>
    request(app).patch(`/api/incidents/${id}/resolve`).send(reason ? { reason } : {}).expect(200);

  // Opens and resolves `times` incidents of one signature, 10 minutes apart.
  async function train(times, reason, labels = CPU, startMinute = 0) {
    for (let i = 0; i < times; i += 1) {
      const inc = await fire(`${labels.alertname}-${startMinute + i}`, startMinute + i * 10, labels);
      await resolve(inc._id, reason);
    }
  }

  test('two noise resolutions are not enough', async () => {
    await train(2, 'noise');
    const policy = await LearnedPolicy.findOne({ signature: 'node-7::NodeHighCPU' });
    assert.equal(policy.status, 'learning');

    const next = await fire('next', 100);
    assert.equal(next.status, 'open');
    assert.equal(next.handledBy, 'manual');
  });

  test('three noise resolutions activate it: auto-ack with a reason, auto-resolve when alerts clear', async () => {
    await train(3, 'noise');
    const policy = await LearnedPolicy.findOne({ signature: 'node-7::NodeHighCPU' });
    assert.equal(policy.status, 'active');

    const next = await fire('next', 100);
    assert.equal(next.status, 'acknowledged');
    assert.equal(next.handledBy, 'model');
    assert.match(next.modelReason, /closed as noise 3 of the last 3 times/);

    await clear('next', 100, 102);
    const done = await Incident.findById(next._id);
    assert.equal(done.status, 'resolved');
    assert.equal(done.handledBy, 'model');
  });

  test('resolving without a reason counts as fixed and never activates', async () => {
    await train(3);
    const policy = await LearnedPolicy.findOne({ signature: 'node-7::NodeHighCPU' });
    assert.equal(policy.status, 'learning');
    assert.equal(policy.fixedCount, 3);
    assert.equal((await fire('next', 100)).handledBy, 'manual');
  });

  test('one fixed outcome demotes an active policy', async () => {
    await train(3, 'noise');
    await train(1, 'fixed', CPU, 50);
    const policy = await LearnedPolicy.findOne({ signature: 'node-7::NodeHighCPU' });
    assert.equal(policy.status, 'learning');
    assert.match(policy.statusReason, /needed a real fix/);
    assert.equal((await fire('next', 100)).handledBy, 'manual');
  });

  test('a critical alert of an active signature is never auto-handled', async () => {
    await train(3, 'noise');
    const next = await fire('crit', 100, { ...CPU, severity: 'critical' });
    assert.equal(next.status, 'open');
    assert.equal(next.handledBy, 'manual');
  });

  test('a critical or unknown alert joining a model incident hands it back to humans', async () => {
    await train(3, 'noise');
    const modelInc = await fire('next', 100);
    assert.equal(modelInc.handledBy, 'model');

    await fire('disk', 101, { alertname: 'DiskFull', service: 'node-7', severity: 'warning' });
    const after = await Incident.findById(modelInc._id);
    assert.equal(after.status, 'open');
    assert.equal(after.handledBy, 'manual');
    assert.equal(after.ackedAt, null);
    assert.equal(after.modelOverridden, true);
    assert.match(after.modelReason, /node-7::DiskFull is not learned as noise/);

    const crit = await fire('next2', 200);
    assert.equal(crit.handledBy, 'model');
    await fire('crit', 201, { ...CPU, severity: 'critical' });
    assert.match((await Incident.findById(crit._id)).modelReason, /critical/);
  });

  test('an open manual incident is not taken over when its policy becomes active', async () => {
    const waiting = await fire('waiting', 0, { ...CPU, service: 'node-7' });
    await train(3, 'noise', CPU, 100);
    await clear('waiting', 0, 2);
    const after = await Incident.findById(waiting._id);
    assert.equal(after.status, 'open');
    assert.equal(after.handledBy, 'manual');
  });

  test('bulk actions require explicit ids', async () => {
    const inc = await fire('one', 0);
    await request(app).post('/api/incidents/bulk-resolve').send({}).expect(400);
    await request(app).post('/api/incidents/bulk-resolve').send({ ids: [] }).expect(400);
    await request(app).post('/api/incidents/bulk-ack').send({}).expect(400);
    assert.equal((await Incident.findById(inc._id)).status, 'open');
    assert.equal(await LearnedPolicy.countDocuments(), 0);

    const res = await request(app).post('/api/incidents/bulk-resolve').send({ ids: [inc._id.toString()], reason: 'noise' }).expect(200);
    assert.equal(res.body.updated, 1);
    assert.equal((await LearnedPolicy.findOne()).noiseCount, 1);
  });

  test('a human resolving a model incident as fixed demotes the policy', async () => {
    await train(3, 'noise');
    const modelInc = await fire('next', 100);
    assert.equal(modelInc.handledBy, 'model');

    await resolve(modelInc._id, 'fixed');
    const policy = await LearnedPolicy.findOne({ signature: 'node-7::NodeHighCPU' });
    assert.equal(policy.status, 'learning');
    assert.equal((await fire('again', 200)).handledBy, 'manual');
  });

  test('timesApplied counts once per incident, not per alert', async () => {
    await train(3, 'noise');
    await fire('a', 100);
    await fire('b', 101);
    await fire('c', 102);
    const policy = await LearnedPolicy.findOne();
    assert.equal(policy.timesApplied, 1);
  });

  test('policies list shows recent noise share; delete forgets a policy', async () => {
    await train(3, 'noise');
    const list = await request(app).get('/api/learning/policies').expect(200);
    assert.equal(list.body.items[0].recentNoise, 3);
    assert.equal(list.body.items[0].noiseShare, 1);

    await request(app).delete(`/api/learning/policies/${list.body.items[0]._id}`).expect(200);
    assert.equal(await LearnedPolicy.countDocuments(), 0);
  });
});
