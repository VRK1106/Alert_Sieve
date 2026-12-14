import { z } from 'zod';
import mongoose from 'mongoose';
import { INCIDENT_STATUSES } from '../models/index.js';

export const objectId = z.string().refine((id) => mongoose.isValidObjectId(id), { message: 'not a valid id' });

export const incidentListQuery = z.object({
  status: z.enum(INCIDENT_STATUSES).optional(),
  service: z.string().min(1).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const optionalDate = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)), { message: 'must be an ISO-8601 timestamp' })
  .transform((value) => new Date(value))
  .optional();

export const timeRangeQuery = z.object({
  from: optionalDate,
  to: optionalDate,
});
