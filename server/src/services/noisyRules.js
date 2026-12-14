import { Alert } from '../models/index.js';

export const AUTO_RESOLVE_MS = 2 * 60 * 1000;

/**
 * Builds the "noisy rules" report: one row per alert rule (alertname), worst first.
 *
 * One aggregation on `alerts` computes, per rule:
 *   fires              how many occurrences
 *   autoResolvedShare  share (0..1) that resolved within AUTO_RESOLVE_MS of startsAt
 *   flapCount          how many occurrences were marked flapping
 *   ackRate            share of the rule's incidents that someone acknowledged
 * JavaScript then adds a 0..100 noiseScore (weights in computeNoiseScore), a
 * plain-English suggestion and, when a rule change helps, a Prometheus rule fix.
 *
 * In the sample storm, NodeHighCPU and ContainerMemoryNearLimit rank at the top.
 */
// Returns the plain-English fix and, when a rule change helps, the lines to put in
// the Prometheus alert rule (the rule keeps its own expr).
function pickSuggestion({ alertname, critical, fires, autoResolvedShare, flapCount, ackRate }) {
  const rule = (lines) => [`- alert: ${alertname}`, '  # keep your current expr', ...lines].join('\n');
  if (flapCount > 0) {
    return {
      suggestion: 'Add hysteresis or raise the threshold',
      ruleFix: rule(['  for: 10m', '  keep_firing_for: 5m  # Prometheus 2.42+']),
    };
  }
  if (autoResolvedShare >= 0.5) {
    return { suggestion: 'Add "for: 5m" so short spikes do not page', ruleFix: rule(['  for: 5m']) };
  }
  // A critical rule nobody acknowledged is a missed page, not noise: never suggest
  // lowering its severity.
  if (fires >= 5 && ackRate < 0.2 && !critical) {
    return {
      suggestion: 'Lower severity or route to a ticket queue',
      ruleFix: rule(['  labels:', '    severity: info  # ticket, not page']),
    };
  }
  return { suggestion: 'Looks actionable — keep current rule settings', ruleFix: null };
}

function computeNoiseScore({ fires, autoResolvedShare, flapCount, ackRate }) {
  const flapRate = fires === 0 ? 0 : flapCount / fires;
  const volumeFactor = Math.min(fires / 20, 1);
  // Weights (0..100): 40% auto-resolves, 30% flapping, 15% unacknowledged, 15% fire volume.
  const raw =
    autoResolvedShare * 40 +
    flapRate * 30 +
    (1 - ackRate) * 15 +
    volumeFactor * 15;
  return Math.round(raw);
}

export async function getNoisyRules({ from, to } = {}) {
  const match = {};
  if (from || to) {
    match.startsAt = {};
    if (from) match.startsAt.$gte = from;
    if (to) match.startsAt.$lte = to;
  }

  const rows = await Alert.aggregate([
    { $match: match },
    {
      $lookup: {
        from: 'incidents',
        localField: 'incidentId',
        foreignField: '_id',
        as: 'incident',
      },
    },
    {
      $addFields: {
        inc: { $arrayElemAt: ['$incident', 0] },
        isAutoResolved: {
          $and: [
            { $ne: ['$endsAt', null] },
            { $lte: [{ $subtract: ['$endsAt', '$startsAt'] }, AUTO_RESOLVE_MS] },
          ],
        },
      },
    },
    {
      $group: {
        _id: '$alertname',
        fires: { $sum: 1 },
        services: { $addToSet: '$service' },
        critical: { $max: { $eq: ['$severity', 'critical'] } },
        autoResolvedCount: { $sum: { $cond: ['$isAutoResolved', 1, 0] } },
        flapCount: { $sum: { $cond: ['$flapping', 1, 0] } },
        incidentIds: { $addToSet: '$incidentId' },
        ackedIncidentIds: {
          $addToSet: {
            $cond: [
              { $and: [{ $ne: ['$inc', null] }, { $ne: ['$inc.ackedAt', null] }] },
              '$incidentId',
              null,
            ],
          },
        },
      },
    },
  ]);

  return rows
    .map((row) => {
      const autoResolvedShare = row.fires === 0 ? 0 : Math.round((row.autoResolvedCount / row.fires) * 1000) / 1000;
      const totalIncidents = row.incidentIds.filter((id) => id != null).length;
      const ackedIncidents = row.ackedIncidentIds.filter((id) => id != null).length;
      const ackRate = totalIncidents === 0 ? 0 : Math.round((ackedIncidents / totalIncidents) * 1000) / 1000;

      const metrics = {
        fires: row.fires,
        autoResolvedShare,
        flapCount: row.flapCount,
        ackRate,
      };
      const noiseScore = computeNoiseScore(metrics);
      const { suggestion, ruleFix } = pickSuggestion({ alertname: row._id, critical: row.critical, ...metrics });

      return {
        alertname: row._id,
        services: row.services.sort(),
        fires: row.fires,
        autoResolvedShare,
        flapCount: row.flapCount,
        ackRate,
        noiseScore,
        suggestion,
        ruleFix,
      };
    })
    .sort((a, b) => b.noiseScore - a.noiseScore || b.fires - a.fires);
}
