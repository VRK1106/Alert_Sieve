import mongoose from 'mongoose';

// One document per alert *occurrence*.
// Alertmanager identifies an alert by its `fingerprint` (a hash of its labels).
// The same fingerprint can fire again later with a new `startsAt`, so the pair
// (fingerprint, startsAt) is what makes an occurrence unique.
const alertSchema = new mongoose.Schema(
  {
    fingerprint: { type: String, required: true },
    alertname: { type: String, required: true },
    service: { type: String, default: 'unknown' },
    severity: { type: String, enum: ['critical', 'warning', 'info'], default: 'warning' },
    labels: { type: Map, of: String, default: {} },
    annotations: { type: Map, of: String, default: {} },
    status: { type: String, enum: ['firing', 'resolved'], required: true },
    startsAt: { type: Date, required: true },
    endsAt: { type: Date, default: null },
    generatorURL: { type: String, default: '' },
    incidentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Incident', default: null },
    flapping: { type: Boolean, default: false },
  },
  { timestamps: true },
);

alertSchema.index({ fingerprint: 1, startsAt: 1 }, { unique: true });
alertSchema.index({ service: 1, startsAt: 1 });
alertSchema.index({ alertname: 1, startsAt: 1 });

export const Alert = mongoose.model('Alert', alertSchema);
