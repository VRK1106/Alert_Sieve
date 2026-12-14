import { AlertEvent } from '../models/index.js';

export const FLAP_WINDOW_MS = 30 * 60 * 1000;
export const FLAP_THRESHOLD = 3;

/**
 * Says whether an alert fingerprint is "flapping": switching between firing and
 * resolved again and again, which means the rule's threshold is set badly.
 *
 * ============================== TODO (RK, build with Code0) ==============================
 * PLACEHOLDER: always returns false, so flapping alerts keep opening incidents.
 *
 * The rule to build (from the plan):
 *   A fingerprint is flapping if it went from firing to resolved FLAP_THRESHOLD (3) or
 *   more times in the FLAP_WINDOW_MS (30 minutes) before `at`.
 *
 * Approach:
 *   1. Read this fingerprint's AlertEvents with `at` between (at - FLAP_WINDOW_MS) and `at`,
 *      sorted by `at` ascending. (The (fingerprint, at) index makes this fast.)
 *   2. Count the "resolved" events (each one is a firing -> resolved change).
 *   3. Return count >= FLAP_THRESHOLD.
 *
 * Check with the sample storm: NodeHighCPU on node-7 fires for about 2 minutes every
 * ~6 minutes, so after a few cycles it should be flagged, while ContainerMemoryNearLimit
 * (every ~25 minutes) should NOT be flagged as flapping, only as noisy.
 *
 * Note: ingest logs a "resolved" event only when it learns the alert ended. Think about
 * whether events can arrive out of order and what that does to the count.
 * ===========================================================================================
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
