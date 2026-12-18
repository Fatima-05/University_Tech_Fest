import mongoose from 'mongoose';

import { Notice } from '../models/Notice.js';
import { AppError } from '../lib/errors.js';
import { toNoticeDto } from './dto.js';

function clockDate(clockAt) {
  return clockAt instanceof Date ? clockAt : new Date(clockAt);
}

/**
 * Create one notice per roster member of an entry. Repeated calls are never
 * made for an already-rejected or already-applied action, so each recipient
 * receives exactly one dated notice for a single change.
 */
export async function notifyEntry(entry, { action, message, reason = null, createdAt }) {
  const roster = entry.roster ?? [];
  if (roster.length === 0) return [];

  const docs = roster.map((member) => ({
    recipient: member.user,
    event: entry.event,
    eventCode: entry.eventCode,
    eventTitle: entry.eventTitle,
    entry: entry._id,
    team: entry.team ?? null,
    teamName: entry.teamName ?? null,
    action,
    message,
    reason,
    createdAt,
    readAt: null,
  }));

  const created = await Notice.insertMany(docs);
  return created.map(toNoticeDto);
}

export async function notifyEntryConfirmed(entry, clockAt) {
  const label = entry.teamName ? `Team "${entry.teamName}"` : entry.captain?.name || 'Your entry';
  return notifyEntry(entry, {
    action: 'entry_confirmed',
    message: `${label} is confirmed for ${entry.eventTitle} (${entry.eventCode}).`,
    createdAt: clockDate(clockAt),
  });
}

export async function notifyEntryWaitlisted(entry, clockAt) {
  const label = entry.teamName ? `Team "${entry.teamName}"` : entry.captain?.name || 'Your entry';
  return notifyEntry(entry, {
    action: 'entry_waitlisted',
    message: `${label} is on the waiting list for ${entry.eventTitle} (${entry.eventCode}). Waiting does not reserve a place.`,
    createdAt: clockDate(clockAt),
  });
}

export async function notifyEntryPromoted(entry, clockAt) {
  const label = entry.teamName ? `Team "${entry.teamName}"` : entry.captain?.name || 'Your entry';
  return notifyEntry(entry, {
    action: 'entry_promoted',
    message: `${label} was promoted from the waiting list and is now confirmed for ${entry.eventTitle} (${entry.eventCode}).`,
    createdAt: clockDate(clockAt),
  });
}

export async function notifyEntryWithdrawn(entry, { clockAt, reason, withdrawnByRole }) {
  const label = entry.teamName ? `Team "${entry.teamName}"` : entry.captain?.name || 'Your entry';
  const reasonText = reason ? ` Reason: ${reason}` : '';
  return notifyEntry(entry, {
    action: 'entry_withdrawn',
    message: `${label} was withdrawn from ${entry.eventTitle} (${entry.eventCode}) by the ${withdrawnByRole}.${reasonText}`,
    reason: reason || null,
    createdAt: clockDate(clockAt),
  });
}

export async function notifyEntryWaitlistExpired(entry, clockAt) {
  const label = entry.teamName ? `Team "${entry.teamName}"` : entry.captain?.name || 'Your entry';
  return notifyEntry(entry, {
    action: 'entry_waitlist_expired',
    message: `The waiting-list entry for ${label} in ${entry.eventTitle} (${entry.eventCode}) expired because registration closed.`,
    createdAt: clockDate(clockAt),
  });
}

/**
 * Notice for a single invitation recipient (invitation sent, revoked, expired
 * or other recipient-facing outcome).
 */
export async function notifyInvitation(invitation, { recipientId, action, message, createdAt }) {
  const doc = {
    recipient: recipientId,
    event: invitation.event,
    eventCode: invitation.eventCode,
    eventTitle: invitation.eventTitle,
    entry: null,
    team: invitation.team?._id ?? invitation.team ?? null,
    teamName: invitation.teamName,
    action,
    message,
    reason: null,
    createdAt: clockDate(createdAt),
    readAt: null,
  };
  const created = await Notice.create(doc);
  return toNoticeDto(created);
}

export async function listNoticesForUser(userId) {
  const [notices, unreadCount] = await Promise.all([
    Notice.find({ recipient: userId }).sort({ createdAt: -1, _id: -1 }).lean(),
    Notice.countDocuments({ recipient: userId, readAt: null }),
  ]);

  return {
    notices: notices.map(toNoticeDto),
    unreadCount,
    totalItems: notices.length,
  };
}

export async function markNoticeRead(userId, noticeId, clockAt) {
  if (!mongoose.isValidObjectId(noticeId)) {
    throw new AppError(404, 'Notice not found.');
  }
  const notice = await Notice.findOne({ _id: noticeId, recipient: userId });
  if (!notice) {
    throw new AppError(404, 'Notice not found.');
  }
  if (!notice.readAt) {
    notice.readAt = clockDate(clockAt);
    await notice.save();
  }
  return { message: 'Notice marked as read.', notice: toNoticeDto(notice) };
}

export async function markAllNoticesRead(userId, clockAt) {
  const readAt = clockDate(clockAt);
  const result = await Notice.updateMany(
    { recipient: userId, readAt: null },
    { $set: { readAt } },
  );
  return {
    message: 'All notices marked as read.',
    markedCount: result.modifiedCount ?? 0,
    unreadCount: 0,
  };
}

export async function unreadNoticeCount(userId) {
  return Notice.countDocuments({ recipient: userId, readAt: null });
}

/**
 * Small helper used by organizer overviews to summarise an event's notices
 * without exposing other participants' notice records.
 */
export async function countNoticesForEntry(entryId) {
  return Notice.countDocuments({ entry: entryId });
}
