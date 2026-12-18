import { Event } from '../models/Event.js';
import { FestivalConfig, FESTIVAL_CONFIG_ID } from '../models/FestivalConfig.js';
import { AppError } from '../lib/errors.js';
import {
  EVENT_FORMATS,
  compareCodeDesc,
  countEventsByState,
  exceedsSameFeeCompetitionLimit,
} from '../lib/eventRules.js';
import {
  dateStringToStartDate,
  formatPakistanDate,
  parsePakistanDateTime,
} from '../lib/time.js';
import {
  queryString,
  requireJsonObject,
  requiredText,
} from '../lib/validation.js';
import { toFestivalDto, toOrganizerEventDto } from './dto.js';
import { withConstraintLock } from './constraintLock.js';
import { requireFestivalConfig } from './festivalService.js';

const EVENT_INPUT_FIELDS = [
  'title',
  'description',
  'format',
  'capacity',
  'fee',
  'openingAt',
  'closingAt',
];

const CODE_RE = /^[A-Z0-9]+$/;

function parseCode(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Code is required.');
  }
  const code = value.trim();
  if (!code) {
    throw new AppError(400, 'Code is required.');
  }
  if (!CODE_RE.test(code)) {
    throw new AppError(400, 'Code may contain only uppercase English letters and digits.');
  }
  return code;
}

function parseFormat(value) {
  if (!EVENT_FORMATS.includes(value)) {
    throw new AppError(400, 'Format must be Workshop or Competition.');
  }
  return value;
}

function parseCapacity(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > 30) {
    throw new AppError(400, 'Capacity must be a whole number from 1 to 30 entries.');
  }
  return value;
}

function parseFee(value) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 4500) {
    throw new AppError(400, 'Entry fee must be a whole number from PKR 0 to PKR 4,500.');
  }
  return value;
}

function validateWindow(openingAt, closingAt, festival) {
  if (openingAt.getTime() >= closingAt.getTime()) {
    throw new AppError(400, 'Opening time must be before closing time.');
  }
  const festivalStart = dateStringToStartDate(festival.firstDate);
  if (closingAt.getTime() >= festivalStart.getTime()) {
    throw new AppError(
      400,
      `Closing time must be strictly before 00:00 on the first festival date (${formatPakistanDate(festival.firstDate)}).`,
    );
  }
}

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

function competitionConstraintMessage() {
  return 'At most two published competitions with the same entry fee may have overlapping registration windows.';
}

async function assertCompetitionConstraint(candidate, excludeId) {
  if (candidate.format !== 'Competition') return;

  const query = {
    published: true,
    format: 'Competition',
    fee: candidate.fee,
  };
  if (excludeId) {
    query._id = { $ne: excludeId };
  }

  const others = await Event.find(query).lean();
  if (exceedsSameFeeCompetitionLimit(candidate, others)) {
    throw new AppError(409, competitionConstraintMessage());
  }
}

async function findOwnedEvent(user, rawCode, action) {
  const code = typeof rawCode === 'string' ? rawCode.trim() : '';
  if (!CODE_RE.test(code)) {
    throw new AppError(404, 'Event not found.');
  }

  const event = await Event.findOne({ code });
  if (!event) {
    throw new AppError(404, 'Event not found.');
  }
  if (String(event.owner) !== String(user._id)) {
    throw new AppError(403, `Only the event owner can ${action} this event.`);
  }
  return event;
}

export async function getOrganizerDashboard(user, profileId) {
  const festival = await requireFestivalConfig();
  const events = await Event.find({ owner: user._id }).lean();

  return {
    festival: toFestivalDto({ ...festival, profileId }),
    counts: countEventsByState(events, festival.clockAt),
  };
}

export function parseOwnedEventsQuery(rawQuery = {}) {
  const search = queryString(rawQuery.search, 'Search').trim();
  return { search };
}

