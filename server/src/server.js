import { createApp } from './app.js';
import { config } from './config/env.js';
import { connectDb, disconnectDb } from './config/db.js';

async function main() {
  await connectDb(config.mongoUri);
  console.log(`MongoDB connected: ${config.mongoUri}`);

  const server = createApp().listen(config.port, () => {
    console.log(`AlertSieve API listening on http://localhost:${config.port}`);
  });

  const shutdown = async () => {
    server.close();
    await disconnectDb();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Failed to start AlertSieve API:', err.message);
  console.error('Is MongoDB running? Try: docker compose up -d   (from the project root)');
  process.exit(1);
});
