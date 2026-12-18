import mongoose from 'mongoose';

export const INVITATION_STATUSES = Object.freeze([
  'pending',
  'accepted',
  'declined',
  'revoked',
  'expired',
]);

const invitationSchema = new mongoose.Schema(
  {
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
    team: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Team',
      required: true,
      index: true,
    },
    teamName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    senderName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipientName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    recipientEmail: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    status: {
      type: String,
      required: true,
      enum: INVITATION_STATUSES,
      default: 'pending',
      index: true,
    },
    createdAt: {
      type: Date,
      required: true,
    },
    outcomeAt: {
      type: Date,
      default: null,
    },
  },
  { versionKey: false },
);

// A team may have only one outstanding invitation for a person.
invitationSchema.index(
  { team: 1, recipient: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'pending' },
    name: 'one_pending_invitation_per_team_recipient',
  },
);
invitationSchema.index({ event: 1, status: 1 });
invitationSchema.index({ recipient: 1, createdAt: -1 });
invitationSchema.index({ sender: 1, createdAt: -1 });
invitationSchema.index({ team: 1, createdAt: -1 });

export const Invitation =
  mongoose.models.Invitation || mongoose.model('Invitation', invitationSchema);
