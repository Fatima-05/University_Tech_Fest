import mongoose from 'mongoose';

import { Event } from '../models/Event.js';
import { Team } from '../models/Team.js';
import { Invitation } from '../models/Invitation.js';
import { Entry } from '../models/Entry.js';
import { User } from '../models/User.js';
import { AppError } from '../lib/errors.js';
import { deriveState } from '../lib/eventRules.js';
import { normalizeEmail, requireJsonObject, requiredText } from '../lib/validation.js';
import { requireFestivalConfig } from './festivalService.js';
import { toInvitationDto, toTeamDto } from './dto.js';
import { notifyInvitation } from './noticeService.js';
import { withConstraintLock } from './constraintLock.js';

const CODE_RE = /^[A-Z0-9]+$/;

function normalizeCode(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Competition code is required.');
  }
  const code = value.trim().toUpperCase();
  if (!code) throw new AppError(400, 'Competition code is required.');
  if (!CODE_RE.test(code)) {
    throw new AppError(400, 'Competition code may contain only letters and digits.');
  }
  return code;
}

function clockDate(clockAt) {
  return clockAt instanceof Date ? clockAt : new Date(clockAt);
}

/**
 * Load a published competition that is currently open for registration.
 */
async function loadOpenCompetition(rawCode, clockAt) {
  const code = normalizeCode(rawCode);
  const event = await Event.findOne({ code });
  if (!event || !event.published) {
    throw new AppError(404, 'Competition not found.');
  }
  if (event.format !== 'Competition') {
    throw new AppError(400, 'Teams are only available for competitions.');
  }
  const state = deriveState(event, clockAt);
  if (state === 'Upcoming') {
    throw new AppError(409, 'Registration for this competition has not opened yet.');
  }
  if (state !== 'Open') {
    throw new AppError(409, 'Registration for this competition is closed.');
  }
  return event;
}

async function loadPublishedCompetition(rawCode) {
  const code = normalizeCode(rawCode);
  const event = await Event.findOne({ code }).lean();
  if (!event || !event.published) {
    throw new AppError(404, 'Competition not found.');
  }
  if (event.format !== 'Competition') {
    throw new AppError(400, 'Teams are only available for competitions.');
  }
  return event;
}

async function expireInvitationDocs(invitations, clockAt, messageFor, { outcomeAtFor = null } = {}) {
  const expired = [];
  for (const invitation of invitations) {
    const clock = clockDate(outcomeAtFor?.(invitation) ?? clockAt);
    const updated = await Invitation.findOneAndUpdate(
      { _id: invitation._id, status: 'pending' },
      { $set: { status: 'expired', outcomeAt: clock } },
      { returnDocument: 'after' },
    ).lean();
    if (!updated) continue;
    expired.push(updated);
    await notifyInvitation(updated, {
      recipientId: updated.recipient,
      action: 'invitation_expired',
      message: messageFor(updated),
      createdAt: clock,
    });
  }
  return expired;
}

export async function expireInvitationsForEvent(eventId, clockAt) {
  const pending = await Invitation.find({ event: eventId, status: 'pending' }).lean();
  return expireInvitationDocs(
    pending,
    clockAt,
    (invitation) =>
      `Your invitation to join team "${invitation.teamName}" for ${invitation.eventTitle} (${invitation.eventCode}) expired because registration closed.`,
  );
}

export async function expireInvitationsForClosedEvents(clockAt) {
  const closedEvents = await Event.find({ closingAt: { $lte: clockAt } }, '_id closingAt').lean();
  if (closedEvents.length === 0) return [];
  const closingById = new Map(closedEvents.map((event) => [String(event._id), event.closingAt]));
  const pending = await Invitation.find({
    event: { $in: closedEvents.map((event) => event._id) },
    status: 'pending',
  }).lean();
  return expireInvitationDocs(
    pending,
    clockAt,
    (invitation) =>
      `Your invitation to join team "${invitation.teamName}" for ${invitation.eventTitle} (${invitation.eventCode}) expired because registration closed.`,
    { outcomeAtFor: (invitation) => closingById.get(String(invitation.event)) },
  );  
}

