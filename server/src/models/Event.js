import mongoose from 'mongoose';
import { EVENT_FORMATS } from '../lib/eventRules.js';

const eventSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'Event code is required.'],
      unique: true,
      index: true,
      immutable: true,
      match: [/^[A-Z0-9]+$/, 'Event code may contain only uppercase English letters and digits.'],
    },
    title: {
      type: String,
      required: [true, 'Title is required.'],
      trim: true,
      maxlength: [200, 'Title must be at most 200 characters.'],
    },
    description: {
      type: String,
      required: [true, 'Description is required.'],
      trim: true,
      maxlength: [5000, 'Description must be at most 5000 characters.'],
    },
    format: {
      type: String,
      required: [true, 'Format is required.'],
      enum: EVENT_FORMATS,
    },
    capacity: {
      type: Number,
      required: [true, 'Capacity is required.'],
      validate: {
        validator: (value) => Number.isInteger(value) && value >= 1 && value <= 30,
        message: 'Capacity must be a whole number from 1 to 30.',
      },
    },
    fee: {
      type: Number,
      required: [true, 'Entry fee is required.'],
      validate: {
        validator: (value) => Number.isInteger(value) && value >= 0 && value <= 4500,
        message: 'Entry fee must be a whole number from PKR 0 to PKR 4,500.',
      },
    },
    openingAt: {
      type: Date,
      required: [true, 'Opening time is required.'],
    },
    closingAt: {
      type: Date,
      required: [true, 'Closing time is required.'],
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    published: {
      type: Boolean,
      default: false,
      index: true,
    },
    /**
     * Monotonic per-event sequence used to order requests that arrive in the
     * same festival minute. Only incremented by the registration service while
     * holding the global constraint lock.
     */
    queueSeq: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
  },
);

export const Event = mongoose.models.Event || mongoose.model('Event', eventSchema);
