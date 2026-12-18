import mongoose from 'mongoose';

const rosterMemberSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: [100, 'Member name must be at most 100 characters.'],
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: [254, 'Member email must be at most 254 characters.'],
    },
    division: {
      type: String,
      required: true,
      enum: ['A', 'B', 'C'],
    },
  },
  { _id: false },
);

const entrySchema = new mongoose.Schema(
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
      match: [/^[A-Z0-9]+$/, 'Event code may contain only uppercase letters and digits.'],
    },
    eventTitle: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    eventFormat: {
      type: String,
      required: true,
      enum: ['Workshop', 'Competition'],
    },
    type: {
      type: String,
      required: true,
      enum: ['workshop', 'team'],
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
    captain: {
      type: rosterMemberSchema,
      required: true,
    },
    roster: {
      type: [rosterMemberSchema],
      required: true,
      validate: {
        validator(value) {
          return Array.isArray(value) && value.length >= 1 && value.length <= 5;
        },
        message: 'An entry must have between 1 and 5 members.',
      },
    },
    division: {
      type: String,
      required: true,
      enum: ['A', 'B', 'C'],
      index: true,
    },
    status: {
      type: String,
      required: true,
      enum: ['confirmed', 'waiting', 'withdrawn', 'expired'],
      index: true,
    },
    /**
     * True only while the entry is confirmed or waiting. The partial unique
     * index below uses this flag so withdrawn/expired history never blocks a
     * fresh entry.
     */
    active: {
      type: Boolean,
      default: true,
      index: true,
    },
    submittedAt: {
      type: Date,
      required: true,
    },
    confirmedAt: {
      type: Date,
      default: null,
    },
    queueSeq: {
      type: Number,
      required: true,
      min: 0,
    },
    withdrawnAt: {
      type: Date,
      default: null,
    },
    withdrawalReason: {
      type: String,
      default: null,
      maxlength: 500,
    },
    withdrawnBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    expiredAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true },
);

entrySchema.pre('validate', function validateEntryShape() {
  const roster = this.roster ?? [];
  const captainId = this.captain?.user ? String(this.captain.user) : '';

  if (this.type === 'workshop') {
    if (roster.length !== 1) {
      this.invalidate('roster', 'A workshop entry must have exactly one member.');
    }
    if (roster.length === 1 && String(roster[0].user) !== captainId) {
      this.invalidate('captain', 'The workshop captain must be the entrant.');
    }
  }

  if (this.type === 'team') {
    if (roster.length < 3 || roster.length > 5) {
      this.invalidate('roster', 'A team entry must have between 3 and 5 members.');
    }
    if (!roster.some((member) => String(member.user) === captainId)) {
      this.invalidate('captain', 'The captain must be part of the team roster.');
    }
    if (!this.team) {
      this.invalidate('team', 'A team entry must reference its team.');
    }
    if (!this.teamName) {
      this.invalidate('teamName', 'A team entry must keep the team name.');
    }
  }
});

// One active entry per event per member. The multikey index covers every
// member in a team roster; withdrawn/expired history is excluded.
entrySchema.index(
  { event: 1, 'roster.user': 1 },
  {
    unique: true,
    partialFilterExpression: { active: true },
    name: 'one_active_entry_per_event_member',
  },
);
entrySchema.index({ event: 1, status: 1, division: -1, queueSeq: 1 });
entrySchema.index({ 'roster.user': 1, status: 1, submittedAt: -1 });
entrySchema.index({ team: 1, active: 1 });

export const Entry = mongoose.models.Entry || mongoose.model('Entry', entrySchema);
