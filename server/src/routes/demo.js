import { Router } from 'express';
import { Alert, AlertEvent, Incident, LearnedPolicy } from '../models/index.js';
import { loadStorm } from '../services/replay.js';
import { ingestWebhook } from '../services/ingest.js';

// Development-only helpers for the demo. Not mounted when NODE_ENV=production.
const router = Router();

// Replays the whole sample storm through the same ingest code the webhook uses.
router.post('/replay', async (_req, res) => {
  const payloads = await loadStorm();
  const totals = { webhooks: payloads.length, received: 0, new: 0, updated: 0, duplicate: 0, grouped: 0, flapping: 0 };
  for (const payload of payloads) {
    const counts = await ingestWebhook(payload);
    for (const key of Object.keys(counts)) totals[key] += counts[key];
  }
  res.json(totals);
});

// Clears all data, learned policies included, so the replay can start fresh.
router.delete('/data', async (_req, res) => {
  await Promise.all([
    Alert.deleteMany({}),
    AlertEvent.deleteMany({}),
    Incident.deleteMany({}),
    LearnedPolicy.deleteMany({}),
  ]);
  res.status(204).end();
});

export default router;
