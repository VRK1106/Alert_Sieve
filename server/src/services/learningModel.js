import { Alert, Incident, LearnedPolicy } from '../models/index.js';
import { AppError } from '../utils/AppError.js';

/**
 * The learned model.
 *
 * It learns one fact per alert signature (service + alertname): "humans keep
 * closing this as noise". When that fact is well supported, the model takes the
 * incident off the on-call queue (auto-acknowledge, then auto-resolve when its
 * alerts clear). Everything else stays with humans.
 *
 * Learning: every human resolve records an outcome, "noise" or "fixed" (the
 * default, so a resolve without a reason never teaches automation).
 *
 * A policy is active when, in its last RECENT_WINDOW outcomes:
 *   - the last MIN_NOISE outcomes are all "noise", and
 *   - at least MIN_NOISE_SHARE of the outcomes are "noise".
 * So one "fixed" demotes it at once (including a human resolving a model
 * incident as "fixed"), and it must earn MIN_NOISE noise outcomes in a row to
 * become active again.
 *
 * Acting: the model acknowledges an incident only if
 *   - no human has touched it and the model was never overridden on it,
 *   - it is not critical, and
 *   - every signature in it has an active policy.
 * If a critical alert or an alert without an active policy joins an incident
 * the model is handling, the model hands it back to humans.
 *
 * The model's own resolves never record an outcome, so it cannot train itself.
 */
export const MIN_NOISE = 3;
export const MIN_NOISE_SHARE = 0.8;
export const RECENT_WINDOW = 10;

export function policySignature(service, alertname) {
  return `${service}::${alertname}`;
}

// ---------- Pure decisions (no database) ----------

function noiseStats(recentOutcomes = []) {
  const recent = recentOutcomes.slice(-RECENT_WINDOW);
  const noise = recent.filter((o) => o === 'noise').length;
  return { noise, total: recent.length, share: recent.length === 0 ? 0 : noise / recent.length };
}

// Returns the status a policy should have given its outcomes: 'active' or 'learning'.
export function evaluatePolicyStatus({ recentOutcomes = [] }) {
  const lastFew = recentOutcomes.slice(-MIN_NOISE);
  const streak = lastFew.length === MIN_NOISE && lastFew.every((o) => o === 'noise');
  const { share } = noiseStats(recentOutcomes);
  return streak && share >= MIN_NOISE_SHARE ? 'active' : 'learning';
}

/**
 * Decides what the model does with one incident.
 *   incident            the incident document
 *   signatures          distinct signatures of the incident's alerts
 *   policiesBySignature Map signature -> policy
 * Returns { act: 'ack' | 'handback' | 'none', reason?, policyIds? }.
 */
export function decideForIncident({ incident, signatures, policiesBySignature }) {
  if (incident.status === 'resolved' || incident.humanTouched || incident.modelOverridden) {
    return { act: 'none' };
  }
  const modelHandles = incident.handledBy === 'model';

  let blocker = null;
  if (incident.severity === 'critical') {
    blocker = 'the incident is critical';
  } else if (signatures.length === 0) {
    blocker = 'the incident has no alerts';
  } else {
    const notActive = signatures.find((s) => policiesBySignature.get(s)?.status !== 'active');
    if (notActive) blocker = `${notActive} is not learned as noise`;
  }

  if (blocker) {
    return modelHandles ? { act: 'handback', reason: `Handed back to humans: ${blocker}` } : { act: 'none' };
  }
  if (modelHandles || incident.status !== 'open') return { act: 'none' };

  const policies = signatures.map((s) => policiesBySignature.get(s));
  const evidence = policies
    .map((p) => {
      const { noise, total } = noiseStats(p.recentOutcomes);
      return `${p.signature} was closed as noise ${noise} of the last ${total} times`;
    })
    .join('; ');
  return {
    act: 'ack',
    reason: `Auto-acknowledged: ${evidence}`,
    policyIds: policies.map((p) => p._id),
  };
}

// ---------- Database side ----------

async function signaturesOf(incidentId) {
  const alerts = await Alert.find({ incidentId }, { service: 1, alertname: 1 }).lean();
  const bySignature = new Map();
  for (const a of alerts) {
    const signature = policySignature(a.service, a.alertname);
    if (!bySignature.has(signature)) bySignature.set(signature, { signature, service: a.service, alertname: a.alertname });
  }
  return [...bySignature.values()];
}

function statusReason(next, outcome, recentOutcomes) {
  if (next === 'active') {
    const { noise, total } = noiseStats(recentOutcomes);
    return `Activated: closed as noise ${noise} of the last ${total} times`;
  }
  if (outcome === 'fixed') return 'Back to learning: an incident needed a real fix';
  return 'Learning';
}

