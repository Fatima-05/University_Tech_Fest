import mongoose from 'mongoose';

import { Event } from '../models/Event.js';
import { Entry } from '../models/Entry.js';
import { Team } from '../models/Team.js';
import { User } from '../models/User.js';
import { AppError } from '../lib/errors.js';
import { deriveState } from '../lib/eventRules.js';
import {
  MAX_CONFIRMED_ENTRIES,
  MAX_TEAM_MEMBERS,
  MIN_TEAM_MEMBERS,
  compareEventPrecedence,
  sortQueueEntries,
} from '../lib/registrationRules.js';
import { formatPakistanDateTime } from '../lib/time.js';
import { requireJsonObject } from '../lib/validation.js';
import { toEntryDto } from './dto.js';
import { requireFestivalConfig } from './festivalService.js';
import { withConstraintLock } from './constraintLock.js';
import {
  notifyEntryConfirmed,
  notifyEntryWaitlisted,
  notifyEntryPromoted,
  notifyEntryWithdrawn,
  notifyEntryWaitlistExpired,
} from './noticeService.js';
import {
  buildTeamResponse,
  expireInvitationsForTeam,
} from './teamService.js';

const CODE_RE = /^[A-Z0-9]+$/;

function normalizeCode(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Event code is required.');
  }
  const code = value.trim().toUpperCase();
  if (!code) throw new AppError(400, 'Event code is required.');
  if (!CODE_RE.test(code)) {
    throw new AppError(400, 'Event code may contain only letters and digits.');
  }
  return code;
}

function clockDate(clockAt) {
  return clockAt instanceof Date ? clockAt : new Date(clockAt);
}

function rosterMemberSnapshot(user) {
  return {
    user: user._id,
    name: user.name,
    email: String(user.email).toLowerCase(),
    division: user.academicDivision,
  };
}

async function findPublishedEvent(rawCode) {
  const code = normalizeCode(rawCode);
  const event = await Event.findOne({ code, published: true });
  if (!event) throw new AppError(404, 'Event not found.');
  return event;
}

function assertEventOpen(event, clockAt) {
  const state = deriveState(event, clockAt);
  if (state === 'Upcoming') {
    throw new AppError(409, 'Registration for this event has not opened yet.');
  }
  if (state !== 'Open') {
    throw new AppError(409, 'Registration for this event is closed.');
  }
  return state;
}

export async function occupancyForEvent(eventId) {
  return Entry.countDocuments({ event: eventId, status: 'confirmed' });
}

export async function queueSizeForEvent(eventId) {
  return Entry.countDocuments({ event: eventId, status: 'waiting', active: true });
}

/**
 * Confirmed-entry count per participant. Confirmed entries in closed events
 * are included and withdrawn/expired entries are excluded because their status
 * is no longer `confirmed`.
 */
