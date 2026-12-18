export const ENTRY_STATUS_LABELS = Object.freeze({
  confirmed: 'Confirmed',
  waiting: 'Waiting list',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
});

export const INVITATION_STATUS_LABELS = Object.freeze({
  pending: 'Pending',
  accepted: 'Accepted',
  declined: 'Declined',
  revoked: 'Revoked',
  expired: 'Expired',
});

export const NOTICE_ACTION_LABELS = Object.freeze({
  entry_confirmed: 'Entry confirmed',
  entry_waitlisted: 'Added to waiting list',
  entry_promoted: 'Promoted from waiting list',
  entry_withdrawn: 'Entry withdrawn',
  entry_waitlist_expired: 'Waiting-list entry expired',
  invitation_received: 'Invitation received',
  invitation_revoked: 'Invitation revoked',
  invitation_accepted: 'Invitation accepted',
  invitation_declined: 'Invitation declined',
  invitation_expired: 'Invitation expired',
});

export function entryStatusLabel(status) {
  return ENTRY_STATUS_LABELS[status] ?? status ?? 'Unknown';
}

export function invitationStatusLabel(status) {
  return INVITATION_STATUS_LABELS[status] ?? status ?? 'Unknown';
}

export function noticeActionLabel(action) {
  return NOTICE_ACTION_LABELS[action] ?? String(action || 'Notice').replaceAll('_', ' ');
}

export function statusPillClass(status) {
  const key = String(status || 'unknown').toLowerCase();
  return `status-pill status-${key}`;
}
