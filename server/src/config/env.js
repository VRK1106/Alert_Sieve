// Reads settings from environment variables (see .env.example) with safe defaults.
export const config = {
  port: Number(process.env.PORT) || 4000,
  mongoUri: process.env.MONGODB_URI || 'mongodb://localhost:27017/alertsieve',
  nodeEnv: process.env.NODE_ENV || 'development',
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
};

export const isProduction = config.nodeEnv === 'production';