export async function confirmedCountsForUsers(userIds) {
  const counts = new Map();
  const ids = [...new Set(userIds.map((id) => String(id)))];
  if (ids.length === 0) return counts;

  const entries = await Entry.find(
    { status: 'confirmed', 'roster.user': { $in: ids } },
    'roster.user',
  ).lean();

  for (const entry of entries) {
    for (const member of entry.roster ?? []) {
      const id = String(member.user);
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}

async function allowanceForParticipant(userId) {
  const confirmed = await Entry.find({ 'roster.user': userId, status: 'confirmed' })
    .sort({ submittedAt: -1, _id: -1 })
    .lean();
  const count = confirmed.length;
  return {
    max: MAX_CONFIRMED_ENTRIES,
    confirmed: count,
    remaining: Math.max(0, MAX_CONFIRMED_ENTRIES - count),
    entries: confirmed.map(toEntryDto),
  };
}

async function overloadedBlockers(roster, counts) {
  const blockers = [];
  for (const member of roster ?? []) {
    const id = String(member.user);
    const confirmedCount = counts.get(id) ?? 0;
    if (confirmedCount >= MAX_CONFIRMED_ENTRIES) {
      blockers.push({
        userId: id,
        name: member.name,
        email: member.email,
        confirmedCount,
        reason: 'allowance',
        message: `${member.name} already has ${MAX_CONFIRMED_ENTRIES} confirmed entries.`,
      });
    }
  }
  return blockers;
}

async function activeMemberMapForEvent(eventId) {
  const active = await Entry.find(
    { event: eventId, active: true, status: { $in: ['confirmed', 'waiting'] } },
    '_id roster.user',
  ).lean();
  const map = new Map();
  for (const entry of active) {
    for (const member of entry.roster ?? []) {
      const id = String(member.user);
      if (!map.has(id)) map.set(id, []);
      map.get(id).push(String(entry._id));
    }
  }
  return map;
}

function duplicateBlockersForEntry(entry, activeByMember) {
  const blockers = [];
  const entryId = String(entry._id);
  for (const member of entry.roster ?? []) {
    const id = String(member.user);
    const others = (activeByMember.get(id) ?? []).filter((otherId) => otherId !== entryId);
    if (others.length > 0) {
      blockers.push({
        userId: id,
        name: member.name,
        email: member.email,
        confirmedCount: null,
        reason: 'duplicate-active-entry',
        message: `${member.name} already has another active entry in this event.`,
      });
    }
  }
  return blockers;
}

/**
 * Compute every member who currently blocks a waiting claim from being
 * promoted: the five-confirmed-entry allowance and duplicate active entries.
 */
async function computeBlockers(entry, counts, activeByMember) {
  const allowance = await overloadedBlockers(entry.roster ?? [], counts);
  return [...allowance, ...duplicateBlockersForEntry(entry, activeByMember)];
}

/**
 * Try to promote waiting entries for one event in priority order. Blocked
 * entries keep their original queue position and are skipped until eligible.
 * Returns the promoted entry documents.
 */
async function settleEvent(event, clockAt) {
  const clock = clockDate(clockAt);
  let vacancies = Math.max(0, event.capacity - (await occupancyForEvent(event._id)));
  if (vacancies <= 0) return [];

  const waiting = await Entry.find({ event: event._id, status: 'waiting', active: true }).lean();
  if (waiting.length === 0) return [];

  const ordered = sortQueueEntries(waiting);
  const memberIds = ordered.flatMap((entry) => (entry.roster ?? []).map((m) => String(m.user)));
  const [counts, activeByMember] = await Promise.all([
    confirmedCountsForUsers(memberIds),
    activeMemberMapForEvent(event._id),
  ]);

  const promoted = [];
  for (const entry of ordered) {
    if (vacancies <= 0) break;

    const blockers = await computeBlockers(entry, counts, activeByMember);
    if (blockers.length > 0) continue;

    const updated = await Entry.findOneAndUpdate(
      { _id: entry._id, status: 'waiting', active: true },
      { $set: { status: 'confirmed', confirmedAt: clock } },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) continue;

    for (const member of updated.roster ?? []) {
      const id = String(member.user);
      counts.set(id, (counts.get(id) ?? 0) + 1);
      if (!activeByMember.has(id)) activeByMember.set(id, []);
      activeByMember.get(id).push(String(updated._id));
    }
    vacancies -= 1;

    if (updated.team) {
      await Team.updateOne({ _id: updated.team }, { $set: { locked: true } });
      await expireInvitationsForTeam(
        updated.team,
        clock,
        'because the team entry was confirmed',
      );
    }
    await notifyEntryPromoted(updated, clock);
    promoted.push(updated);
  }
  return promoted;
}

/**
 * Settle eligible waiting claims across every open event. Events are visited
 * earliest closing first, then event code ascending as plain text. Existing
 * confirmations are never displaced.
 */
export async function settleAllOpenEvents(clockAt) {
  const published = await Event.find({ published: true }).lean();
  const open = published
    .filter((event) => deriveState(event, clockAt) === 'Open')
    .sort(compareEventPrecedence);

  const promoted = [];
  for (const event of open) {
    const promotedHere = await settleEvent(event, clockAt);
    promoted.push(...promotedHere);
  }
  return promoted;
}

async function nextQueueSeq(eventId) {
  const updated = await Event.findOneAndUpdate(
    { _id: eventId },
    { $inc: { queueSeq: 1 } },
    { returnDocument: 'after', projection: { queueSeq: 1 } },
  ).lean();
  return updated?.queueSeq ?? 1;
}

/**
 * Registration summary appended to Event Details. Signed-in participants also
 * receive their own entry/history for the event and remaining allowance.
 */
export async function buildRegistrationInfo(event, clockAt, viewer = null) {
  const eventId = event._id;
  const [occupancy, queueSize] = await Promise.all([
    occupancyForEvent(eventId),
    queueSizeForEvent(eventId),
  ]);
  const capacity = event.capacity;
  const info = {
    capacity,
    occupancy,
    vacancies: Math.max(0, capacity - occupancy),
    queueSize,
    registrationOpen: deriveState(event, clockAt) === 'Open',
  };

  if (viewer && viewer.role === 'participant') {
    const entries = await Entry.find({ event: eventId, 'roster.user': viewer._id })
      .sort({ submittedAt: -1, _id: -1 })
      .lean();
    const active = entries.find((entry) => entry.active) ?? null;
    const allowance = await allowanceForParticipant(viewer._id);

    // Queue position for the viewer's own waiting entry, if any.
    let myQueuePosition = null;
    if (active && active.status === 'waiting') {
      const waiting = await Entry.find({
        event: eventId,
        status: 'waiting',
        active: true,
      }).lean();
      const ordered = sortQueueEntries(waiting);
      const index = ordered.findIndex((entry) => String(entry._id) === String(active._id));
      if (index >= 0) myQueuePosition = index + 1;
    }

    info.myEntry = active ? { ...toEntryDto(active), queuePosition: myQueuePosition } : null;
    info.myEntryStatus = active?.status ?? null;
    info.myQueuePosition = myQueuePosition;
    info.myEntries = entries.map(toEntryDto);
    info.allowance = allowance;

    if (event.format === 'Competition') {
      const team = await Team.findOne({ event: eventId, members: viewer._id }).lean();
      info.myTeam = team ? await buildTeamResponse(team._id, clockAt) : null;
    }
  }

  return info;
}

/**
 * Register a participant individually for a workshop.
 */
export async function createWorkshopEntry(user, rawCode, body = {}) {
  const data = body && typeof body === 'object' && !Array.isArray(body) ? body : {};
  const code = normalizeCode(rawCode);

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const clock = clockDate(config.clockAt);
    const event = await findPublishedEvent(code);
    if (event.format !== 'Workshop') {
      throw new AppError(
        400,
        'Competitions require a team entry. Form a team and submit it from the competition page.',
      );
    }
    assertEventOpen(event, clock);

    const existing = await Entry.findOne({
      event: event._id,
      'roster.user': user._id,
      active: true,
    }).lean();
    if (existing) {
      throw new AppError(409, 'You already have an active entry for this event.');
    }

    // Existing eligible waiting claims must be served before a new applicant.
    await settleEvent(event, clock);
    const occupancy = await occupancyForEvent(event._id);
    const vacancies = Math.max(0, event.capacity - occupancy);

    const countMap = await confirmedCountsForUsers([user._id]);
    const confirmedCount = countMap.get(String(user._id)) ?? 0;

    let status = 'waiting';
    let confirmedAt = null;
    if (vacancies > 0) {
      if (confirmedCount >= MAX_CONFIRMED_ENTRIES) {
        throw new AppError(
          409,
          `You already have ${MAX_CONFIRMED_ENTRIES} confirmed entries, so you cannot take an available place. You may register to wait on a full event.`,
        );
      }
      status = 'confirmed';
      confirmedAt = clock;
    }

    if (!user.academicDivision) {
      throw new AppError(400, 'Your participant account does not have an academic division.');
    }

    const snapshot = rosterMemberSnapshot(user);
    const queueSeq = await nextQueueSeq(event._id);

    let entry;
    try {
      entry = await Entry.create({
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        eventFormat: event.format,
        type: 'workshop',
        team: null,
        teamName: null,
        captain: snapshot,
        roster: [snapshot],
        division: snapshot.division,
        status,
        active: true,
        submittedAt: clock,
        confirmedAt,
        queueSeq,
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(409, 'You already have an active entry for this event.');
      }
      throw error;
    }

    if (status === 'confirmed') {
      await notifyEntryConfirmed(entry, clock);
    } else {
      await notifyEntryWaitlisted(entry, clock);
    }

    return {
      message:
        status === 'confirmed'
          ? `Your place in ${event.title} is confirmed.`
          : `The event is full. You are on the waiting list for ${event.title}; waiting does not reserve a place.`,
      entry: toEntryDto(entry),
      registration: await buildRegistrationInfo(event, clock, user),
    };
  });
}

/**
 * Submit a team entry for a competition. The captain submits the whole
 * accepted roster (3-5 members including the captain) in one action.
 */
export async function createTeamEntry(user, rawCode, body = {}) {
  const code = normalizeCode(rawCode);
  if (body !== undefined && body !== null && (typeof body !== 'object' || Array.isArray(body))) {
    throw new AppError(400, 'Request body must be a JSON object.');
  }

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const clock = clockDate(config.clockAt);
    const event = await findPublishedEvent(code);
    if (event.format !== 'Competition') {
      throw new AppError(400, 'Workshops use individual registration.');
    }
    assertEventOpen(event, clock);

    const team = await Team.findOne({ event: event._id, members: user._id });
    if (!team) {
      throw new AppError(404, 'You do not belong to a team for this competition.');
    }
    if (String(team.captain) !== String(user._id)) {
      throw new AppError(403, 'Only the team captain can submit the team entry.');
    }
    if (team.locked) {
      throw new AppError(409, 'The team roster is locked because this team already has an active entry.');
    }
    const activeEntry = await Entry.findOne({ team: team._id, active: true }).lean();
    if (activeEntry) {
      throw new AppError(409, 'This team already has an active entry for this competition.');
    }
    if (team.members.length < MIN_TEAM_MEMBERS || team.members.length > MAX_TEAM_MEMBERS) {
      throw new AppError(
        400,
        `A team entry needs between ${MIN_TEAM_MEMBERS} and ${MAX_TEAM_MEMBERS} accepted members including the captain (currently ${team.members.length}).`,
      );
    }

    const members = await User.find({ _id: { $in: team.members } }).lean();
    const byId = new Map(members.map((member) => [String(member._id), member]));
    const roster = [];
    for (const memberId of team.members) {
      const member = byId.get(String(memberId));
      if (!member || member.role !== 'participant') {
        throw new AppError(400, 'Every accepted team member must be a registered participant.');
      }
      if (!member.academicDivision || !['A', 'B', 'C'].includes(member.academicDivision)) {
        throw new AppError(
          400,
          `${member.name} needs an academic division before this team can submit an entry.`,
        );
      }
      roster.push(rosterMemberSnapshot(member));
    }
    const captainMember = byId.get(String(team.captain));
    if (!captainMember) {
      throw new AppError(400, 'The team captain must be an accepted participant member.');
    }
    const captainSnapshot = rosterMemberSnapshot(captainMember);

    const memberIds = roster.map((member) => String(member.user));
    const conflicting = await Entry.find({
      event: event._id,
      active: true,
      'roster.user': { $in: memberIds },
    }).lean();
    if (conflicting.length > 0) {
      const conflictingIds = new Set(
        conflicting.flatMap((entry) => entry.roster.map((member) => String(member.user))),
      );
      const names = roster
        .filter((member) => conflictingIds.has(String(member.user)))
        .map((member) => member.name);
      throw new AppError(
        409,
        `${names.join(', ')} already ${names.length === 1 ? 'has' : 'have'} an active entry for this event.`,
      );
    }

    // Existing eligible waiting claims in this event come before new teams.
    await settleEvent(event, clock);
    const occupancy = await occupancyForEvent(event._id);
    const vacancies = Math.max(0, event.capacity - occupancy);

    const counts = await confirmedCountsForUsers(memberIds);
    const blockedMembers = [];
    for (const member of roster) {
      const count = counts.get(String(member.user)) ?? 0;
      if (count >= MAX_CONFIRMED_ENTRIES) {
        blockedMembers.push(`${member.name} (${count} confirmed entries)`);
      }
    }

    let status = 'waiting';
    let confirmedAt = null;
    if (vacancies > 0) {
      if (blockedMembers.length > 0) {
        throw new AppError(
          409,
          `A place is available, but the entry cannot be confirmed because ${blockedMembers.join(', ')} already reached the limit of ${MAX_CONFIRMED_ENTRIES} confirmed entries.`,
        );
      }
      status = 'confirmed';
      confirmedAt = clock;
    }

    const queueSeq = await nextQueueSeq(event._id);

    let entry;
    try {
      entry = await Entry.create({
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        eventFormat: event.format,
        type: 'team',
        team: team._id,
        teamName: team.name,
        captain: captainSnapshot,
        roster,
        division: captainSnapshot.division,
        status,
        active: true,
        submittedAt: clock,
        confirmedAt,
        queueSeq,
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(
          409,
          'A member of this team already has an active entry for this event.',
        );
      }
      throw error;
    }

    // Waiting or confirmed, the roster and captaincy are now locked and any
    // outstanding team invitations are closed.
    team.locked = true;
    await team.save();
    await expireInvitationsForTeam(
      team._id,
      clock,
      'because the team submitted its entry',
    );

    if (status === 'confirmed') {
      await notifyEntryConfirmed(entry, clock);
    } else {
      await notifyEntryWaitlisted(entry, clock);
    }

    return {
      message:
        status === 'confirmed'
          ? `Team "${team.name}" is confirmed for ${event.title}.`
          : `The competition is full. Team "${team.name}" is on the waiting list; waiting does not reserve a place.`,
      entry: toEntryDto(entry),
      team: await buildTeamResponse(team._id, clock),
      registration: await buildRegistrationInfo(event, clock, user),
    };
  });
}