/**
 * Records what a human said about a resolved incident, for every signature in it,
 * and moves each policy between learning and active.
 * outcome: 'noise' | 'fixed'.
 */
export async function recordOutcome(incident, outcome) {
  const signatures = await signaturesOf(incident._id);
  const counter = outcome === 'noise' ? { noiseCount: 1 } : { fixedCount: 1 };

  const policies = [];
  for (const { signature, service, alertname } of signatures) {
    // One atomic update: counters and the capped outcome list cannot lose a write.
    const policy = await LearnedPolicy.findOneAndUpdate(
      { signature },
      {
        $setOnInsert: { service, alertname },
        $inc: counter,
        $push: { recentOutcomes: { $each: [outcome], $slice: -RECENT_WINDOW } },
      },
      { upsert: true, returnDocument: 'after' },
    ).lean();

    const next = evaluatePolicyStatus(policy);
    if (next !== policy.status) {
      // Only switch if nobody changed the status since we read it.
      const reason = statusReason(next, outcome, policy.recentOutcomes);
      await LearnedPolicy.updateOne({ _id: policy._id, status: policy.status }, { $set: { status: next, statusReason: reason } });
      policy.status = next;
      policy.statusReason = reason;
    }
    policies.push(policy);
  }
  return policies;
}

/**
 * Runs the model on one incident after an alert joined it.
 * Every write is conditional, so a human acting at the same moment always wins.
 */
export async function applyModel(incidentId) {
  const incident = await Incident.findById(incidentId).lean();
  if (!incident) return { act: 'none' };
  const signatures = (await signaturesOf(incidentId)).map((s) => s.signature);
  const policies = await LearnedPolicy.find({ signature: { $in: signatures } }).lean();
  const decision = decideForIncident({
    incident,
    signatures,
    policiesBySignature: new Map(policies.map((p) => [p.signature, p])),
  });

  if (decision.act === 'ack') {
    const now = new Date();
    const res = await Incident.updateOne(
      { _id: incidentId, status: 'open', handledBy: 'manual', humanTouched: false, modelOverridden: false },
      {
        $set: {
          status: 'acknowledged',
          ackedAt: now,
          handledBy: 'model',
          learnedPolicyId: decision.policyIds[0],
          modelReason: decision.reason,
        },
      },
    );
    if (res.modifiedCount === 0) return { act: 'none' };
    // Counted once per incident: later alerts joining do not reach this branch.
    await LearnedPolicy.updateMany(
      { _id: { $in: decision.policyIds } },
      { $inc: { timesApplied: 1 }, $set: { lastAppliedAt: now } },
    );
  } else if (decision.act === 'handback') {
    const res = await Incident.updateOne(
      { _id: incidentId, handledBy: 'model', humanTouched: false, status: { $ne: 'resolved' } },
      {
        $set: {
          status: 'open',
          ackedAt: null, // a human has not acknowledged it yet
          handledBy: 'manual',
          modelOverridden: true,
          modelReason: decision.reason,
        },
      },
    );
    if (res.modifiedCount === 0) return { act: 'none' };
  }
  return decision;
}

/**
 * Called when an alert of the incident resolves. Resolves the incident only if the
 * model is handling it and no alert is still firing. Never takes over a human's incident.
 */
export async function onAlertResolved(incidentId) {
  if (!incidentId) return false;
  const incident = await Incident.findById(incidentId).lean();
  if (!incident || incident.status === 'resolved' || incident.handledBy !== 'model' || incident.humanTouched) {
    return false;
  }

  const firingLeft = await Alert.countDocuments({ incidentId, status: 'firing' });
  if (firingLeft > 0) return false;

  const res = await Incident.updateOne(
    { _id: incidentId, handledBy: 'model', humanTouched: false, status: { $ne: 'resolved' } },
    { $set: { status: 'resolved', resolvedAt: new Date() } },
  );
  return res.modifiedCount > 0;
}

export async function listPolicies() {
  const policies = await LearnedPolicy.find().sort({ timesApplied: -1, updatedAt: -1 }).lean();
  return policies.map((p) => {
    const { noise, total, share } = noiseStats(p.recentOutcomes);
    return { ...p, recentNoise: noise, recentTotal: total, noiseShare: Math.round(share * 1000) / 1000 };
  });
}

export async function deletePolicy(id) {
  const deleted = await LearnedPolicy.findByIdAndDelete(id).lean();
  if (!deleted) throw new AppError(404, 'Learned policy not found');
  return deleted;
}