export async function expireInvitationsForTeam(teamId, clockAt, reasonText) {
  const pending = await Invitation.find({ team: teamId, status: 'pending' }).lean();
  return expireInvitationDocs(
    pending,
    clockAt,
    (invitation) =>
      `Your invitation to join team "${invitation.teamName}" for ${invitation.eventTitle} (${invitation.eventCode}) expired ${reasonText}.`,
  );
}

/**
 * Expire a participant's other outstanding invitations for one competition.
 * Used when they form a team or accept an invitation to join one.
 */
export async function expirePendingInvitationsForUser(
  userId,
  eventId,
  clockAt,
  { exceptId = null, reasonText = 'because you joined another team for this competition' } = {},
) {
  const query = { recipient: userId, event: eventId, status: 'pending' };
  if (exceptId) query._id = { $ne: exceptId };
  const pending = await Invitation.find(query).lean();
  return expireInvitationDocs(
    pending,
    clockAt,
    (invitation) =>
      `Your invitation to join team "${invitation.teamName}" for ${invitation.eventTitle} (${invitation.eventCode}) expired ${reasonText}.`,
  );
}

export async function buildTeamResponse(teamId, clockAt) {
  const team = await Team.findById(teamId)
    .populate('captain', 'name email academicDivision')
    .populate('members', 'name email academicDivision')
    .lean();
  if (!team) throw new AppError(404, 'Team not found.');

  const [event, entry, latestEntry, pendingInvitations] = await Promise.all([
    Event.findById(team.event).lean(),
    Entry.findOne({ team: team._id, active: true }).lean(),
    Entry.findOne({ team: team._id }).sort({ submittedAt: -1, _id: -1 }).lean(),
    Invitation.find({ team: team._id, status: 'pending' })
      .sort({ createdAt: 1, _id: 1 })
      .populate('recipient', 'name email')
      .lean(),
  ]);

  const eventState = event ? deriveState(event, clockAt) : null;
  return toTeamDto(team, {
    eventTitle: event?.title ?? '',
    eventFormat: event?.format ?? 'Competition',
    eventState,
    registrationOpen: eventState === 'Open',
    entryStatus: latestEntry?.status ?? null,
    entryId: latestEntry ? String(latestEntry._id) : null,
    entryActive: Boolean(entry),
    invitations: pendingInvitations.map(toInvitationDto),
  });
}

export async function listMyTeams(user) {
  const config = await requireFestivalConfig();
  const teams = await Team.find({ members: user._id }).select('_id').lean();
  const items = [];
  for (const team of teams) {
    items.push(await buildTeamResponse(team._id, config.clockAt));
  }
  items.sort((a, b) => {
    if (a.eventCode === b.eventCode) return 0;
    return a.eventCode < b.eventCode ? -1 : 1;
  });
  return { teams: items, totalItems: items.length };
}

export async function getMyTeamByEvent(user, rawCode) {
  const config = await requireFestivalConfig();
  const code = normalizeCode(rawCode);
  const event = await Event.findOne({ code, published: true }).lean();
  if (!event || event.format !== 'Competition') {
    throw new AppError(404, 'Competition not found.');
  }
  const team = await Team.findOne({ event: event._id, members: user._id }).lean();
  if (!team) {
    throw new AppError(404, 'You do not belong to a team for this competition.');
  }
  return { team: await buildTeamResponse(team._id, config.clockAt) };
}

export async function createTeam(user, body) {
  const data = requireJsonObject(body);
  const code = normalizeCode(data.eventCode ?? data.code);
  const name = requiredText(data.name, 'Team name', { max: 80 });

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const event = await loadOpenCompetition(code, config.clockAt);

    const existing = await Team.findOne({ event: event._id, members: user._id }).lean();
    if (existing) {
      throw new AppError(409, 'You already belong to a team for this competition.');
    }
    const activeEntry = await Entry.findOne({
      event: event._id,
      'roster.user': user._id,
      active: true,
    }).lean();
    if (activeEntry) {
      throw new AppError(409, 'You already have an active entry for this competition.');
    }

    let team;
    try {
      team = await Team.create({
        event: event._id,
        eventCode: event.code,
        name,
        captain: user._id,
        members: [user._id],
        locked: false,
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(409, 'You already belong to a team for this competition.');
      }
      throw error;
    }

    await expirePendingInvitationsForUser(user._id, event._id, config.clockAt, {
      reasonText: 'because you formed a new team for this competition',
    });

    return {
      message: 'Team formed.',
      team: await buildTeamResponse(team._id, config.clockAt),
    };
  });
}