function parseOptionalReason(rawBody, { required = false } = {}) {
  const data =
    rawBody === undefined || rawBody === null
      ? {}
      : requireJsonObject(rawBody);
  if (data.reason === undefined || data.reason === null) {
    if (required) {
      throw new AppError(400, 'A withdrawal reason is required for the event owner.');
    }
    return null;
  }
  if (typeof data.reason !== 'string') {
    throw new AppError(400, 'Withdrawal reason must be text.');
  }
  const reason = data.reason.trim();
  if (!reason) {
    if (required) {
      throw new AppError(400, 'A withdrawal reason is required for the event owner.');
    }
    return null;
  }
  if (reason.length > 500) {
    throw new AppError(400, 'Withdrawal reason must be at most 500 characters.');
  }
  return reason;
}

async function performWithdrawal({ entryId, actor, role, rawBody, ownerReasonRequired }) {
  if (!mongoose.isValidObjectId(entryId)) {
    throw new AppError(404, 'Entry not found.');
  }
  const config = await requireFestivalConfig();
  const clock = clockDate(config.clockAt);
  const entry = await Entry.findById(entryId);
  if (!entry) throw new AppError(404, 'Entry not found.');

  if (role === 'owner') {
    const event = await Event.findById(entry.event).lean();
    if (!event) throw new AppError(404, 'Event not found.');
    if (String(event.owner) !== String(actor._id)) {
      throw new AppError(403, 'Only the event owner can withdraw entries for this event.');
    }
  } else {
    const allowedActor =
      entry.type === 'workshop' ? entry.captain?.user : entry.captain?.user;
    if (String(allowedActor) !== String(actor._id)) {
      throw new AppError(
        403,
        entry.type === 'team'
          ? 'Only the team captain recorded on the entry can withdraw it.'
          : 'Only the workshop entrant can withdraw this entry.',
      );
    }
  }

  if (!entry.active || !['confirmed', 'waiting'].includes(entry.status)) {
    throw new AppError(409, `This entry is already ${entry.status}.`);
  }

  const reason = parseOptionalReason(rawBody, { required: ownerReasonRequired });

  const event = await Event.findById(entry.event).lean();
  if (!event) throw new AppError(404, 'Event not found.');
  if (deriveState(event, clock) !== 'Open') {
    throw new AppError(409, 'Entries can only be withdrawn before registration closes.');
  }

  const actorLabel =
    role === 'owner'
      ? 'event owner'
      : entry.type === 'team'
        ? 'team captain recorded on the entry'
        : 'workshop entrant';

  const previousStatus = entry.status;
  entry.status = 'withdrawn';
  entry.active = false;
  entry.withdrawnAt = clock;
  entry.withdrawnBy = actor._id;
  entry.withdrawalReason = reason;
  await entry.save();

  if (entry.team) {
    await Team.updateOne({ _id: entry.team }, { $set: { locked: false } });
  }

  await notifyEntryWithdrawn(entry, {
    clockAt: clock,
    reason,
    withdrawnByRole: actorLabel,
  });

  let promoted = [];
  if (previousStatus === 'confirmed') {
    // A confirmed withdrawal releases one place; settle waiting claims across
    // all open events in the prescribed precedence order.
    promoted = await settleAllOpenEvents(clock);
  }

  return {
    message:
      previousStatus === 'confirmed'
        ? 'Entry withdrawn. The released place was offered to the next eligible waiting claim.'
        : 'Waiting-list entry withdrawn. Waiting entries never held a place.',
    entry: toEntryDto(entry),
    releasedPlace: previousStatus === 'confirmed',
    promoted: promoted.map(toEntryDto),
  };
}

