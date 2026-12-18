import { Event } from '../models/Event.js';
import { User, USER_ROLES } from '../models/User.js';
import { FestivalConfig, FESTIVAL_CONFIG_ID } from '../models/FestivalConfig.js';
import { AppError } from '../lib/errors.js';
import { compareCodeDesc, countEventsByState } from '../lib/eventRules.js';
import { dateStringToStartDate, parseDateOnly, parsePakistanDateTime } from '../lib/time.js';
import {
  normalizeEmail,
  queryString,
  requireJsonObject,
  requiredText,
  validatePassword,
} from '../lib/validation.js';
import { hashPassword } from './authService.js';
import { withConstraintLock } from './constraintLock.js';
import { toAdminEventRow, toFestivalDto, toUserDto } from './dto.js';
import { requireFestivalConfig } from './festivalService.js';
import { applyClockExpiries } from './registrationService.js';
import { expireInvitationsForClosedEvents } from './teamService.js';

const ADMIN_CREATABLE_ROLES = Object.freeze(['organizer', 'judge']);

function hasOwn(object, key) {
  return Object.prototype.hasOwnProperty.call(object, key);
}

export function countAccountsByRole(users) {
  const totals = { participant: 0, organizer: 0, judge: 0, admin: 0, total: users.length };
  for (const user of users) {
    if (Object.prototype.hasOwnProperty.call(totals, user.role)) {
      totals[user.role] += 1;
    }
  }
  return totals;
}

export async function getAdminDashboard(profileId) {
  const festival = await requireFestivalConfig();
  const [users, events] = await Promise.all([
    User.find({}, 'role').lean(),
    Event.find({}).populate('owner', 'name').lean(),
  ]);

  const accountTotals = countAccountsByRole(users);
  const eventTotals = countEventsByState(events, festival.clockAt);
  const drafts = events
    .filter((event) => !event.published)
    .sort((a, b) => {
      const closingDiff =
        new Date(a.closingAt).getTime() - new Date(b.closingAt).getTime();
      return closingDiff || compareCodeDesc(a.code, b.code);
    })
    .map((event) =>
      toAdminEventRow(
        event,
        festival.clockAt,
        event.owner && typeof event.owner === 'object' ? event.owner.name : null,
      ),
    );

  return {
    festival: toFestivalDto({ ...festival, profileId }),
    accountTotals,
    eventTotals,
    drafts,
  };
}

export async function updateFestivalSettings(body, profileId) {
  return withConstraintLock(async () => {
    const data = requireJsonObject(body);
    const config = await requireFestivalConfig();

    if (hasOwn(data, 'clockAt')) {
      throw new AppError(400, 'Use Advance Clock to move the festival clock forward.');
    }

    const keys = Object.keys(data);
    if (keys.length === 0) {
      throw new AppError(400, 'Provide a title or first date to update.');
    }
    const unknown = keys.filter((key) => !['title', 'firstDate'].includes(key));
    if (unknown.length > 0) {
      throw new AppError(400, `Unknown festival field: ${unknown[0]}.`);
    }

    let nextTitle = config.title;
    let nextFirstDate = config.firstDate;

    if (hasOwn(data, 'title')) {
      nextTitle = requiredText(data.title, 'Festival title', { max: 120 });
    }

    let dateChanged = false;
    if (hasOwn(data, 'firstDate')) {
      nextFirstDate = parseDateOnly(data.firstDate, 'Festival first date');
      dateChanged = nextFirstDate !== config.firstDate;
    }

    if (dateChanged) {
      if (config.datesLocked) {
        throw new AppError(
          409,
          'Festival dates are locked after the first publication.',
        );
      }
      const nextMidnight = dateStringToStartDate(nextFirstDate);
      const conflicting = await Event.findOne({
        closingAt: { $gte: nextMidnight },
      })
        .select('code closingAt')
        .lean();
      if (conflicting) {
        throw new AppError(
          409,
          `Cannot move the festival first date because event ${conflicting.code} would close at or after the festival starts.`,
        );
      }
    }

    const updated = await FestivalConfig.findByIdAndUpdate(
      FESTIVAL_CONFIG_ID,
      { $set: { title: nextTitle, firstDate: nextFirstDate } },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    return {
      message: 'Festival settings updated.',
      festival: toFestivalDto({ ...updated, profileId }),
    };
  });
}

export async function advanceFestivalClock(body, profileId) {
  return withConstraintLock(async () => {
    const data = requireJsonObject(body);
    if (!hasOwn(data, 'clockAt')) {
      throw new AppError(400, 'Festival clock is required.');
    }
    const nextClock = parsePakistanDateTime(data.clockAt, 'Festival clock');
    const config = await requireFestivalConfig();
    const currentClock =
      config.clockAt instanceof Date ? config.clockAt : new Date(config.clockAt);

    if (nextClock.getTime() <= currentClock.getTime()) {
      throw new AppError(
        409,
        'The festival clock can only move forward to a later date and time.',
      );
    }

    const updated = await FestivalConfig.findByIdAndUpdate(
      FESTIVAL_CONFIG_ID,
      { $set: { clockAt: nextClock } },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    // Every closing time crossed by this advance expires pending invitations
    // and waiting-list entries (unlocking waiting teams) while leaving all
    // confirmations standing.
    await expireInvitationsForClosedEvents(nextClock);
    await applyClockExpiries(nextClock);

    return {
      message: 'Festival clock advanced.',
      festival: toFestivalDto({ ...updated, profileId }),
    };
  });
}

export function parseAdminUsersQuery(rawQuery = {}) {
  const search = queryString(rawQuery.search, 'Search').trim();
  const role = queryString(rawQuery.role, 'Role').trim();
  if (role && !USER_ROLES.includes(role)) {
    throw new AppError(400, 'Role must be participant, organizer, judge or admin.');
  }
  return { search, role };
}

export async function listAdminUsers(rawQuery) {
  const { search, role } = parseAdminUsersQuery(rawQuery);
  const users = await User.find({}).sort({ createdAt: 1, email: 1 }).lean();
  const accountTotals = countAccountsByRole(users);
  const needle = search.toLowerCase();

  const filtered = users.filter((user) => {
    if (role && user.role !== role) return false;
    if (!needle) return true;
    return (
      String(user.name).toLowerCase().includes(needle) ||
      String(user.email).toLowerCase().includes(needle)
    );
  });

  return {
    users: filtered.map(toUserDto),
    totalItems: filtered.length,
    accountTotals,
    filters: { search, role },
  };
}

export async function createAdminUser(body) {
  const data = requireJsonObject(body);
  const role = typeof data.role === 'string' ? data.role.trim() : '';
  if (!ADMIN_CREATABLE_ROLES.includes(role)) {
    throw new AppError(
      400,
      'Administrators can create organizer and judge accounts only.',
    );
  }

  const name = requiredText(data.name, 'Name', { max: 100 });
  const email = normalizeEmail(data.email);
  const password = validatePassword(data.password);

  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new AppError(409, 'An account with this email already exists.');
  }

  const passwordHash = await hashPassword(password);
  let user;
  try {
    user = await User.create({ name, email, passwordHash, role });
  } catch (error) {
    if (error?.code === 11000) {
      throw new AppError(409, 'An account with this email already exists.');
    }
    throw error;
  }

  return {
    message: `${role === 'organizer' ? 'Organizer' : 'Judge'} account created.`,
    user: toUserDto(user),
  };
}
