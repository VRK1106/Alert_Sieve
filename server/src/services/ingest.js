import { Alert, AlertEvent, SEVERITY_RANK } from '../models/index.js';
import { assignToIncident } from './grouping.js';
import { isFlapping } from './flap.js';
import { applyModel, onAlertResolved } from './learningModel.js';

// Alertmanager uses year 1 ("0001-01-01T00:00:00Z") to mean "no end time yet".
function parseEndsAt(value) {
  if (!value) return null;
  const date = new Date(value);
  return date.getUTCFullYear() <= 1 ? null : date;
}

// Turns one alert from the webhook into the fields we store.
export function normalizeAlert(raw) {
  const { labels } = raw;
  return {
    fingerprint: raw.fingerprint,
    alertname: labels.alertname,
    service: labels.service || labels.job || 'unknown',
    severity: Object.hasOwn(SEVERITY_RANK, labels.severity) ? labels.severity : 'warning',
    labels,
    annotations: raw.annotations || {},
    status: raw.status,
    startsAt: new Date(raw.startsAt),
    endsAt: raw.status === 'resolved' ? parseEndsAt(raw.endsAt) : null,
    generatorURL: raw.generatorURL || '',
  };
}

const isDuplicateKeyError = (err) => err?.code === 11000;

// Stores every alert in a validated webhook payload.
//
// Alertmanager re-sends the same alerts every few minutes while they are firing,
// so ingest must be idempotent: the same (fingerprint, startsAt) is stored once.
// What happens to each alert:
//   new        first time we see this occurrence -> insert, log a "firing" event, group it
//   updated    we had it as firing and now it is resolved -> save endsAt, log "resolved"
//   duplicate  nothing changed since we last saw it -> ignore
export async function ingestWebhook(payload) {
  const counts = { received: payload.alerts.length, new: 0, updated: 0, duplicate: 0, grouped: 0, flapping: 0 };

  // Sequential on purpose: alerts in one payload can affect each other's grouping.
  for (const raw of payload.alerts) {
    const alert = normalizeAlert(raw);
    const existing = await Alert.findOne({ fingerprint: alert.fingerprint, startsAt: alert.startsAt });

    if (!existing) {
      let doc;
      try {
        doc = await Alert.create(alert);
      } catch (err) {
        if (isDuplicateKeyError(err)) {
          counts.duplicate += 1; // another request inserted it a moment ago
          continue;
        }
        throw err;
      }
      counts.new += 1;

      await AlertEvent.create({ fingerprint: doc.fingerprint, alertname: doc.alertname, status: 'firing', at: doc.startsAt });
      if (doc.status === 'resolved' && doc.endsAt) {
        // It started and ended between two notifications, so we first see it already resolved.
        await AlertEvent.create({ fingerprint: doc.fingerprint, alertname: doc.alertname, status: 'resolved', at: doc.endsAt });
      }

      if (await isFlapping(doc.fingerprint, doc.startsAt)) {
        doc.flapping = true;
        await doc.save();
        counts.flapping += 1;
        continue; // flapping alerts are recorded but do not open or join incidents
      }

      const incident = await assignToIncident(doc);
      if (incident) {
        counts.grouped += 1;
        await applyModel(incident._id);
        if (doc.status === 'resolved') await onAlertResolved(incident._id);
      }
      continue;
    }

    if (existing.status === 'firing' && alert.status === 'resolved') {
      existing.status = 'resolved';
      existing.endsAt = alert.endsAt;
      await existing.save();
      await AlertEvent.create({
        fingerprint: existing.fingerprint,
        alertname: existing.alertname,
        status: 'resolved',
        at: existing.endsAt || new Date(),
      });
      if (existing.incidentId) {
        await onAlertResolved(existing.incidentId);
      }
      counts.updated += 1;
      continue;
    }

    counts.duplicate += 1;
  }

  return counts;
}