export async function withdrawEntryAsParticipant(user, rawEntryId, rawBody) {
  return withConstraintLock(async () =>
    performWithdrawal({
      entryId: rawEntryId,
      actor: user,
      role: 'participant',
      rawBody,
      ownerReasonRequired: false,
    }),
  );
}

export async function withdrawEntryAsOwner(user, rawCode, rawEntryId, rawBody) {
  const code = normalizeCode(rawCode);
  if (!mongoose.isValidObjectId(rawEntryId)) {
    throw new AppError(404, 'Entry not found.');
  }

  return withConstraintLock(async () => {
    const entry = await Entry.findById(rawEntryId).lean();
    if (!entry) throw new AppError(404, 'Entry not found.');
    if (entry.eventCode !== code) {
      throw new AppError(404, 'Entry not found for this event.');
    }
    return performWithdrawal({
      entryId: rawEntryId,
      actor: user,
      role: 'owner',
      rawBody,
      ownerReasonRequired: true,
    });
  });
}

/**
 * Participant entry history across all events, including withdrawn and
 * expired records. Waiting entries include their current queue position.
 */
export async function listParticipantEntries(user) {
  const entries = await Entry.find({ 'roster.user': user._id })
    .sort({ submittedAt: -1, _id: -1 })
    .lean();

  const waitingByEvent = new Map();
  for (const entry of entries) {
    if (entry.status === 'waiting' && entry.active) {
      const key = String(entry.event);
      if (!waitingByEvent.has(key)) waitingByEvent.set(key, []);
      waitingByEvent.get(key).push(entry);
    }
  }

  const positions = new Map();
  for (const [eventId, waiting] of waitingByEvent.entries()) {
    const allWaiting = await Entry.find({
      event: eventId,
      status: 'waiting',
      active: true,
    }).lean();
    const ordered = sortQueueEntries(allWaiting);
    ordered.forEach((entry, index) => positions.set(String(entry._id), index + 1));
  }

  const items = entries.map((entry) => ({
    ...toEntryDto(entry),
    queuePosition: positions.get(String(entry._id)) ?? null,
  }));

  return {
    entries: items,
    totalItems: items.length,
    allowance: await allowanceForParticipant(user._id),
  };
}

