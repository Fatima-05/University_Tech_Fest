// Temporary local smoke-test server (not part of the application).
// Runs the real app against an in-memory MongoDB and serves the built SPA.
import { MongoMemoryServer } from 'mongodb-memory-server';
import { loadConfig } from '../config.js';
import { connectDb, disconnectDb } from '../db.js';
import { createApp } from '../app.js';
import { seedDatabase } from '../seed/seed.js';

const PORT = 5055;
const mongod = await MongoMemoryServer.create();
const config = loadConfig({
  nodeEnv: 'development',
  port: PORT,
  mongoUri: mongod.getUri('utf_smoke'),
  sessionSecret: 'smoke-test-session-secret-value',
  profileId: 'P12',
});

await connectDb(config.mongoUri);
await seedDatabase(config, {
  reset: true,
  logger: (message) => console.log(`[seed] ${message}`),
  seedOptions: {
    title: 'University Technology Festival',
    clockInput: '2026-12-20T10:00',
    firstDateInput: '2027-01-03',
    participant: {
      name: 'Demo Participant',
      email: 'participant@example.com',
      password: 'ParticipantPass1!',
      university: 'Example University',
      academicDivision: 'A',
    },
    organizers: [
      { name: 'Ayesha Khan', email: 'organizer1@festival.local', password: 'OrganizerPass1!' },
      { name: 'Bilal Ahmed', email: 'organizer2@festival.local', password: 'OrganizerPass2!' },
    ],
  },
});

const app = createApp(config, { serveClient: true });
const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`[smoke] ready at http://127.0.0.1:${PORT}`);
});

async function shutdown() {
  server.close();
  await app.locals.sessionStore.close();
  await disconnectDb();
  await mongod.stop();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
