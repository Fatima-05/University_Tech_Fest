// Vercel serverless entry point.
//
// Vercel runs everything in `api/` as a Function. This module exports the same
// Express app used by `server/src/index.js`, but connects to MongoDB lazily on
// the first API request and reuses that connection for as long as the function
// instance stays warm. Health checks never wait for the database.
import mongoose from 'mongoose';

import { createApp } from '../server/src/app.js';
import { loadConfig, validateRuntimeConfig } from '../server/src/config.js';
import { connectDb } from '../server/src/db.js';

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
