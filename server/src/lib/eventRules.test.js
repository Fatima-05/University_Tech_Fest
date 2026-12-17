import test from 'node:test';
import assert from 'node:assert/strict';

import {
  compareCodeDesc,
  countEventsByState,
  deriveState,
  exceedsSameFeeCompetitionLimit,
  filterPublicEvents,
  paginate,
  sortByClosingAscWithCodeDesc,
  sortPublicEvents,
  windowsOverlap,
} from './eventRules.js';

const clock = new Date('2026-12-20T10:00:00.000Z');

function makeEvent(overrides) {
  return {
    code: 'ABC1',
    title: 'Sample Event',
    format: 'Workshop',
    fee: 0,
    published: true,
    openingAt: new Date('2026-12-19T10:00:00.000Z'),
    closingAt: new Date('2026-12-21T10:00:00.000Z'),
    ...overrides,
  };
}

test('state boundaries are exact: opening inclusive, closing exclusive', () => {
  const opening = new Date('2026-12-20T10:00:00.000Z');
  const closing = new Date('2026-12-20T11:00:00.000Z');

  assert.equal(deriveState(makeEvent({ openingAt: opening, closingAt: closing }), opening), 'Open');
  assert.equal(
    deriveState(makeEvent({ openingAt: opening, closingAt: closing }), new Date(opening.getTime() - 60_000)),
    'Upcoming',
  );
  assert.equal(
    deriveState(makeEvent({ openingAt: opening, closingAt: closing }), new Date(closing.getTime() - 60_000)),
    'Open',
  );
  assert.equal(deriveState(makeEvent({ openingAt: opening, closingAt: closing }), closing), 'Closed');
  assert.equal(deriveState(makeEvent({ published: false }), clock), 'Draft');
});

test('codes compare as descending text, not numerically', () => {
  assert.deepEqual(['A10', 'A2', 'B1', 'A1'].sort(compareCodeDesc), ['B1', 'A2', 'A10', 'A1']);
  assert.ok(compareCodeDesc('A2', 'A10') < 0);
  assert.ok(compareCodeDesc('A10', 'A2') > 0);
  assert.equal(compareCodeDesc('X', 'X'), 0);
});

test('default catalog order groups Closed, Upcoming, Open then closing and code', () => {
  const events = [
    makeEvent({
      code: 'OPEN1',
      closingAt: new Date('2026-12-21T10:00:00.000Z'),
    }),
    makeEvent({
      code: 'UPC2',
      openingAt: new Date('2026-12-21T10:00:00.000Z'),
      closingAt: new Date('2026-12-23T10:00:00.000Z'),
    }),
    makeEvent({
      code: 'UPC1',
      openingAt: new Date('2026-12-21T10:00:00.000Z'),
      closingAt: new Date('2026-12-23T10:00:00.000Z'),
    }),
    makeEvent({
      code: 'CLSA',
      closingAt: new Date('2026-12-20T09:00:00.000Z'),
    }),
    makeEvent({
      code: 'CLS2',
      closingAt: new Date('2026-12-20T10:00:00.000Z'),
    }),
    makeEvent({
      code: 'CLS1',
      closingAt: new Date('2026-12-20T10:00:00.000Z'),
    }),
  ];

  assert.deepEqual(
    sortPublicEvents(events, clock, 'default').map((event) => event.code),
    ['CLSA', 'CLS2', 'CLS1', 'UPC2', 'UPC1', 'OPEN1'],
  );
});

test('explicit fee and closing sorts replace state grouping and tie on code descending', () => {
  const events = [
    makeEvent({ code: 'B', fee: 500, closingAt: new Date('2026-12-22T10:00:00.000Z') }),
    makeEvent({ code: 'A', fee: 500, closingAt: new Date('2026-12-21T10:00:00.000Z') }),
    makeEvent({ code: 'C', fee: 0, closingAt: new Date('2026-12-23T10:00:00.000Z') }),
    makeEvent({ code: 'D', fee: 4500, closingAt: new Date('2026-12-21T10:00:00.000Z') }),
  ];

  assert.deepEqual(
    sortPublicEvents(events, clock, 'fee_asc').map((event) => event.code),
    ['C', 'B', 'A', 'D'],
  );
  assert.deepEqual(
    sortPublicEvents(events, clock, 'fee_desc').map((event) => event.code),
    ['D', 'B', 'A', 'C'],
  );
  assert.deepEqual(
    sortPublicEvents(events, clock, 'closing_asc').map((event) => event.code),
    ['D', 'A', 'B', 'C'],
  );
  assert.deepEqual(
    sortPublicEvents(events, clock, 'closing_desc').map((event) => event.code),
    ['C', 'B', 'D', 'A'],
  );
});

test('home deadlines sort by closing ascending and code descending', () => {
  const events = [
    makeEvent({ code: 'LATE', closingAt: new Date('2026-12-22T10:00:00.000Z') }),
    makeEvent({ code: 'B1', closingAt: new Date('2026-12-21T10:00:00.000Z') }),
    makeEvent({ code: 'A9', closingAt: new Date('2026-12-21T10:00:00.000Z') }),
  ];
  assert.deepEqual(
    sortByClosingAscWithCodeDesc(events).map((event) => event.code),
    ['B1', 'A9', 'LATE'],
  );
});

