import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { timeRangeQuery } from '../validation/query.js';
import { getNoisyRules } from '../services/noisyRules.js';
import { getSummary, getAlertsPerMinute } from '../services/stats.js';

export const reportsRouter = Router();
reportsRouter.get('/noisy-rules', validate(timeRangeQuery, 'query'), async (req, res) => {
  res.json({ items: await getNoisyRules(req.valid.query) });
});

export const statsRouter = Router();
statsRouter.get('/summary', async (_req, res) => {
  res.json(await getSummary());
});
statsRouter.get('/alerts-per-minute', validate(timeRangeQuery, 'query'), async (req, res) => {
  res.json({ items: await getAlertsPerMinute(req.valid.query) });
});
