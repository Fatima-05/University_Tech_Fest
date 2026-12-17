import mongoose from 'mongoose';

export const FESTIVAL_CONFIG_ID = 'festival';

const festivalConfigSchema = new mongoose.Schema(
  {
    _id: {
      type: String,
      default: FESTIVAL_CONFIG_ID,
    },
    title: {
      type: String,
      required: [true, 'Festival title is required.'],
      trim: true,
      maxlength: [120, 'Festival title must be at most 120 characters.'],
    },
    /**
     * First day of the festival as a Pakistan calendar date (YYYY-MM-DD).
     * The festival spans this date and the following two calendar days.
     */
    firstDate: {
      type: String,
      required: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, 'First date must use YYYY-MM-DD.'],
    },
    /**
     * The stored festival clock. It is advanced only by an administrator and
     * is never derived from the real system time when reading data.
     */
    clockAt: {
      type: Date,
      required: true,
    },
    /**
     * Permanently set by the first successful event publication. Once true,
     * the festival's first date can never change, even if the event is later
     * unpublished.
     */
    datesLocked: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  },
);

export const FestivalConfig =
  mongoose.models.FestivalConfig || mongoose.model('FestivalConfig', festivalConfigSchema);