test('search is trimmed, case-insensitive, literal title substring and combines with filters', () => {
  const events = [
    makeEvent({
      code: 'W1',
      title: '  Web App Build-Off',
      format: 'Competition',
      openingAt: new Date('2026-12-19T10:00:00.000Z'),
      closingAt: new Date('2026-12-21T10:00:00.000Z'),
    }),
    makeEvent({
      code: 'W2',
      title: 'Robotics Lab',
      format: 'Workshop',
      openingAt: new Date('2026-12-21T10:00:00.000Z'),
      closingAt: new Date('2026-12-23T10:00:00.000Z'),
    }),
    makeEvent({
      code: 'W3',
      title: 'Regex (.*) Basics',
      format: 'Workshop',
      openingAt: new Date('2026-12-19T10:00:00.000Z'),
      closingAt: new Date('2026-12-21T08:00:00.000Z'),
    }),
  ];

  assert.deepEqual(
    filterPublicEvents(events, clock, { search: '  wEb  ' }).map((event) => event.code),
    ['W1'],
  );
  assert.deepEqual(
    filterPublicEvents(events, clock, { search: '.*' }).map((event) => event.code),
    ['W3'],
  );
  assert.deepEqual(
    filterPublicEvents(events, clock, { format: 'Workshop', state: 'Upcoming' }).map(
      (event) => event.code,
    ),
    ['W2'],
  );
  assert.deepEqual(
    filterPublicEvents(events, clock, { search: 'lab', format: 'Competition' }).map(
      (event) => event.code,
    ),
    [],
  );
  assert.deepEqual(
    filterPublicEvents(events, clock, { search: '   ' }).map((event) => event.code),
    ['W1', 'W2', 'W3'],
  );
});

test('pagination slices without losing the total count', () => {
  const items = Array.from({ length: 11 }, (_, index) => index + 1);
  const first = paginate(items, 1, 6);
  assert.equal(first.totalItems, 11);
  assert.equal(first.totalPages, 2);
  assert.deepEqual(first.items, [1, 2, 3, 4, 5, 6]);

  const second = paginate(items, 2, 6);
  assert.deepEqual(second.items, [7, 8, 9, 10, 11]);

  const empty = paginate([], 1, 6);
  assert.equal(empty.totalItems, 0);
  assert.equal(empty.totalPages, 0);
  assert.deepEqual(empty.items, []);
});

test('same-fee competition limit uses half-open windows and allows exactly two', () => {
  const at = (hour) => new Date(`2026-12-20T${String(hour).padStart(2, '0')}:00:00.000Z`);
  const event = (code, openingHour, closingHour) => ({
    code,
    openingAt: at(openingHour),
    closingAt: at(closingHour),
  });

  const candidate = event('C', 10, 12);
  assert.equal(windowsOverlap(candidate, event('A', 10, 12)), true);
  assert.equal(windowsOverlap(candidate, event('B', 12, 14)), false);
  assert.equal(windowsOverlap(candidate, event('D', 8, 10)), false);

  // One other overlapping window: candidate makes two, allowed.
  assert.equal(exceedsSameFeeCompetitionLimit(candidate, [event('A', 10, 12)]), false);
  // Two others both overlapping candidate at once: three concurrent, rejected.
  assert.equal(
    exceedsSameFeeCompetitionLimit(candidate, [event('A', 8, 11), event('B', 9, 12)]),
    true,
  );
  // Two others that only touch each other never exceed two with candidate.
  assert.equal(
    exceedsSameFeeCompetitionLimit(candidate, [event('A', 8, 11), event('B', 11, 14)]),
    false,
  );
  // Windows touching at endpoints are not concurrent.
  assert.equal(
    exceedsSameFeeCompetitionLimit(candidate, [event('A', 8, 10), event('B', 12, 14)]),
    false,
  );
  assert.equal(
    exceedsSameFeeCompetitionLimit(candidate, [event('A', 8, 11), event('B', 11, 14)]),
    false,
  );
});

test('event state counts include drafts and all public states', () => {
  const events = [
    makeEvent({ published: false }),
    makeEvent({ code: 'CLOSED', closingAt: new Date('2026-12-20T09:00:00.000Z') }),
    makeEvent({
      code: 'UPCOMING',
      openingAt: new Date('2026-12-21T10:00:00.000Z'),
      closingAt: new Date('2026-12-22T10:00:00.000Z'),
    }),
    makeEvent({ code: 'OPEN', openingAt: new Date('2026-12-19T10:00:00.000Z'), closingAt: new Date('2026-12-21T10:00:00.000Z') }),
  ];
  assert.deepEqual(countEventsByState(events, clock), {
    Draft: 1,
    Closed: 1,
    Upcoming: 1,
    Open: 1,
    total: 4,
  });
});