export async function listOrganizerEvents(user, rawQuery, profileId) {
  const festival = await requireFestivalConfig();
  const { search } = parseOwnedEventsQuery(rawQuery);
  const owned = await Event.find({ owner: user._id }).lean();
  const counts = countEventsByState(owned, festival.clockAt);

  const needle = search.toLowerCase();
  const filtered = needle
    ? owned.filter(
        (event) =>
          String(event.title).toLowerCase().includes(needle) ||
          String(event.code).toLowerCase().includes(needle),
      )
    : owned;

  const sorted = [...filtered].sort((a, b) => {
    const closingDiff =
      new Date(a.closingAt).getTime() - new Date(b.closingAt).getTime();
    return closingDiff || compareCodeDesc(a.code, b.code);
  });

  return {
    items: sorted.map((event) => toOrganizerEventDto(event, festival.clockAt)),
    totalItems: sorted.length,
    search,
    counts,
    festival: toFestivalDto({ ...festival, profileId }),
  };
}

export async function getOrganizerEvent(user, rawCode, profileId) {
  const festival = await requireFestivalConfig();
  const event = await findOwnedEvent(user, rawCode, 'view');
  return {
    event: toOrganizerEventDto(event, festival.clockAt),
    festival: toFestivalDto({ ...festival, profileId }),
  };
}

