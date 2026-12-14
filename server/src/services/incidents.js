import { Alert, Incident } from '../models/index.js';
import { AppError } from '../utils/AppError.js';
import { recordOutcome } from './learningModel.js';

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

export async function changeIncidentStatus(id, action, { reason } = {}) {
  const rule = TRANSITIONS[action];
  const now = new Date();
  const set = { status: rule.to, [rule.stamp]: now, handledBy: 'manual', humanTouched: true };
  if (action === 'resolve') set.resolveReason = reason || 'fixed'; // no reason never teaches automation
  // Single atomic update: only succeeds if the current status allows the move,
  // so two people clicking at once cannot both win.
  const updated = await Incident.findOneAndUpdate(
    { _id: id, status: { $in: rule.from } },
    { $set: set },
    { returnDocument: 'after' },
  ).lean();

  if (updated) {
    if (action === 'resolve') {
      await recordOutcome(updated, updated.resolveReason);
    }
    return updated;
  }

  const current = await Incident.findById(id).lean();
  if (!current) throw new AppError(404, 'Incident not found');
  throw new AppError(409, `Cannot ${action} an incident that is ${current.status}`);
}

// Acts on an explicit list of incidents (the route requires 1 to 100 ids).
export async function bulkChangeIncidentStatus(ids, action, { reason } = {}) {
  const rule = TRANSITIONS[action];
  const now = new Date();
  const set = { status: rule.to, [rule.stamp]: now, handledBy: 'manual', humanTouched: true };
  if (action === 'resolve') set.resolveReason = reason || 'fixed';

  const result = await Incident.updateMany({ _id: { $in: ids }, status: { $in: rule.from } }, { $set: set });

  if (action === 'resolve' && result.modifiedCount > 0) {
    // Only the incidents this call resolved (same timestamp), not ones resolved by someone else.
    const resolvedDocs = await Incident.find({ _id: { $in: ids }, status: 'resolved', resolvedAt: now }).lean();
    for (const doc of resolvedDocs) {
      await recordOutcome(doc, doc.resolveReason);
    }
  }

  return { updated: result.modifiedCount };
}
