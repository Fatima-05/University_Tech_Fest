import mongoose from 'mongoose';

export const NOTICE_ACTIONS = Object.freeze([
  'entry_confirmed',
  'entry_waitlisted',
  'entry_promoted',
  'entry_withdrawn',
  'entry_waitlist_expired',
  'invitation_received',
  'invitation_revoked',
  'invitation_accepted',
  'invitation_declined',
  'invitation_expired',
]);

const noticeSchema = new mongoose.Schema(
  {
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    event: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Event',
      required: true,
      index: true,
    },
    eventCode: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    eventTitle: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    entry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Entry',
      default: null,
      index: true,
    },
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      default: null,
      index: true,
    },
    teamName: {
      type: String,
      default: null,
      trim: true,
      maxlength: 80,
    },
    action: {
      type: String,
      required: true,
      enum: NOTICE_ACTIONS,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: 1000,
    },
    reason: {
      type: String,
      default: null,
      trim: true,
      maxlength: 500,
    },
    createdAt: {
      type: Date,
      required: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { versionKey: false },
);

noticeSchema.index({ recipient: 1, createdAt: -1 });
noticeSchema.index({ recipient: 1, readAt: 1 });

export const Notice = mongoose.models.Notice || mongoose.model('Notice', noticeSchema);
