import mongoose from 'mongoose';

export const USER_ROLES = Object.freeze(['participant', 'organizer', 'judge', 'admin']);
export const ACADEMIC_DIVISIONS = Object.freeze(['A', 'B', 'C']);

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required.'],
      trim: true,
      maxlength: [100, 'Name must be at most 100 characters.'],
    },
    email: {
      type: String,
      required: [true, 'Email is required.'],
      trim: true,
      lowercase: true,
      unique: true,
      index: true,
      maxlength: [254, 'Email must be at most 254 characters.'],
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      required: true,
      enum: USER_ROLES,
      default: 'participant',
      index: true,
    },
    university: {
      type: String,
      trim: true,
      maxlength: [150, 'University must be at most 150 characters.'],
      default: undefined,
    },
    academicDivision: {
      type: String,
      enum: ACADEMIC_DIVISIONS,
      default: undefined,
    },
  },
  {
    timestamps: true,
  },
);

/**
 * Participants must have a university and an academic division. Organizers,
 * judges and administrators are not participants and are not required to have
 * these fields.
 */
userSchema.pre('validate', function validateParticipantFields() {
  if (this.role !== 'participant') return;
  if (typeof this.university !== 'string' || !this.university.trim()) {
    this.invalidate('university', 'University is required.');
  }
  if (!this.academicDivision) {
    this.invalidate('academicDivision', 'Academic division is required.');
  }
});

export const User = mongoose.models.User || mongoose.model('User', userSchema);
