import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import { config, isProduction } from './config/env.js';
import ingestRouter from './routes/ingest.js';
import incidentsRouter from './routes/incidents.js';
import { reportsRouter, statsRouter } from './routes/reports.js';
import learningRouter from './routes/learning.js';
import demoRouter from './routes/demo.js';
import { notFound, errorHandler } from './middleware/errors.js';

// Builds the Express app without starting it, so tests can use it with Supertest.
export function createApp() {
  const app = express();

  app.use(cors({ origin: config.clientOrigin }));
  app.use(express.json({ limit: '1mb' })); // Alertmanager payloads are small; this caps abuse

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, db: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected' });
  });

  app.use('/api/ingest', ingestRouter);
  app.use('/api/incidents', incidentsRouter);
  app.use('/api/reports', reportsRouter);
  app.use('/api/stats', statsRouter);
  app.use('/api/learning', learningRouter);
  if (!isProduction) app.use('/api/demo', demoRouter);

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