export async function createOrganizerEvent(user, body) {
  const data = requireJsonObject(body);

  const code = parseCode(data.code);
  const title = requiredText(data.title, 'Title', { max: 200 });
  const description = requiredText(data.description, 'Description', { max: 5000 });
  const format = parseFormat(data.format);
  const capacity = parseCapacity(data.capacity);
  const fee = parseFee(data.fee);
  const openingAt = parsePakistanDateTime(data.openingAt, 'Opening time');
  const closingAt = parsePakistanDateTime(data.closingAt, 'Closing time');

  return withConstraintLock(async () => {
    const festival = await requireFestivalConfig();
    validateWindow(openingAt, closingAt, festival);

    const duplicate = await Event.findOne({ code }).lean();
    if (duplicate) {
      throw new AppError(409, 'An event with this code already exists.');
    }

    let event;
    try {
      event = await Event.create({
        code,
        title,
        description,
        format,
        capacity,
        fee,
        openingAt,
        closingAt,
        owner: user._id,
        published: false,
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(409, 'An event with this code already exists.');
      }
      throw error;
    }

    return {
      message: 'Event saved as a draft.',
      event: toOrganizerEventDto(event, festival.clockAt),
    };
  });
}

export async function updateOrganizerEvent(user, rawCode, body) {
  const data = requireJsonObject(body);
  const keys = Object.keys(data);
  if (keys.length === 0) {
    throw new AppError(400, 'Provide at least one field to update.');
  }

  return withConstraintLock(async () => {
    const festival = await requireFestivalConfig();
    const event = await findOwnedEvent(user, rawCode, 'edit');

    if (hasOwn(data, 'owner')) {
      throw new AppError(400, 'Event ownership cannot be changed.');
    }
    if (hasOwn(data, 'published')) {
      throw new AppError(400, 'Use Publish or Unpublish to change publication status.');
    }
    if (hasOwn(data, 'code')) {
      if (typeof data.code !== 'string' || data.code.trim() !== event.code) {
        throw new AppError(400, 'Event code cannot be changed.');
      }
    }

    const provided = keys.filter((key) => key !== 'code');
    if (provided.length === 0) {
      throw new AppError(400, 'Provide at least one field to update.');
    }
    const unknown = provided.filter((key) => !EVENT_INPUT_FIELDS.includes(key));
    if (unknown.length > 0) {
      throw new AppError(400, `Unknown event field: ${unknown[0]}.`);
    }

    const existingOpeningAt =
      event.openingAt instanceof Date ? event.openingAt : new Date(event.openingAt);
    const existingClosingAt =
      event.closingAt instanceof Date ? event.closingAt : new Date(event.closingAt);
    const clock = new Date(festival.clockAt);
    const hasOpened = clock.getTime() >= existingOpeningAt.getTime();

    // After a published event opens (Open or Closed), only title and
    // description remain editable. Drafts may always be rescheduled.
    if (event.published && hasOpened) {
      const restricted = provided.filter((key) => !['title', 'description'].includes(key));
      if (restricted.length > 0) {
        throw new AppError(
          409,
          'After a published event opens, only its title and description can be edited.',
        );
      }
    }

    const next = {
      title: event.title,
      description: event.description,
      format: event.format,
      capacity: event.capacity,
      fee: event.fee,
      openingAt: existingOpeningAt,
      closingAt: existingClosingAt,
    };

    if (hasOwn(data, 'title')) {
      next.title = requiredText(data.title, 'Title', { max: 200 });
    }
    if (hasOwn(data, 'description')) {
      next.description = requiredText(data.description, 'Description', { max: 5000 });
    }
    if (hasOwn(data, 'format')) {
      next.format = parseFormat(data.format);
    }
    if (hasOwn(data, 'capacity')) {
      next.capacity = parseCapacity(data.capacity);
    }
    if (hasOwn(data, 'fee')) {
      next.fee = parseFee(data.fee);
    }
    if (hasOwn(data, 'openingAt')) {
      next.openingAt = parsePakistanDateTime(data.openingAt, 'Opening time');
    }
    if (hasOwn(data, 'closingAt')) {
      next.closingAt = parsePakistanDateTime(data.closingAt, 'Closing time');
    }

    validateWindow(next.openingAt, next.closingAt, festival);

    const touchesWindow =
      hasOwn(data, 'format') ||
      hasOwn(data, 'fee') ||
      hasOwn(data, 'openingAt') ||
      hasOwn(data, 'closingAt');

    // Published records must remain within the assigned publication constraint
    // after every edit. Drafts do not participate until published.
    if (event.published && next.format === 'Competition' && touchesWindow) {
      await assertCompetitionConstraint(next, event._id);
    }

    // Apply only after every validation passed, so a rejected edit never alters
    // the stored record or any derived counts.
    event.title = next.title;
    event.description = next.description;
    event.format = next.format;
    event.capacity = next.capacity;
    event.fee = next.fee;
    event.openingAt = next.openingAt;
    event.closingAt = next.closingAt;
    await event.save();

    return {
      message: 'Event updated.',
      event: toOrganizerEventDto(event, festival.clockAt),
    };
  });
}

export async function publishOrganizerEvent(user, rawCode) {
  return withConstraintLock(async () => {
    const festival = await requireFestivalConfig();
    const event = await findOwnedEvent(user, rawCode, 'publish');

    if (event.published) {
      throw new AppError(409, 'Event is already published.');
    }

    const openingAt =
      event.openingAt instanceof Date ? event.openingAt : new Date(event.openingAt);
    const closingAt =
      event.closingAt instanceof Date ? event.closingAt : new Date(event.closingAt);
    if (new Date(festival.clockAt).getTime() >= openingAt.getTime()) {
      throw new AppError(409, 'Events can only be published before their opening time.');
    }

    // Defensive re-validation in case stored data or the festival changed.
    validateWindow(openingAt, closingAt, festival);

    if (event.format === 'Competition') {
      await assertCompetitionConstraint(
        {
          format: event.format,
          fee: event.fee,
          openingAt,
          closingAt,
        },
        event._id,
      );
    }

    event.published = true;
    await event.save();

    // The first successful publication permanently locks the festival dates.
    if (!festival.datesLocked) {
      await FestivalConfig.updateOne(
        { _id: FESTIVAL_CONFIG_ID, datesLocked: false },
        { $set: { datesLocked: true } },
      );
    }

    return {
      message: 'Event published.',
      event: toOrganizerEventDto(event, festival.clockAt),
    };
  });
}

export async function unpublishOrganizerEvent(user, rawCode) {
  return withConstraintLock(async () => {
    const festival = await requireFestivalConfig();
    const event = await findOwnedEvent(user, rawCode, 'unpublish');

    if (!event.published) {
      throw new AppError(409, 'Event is already a draft.');
    }

    const openingAt =
      event.openingAt instanceof Date ? event.openingAt : new Date(event.openingAt);
    if (new Date(festival.clockAt).getTime() >= openingAt.getTime()) {
      throw new AppError(409, 'Events can only be unpublished before their opening time.');
    }

    event.published = false;
    await event.save();

    return {
      message: 'Event unpublished.',
      event: toOrganizerEventDto(event, festival.clockAt),
    };
  });
}
