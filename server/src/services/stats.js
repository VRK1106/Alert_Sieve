import { Alert, Incident } from '../models/index.js';

/**
 * Numbers for the Overview page.
 *
 * rawAlerts, incidents and reductionPct work now.
 *
 * ============================== TODO (RK, build with Code0) ==============================
 * avgMttaMinutes and avgMttrMinutes are PLACEHOLDERS (null).
 *   MTTA = mean time to acknowledge = average of (ackedAt - firstSeen) over incidents with ackedAt
 *   MTTR = mean time to resolve     = average of (resolvedAt - firstSeen) over resolved incidents
 * Do it on the server with one Incident.aggregate([...]) using $group and $avg on
 * $subtract, then convert milliseconds to minutes and round to one decimal.
 * ===========================================================================================
 */
export async function getSummary() {
  const [rawAlerts, incidents, openIncidents, flappingAlerts] = await Promise.all([
    Alert.countDocuments(),
    Incident.countDocuments(),
    Incident.countDocuments({ status: { $ne: 'resolved' } }),
    Alert.countDocuments({ flapping: true }),
  ]);

  const reductionPct = rawAlerts === 0 ? 0 : Math.round((1 - incidents / rawAlerts) * 1000) / 10;

  return {
    rawAlerts,
    incidents,
    openIncidents,
    flappingAlerts,
    reductionPct,
    avgMttaMinutes: null, // TODO (RK)
    avgMttrMinutes: null, // TODO (RK)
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