export async function inviteToTeam(user, rawCode, body) {
  const data = requireJsonObject(body);
  const code = normalizeCode(rawCode);
  const email = normalizeEmail(data.email);

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const event = await loadOpenCompetition(code, config.clockAt);

    const team = await Team.findOne({ event: event._id, members: user._id });
    if (!team) {
      throw new AppError(404, 'You do not belong to a team for this competition.');
    }
    if (String(team.captain) !== String(user._id)) {
      throw new AppError(403, 'Only the team captain can invite participants.');
    }
    if (team.locked) {
      throw new AppError(409, 'The team roster is locked while it has an active entry.');
    }
    if (team.members.length >= 5) {
      throw new AppError(409, 'A team can have at most 5 accepted members.');
    }

    const recipient = await User.findOne({ email }).lean();
    if (!recipient || recipient.role !== 'participant') {
      throw new AppError(404, 'No registered participant account exists with that email.');
    }
    if (team.members.some((id) => String(id) === String(recipient._id))) {
      throw new AppError(409, 'That participant is already on this team.');
    }

    // A participant currently on another team may still receive an invitation,
    // but acceptance will refuse it until they leave that team. Invitations
    // reserve no place and do not change membership.

    const existing = await Invitation.findOne({
      team: team._id,
      recipient: recipient._id,
      status: 'pending',
    }).lean();
    if (existing) {
      throw new AppError(409, 'That participant already has a pending invitation for this team.');
    }

    let invitation;
    try {
      invitation = await Invitation.create({
        event: event._id,
        eventCode: event.code,
        eventTitle: event.title,
        team: team._id,
        teamName: team.name,
        sender: user._id,
        senderName: user.name,
        recipient: recipient._id,
        recipientName: recipient.name,
        recipientEmail: recipient.email,
        status: 'pending',
        createdAt: config.clockAt,
        outcomeAt: null,
      });
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(409, 'That participant already has a pending invitation for this team.');
      }
      throw error;
    }

    await notifyInvitation(invitation, {
      recipientId: recipient._id,
      action: 'invitation_received',
      message: `${user.name} invited you to join team "${team.name}" for ${event.title} (${event.code}). Accept or decline it from your invitations.`,
      createdAt: config.clockAt,
    });

    return {
      message: 'Invitation sent.',
      invitation: toInvitationDto(invitation),
    };
  });
}

export async function revokeInvitation(user, rawInvitationId) {
  if (!mongoose.isValidObjectId(rawInvitationId)) {
    throw new AppError(404, 'Invitation not found.');
  }

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const invitation = await Invitation.findById(rawInvitationId);
    if (!invitation) {
      throw new AppError(404, 'Invitation not found.');
    }

    const [team, event] = await Promise.all([
      Team.findById(invitation.team),
      Event.findById(invitation.event).lean(),
    ]);
    if (!team) throw new AppError(404, 'Team not found.');
    if (String(team.captain) !== String(user._id)) {
      throw new AppError(403, 'Only the team captain can revoke invitations.');
    }
    if (invitation.status !== 'pending') {
      throw new AppError(409, `This invitation is already ${invitation.status}.`);
    }
    if (!event || !event.published) throw new AppError(404, 'Competition not found.');
    if (deriveState(event, config.clockAt) !== 'Open') {
      throw new AppError(409, 'Registration for this competition is closed.');
    }

    invitation.status = 'revoked';
    invitation.outcomeAt = clockDate(config.clockAt);
    await invitation.save();

    await notifyInvitation(invitation, {
      recipientId: invitation.recipient,
      action: 'invitation_revoked',
      message: `Your invitation to join team "${team.name}" for ${event.title} (${event.code}) was revoked by the team captain.`,
      createdAt: config.clockAt,
    });

    return {
      message: 'Invitation revoked.',
      invitation: toInvitationDto(invitation),
    };
  });
}

