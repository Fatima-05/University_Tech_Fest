import { Event } from '../models/Event.js';
import { FESTIVAL_CONFIG_ID, FestivalConfig } from '../models/FestivalConfig.js';
import { AppError } from '../lib/errors.js';
import {
  deriveState,
  filterPublicEvents,
  sortByClosingAscWithCodeDesc,
  sortPublicEvents,
} from '../lib/eventRules.js';
import { toEventSummary, toFestivalDto } from './dto.js';

/**
 * Load the singleton festival configuration. The festival clock returned here
 * is the stored clock, never the real system time.
 */
export async function requireFestivalConfig() {
  const config = await FestivalConfig.findById(FESTIVAL_CONFIG_ID).lean();
  if (!config) {
    throw new AppError(
      503,
      'The festival has not been configured yet. Run the seed script or ask an administrator to configure it.',
    );
  }
  return config;
}

export function getPublicFestival(config, profileId) {
  return toFestivalDto({ ...config, profileId });
}

/**
 * Home page data. The public profile ID comes from the server configuration
 * (PROFILE_ID), not from the database.
 */
export async function getHomeData(config, profileId) {
  const [totalPublishedEvents, deadlineCandidates] = await Promise.all([
    Event.countDocuments({ published: true }),
    Event.find({ published: true, closingAt: { $gt: config.clockAt } }).lean(),
  ]);

  const deadlines = sortByClosingAscWithCodeDesc(deadlineCandidates)
    .slice(0, 3)
    .map((event) => toEventSummary(event, config.clockAt));

  return {
    festival: toFestivalDto({ ...config, profileId }),
    totalPublishedEvents,
    deadlines,
  };
}

/**
 * Published events whose registration window is currently Open, ordered by
 * earliest closing and then code descending.
 */
export async function getOpenEvents(clockAt) {
  const published = await Event.find({ published: true }).lean();
  const open = filterPublicEvents(published, clockAt, { state: 'Open' });
  return sortPublicEvents(open, clockAt, 'default').map((event) =>
    toEventSummary(event, clockAt),
  );
}

export { deriveState };
