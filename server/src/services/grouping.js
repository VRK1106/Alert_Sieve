import { Incident, SEVERITY_RANK } from '../models/index.js';

// How close (in time) an alert must be to an open incident of the same service to join it.
export const GROUP_WINDOW_MS = 5 * 60 * 1000;

/**
 * Puts a newly stored alert into an incident and returns that incident.
 *
 * Rule: an alert joins an incident when
 *   1. it is from the same service,
 *   2. the incident is not resolved yet, and
 *   3. the alert started within 5 minutes of the incident's time span
 *      (between firstSeen - 5 min and lastSeen + 5 min).
 * Otherwise the alert opens a new incident.
 *
 * Why a span and not just "after lastSeen": Alertmanager sends alerts in batches,
 * so an alert that started earlier can arrive after a later one. Checking both
 * ends of the span lets those late arrivals still join the right incident.
 *
 * Alerts that arrive already resolved are grouped too: they still happened and
 * belong in the incident's timeline.
 */
export async function assignToIncident(alert) {
  const startedAt = alert.startsAt.getTime();

  // 1. Find the most recent open incident for this service that this alert is close to.
  const existing = await Incident.findOne({
    service: alert.service,
    status: { $ne: 'resolved' }, // a resolved incident is closed for good
    lastSeen: { $gte: new Date(startedAt - GROUP_WINDOW_MS) },
    firstSeen: { $lte: new Date(startedAt + GROUP_WINDOW_MS) },
  }).sort({ lastSeen: -1 });

  let incident;
  if (existing) {
    // 2. Join it. $inc/$max/$min change the numbers inside MongoDB in one step,
    //    so two alerts joining at the same moment don't overwrite each other's count.
    const update = {
      $inc: { alertCount: 1 },
      $max: { lastSeen: alert.startsAt }, // only moves lastSeen forward
      $min: { firstSeen: alert.startsAt }, // only moves firstSeen back (late arrivals)
    };
    if (SEVERITY_RANK[alert.severity] > SEVERITY_RANK[existing.severity]) {
      update.$set = { severity: alert.severity }; // the incident is as severe as its worst alert
    }
    incident = await Incident.findByIdAndUpdate(existing._id, update, { returnDocument: 'after' });
  } else {
    // 3. Nothing close enough: open a new incident named after this alert.
    incident = await Incident.create({
      title: `${alert.service}: ${alert.alertname}`,
      service: alert.service,
      severity: alert.severity,
      status: 'open',
      firstSeen: alert.startsAt,
      lastSeen: alert.startsAt,
      alertCount: 1,
    });
  }

  // 4. Link the alert to its incident so the incident page can show its timeline.
  alert.incidentId = incident._id;
  await alert.save();
  return incident;
}
