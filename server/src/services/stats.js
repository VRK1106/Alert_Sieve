import { Alert, Incident, LearnedPolicy } from '../models/index.js';

/**
 * Numbers for the Overview page: alert and incident counts, the share of noise
 * removed, and MTTA / MTTR: the average minutes from firstSeen to ackedAt /
 * resolvedAt, computed in one aggregation. MTTA and MTTR count human responses
 * only (see the $match below).
 */
const toMinutes = (ms) => (ms == null ? null : Math.round((ms / 60_000) * 10) / 10);

export async function getSummary() {
  const [rawAlerts, incidents, openIncidents, needsHumanIncidents, flappingAlerts, modelHandledIncidents, learnedPoliciesCount, timingRows] = await Promise.all([
    Alert.countDocuments(),
    Incident.countDocuments(),
    Incident.countDocuments({ status: { $ne: 'resolved' } }),
    Incident.countDocuments({ status: 'open' }), // nobody (human or model) has acknowledged it
    Alert.countDocuments({ flapping: true }),
    Incident.countDocuments({ handledBy: 'model' }),
    LearnedPolicy.countDocuments(),
    Incident.aggregate([
      // Human response times only: skip incidents the model acknowledged itself.
      // A handed-back incident counts again (its ack time was cleared on handback).
      { $match: { $or: [{ learnedPolicyId: null }, { modelOverridden: true }] } },
      {
        $group: {
          _id: null,
          avgMttaMs: {
            $avg: {
              $cond: [
                { $ne: ['$ackedAt', null] },
                { $subtract: ['$ackedAt', '$firstSeen'] },
                null,
              ],
            },
          },
          avgMttrMs: {
            $avg: {
              $cond: [
                { $ne: ['$resolvedAt', null] },
                { $subtract: ['$resolvedAt', '$firstSeen'] },
                null,
              ],
            },
          },
        },
      },
    ]),
  ]);

  const reductionPct = rawAlerts === 0 ? 0 : Math.round((1 - incidents / rawAlerts) * 1000) / 10;
  const timing = timingRows[0] || {};

  return {
    rawAlerts,
    incidents,
    openIncidents,
    needsHumanIncidents,
    flappingAlerts,
    modelHandledIncidents,
    learnedPoliciesCount,
    reductionPct,
    avgMttaMinutes: toMinutes(timing.avgMttaMs),
    avgMttrMinutes: toMinutes(timing.avgMttrMs),
  };
}

// Alerts started per minute, for the small chart on the Overview page.
export async function getAlertsPerMinute({ from, to } = {}) {
  const match = {};
  if (from || to) {
    match.startsAt = {};
    if (from) match.startsAt.$gte = from;
    if (to) match.startsAt.$lte = to;
  }
  const rows = await Alert.aggregate([
    { $match: match },
    { $group: { _id: { $dateTrunc: { date: '$startsAt', unit: 'minute' } }, count: { $sum: 1 } } },
    { $sort: { _id: 1 } },
  ]);
  return rows.map((row) => ({ minute: row._id, count: row.count }));
}
