import mongoose from 'mongoose';

export const INCIDENT_STATUSES = ['open', 'acknowledged', 'resolved'];
export const SEVERITY_RANK = { info: 1, warning: 2, critical: 3 };

// A group of related alerts that a human should look at once.
const incidentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    service: { type: String, required: true },
    severity: { type: String, enum: Object.keys(SEVERITY_RANK), default: 'warning' },
    status: { type: String, enum: INCIDENT_STATUSES, default: 'open' },
    firstSeen: { type: Date, required: true },
    lastSeen: { type: Date, required: true },
    alertCount: { type: Number, default: 0 },
    ackedAt: { type: Date, default: null },
    resolvedAt: { type: Date, default: null },
    handledBy: { type: String, enum: ['manual', 'model'], default: 'manual' },
    learnedPolicyId: { type: mongoose.Schema.Types.ObjectId, ref: 'LearnedPolicy', default: null },
    // Set on any human ack or resolve. The model never acts on these incidents again.
    humanTouched: { type: Boolean, default: false },
    // What the human said when resolving: noise (nothing to do) or fixed (real work).
    resolveReason: { type: String, enum: ['noise', 'fixed', null], default: null },
    // One line that explains the model's last decision on this incident.
    modelReason: { type: String, default: '' },
    // True when the model handed the incident back to humans. The model never touches it again.
    modelOverridden: { type: Boolean, default: false },
  },
  { timestamps: true },
);

incidentSchema.index({ status: 1, lastSeen: -1 });
incidentSchema.index({ service: 1, status: 1, lastSeen: -1 });

export const Incident = mongoose.model('Incident', incidentSchema);
