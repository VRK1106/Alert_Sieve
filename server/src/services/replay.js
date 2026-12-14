import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const STORM_FILE = resolve(here, '../../../data/sample-storm.json');

const NO_END = '0001-01-01T00:00:00Z';

// Loads the sample storm and moves every timestamp forward so the storm ends "now".
// That keeps time-based logic (windows, MTTA, charts) realistic whenever you replay it.
export async function loadStorm({ endAt = new Date() } = {}) {
  const storm = JSON.parse(await readFile(STORM_FILE, 'utf8'));
  const shiftMs = endAt.getTime() - Date.parse(storm.storyEndedAt);
  const shift = (iso) => (iso === NO_END ? iso : new Date(Date.parse(iso) + shiftMs).toISOString());

  return storm.webhooks.map(({ payload }) => ({
    ...payload,
    alerts: payload.alerts.map((alert) => ({
      ...alert,
      startsAt: shift(alert.startsAt),
      endsAt: alert.endsAt ? shift(alert.endsAt) : alert.endsAt,
    })),
  }));
}
