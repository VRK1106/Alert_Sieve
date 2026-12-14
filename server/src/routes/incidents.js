import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { incidentListQuery, objectId } from '../validation/query.js';
import { listIncidents, getIncident, changeIncidentStatus } from '../services/incidents.js';

const router = Router();
const idParams = z.object({ id: objectId });

router.get('/', validate(incidentListQuery, 'query'), async (req, res) => {
  res.json(await listIncidents(req.valid.query));
});

router.get('/:id', validate(idParams, 'params'), async (req, res) => {
  res.json(await getIncident(req.valid.params.id));
});

router.patch('/:id/ack', validate(idParams, 'params'), async (req, res) => {
  res.json(await changeIncidentStatus(req.valid.params.id, 'acknowledge'));
});

router.patch('/:id/resolve', validate(idParams, 'params'), async (req, res) => {
  res.json(await changeIncidentStatus(req.valid.params.id, 'resolve'));
});

export default router;
