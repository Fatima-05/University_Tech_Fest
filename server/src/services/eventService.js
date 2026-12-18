import { Event } from '../models/Event.js';
import { AppError } from '../lib/errors.js';
import {
  EVENT_FORMATS,
  PAGE_SIZE,
  PUBLIC_STATES,
  SORT_OPTIONS,
  filterPublicEvents,
  paginate,
  sortPublicEvents,
} from '../lib/eventRules.js';
import { queryString } from '../lib/validation.js';
import { toEventDetails, toEventSummary } from './dto.js';
import { requireFestivalConfig } from './festivalService.js';
import { buildRegistrationInfo } from './registrationService.js';

/**
 * Parse and validate public Events query parameters. Fixed limits such as the
 * page size are applied server-side and cannot be changed by the client.
 */
export function parsePublicEventsQuery(query = {}) {
  const search = queryString(query.search, 'Search').trim();

  const formatRaw = queryString(query.format, 'Format').trim();
  let format = '';
  if (formatRaw) {
    if (!EVENT_FORMATS.includes(formatRaw)) {
      throw new AppError(400, 'Format must be Workshop or Competition.');
    }
    format = formatRaw;
  }

  const stateRaw = queryString(query.state, 'State').trim();
  let state = '';
  if (stateRaw) {
    if (!PUBLIC_STATES.includes(stateRaw)) {
      throw new AppError(400, 'State must be Closed, Upcoming or Open.');
    }
    state = stateRaw;
  }

  const sortRaw = queryString(query.sort, 'Sort').trim();
  const sort = sortRaw || 'default';
  if (!SORT_OPTIONS.includes(sort)) {
    throw new AppError(400, 'Sort must be one of: default, fee_asc, fee_desc, closing_asc, closing_desc.');
  }

  const pageRaw = queryString(query.page, 'Page').trim();
  let page = 1;
  if (pageRaw) {
    if (!/^\d+$/.test(pageRaw)) {
      throw new AppError(400, 'Page must be a positive whole number.');
    }
    page = Number(pageRaw);
    if (!Number.isSafeInteger(page) || page < 1) {
      throw new AppError(400, 'Page must be a positive whole number.');
    }
  }

  return { search, format, state, sort, page };
}

export async function listPublicEvents(config, rawQuery) {
  const params = parsePublicEventsQuery(rawQuery);
  // Only published records are ever loaded for public listings.
  const allEvents = await Event.find({ published: true }).lean();
  const { search, format, state, sort, page } = params;
  const filtered = filterPublicEvents(allEvents, config.clockAt, { search, format, state });
  const sorted = sortPublicEvents(filtered, config.clockAt, sort);
  const paged = paginate(sorted, page, PAGE_SIZE);

  return {
    items: paged.items.map((event) => toEventSummary(event, config.clockAt)),
    totalItems: paged.totalItems,
    page: paged.page,
    pageSize: paged.pageSize,
    totalPages: paged.totalPages,
    filters: {
      search: params.search,
      format: params.format,
      state: params.state,
      sort: params.sort,
    },
    festival: {
      clockAt: config.clockAt.toISOString(),
      title: config.title,
    },
  };
}

/**
 * Find an event by immutable code. Drafts are returned only to their owner
 * and to administrators; everyone else receives a clear rejection.
 */
export async function getEventDetailsByCode(code, viewer, config) {
  const normalizedCode = String(code ?? '').trim();
  if (!/^[A-Z0-9]+$/.test(normalizedCode)) {
    throw new AppError(404, 'Event not found.');
  }

  const event = await Event.findOne({ code: normalizedCode })
    .populate('owner', 'name role')
    .lean();

  if (!event) {
    throw new AppError(404, 'Event not found.');
  }

  if (!event.published) {
    const ownerId =
      event.owner && typeof event.owner === 'object' ? String(event.owner._id) : String(event.owner);
    const isOwner = Boolean(viewer) && String(viewer._id) === ownerId;
    const isAdmin = Boolean(viewer) && viewer.role === 'admin';
    if (!isOwner && !isAdmin) {
      throw new AppError(403, 'This event is not published and is not available to you.');
    }
  }

  const organizerName =
    event.owner && typeof event.owner === 'object' && event.owner.name
      ? event.owner.name
      : 'Unknown organizer';

  const details = toEventDetails(event, config.clockAt, organizerName);
  details.registration = await buildRegistrationInfo(event, config.clockAt, viewer);
  return details;
}

export async function getPublicEventOrFail(code, viewer) {
  const config = await requireFestivalConfig();
  return getEventDetailsByCode(code, viewer, config);
}
