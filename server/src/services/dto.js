import {
  TIMEZONE_NAME,
  formatFestivalDates,
  formatPakistanDateTime,
  formatPakistanDate,
  getFestivalLastDate,
  parseDateOnly,
  toPakistanInputValue,
} from '../lib/time.js';
import { deriveState } from '../lib/eventRules.js';

export function toUserDto(user) {
  const id = user._id ? String(user._id) : String(user.id);
  return {
    id,
    name: user.name,
    email: user.email,
    role: user.role,
    university: user.university ?? null,
    academicDivision: user.academicDivision ?? null,
  };
}

export function toFestivalDto(config) {
  const firstDate = parseDateOnly(config.firstDate, 'Festival first date');
  const lastDate = getFestivalLastDate(firstDate);
  const clock = config.clockAt instanceof Date ? config.clockAt : new Date(config.clockAt);

  return {
    title: config.title,
    profileId: config.profileId,
    firstDate,
    lastDate,
    firstDateLabel: formatPakistanDate(firstDate),
    lastDateLabel: formatPakistanDate(lastDate),
    festivalDatesLabel: formatFestivalDates(firstDate),
    clockAt: clock.toISOString(),
    clockLocal: toPakistanInputValue(clock),
    clockLabel: formatPakistanDateTime(clock),
    timezone: TIMEZONE_NAME,
    datesLocked: Boolean(config.datesLocked),
  };
}

/**
 * Public summary of an event. State is always derived from the stored clock.
 */
export function toEventSummary(event, clockAt) {
  const state = deriveState(event, clockAt);
  const openingAt = event.openingAt instanceof Date ? event.openingAt : new Date(event.openingAt);
  const closingAt = event.closingAt instanceof Date ? event.closingAt : new Date(event.closingAt);

  return {
    code: event.code,
    title: event.title,
    format: event.format,
    capacity: event.capacity,
    fee: event.fee,
    published: Boolean(event.published),
    state,
    openingAt: openingAt.toISOString(),
    closingAt: closingAt.toISOString(),
    openingLabel: formatPakistanDateTime(openingAt),
    closingLabel: formatPakistanDateTime(closingAt),
    detailsPath: `/events/${event.code}`,
  };
}

export function toEventDetails(event, clockAt, organizerName) {
  const summary = toEventSummary(event, clockAt);
  const openingAt = event.openingAt instanceof Date ? event.openingAt : new Date(event.openingAt);
  const closingAt = event.closingAt instanceof Date ? event.closingAt : new Date(event.closingAt);

  return {
    ...summary,
    description: event.description,
    organizerName,
    // Labels reused by the details view for the dedicated fields.
    openingTimeLabel: formatPakistanDateTime(openingAt),
    closingTimeLabel: formatPakistanDateTime(closingAt),
    registrationState: summary.state,
  };
}
