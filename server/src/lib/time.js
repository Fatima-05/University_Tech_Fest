import { AppError } from './errors.js';

/**
 * Time helpers for Pakistan Standard Time (Asia/Karachi).
 *
 * Pakistan has observed UTC+05:00 year-round since 2009, so a fixed offset is
 * exact for this application and avoids relying on the server's or browser's
 * local timezone database. Stored instants are UTC Dates normalized to whole
 * minutes; all input and display values use Pakistan time.
 */

export const PKT_OFFSET_MINUTES = 5 * 60;
export const MINUTE_MS = 60_000;
export const DAY_MS = 86_400_000;
export const TIMEZONE_NAME = 'Asia/Karachi';

const MONTHS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOCAL_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/;
const OFFSET_DATETIME_RE =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})$/;

function pad(value, length = 2) {
  return String(value).padStart(length, '0');
}

function isValidDateParts(year, month, day) {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }
  if (year < 1000 || year > 9999) return false;
  if (month < 1 || month > 12) return false;
  if (day < 1) return false;
  // Day 0 of the following month is the last day of `month`.
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day <= daysInMonth;
}

function isValidClockParts(hour, minute, second) {
  if (hour < 0 || hour > 23) return false;
  if (minute < 0 || minute > 59) return false;
  if (second < 0 || second > 59) return false;
  return true;
}

/**
 * Validate and normalize a Pakistan calendar date string (YYYY-MM-DD).
 */
export function parseDateOnly(value, label = 'Date') {
  if (typeof value !== 'string') {
    throw new AppError(400, `${label} must be a valid date in YYYY-MM-DD format.`);
  }
  const trimmed = value.trim();
  const match = DATE_ONLY_RE.exec(trimmed);
  if (!match) {
    throw new AppError(400, `${label} must be a valid date in YYYY-MM-DD format.`);
  }
  const [, y, m, d] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  if (!isValidDateParts(year, month, day)) {
    throw new AppError(400, `${label} must be a valid calendar date.`);
  }
  return `${y}-${m}-${d}`;
}

/**
 * Convert YYYY-MM-DD to the UTC instant of 00:00 Pakistan time on that date.
 */
export function dateStringToStartDate(dateString) {
  const normalized = parseDateOnly(dateString);
  const [y, m, d] = normalized.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0) - PKT_OFFSET_MINUTES * MINUTE_MS);
}

/**
 * Convert a Date (any instant) to the YYYY-MM-DD calendar date in Pakistan.
 */
export function toPakistanDateString(date) {
  const shifted = new Date(date.getTime() + PKT_OFFSET_MINUTES * MINUTE_MS);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}`;
}

/**
 * Add calendar days to a YYYY-MM-DD date string (Pakistan calendar).
 */
export function addDaysToDateString(dateString, days) {
  const normalized = parseDateOnly(dateString);
  const [y, m, d] = normalized.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + days));
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}`;
}

/**
 * The festival spans three consecutive calendar days, starting on firstDate.
 */
export function getFestivalLastDate(firstDate) {
  return addDaysToDateString(firstDate, 2);
}

/**
 * Parse an API/UI date-time into a UTC Date, normalized to one-minute precision.
 *
 * Accepted forms:
 *  - "YYYY-MM-DDTHH:mm" (also with ":00" seconds): interpreted as Pakistan time.
 *  - ISO-8601 strings with an explicit offset or "Z", e.g. 2026-01-01T10:00:00Z.
 *
 * Seconds and milliseconds are accepted only when zero; the application never
 * stores sub-minute precision.
 */
