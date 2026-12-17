import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = path.resolve(__dirname, '../../.env');

let envLoaded = false;

function ensureEnvLoaded() {
  if (envLoaded) return;
  dotenv.config({ path: ROOT_ENV_PATH, quiet: true });
  envLoaded = true;
}

/**
 * Build the runtime configuration from environment variables plus optional
 * overrides (used by automated tests). Never throws during build-only commands;
 * call validateRuntimeConfig before starting the server.
 */
export function loadConfig(overrides = {}) {
  ensureEnvLoaded();
  const env = process.env;

  const nodeEnv = overrides.nodeEnv ?? env.NODE_ENV ?? 'development';
  const isProduction = nodeEnv === 'production';
  const rawPort = overrides.port ?? env.PORT ?? 5000;
  const port = Number.parseInt(String(rawPort), 10);

  const rawSecret =
    overrides.sessionSecret ??
    env.SESSION_SECRET ??
    (isProduction ? '' : 'dev-only-session-secret-change-before-deploying');
  const rawProfileId = overrides.profileId ?? env.PROFILE_ID ?? 'P12';

  return Object.freeze({
    nodeEnv,
    isProduction,
    port: Number.isInteger(port) && port > 0 ? port : 5000,
    mongoUri: String(overrides.mongoUri ?? env.MONGODB_URI ?? '').trim(),
    sessionSecret: String(rawSecret),
    profileId: String(rawProfileId).trim() || 'P12',
    sessionCookieName: 'utf.sid',
    sessionMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  });
}

export function validateRuntimeConfig(config) {
  if (!config.mongoUri) {
    throw new Error(
      'MONGODB_URI is missing. Add your MongoDB Atlas connection string to `.env` or the hosting environment variables.',
    );
  }
  if (!config.sessionSecret) {
    throw new Error(
      'SESSION_SECRET is missing. Set a long random value in `.env` or the hosting environment variables.',
    );
  }
  if (config.isProduction && config.sessionSecret.includes('dev-only')) {
    throw new Error('SESSION_SECRET must be set to a real secret in production.');
  }
}
