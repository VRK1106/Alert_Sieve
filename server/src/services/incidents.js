import { Alert, Incident } from '../models/index.js';
import { AppError } from '../utils/AppError.js';

export async function listIncidents({ status, service, page, limit }) {
  const filter = {};
  if (status) filter.status = status;
  if (service) filter.service = service;

  const [items, total] = await Promise.all([
    Incident.find(filter).sort({ lastSeen: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    Incident.countDocuments(filter),
  ]);
  return { items, page, limit, total, pages: Math.ceil(total / limit) };
}

export async function getIncident(id) {
  const incident = await Incident.findById(id).lean();
  if (!incident) throw new AppError(404, 'Incident not found');
  const alerts = await Alert.find({ incidentId: id }).sort({ startsAt: 1 }).lean();
  return { ...incident, alerts };
}

// Allowed moves: open -> acknowledged -> resolved, or open -> resolved.
// Anything else (e.g. acknowledging a resolved incident) is a 409 Conflict.
const TRANSITIONS = {
  acknowledge: { from: ['open'], to: 'acknowledged', stamp: 'ackedAt' },
  resolve: { from: ['open', 'acknowledged'], to: 'resolved', stamp: 'resolvedAt' },
};

export async function changeIncidentStatus(id, action) {
  const rule = TRANSITIONS[action];
  const now = new Date();
  // Single atomic update: only succeeds if the current status allows the move,
  // so two people clicking at once cannot both win.
  const updated = await Incident.findOneAndUpdate(
    { _id: id, status: { $in: rule.from } },
    { $set: { status: rule.to, [rule.stamp]: now } },
    { returnDocument: 'after' },
  ).lean();

  if (updated) return updated;

  const current = await Incident.findById(id).lean();
  if (!current) throw new AppError(404, 'Incident not found');
  throw new AppError(409, `Cannot ${action} an incident that is ${current.status}`);
}
