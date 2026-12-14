import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { connectDb } from '../src/config/db.js';

// Tests use a throwaway in-memory MongoDB (it downloads a MongoDB binary the first time).
// If that download is blocked on your network, point the tests at a MongoDB you already run:
//   TEST_MONGODB_URI=mongodb://localhost:27017/alertsieve-test npm test
// Never point it at a database you care about: the tests delete everything in it.
let mongo;

export async function startDb() {
  if (process.env.TEST_MONGODB_URI) {
    await connectDb(process.env.TEST_MONGODB_URI);
    return;
  }
  mongo = await MongoMemoryServer.create();
  await connectDb(mongo.getUri('alertsieve-test'));
}

export async function stopDb() {
  await mongoose.disconnect();
  if (mongo) await mongo.stop();
}

export async function clearDb() {
  const collections = await mongoose.connection.db.collections();
  await Promise.all(collections.map((c) => c.deleteMany({})));
}

// A minimal valid Alertmanager v4 payload. Pass overrides for the alert.
export function webhook(alertOverrides = {}, payloadOverrides = {}) {
  const labels = { alertname: 'HighErrorRate', service: 'orders-api', severity: 'critical', ...(alertOverrides.labels || {}) };
  return {
    version: '4',
    groupKey: '{}:{alertname="HighErrorRate"}',
    truncatedAlerts: 0,
    status: 'firing',
    receiver: 'alertsieve',
    groupLabels: {},
    commonLabels: {},
    commonAnnotations: {},
    externalURL: 'http://alertmanager:9093',
    alerts: [
      {
        status: 'firing',
        annotations: { summary: 'test' },
        startsAt: '2026-12-15T09:00:00Z',
        endsAt: '0001-01-01T00:00:00Z',
        generatorURL: '',
        fingerprint: 'abc123',
        ...alertOverrides,
        labels,
      },
    ],
    ...payloadOverrides,
  };
}
