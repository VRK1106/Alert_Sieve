import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import { incidentListQuery, objectId } from '../validation/query.js';
import {
  listIncidents,
  getIncident,
  changeIncidentStatus,
  bulkChangeIncidentStatus,
} from '../services/incidents.js';

const router = Router();
const idParams = z.object({ id: objectId });
// "noise": nothing needed doing (teaches the model). "fixed": real work was needed (the default).
const resolveReason = z.enum(['noise', 'fixed']).optional();
const resolveBody = z.object({ reason: resolveReason }).default({});
// Bulk actions always name their incidents: there is no "all" shortcut.
const bulkBody = z.object({ ids: z.array(objectId).min(1).max(100), reason: resolveReason });

router.get('/', validate(incidentListQuery, 'query'), async (req, res) => {
  res.json(await listIncidents(req.valid.query));
});

router.post('/bulk-ack', validate(bulkBody, 'body'), async (req, res) => {
  res.json(await bulkChangeIncidentStatus(req.valid.body.ids, 'acknowledge'));
});

router.post('/bulk-resolve', validate(bulkBody, 'body'), async (req, res) => {
  const { ids, reason } = req.valid.body;
  res.json(await bulkChangeIncidentStatus(ids, 'resolve', { reason }));
});

router.get('/:id', validate(idParams, 'params'), async (req, res) => {
  res.json(await getIncident(req.valid.params.id));
});

router.patch('/:id/ack', validate(idParams, 'params'), async (req, res) => {
  res.json(await changeIncidentStatus(req.valid.params.id, 'acknowledge'));
});

router.patch('/:id/resolve', validate(idParams, 'params'), validate(resolveBody, 'body'), async (req, res) => {
  res.json(await changeIncidentStatus(req.valid.params.id, 'resolve', { reason: req.valid.body.reason }));
});

export default router;
