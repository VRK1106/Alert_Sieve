import { Alert } from '../models/index.js';

export const AUTO_RESOLVE_MS = 2 * 60 * 1000;

/**
 * Builds the "noisy rules" report: one row per alert rule (alertname), worst first,
 * each with a suggested fix.
 *
 * ============================== TODO (RK, build with Code0) ==============================
 * PLACEHOLDER: only counts how many times each rule fired. The other columns come back
 * as null and the page shows "not built yet".
 *
 * Fields to fill for each alertname, inside ONE aggregation pipeline on `alerts`:
 *   fires              how many occurrences                          (done below)
 *   autoResolvedShare  share (0..1) that resolved within AUTO_RESOLVE_MS of startsAt
 *                      hint: $subtract endsAt - startsAt, then $cond inside $sum
 *   flapCount          how many occurrences were marked flapping: true
 *   ackRate            share of this rule's incidents that a human acknowledged
 *                      hint: $lookup into `incidents` on incidentId, count ackedAt != null
 *   noiseScore         your own 0..100 score combining the above (explain your weights)
 *   suggestion         plain-English fix, decided in JavaScript after the pipeline, e.g.
 *                        mostly auto-resolves   -> 'Add "for: 5m" so short spikes do not page'
 *                        flapping               -> 'Add hysteresis or raise the threshold'
 *                        fires a lot, never acked -> 'Lower severity or route to a ticket queue'
 *
 * Sort by noiseScore descending. Check against the sample storm: NodeHighCPU and
 * ContainerMemoryNearLimit should land at the top; PostgresDown should not.
 * ===========================================================================================
 */
export async function getNoisyRules({ from, to } = {}) {
  const match = {};
  if (from || to) {
    match.startsAt = {};
    if (from) match.startsAt.$gte = from;
    if (to) match.startsAt.$lte = to;
  }

  const rows = await Alert.aggregate([
    { $match: match },
    { $group: { _id: '$alertname', fires: { $sum: 1 }, services: { $addToSet: '$service' } } },
    { $sort: { fires: -1 } },
  ]);

  return rows.map((row) => ({
    alertname: row._id,
    services: row.services.sort(),
    fires: row.fires,
    // PLACEHOLDER values: build these (see the TODO above).
    autoResolvedShare: null,
    flapCount: null,
    ackRate: null,
    noiseScore: null,
    suggestion: null,
  }));
}
