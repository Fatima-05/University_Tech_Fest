// Vercel Services entry point for the Express backend.
//
// Vercel builds the `server` service independently and routes `/api/*` here.
// The app is created once per function instance; the MongoDB connection is
// established lazily on the first API request and reused while the instance
// stays warm. `/api/health` never waits for the database.
import mongoose from 'mongoose';

import { createApp } from './src/app.js';
import { loadConfig, validateRuntimeConfig } from './src/config.js';
import { connectDb } from './src/db.js';

const config = loadConfig();
validateRuntimeConfig(config);

let connectionPromise = null;

function ensureDatabase(_req, _res, next) {
  if (mongoose.connection.readyState === 1) {
    next();
    return;
  }

  if (!connectionPromise) {
    connectionPromise = connectDb(config.mongoUri).finally(() => {
      connectionPromise = null;
    });
  }

  connectionPromise.then(
    () => next(),
    (error) => next(error),
  );
}

const app = createApp(config, {
  serveClient: false,
  beforeRoutes: ensureDatabase,
});

export default app;
