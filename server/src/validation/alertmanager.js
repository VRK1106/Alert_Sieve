import { z } from 'zod';

// Shape of the JSON that Prometheus Alertmanager POSTs to a webhook receiver
// (payload "version": "4"). Docs:
// https://prometheus.io/docs/alerting/latest/configuration/#webhook_config
//
// Alertmanager sends endsAt = "0001-01-01T00:00:00Z" while an alert is still firing,
// so we accept any parseable timestamp and treat year 1 as "no end yet".

const timestamp = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'must be an ISO-8601 timestamp' });

const stringMap = z.record(z.string(), z.string());

export const alertSchema = z.object({
  status: z.enum(['firing', 'resolved']),
  labels: stringMap.refine((labels) => typeof labels.alertname === 'string' && labels.alertname.length > 0, {
    message: 'labels.alertname is required',
  }),
  annotations: stringMap.default({}),
  startsAt: timestamp,
  endsAt: timestamp.optional(),
  generatorURL: z.string().optional().default(''),
  fingerprint: z.string().min(1, 'fingerprint is required'),
});

export const webhookSchema = z.object({
  version: z.literal('4', { message: 'only Alertmanager webhook version "4" is supported' }),
  groupKey: z.string(),
  truncatedAlerts: z.number().int().nonnegative().optional().default(0),
  status: z.enum(['firing', 'resolved']),
  receiver: z.string(),
  groupLabels: stringMap.default({}),
  commonLabels: stringMap.default({}),
  commonAnnotations: stringMap.default({}),
  externalURL: z.string().optional().default(''),
  alerts: z.array(alertSchema).min(1, 'alerts must contain at least one alert').max(1000),
});

// Turns zod issues into a short list like [{ path: "alerts.0.fingerprint", message: "..." }]
export function formatIssues(error) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || '(root)',
    message: issue.message,
  }));
}
