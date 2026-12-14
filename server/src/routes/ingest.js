import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { webhookSchema } from '../validation/alertmanager.js';
import { ingestWebhook } from '../services/ingest.js';

const router = Router();

// Point Alertmanager's webhook receiver at this URL:
//   receivers: [{ name: alertsieve, webhook_configs: [{ url: http://<host>:4000/api/ingest/alertmanager }] }]
router.post('/alertmanager', validate(webhookSchema), async (req, res) => {
  const counts = await ingestWebhook(req.valid.body);
  res.status(202).json(counts);
});

export default router;
