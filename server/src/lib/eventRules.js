import { AppError } from './errors.js';

export const EVENT_FORMATS = Object.freeze(['Workshop', 'Competition']);
export const PUBLIC_STATES = Object.freeze(['Closed', 'Upcoming', 'Open']);
export const SORT_OPTIONS = Object.freeze([
  'default',
  'fee_asc',
  'fee_desc',
  'closing_asc',
  'closing_desc',
]);
export const PAGE_SIZE = 6;

/** Default public catalog state grouping: Closed, then Upcoming, then Open. */
const STATE_RANK = Object.freeze({ Closed: 0, Upcoming: 1, Open: 2 });

function timeOf(value) {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/**
 * Derive the registration state of an event from the stored festival clock.
 *
 * - Drafts are never published and have no public registration state.
 * - Published events are Upcoming before opening, Open from opening (inclusive)
 *   until closing (exclusive), and Closed from closing (inclusive) onward.
 */
export function deriveState(event, clockAt) {
  if (!event.published) return 'Draft';
  const clock = timeOf(clockAt);
  const opening = timeOf(event.openingAt);
  const closing = timeOf(event.closingAt);
  if (clock < opening) return 'Upcoming';
  if (clock < closing) return 'Open';
  return 'Closed';
}

/**
 * Count events by derived state, including drafts. All four keys are always
 * present so dashboards can render stable totals.
 */
export function countEventsByState(events, clockAt) {
  const counts = { Draft: 0, Closed: 0, Upcoming: 0, Open: 0, total: events.length };
  for (const event of events) {
    const state = deriveState(event, clockAt);
    counts[state] = (counts[state] ?? 0) + 1;
  }
  return counts;
}

/**
 * Half-open registration windows [opening, closing): touching endpoints do
 * not overlap. Windows that meet exactly at a closing time are therefore
 * allowed.
 */
export function windowsOverlap(a, b) {
  const aStart = timeOf(a.openingAt);
  const aEnd = timeOf(a.closingAt);
  const bStart = timeOf(b.openingAt);
  const bEnd = timeOf(b.closingAt);
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Assigned publication constraint: among published competitions with the same
 * entry fee, at most two registration windows may be open at any instant
 * across the whole calendar.
 *
 * `candidate` is the event being published/edited; `others` must contain only
 * other published competitions with the same fee. We sweep all window edges
 * (ends before starts at equal timestamps) and reject when concurrency > 2.
 */
export function exceedsSameFeeCompetitionLimit(candidate, others = [], limit = 2) {
  const points = [];
  for (const event of [candidate, ...others]) {
    const start = timeOf(event.openingAt);
    const end = timeOf(event.closingAt);
    if (!(start < end)) continue;
    points.push([start, 1], [end, -1]);
  }
  // At the same instant, process endings (-1) before beginnings (+1) so
  // windows that meet exactly at an endpoint do not count as overlapping.
  points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let active = 0;
  for (const [, delta] of points) {
    active += delta;
    if (active > limit) return true;
  }
  return false;
}

/**
 * Code descending, compared as plain text (not numerically, not locale-aware).
 * Returns a negative number when `b` should come before `a`.
 */
export function compareCodeDesc(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  if (left === right) return 0;
  return left < right ? 1 : -1;
}

function compareClosingAsc(a, b) {
  return timeOf(a.closingAt) - timeOf(b.closingAt);
}

/**
 * Sort published events for the public catalog.
 *
 * The default grouping is Closed -> Upcoming -> Open, earliest closing first,
 * then code descending. Any explicit fee or closing sort replaces the state
 * grouping entirely, with ties still broken by code descending.
 */
export function sortPublicEvents(events, clockAt, sort = 'default') {
  if (!SORT_OPTIONS.includes(sort)) {
    throw new AppError(400, 'Invalid sort option.');
  }
  const list = [...events];

  switch (sort) {
    case 'fee_asc':
      list.sort((a, b) => a.fee - b.fee || compareCodeDesc(a.code, b.code));
      break;
    case 'fee_desc':
      list.sort((a, b) => b.fee - a.fee || compareCodeDesc(a.code, b.code));
      break;
    case 'closing_asc':
      list.sort((a, b) => compareClosingAsc(a, b) || compareCodeDesc(a.code, b.code));
      break;
    case 'closing_desc':
      list.sort((a, b) => compareClosingAsc(b, a) || compareCodeDesc(a.code, b.code));
      break;
    case 'default':
    default:
      list.sort((a, b) => {
        const rankA = STATE_RANK[deriveState(a, clockAt)] ?? 99;
        const rankB = STATE_RANK[deriveState(b, clockAt)] ?? 99;
        return rankA - rankB || compareClosingAsc(a, b) || compareCodeDesc(a.code, b.code);
      });
      break;
  }

  return list;
}

/**
 * Home deadline order: earliest closing first, ties broken by code descending.
 */
export function sortByClosingAscWithCodeDesc(events) {
  return [...events].sort(
    (a, b) => compareClosingAsc(a, b) || compareCodeDesc(a.code, b.code),
  );
}

function normalizedSearch(search) {
  return String(search ?? '').trim().toLowerCase();
}

/**
 * Apply public search + format + state filters together.
 * Search is a literal, case-insensitive substring match on the event title.
 */
export function filterPublicEvents(events, clockAt, { search = '', format = '', state = '' } = {}) {
  const needle = normalizedSearch(search);
  return events.filter((event) => {
    if (needle && !String(event.title).toLowerCase().includes(needle)) return false;
    if (format && event.format !== format) return false;
    if (state && deriveState(event, clockAt) !== state) return false;
    return true;
  });
}

export function paginate(items, page, pageSize = PAGE_SIZE) {
  const totalItems = items.length;
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / pageSize);
  const start = (page - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    totalItems,
    page,
    pageSize,
    totalPages,
  };
}
