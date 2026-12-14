import mongoose from 'mongoose';

// A log of status changes (firing -> resolved -> firing ...) per fingerprint.
// Flap detection reads this: many changes in a short window = flapping.
// Old events are deleted automatically after 30 days (TTL index).
const alertEventSchema = new mongoose.Schema({
  fingerprint: { type: String, required: true },
  alertname: { type: String, required: true },
  status: { type: String, enum: ['firing', 'resolved'], required: true },
  at: { type: Date, required: true },
});

alertEventSchema.index({ fingerprint: 1, at: 1 });
alertEventSchema.index({ at: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

export const AlertEvent = mongoose.model('AlertEvent', alertEventSchema);