export function parsePakistanDateTime(value, label = 'Date and time') {
  if (typeof value !== 'string') {
    throw new AppError(400, `${label} must be a valid date and time.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new AppError(400, `${label} is required.`);
  }

  const localMatch = LOCAL_DATETIME_RE.exec(trimmed);
  if (localMatch) {
    const [, y, m, d, hh, mm, ss] = localMatch;
    const year = Number(y);
    const month = Number(m);
    const day = Number(d);
    const hour = Number(hh);
    const minute = Number(mm);
    const second = ss === undefined ? 0 : Number(ss);
    if (!isValidDateParts(year, month, day)) {
      throw new AppError(400, `${label} must be a valid calendar date.`);
    }
    if (!isValidClockParts(hour, minute, second)) {
      throw new AppError(400, `${label} must be a valid time.`);
    }
    if (second !== 0) {
      throw new AppError(400, `${label} must use one-minute precision.`);
    }
    return new Date(
      Date.UTC(year, month - 1, day, hour, minute) - PKT_OFFSET_MINUTES * MINUTE_MS,
    );
  }

  const offsetMatch = OFFSET_DATETIME_RE.exec(trimmed);
  if (offsetMatch) {
    const [, y, m, d, hh, mm, ss, fraction] = offsetMatch;
    const second = ss === undefined ? 0 : Number(ss);
    if (!isValidDateParts(Number(y), Number(m), Number(d))) {
      throw new AppError(400, `${label} must be a valid calendar date.`);
    }
    if (!isValidClockParts(Number(hh), Number(mm), second)) {
      throw new AppError(400, `${label} must be a valid time.`);
    }
    if (second !== 0 || (fraction !== undefined && !/^0+$/.test(fraction))) {
      throw new AppError(400, `${label} must use one-minute precision.`);
    }
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      throw new AppError(400, `${label} must be a valid date and time.`);
    }
    return parsed;
  }

  throw new AppError(
    400,
    `${label} must be a valid date and time (for example 2026-12-20T10:00).`,
  );
}

/**
 * Format a UTC Date as a value for an HTML datetime-local input in Pakistan time.
 */
export function toPakistanInputValue(date) {
  const shifted = new Date(date.getTime() + PKT_OFFSET_MINUTES * MINUTE_MS);
  return `${pad(shifted.getUTCFullYear(), 4)}-${pad(shifted.getUTCMonth() + 1)}-${pad(
    shifted.getUTCDate(),
  )}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
}

/**
 * Format a stored instant for display, e.g. "20 Dec 2026, 14:05 PKT".
 */
export function formatPakistanDateTime(date) {
  const shifted = new Date(date.getTime() + PKT_OFFSET_MINUTES * MINUTE_MS);
  const day = pad(shifted.getUTCDate());
  const month = MONTHS_SHORT[shifted.getUTCMonth()];
  const year = shifted.getUTCFullYear();
  const hour = pad(shifted.getUTCHours());
  const minute = pad(shifted.getUTCMinutes());
  return `${day} ${month} ${year}, ${hour}:${minute} PKT`;
}

/**
 * Format a YYYY-MM-DD date for display, e.g. "20 Dec 2026".
 */
export function formatPakistanDate(dateString) {
  const normalized = parseDateOnly(dateString);
  const [y, m, d] = normalized.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[m - 1]} ${pad(y, 4)}`;
}

/**
 * Human-friendly three-day festival range, handling month and year boundaries.
 */
export function formatFestivalDates(firstDate) {
  const lastDate = getFestivalLastDate(firstDate);
  const [y1, m1, d1] = firstDate.split('-').map(Number);
  const [y2, m2, d2] = lastDate.split('-').map(Number);
  const firstMonth = MONTHS_SHORT[m1 - 1];
  const lastMonth = MONTHS_SHORT[m2 - 1];

  if (y1 === y2 && m1 === m2) {
    return `${d1}–${d2} ${firstMonth} ${y1}`;
  }
  if (y1 === y2) {
    return `${d1} ${firstMonth} – ${d2} ${lastMonth} ${y1}`;
  }
  return `${d1} ${firstMonth} ${y1} – ${d2} ${lastMonth} ${y2}`;
}

/**
 * Truncate a Date down to its minute.
 */
export function roundToMinute(date = new Date()) {
  return new Date(Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS);
}

export function addMinutes(date, minutes) {
  return new Date(date.getTime() + minutes * MINUTE_MS);
}

export function addDays(date, days) {
  return new Date(date.getTime() + days * DAY_MS);
}

export function isMinuteAligned(date) {
  return date.getMilliseconds() === 0 && date.getSeconds() === 0;
}