export async function acceptInvitation(user, rawInvitationId) {
  if (!mongoose.isValidObjectId(rawInvitationId)) {
    throw new AppError(404, 'Invitation not found.');
  }

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const invitation = await Invitation.findById(rawInvitationId);
    if (!invitation) {
      throw new AppError(404, 'Invitation not found.');
    }
    if (String(invitation.recipient) !== String(user._id)) {
      throw new AppError(403, 'Only the invited participant can respond to this invitation.');
    }
    if (invitation.status !== 'pending') {
      throw new AppError(409, `This invitation is already ${invitation.status}.`);
    }

    const event = await Event.findById(invitation.event).lean();
    if (!event || !event.published) throw new AppError(404, 'Competition not found.');
    if (deriveState(event, config.clockAt) !== 'Open') {
      throw new AppError(409, 'Registration for this competition is closed.');
    }

    const team = await Team.findById(invitation.team);
    if (!team) throw new AppError(404, 'Team not found.');
    if (team.locked) {
      throw new AppError(409, 'The team roster is locked while it has an active entry.');
    }
    if (team.members.some((id) => String(id) === String(user._id))) {
      throw new AppError(409, 'You are already a member of this team.');
    }
    if (team.members.length >= 5) {
      throw new AppError(409, 'The team already has the maximum of 5 accepted members.');
    }

    const otherTeam = await Team.findOne({
      event: event._id,
      members: user._id,
    }).lean();
    if (otherTeam) {
      throw new AppError(409, 'You already belong to a team for this competition.');
    }

    team.members.push(user._id);
    try {
      await team.save();
    } catch (error) {
      if (error?.code === 11000) {
        throw new AppError(409, 'You already belong to a team for this competition.');
      }
      throw error;
    }

    invitation.status = 'accepted';
    invitation.outcomeAt = clockDate(config.clockAt);
    await invitation.save();

    await expirePendingInvitationsForUser(user._id, event._id, config.clockAt, {
      exceptId: invitation._id,
      reasonText: 'because you joined another team for this competition',
    });

    await notifyInvitation(invitation, {
      recipientId: team.captain,
      action: 'invitation_accepted',
      message: `${user.name} accepted your invitation to join team "${team.name}" for ${event.title} (${event.code}).`,
      createdAt: config.clockAt,
    });

    return {
      message: 'Invitation accepted.',
      invitation: toInvitationDto(invitation),
      team: await buildTeamResponse(team._id, config.clockAt),
    };
  });
}

export async function declineInvitation(user, rawInvitationId) {
  if (!mongoose.isValidObjectId(rawInvitationId)) {
    throw new AppError(404, 'Invitation not found.');
  }

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const invitation = await Invitation.findById(rawInvitationId);
    if (!invitation) {
      throw new AppError(404, 'Invitation not found.');
    }
    if (String(invitation.recipient) !== String(user._id)) {
      throw new AppError(403, 'Only the invited participant can respond to this invitation.');
    }
    if (invitation.status !== 'pending') {
      throw new AppError(409, `This invitation is already ${invitation.status}.`);
    }

    const [team, event] = await Promise.all([
      Team.findById(invitation.team),
      Event.findById(invitation.event).lean(),
    ]);
    if (!team) throw new AppError(404, 'Team not found.');
    if (!event || !event.published) throw new AppError(404, 'Competition not found.');
    if (deriveState(event, config.clockAt) !== 'Open') {
      throw new AppError(409, 'Registration for this competition is closed.');
    }

    invitation.status = 'declined';
    invitation.outcomeAt = clockDate(config.clockAt);
    await invitation.save();

    await notifyInvitation(invitation, {
      recipientId: team.captain,
      action: 'invitation_declined',
      message: `${user.name} declined your invitation to join team "${team.name}" for ${event.title} (${event.code}).`,
      createdAt: config.clockAt,
    });

    return {
      message: 'Invitation declined.',
      invitation: toInvitationDto(invitation),
    };
  });
}

