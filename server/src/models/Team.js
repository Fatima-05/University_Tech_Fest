import mongoose from 'mongoose';

const teamSchema = new mongoose.Schema(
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
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: [80, 'Team name must be at most 80 characters.'],
    },
    captain: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    members: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
      required: true,
      validate: {
        validator(value) {
          return Array.isArray(value) && value.length >= 1 && value.length <= 5;
        },
        message: 'A team must have between 1 and 5 accepted members.',
      },
    },
    /**
     * Locked while the team has a confirmed or waiting entry. Withdrawal or a
     * waiting-list expiry unlocks it again.
     */
    locked: {
      type: Boolean,
      default: false,
    },
  },
  { timestamps: true },
);

teamSchema.pre('validate', function validateCaptainInMembers() {
  if (!this.members?.some((member) => String(member) === String(this.captain))) {
    this.invalidate('captain', 'The captain must be an accepted team member.');
  }
  if (this.members?.length > 5) {
    this.invalidate('members', 'A team can have at most 5 accepted members.');
  }
});

// A participant may belong to only one team per competition.
teamSchema.index(
  { event: 1, members: 1 },
  { unique: true, name: 'one_team_per_event_member' },
);

export const Team = mongoose.models.Team || mongoose.model('Team', teamSchema);