function claimDto(entry, position, eligible, blockers) {
  return {
    position,
    entryId: String(entry._id),
    eventCode: entry.eventCode,
    type: entry.type,
    teamName: entry.teamName ?? null,
    captain: toEntryDto(entry).captain,
    roster: (entry.roster ?? []).map((member) => ({
      userId: String(member.user),
      name: member.name,
      email: member.email,
      division: member.division,
    })),
    division: entry.division,
    submittedAt: clockDate(entry.submittedAt).toISOString(),
    submittedAtLabel: formatPakistanDateTime(entry.submittedAt),
    queueSeq: entry.queueSeq,
    eligible,
    blockers,
  };
}

/**
 * Ordered waiting claims for one event together with every member who blocks
 * each claim. Exported for the organizer overview and for targeted checks.
 */
export async function getOrderedClaimsForEvent(eventId) {
  const waiting = await Entry.find({ event: eventId, status: 'waiting', active: true }).lean();
  const ordered = sortQueueEntries(waiting);
  const memberIds = ordered.flatMap((entry) => (entry.roster ?? []).map((m) => String(m.user)));
  const [counts, activeByMember] = await Promise.all([
    confirmedCountsForUsers(memberIds),
    activeMemberMapForEvent(eventId),
  ]);

  const claims = [];
  for (let index = 0; index < ordered.length; index += 1) {
    const entry = ordered[index];
    const blockers = await computeBlockers(entry, counts, activeByMember);
    claims.push(claimDto(entry, index + 1, blockers.length === 0, blockers));
  }
  return claims;
}