export async function listMyInvitations(user) {
  const [received, sent] = await Promise.all([
    Invitation.find({ recipient: user._id })
      .sort({ createdAt: -1, _id: -1 })
      .populate('sender', 'name email')
      .populate('recipient', 'name email')
      .lean(),
    Invitation.find({ sender: user._id })
      .sort({ createdAt: -1, _id: -1 })
      .populate('sender', 'name email')
      .populate('recipient', 'name email')
      .lean(),
  ]);

  return {
    received: received.map(toInvitationDto),
    sent: sent.map(toInvitationDto),
    counts: {
      received: received.length,
      sent: sent.length,
      pendingReceived: received.filter((item) => item.status === 'pending').length,
    },
  };
}

function findTeamMember(team, user) {
  return team.members.find((id) => String(id) === String(user._id));
}

export async function transferCaptain(user, rawCode, body) {
  const data = requireJsonObject(body);
  const code = normalizeCode(rawCode);
  if ((data.email === undefined || data.email === null) && !data.memberId) {
    throw new AppError(400, 'Provide the email or member ID of the new captain.');
  }

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const event = await loadOpenCompetition(code, config.clockAt);
    const team = await Team.findOne({ event: event._id, members: user._id });
    if (!team) {
      throw new AppError(404, 'You do not belong to a team for this competition.');
    }
    if (String(team.captain) !== String(user._id)) {
      throw new AppError(403, 'Only the team captain can transfer captaincy.');
    }
    if (team.locked) {
      throw new AppError(409, 'The team roster is locked while it has an active entry.');
    }

    let nextCaptainId = null;
    if (data.email !== undefined && data.email !== null) {
      const email = normalizeEmail(data.email);
      const member = await User.findOne({ email }).lean();
      if (!member || !findTeamMember(team, member)) {
        throw new AppError(400, 'The new captain must be an accepted member of the team.');
      }
      nextCaptainId = member._id;
    } else {
      if (!mongoose.isValidObjectId(data.memberId)) {
        throw new AppError(400, 'The new captain must be an accepted member of the team.');
      }
      const memberId = String(data.memberId);
      if (!team.members.some((id) => String(id) === memberId)) {
        throw new AppError(400, 'The new captain must be an accepted member of the team.');
      }
      nextCaptainId = memberId;
    }

    if (String(nextCaptainId) === String(user._id)) {
      throw new AppError(400, 'You are already the captain of this team.');
    }

    team.captain = nextCaptainId;
    await team.save();

    return {
      message: 'Captaincy transferred.',
      team: await buildTeamResponse(team._id, config.clockAt),
    };
  });
}

export async function leaveTeam(user, rawCode) {
  const code = normalizeCode(rawCode);

  return withConstraintLock(async () => {
    const config = await requireFestivalConfig();
    const event = await loadOpenCompetition(code, config.clockAt);
    const team = await Team.findOne({ event: event._id, members: user._id });
    if (!team) {
      throw new AppError(404, 'You do not belong to a team for this competition.');
    }
    if (team.locked) {
      throw new AppError(409, 'The team roster is locked while it has an active entry.');
    }

    const isCaptain = String(team.captain) === String(user._id);
    if (isCaptain) {
      if (team.members.length > 1) {
        throw new AppError(
          409,
          'Transfer captaincy to another accepted member before leaving the team.',
        );
      }
      // A captain with no other accepted members can only leave by disbanding
      // the solo team. Outstanding invitations are revoked with notice.
      await expireInvitationsForTeam(
        team._id,
        config.clockAt,
        'because the team was disbanded',
      );
      await Team.deleteOne({ _id: team._id });
      return {
        message: 'The solo team was disbanded.',
        team: null,
      };
    }

    team.members = team.members.filter((id) => String(id) !== String(user._id));
    await team.save();

    return {
      message: 'You left the team.',
      team: await buildTeamResponse(team._id, config.clockAt),
    };
  });
}
