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

/**
 * Event shape used by the owner's organizer screens. Includes editable raw
 * values formatted for Pakistan-time datetime-local inputs.
 */
export function toOrganizerEventDto(event, clockAt) {
  const summary = toEventSummary(event, clockAt);
  const openingAt = event.openingAt instanceof Date ? event.openingAt : new Date(event.openingAt);
  const closingAt = event.closingAt instanceof Date ? event.closingAt : new Date(event.closingAt);
  const now = clockAt instanceof Date ? clockAt : new Date(clockAt);

  return {
    ...summary,
    description: event.description,
    openingLocal: toPakistanInputValue(openingAt),
    closingLocal: toPakistanInputValue(closingAt),
    openingPassed: now.getTime() >= openingAt.getTime(),
  };
}

/**
 * Draft row shown to the administrator so drafts can be opened in Event
 * Details without exposing them publicly.
 */
export function toAdminEventRow(event, clockAt, organizerName) {
  return {
    ...toEventSummary(event, clockAt),
    organizerName: organizerName || 'Unknown organizer',
  };
}

function isoOrNull(value) {
  if (!value) return null;
  return (value instanceof Date ? value : new Date(value)).toISOString();
}

function labelOrNull(value) {
  if (!value) return null;
  return formatPakistanDateTime(value instanceof Date ? value : new Date(value));
}

export function toRosterMemberDto(member) {
  const user = member?.user ?? member;
  const id =
    user && typeof user === 'object' && user._id
      ? String(user._id)
      : String(user ?? '');
  return {
    id,
    name: user && typeof user === 'object' && user.name ? user.name : member?.name ?? '',
    email: user && typeof user === 'object' && user.email ? user.email : member?.email ?? '',
    division:
      (user && typeof user === 'object' && user.academicDivision) ||
      member?.division ||
      user?.academicDivision ||
      null,
  };
}

/**
 * Registration entry as shown in participant history and organizer overviews.
 * All timestamps are festival-clock instants, never the real wall clock.
 */
export function toEntryDto(entry) {
  const submittedAt = isoOrNull(entry.submittedAt);
  const confirmedAt = isoOrNull(entry.confirmedAt);
  const withdrawnAt = isoOrNull(entry.withdrawnAt);
  const expiredAt = isoOrNull(entry.expiredAt);

  return {
    id: String(entry._id),
    eventCode: entry.eventCode,
    eventTitle: entry.eventTitle,
    format: entry.format ?? entry.eventFormat,
    type: entry.type,
    teamId: entry.team ? String(entry.team) : null,
    teamName: entry.teamName ?? null,
    captain: entry.captain ? toRosterMemberDto(entry.captain) : null,
    roster: (entry.roster ?? []).map(toRosterMemberDto),
    division: entry.division,
    status: entry.status,
    active: Boolean(entry.active),
    submittedAt,
    submittedAtLabel: labelOrNull(submittedAt),
    confirmedAt,
    confirmedAtLabel: labelOrNull(confirmedAt),
    withdrawnAt,
    withdrawnAtLabel: labelOrNull(withdrawnAt),
    withdrawalReason: entry.withdrawalReason ?? null,
    expiredAt,
    expiredAtLabel: labelOrNull(expiredAt),
    queueSeq: entry.queueSeq ?? null,
    detailsPath: `/events/${entry.eventCode}`,
  };
}

/**
 * Team shape. `team.members` and `team.captain` should be populated by the
 * caller so the accepted roster can be rendered with names and emails.
 */
export function toTeamDto(team, extras = {}) {
  const captainId =
    team.captain && typeof team.captain === 'object' && team.captain._id
      ? String(team.captain._id)
      : String(team.captain ?? '');
  const captainName =
    team.captain && typeof team.captain === 'object' ? team.captain.name ?? '' : '';

  return {
    id: String(team._id),
    eventCode: team.eventCode,
    name: team.name,
    captainId,
    captainName,
    members: (team.members ?? []).map((member) => {
      const info = toRosterMemberDto(member);
      return {
        id: info.id,
        name: info.name,
        email: info.email,
        division: info.division,
        role:
          info.id === captainId
            ? 'captain'
            : extras.roles?.get?.(info.id) ?? 'member',
      };
    }),
    memberCount: (team.members ?? []).length,
    locked: Boolean(team.locked),
    createdAt: isoOrNull(team.createdAt),
    ...extras,
  };
}

export function toInvitationDto(invitation) {
  const sender =
    invitation.sender && typeof invitation.sender === 'object' && invitation.sender._id
      ? invitation.sender
      : null;
  const recipient =
    invitation.recipient && typeof invitation.recipient === 'object' && invitation.recipient._id
      ? invitation.recipient
      : null;

  const createdAt = isoOrNull(invitation.createdAt);
  const outcomeAt = isoOrNull(invitation.outcomeAt);

  return {
    id: String(invitation._id),
    eventCode: invitation.eventCode,
    eventTitle: invitation.eventTitle,
    teamId: invitation.team ? String(invitation.team._id ?? invitation.team) : null,
    teamName: invitation.teamName,
    sender: {
      id: sender ? String(sender._id) : String(invitation.sender ?? ''),
      name: sender?.name ?? invitation.senderName ?? '',
      email: sender?.email ?? null,
    },
    recipient: {
      id: recipient ? String(recipient._id) : String(invitation.recipient ?? ''),
      name: recipient?.name ?? invitation.recipientName ?? '',
      email: recipient?.email ?? invitation.recipientEmail ?? '',
    },
    status: invitation.status,
    createdAt,
    createdAtLabel: labelOrNull(createdAt),
    outcomeAt,
    outcomeAtLabel: labelOrNull(outcomeAt),
  };
}

export function toNoticeDto(notice) {
  const createdAt = isoOrNull(notice.createdAt);
  return {
    id: String(notice._id),
    eventCode: notice.eventCode,
    eventTitle: notice.eventTitle,
    entryId: notice.entry ? String(notice.entry) : null,
    teamId: notice.team ? String(notice.team) : null,
    teamName: notice.teamName ?? null,
    action: notice.action,
    message: notice.message,
    reason: notice.reason ?? null,
    createdAt,
    createdAtLabel: labelOrNull(createdAt),
    read: Boolean(notice.readAt),
    readAt: isoOrNull(notice.readAt),
    readAtLabel: labelOrNull(notice.readAt),
  };
}
