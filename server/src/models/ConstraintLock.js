import mongoose from 'mongoose';

/**
 * Short-lived advisory locks stored in MongoDB. Used to serialize
 * constraint-sensitive writes (same-fee competition publication/edit and the
 * festival date lock) across requests and across server instances.
 *
 * A lock expires automatically so a crashed request can never block the
 * application permanently.
 */
const constraintLockSchema = new mongoose.Schema(
  {
    _id: { type: String },
    token: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { versionKey: false },
);

export const ConstraintLock =
  mongoose.models.ConstraintLock || mongoose.model('ConstraintLock', constraintLockSchema);
