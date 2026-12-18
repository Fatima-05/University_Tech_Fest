import { deriveState } from './eventRules.js';

export const MAX_CONFIRMED_ENTRIES = 5;
export const MAX_TEAM_MEMBERS = 5;
export const MIN_TEAM_MEMBERS = 3;

export const DIVISION_RANK = Object.freeze({ A: 1, B: 2, C: 3 });

export function isActiveEntry(entry) {
  return Boolean(entry?.active) && ['confirmed', 'waiting'].includes(entry?.status);
}

export function isEventOpen(event, clockAt) {
  return deriveState(event, clockAt) === 'Open';
}

export function isCompetition(event) {
  return event?.format === 'Competition';
}

export function isWorkshop(event) {
  return event?.format === 'Workshop';
}

function timeOf(value) {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

function codeText(value) {
  return String(value ?? '');
}

/**
 * Ascending event code, compared as plain text (not locale-aware).
 */
export function compareCodeAsc(a, b) {
  const left = codeText(a);
  const right = codeText(b);
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/**
 * Event settlement precedence: earliest closing first, then ascending code as
 * text.
 */
export function compareEventPrecedence(a, b) {
  return timeOf(a.closingAt) - timeOf(b.closingAt) || compareCodeAsc(a.code, b.code);
}

/**
 * Waiting-list precedence inside one event:
 *   division C -> B -> A, then earlier submission, then the stored sequence
 *   (which resolves requests recorded in the same festival minute).
 */
export function compareQueueEntries(a, b) {
  const divisionDiff = (DIVISION_RANK[b.division] ?? 0) - (DIVISION_RANK[a.division] ?? 0);
  if (divisionDiff !== 0) return divisionDiff;

  const submittedDiff = timeOf(a.submittedAt) - timeOf(b.submittedAt);
  if (submittedDiff !== 0) return submittedDiff;

  const sequenceDiff = Number(a.queueSeq ?? 0) - Number(b.queueSeq ?? 0);
  if (sequenceDiff !== 0) return sequenceDiff;

  return codeText(a._id) < codeText(b._id) ? -1 : codeText(a._id) > codeText(b._id) ? 1 : 0;
}

export function sortQueueEntries(entries) {
  return [...entries].sort(compareQueueEntries);
}

export function blockersForEntry(entry, confirmedCounts, otherActiveEntries = []) {
  const blockers = [];
  for (const member of entry.roster ?? []) {
    const userId = String(member.user);
    const confirmedCount = confirmedCounts.get(userId) ?? 0;
    const activeElsewhere = otherActiveEntries.some(
      (other) =>
        String(other._id) !== String(entry._id) &&
        (other.roster ?? []).some((otherMember) => String(otherMember.user) === userId),
    );
    if (confirmedCount >= MAX_CONFIRMED_ENTRIES) {
      blockers.push({
        userId,
        name: member.name,
        email: member.email,
        confirmedCount,
        reason: 'allowance',
        message: `${member.name} already has ${MAX_CONFIRMED_ENTRIES} confirmed entries.`,
      });
    }
    if (activeElsewhere) {
      blockers.push({
        userId,
        name: member.name,
        email: member.email,
        confirmedCount,
        reason: 'duplicate-active-entry',
        message: `${member.name} already has another active entry in this event.`,
      });
    }
  }
  return blockers;
}
