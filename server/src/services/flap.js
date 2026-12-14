import { AlertEvent } from '../models/index.js';

export const FLAP_WINDOW_MS = 30 * 60 * 1000;
export const FLAP_THRESHOLD = 3;

/**
 * Says whether an alert fingerprint is "flapping": switching between firing and
 * resolved again and again, which means the rule's threshold is set badly.
 *
 * A fingerprint is flapping if it went from firing to resolved FLAP_THRESHOLD (3)
 * or more times in the FLAP_WINDOW_MS (30 minutes) before `at`. Each "resolved"
 * AlertEvent is one firing -> resolved change; the (fingerprint, at) index keeps
 * the count fast. Events are counted by their own timestamp, so the order in
 * which webhooks arrive does not change the result.
 *
 * In the sample storm, NodeHighCPU on node-7 (about 2 minutes firing every ~6
 * minutes) is flagged after a few cycles; ContainerMemoryNearLimit (every ~25
 * minutes) is not flapping, only noisy.
 */
export async function isFlapping(fingerprint, at) {
  const atDate = at instanceof Date ? at : new Date(at);
  const windowStart = new Date(atDate.getTime() - FLAP_WINDOW_MS);

  const resolvedCount = await AlertEvent.countDocuments({
    fingerprint,
    status: 'resolved',
    at: { $gte: windowStart, $lte: atDate },
  });

  return resolvedCount >= FLAP_THRESHOLD;
}