/**
 * Organizer event-entries view. Only the owner of the event may inspect it.
 */
export async function getOrganizerEventEntries(user, rawCode) {
  const code = normalizeCode(rawCode);
  const config = await requireFestivalConfig();
  const clock = clockDate(config.clockAt);
  const event = await Event.findOne({ code }).lean();
  if (!event) throw new AppError(404, 'Event not found.');
  if (String(event.owner) !== String(user._id)) {
    throw new AppError(403, 'Only the event owner can view entries for this event.');
  }

  const [occupancy, queueSize, claims, entries] = await Promise.all([
    occupancyForEvent(event._id),
    queueSizeForEvent(event._id),
    getOrderedClaimsForEvent(event._id),
    Entry.find({ event: event._id }).sort({ submittedAt: 1, _id: 1 }).lean(),
  ]);

  const positions = new Map(claims.map((claim) => [claim.entryId, claim.position]));
  const capacity = event.capacity;
  const vacancies = Math.max(0, capacity - occupancy);

  return {
    event: {
      code: event.code,
      title: event.title,
      format: event.format,
      state: deriveState(event, clock),
      openingAt: clockDate(event.openingAt).toISOString(),
      closingAt: clockDate(event.closingAt).toISOString(),
      openingLabel: formatPakistanDateTime(event.openingAt),
      closingLabel: formatPakistanDateTime(event.closingAt),
    },
    capacity,
    occupancy,
    vacancies,
    queueSize,
    registration: { capacity, occupancy, vacancies, queueSize },
    claims,
    entries: entries.map((entry) => ({
      ...toEntryDto(entry),
      queuePosition: positions.get(String(entry._id)) ?? null,
    })),
    festival: {
      clockAt: clock.toISOString(),
      clockLabel: formatPakistanDateTime(clock),
    },
  };
}

