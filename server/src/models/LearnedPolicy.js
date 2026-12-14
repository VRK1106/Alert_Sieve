import mongoose from 'mongoose';

export const POLICY_STATUSES = ['learning', 'active'];
// What a human said when resolving an incident.
export const OUTCOMES = ['noise', 'fixed'];

// What the model has learned about one alert signature (service + alertname):
// how often humans closed its incidents as noise. Only an "active" policy lets
// the model act; see services/learningModel.js for the rules.
const learnedPolicySchema = new mongoose.Schema(
  {
    signature: { type: String, required: true, unique: true },
    service: { type: String, required: true },
    alertname: { type: String, required: true },
    status: { type: String, enum: POLICY_STATUSES, default: 'learning' },
    statusReason: { type: String, default: '' },
    noiseCount: { type: Number, default: 0 },
    fixedCount: { type: Number, default: 0 },
    // Last RECENT_WINDOW outcomes, oldest first.
    recentOutcomes: { type: [{ type: String, enum: OUTCOMES }], default: [] },
    timesApplied: { type: Number, default: 0 },
    lastAppliedAt: { type: Date, default: null },
  },
  { timestamps: true },
);

learnedPolicySchema.index({ service: 1, alertname: 1 });

export const LearnedPolicy = mongoose.model('LearnedPolicy', learnedPolicySchema);
