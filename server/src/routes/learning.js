import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { objectId } from '../validation/query.js';
import { listPolicies, deletePolicy } from '../services/learningModel.js';

const router = Router();
const idParams = z.object({ id: objectId });

router.get('/policies', async (_req, res) => {
  res.json({ items: await listPolicies() });
});

router.delete('/policies/:id', validate(idParams, 'params'), async (req, res) => {
  res.json(await deletePolicy(req.valid.params.id));
});

export default router;