/**
 * Expire every waiting entry whose event has closed (closingAt <= clock),
 * unlock its team and send waiting-list expiry notices. Confirmations are
 * deliberately left standing.
 */
export async function expireWaitingEntriesForClosedEvents(clockAt) {
  const clock = clockDate(clockAt);
  const closed = await Event.find({ closingAt: { $lte: clock } }, '_id closingAt').lean();
  if (closed.length === 0) return [];
  const closedIds = closed.map((event) => event._id);
  const closingById = new Map(closed.map((event) => [String(event._id), clockDate(event.closingAt)]));

  const waiting = await Entry.find({
    event: { $in: closedIds },
    status: 'waiting',
    active: true,
  }).lean();

  const expired = [];
  for (const entry of waiting) {
    const expiredAt = closingById.get(String(entry.event)) ?? clock;
    const updated = await Entry.findOneAndUpdate(
      { _id: entry._id, status: 'waiting', active: true },
      {
        $set: {
          status: 'expired',
          active: false,
          expiredAt,
        },
      },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) continue;

    if (updated.team) {
      await Team.updateOne({ _id: updated.team }, { $set: { locked: false } });
    }
    await notifyEntryWaitlistExpired(updated, expiredAt);
    expired.push(updated);
  }
  return expired;
}

/**
 * Apply all clock-advance consequences. Called by the admin clock endpoint
 * inside the global constraint lock after the festival clock has moved.
 */
export async function applyClockExpiries(nextClockAt) {
  const expiredEntries = await expireWaitingEntriesForClosedEvents(nextClockAt);
  return { expiredEntries };
}
