import test from 'node:test';
import assert from 'node:assert/strict';

import {
  addDaysToDateString,
  dateStringToStartDate,
  formatFestivalDates,
  formatPakistanDate,
  formatPakistanDateTime,
  getFestivalLastDate,
  parseDateOnly,
  parsePakistanDateTime,
  toPakistanDateString,
  toPakistanInputValue,
} from './time.js';

test('Pakistan local date-time input converts to the correct UTC instant', () => {
  const date = parsePakistanDateTime('2026-12-20T10:00');
  assert.equal(date.toISOString(), '2026-12-20T05:00:00.000Z');
  assert.equal(toPakistanInputValue(date), '2026-12-20T10:00');
  assert.equal(formatPakistanDateTime(date), '20 Dec 2026, 10:00 PKT');
});

test('date-time input handles the Pakistan midnight boundary', () => {
  const date = parsePakistanDateTime('2027-01-01T00:00');
  assert.equal(date.toISOString(), '2026-12-31T19:00:00.000Z');
  assert.equal(toPakistanDateString(date), '2027-01-01');
});

test('ISO inputs with explicit offsets and Z are accepted at whole minutes', () => {
  assert.equal(
    parsePakistanDateTime('2026-12-20T05:00:00Z').toISOString(),
    '2026-12-20T05:00:00.000Z',
  );
  assert.equal(
    parsePakistanDateTime('2026-12-20T10:00:00+05:00').toISOString(),
    '2026-12-20T05:00:00.000Z',
  );
  assert.equal(
    parsePakistanDateTime('2026-12-20T00:00:00Z').toISOString(),
    '2026-12-20T00:00:00.000Z',
  );
});

test('date-time parser rejects sub-minute precision and invalid values', () => {
  assert.throws(() => parsePakistanDateTime('2026-12-20T10:00:30'), /one-minute/);
  assert.throws(() => parsePakistanDateTime('2026-12-20T10:00:00.500Z'), /one-minute/);
  assert.throws(() => parsePakistanDateTime('2026-02-30T10:00'), /calendar date/);
  assert.throws(() => parsePakistanDateTime('2026-12-20T24:00'), /valid time/);
  assert.throws(() => parsePakistanDateTime('2026-12-20 10:00'), /valid date and time/);
  assert.throws(() => parsePakistanDateTime('not a date'), /valid date and time/);
  assert.throws(() => parsePakistanDateTime(''), /required/);
});

test('date-only parsing is strict and rejects rolled-over calendar dates', () => {
  assert.equal(parseDateOnly('2028-02-29'), '2028-02-29');
  assert.throws(() => parseDateOnly('2027-02-29'), /calendar date/);
  assert.throws(() => parseDateOnly('2026-13-01'), /calendar date/);
  assert.throws(() => parseDateOnly('2026-1-1'), /YYYY-MM-DD/);
});

test('festival spans three consecutive calendar days across month and year ends', () => {
  assert.equal(getFestivalLastDate('2026-12-30'), '2027-01-01');
  assert.equal(getFestivalLastDate('2028-02-28'), '2028-03-01');
  assert.equal(addDaysToDateString('2026-12-31', 1), '2027-01-01');
  assert.equal(formatPakistanDate('2027-01-01'), '1 Jan 2027');
  assert.equal(formatFestivalDates('2026-12-18'), '18–20 Dec 2026');
  assert.equal(formatFestivalDates('2026-12-30'), '30 Dec 2026 – 1 Jan 2027');
  assert.equal(formatFestivalDates('2028-02-28'), '28 Feb – 1 Mar 2028');
});

test('midnight on the first festival date is interpreted in Pakistan time', () => {
  const start = dateStringToStartDate('2026-12-20');
  assert.equal(start.toISOString(), '2026-12-19T19:00:00.000Z');
  assert.equal(toPakistanInputValue(start), '2026-12-20T00:00');
});
