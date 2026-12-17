import { loadConfig, validateRuntimeConfig } from './config.js';
import { connectDb, disconnectDb } from './db.js';
import { createApp } from './app.js';
import { User } from './models/User.js';
import { Event } from './models/Event.js';
import { FestivalConfig } from './models/FestivalConfig.js';

const config = loadConfig();
let server = null;
let app = null;
let shuttingDown = false;

async function start() {
  validateRuntimeConfig(config);
  await connectDb(config.mongoUri);

  // Make sure unique indexes (notably normalized user emails and event codes)
  // exist before the server accepts requests.
  await Promise.all([User.init(), Event.init(), FestivalConfig.init()]);

  app = createApp(config);
  server = app.listen(config.port, '0.0.0.0', () => {
    console.log(`University Technology Festival server listening on port ${config.port}`);
  });
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} received. Shutting down...`);
  try {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (app?.locals?.sessionStore) {
      await app.locals.sessionStore.close();
    }
    await disconnectDb();
  } catch (error) {
    console.error('Error while shutting down:', error.message);
  } finally {
    process.exit(0);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

start().catch((error) => {
  console.error('Failed to start server:', error.message);
  process.exit(1);
});
