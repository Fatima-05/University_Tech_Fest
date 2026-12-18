import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import MongoStore from 'connect-mongo';
import helmet from 'helmet';

import { AppError } from './lib/errors.js';
import { loadCurrentUser } from './middleware/auth.js';
import { createFestivalRouter } from './routes/festival.js';
import { createEventsRouter } from './routes/events.js';
import { createAuthRouter, sessionCookieOptions } from './routes/auth.js';
import { createParticipantRouter } from './routes/participant.js';
import { createProfileRouter } from './routes/profile.js';
import { createOrganizerRouter } from './routes/organizer.js';
import { createAdminRouter } from './routes/admin.js';
import { createJudgeRouter } from './routes/judge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CLIENT_DIST = path.resolve(__dirname, '../../client/dist');

/**
 * Build the Express application. Dependencies are injected through `config`
 * so tests can run against an isolated in-memory database.
 */
export function createApp(config, options = {}) {
  const { serveClient = true, clientDist = DEFAULT_CLIENT_DIST, beforeRoutes = null } = options;

  const app = express();
  if (config.isProduction) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  app.use(
    helmet({
      // The SPA is self-hosted and uses no inline scripts. Disabling helmet's
      // default CSP avoids interfering with local Vite HMR while keeping the
      // other security headers (nosniff, frame denial, referrer policy, etc.).
      contentSecurityPolicy: false,
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  // API responses are always private/no-store so sign-out and clock changes
  // are never masked by browser or intermediary caches. This applies to every
  // API response, including the health check.
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  // Lightweight health check for hosting platforms (does not touch sessions).
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // Optional hook for serverless hosts (for example Vercel) to establish the
  // database connection before any route that needs it runs. The health check
  // above stays available even while the database is unreachable.
  if (typeof beforeRoutes === 'function') {
    app.use('/api', beforeRoutes);
  }

  // Sessions are opaque, server-side records in MongoDB. Signing out destroys
  // the record, so an old cookie cannot be reused to regain access.
  const sessionStore = MongoStore.create({
    mongoUrl: config.mongoUri,
    collectionName: 'sessions',
    ttl: Math.floor(config.sessionMaxAgeMs / 1000),
  });
  sessionStore.on('error', (error) => {
    console.error('[session-store]', error.message);
  });
  app.locals.sessionStore = sessionStore;

  app.use(
    session({
      name: config.sessionCookieName,
      secret: config.sessionSecret,
      store: sessionStore,
      resave: false,
      saveUninitialized: false,
      cookie: {
        ...sessionCookieOptions(config),
        maxAge: config.sessionMaxAgeMs,
      },
    }),
  );

  app.use(loadCurrentUser());

  app.use('/api', createFestivalRouter({ config }));
  app.use('/api/events', createEventsRouter());
  app.use('/api/auth', createAuthRouter({ config }));
  app.use('/api/participant', createParticipantRouter({ profileId: config.profileId }));
  app.use('/api/profile', createProfileRouter());
  app.use('/api/organizer', createOrganizerRouter({ profileId: config.profileId }));
  app.use('/api/admin', createAdminRouter({ config }));
  app.use('/api/judge', createJudgeRouter());

  // Unknown API routes return JSON, never the SPA HTML.
  app.use('/api', (_req, res) => {
    res.status(404).json({ message: 'API route not found.' });
  });

  // Production: serve the built React application from the same origin.
  const indexFile = path.join(clientDist, 'index.html');
  if (serveClient && fs.existsSync(indexFile)) {
    app.use(
      express.static(clientDist, {
        index: false,
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      }),
    );

    // SPA fallback for client-side routes such as /events/ABC123 or /signin.
    // Missing files with extensions (for example /assets/missing.js) still 404.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (path.extname(req.path)) return next();
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(indexFile);
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ message: 'Not found.' });
  });

  // Central error handler: every rejection returns a safe JSON reason.
  // eslint-disable-next-line no-unused-vars
  app.use((error, _req, res, next) => {
    if (res.headersSent) return next(error);

    let status = Number(error?.status || error?.statusCode) || 500;
    let message = 'Something went wrong on the server.';

    if (error?.type === 'entity.parse.failed') {
      status = 400;
      message = 'Request body must be valid JSON.';
    } else if (error?.type === 'entity.too.large') {
      status = 413;
      message = 'Request body is too large.';
    } else if (error instanceof AppError) {
      message = error.message;
    } else if (error?.code === 11000) {
      status = 409;
      message = 'A record with that value already exists.';
    } else if (error?.name === 'ValidationError') {
      status = 400;
      const first = error.errors ? Object.values(error.errors)[0] : null;
      message = first?.message || 'Validation failed.';
    } else if (error?.name === 'CastError') {
      status = 400;
      message = 'Invalid identifier.';
    } else if (status < 500 && error?.message) {
      message = error.message;
    }

    if (status >= 500 && !(error instanceof AppError)) {
      console.error('[server-error]', error);
    }

    res.status(status).json({
      message,
      ...(error instanceof AppError && error.details !== undefined
        ? { details: error.details }
        : {}),
    });
  });

  return app;
}
