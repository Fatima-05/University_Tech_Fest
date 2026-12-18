import crypto from 'node:crypto';

import { AppError } from '../lib/errors.js';
import { ConstraintLock } from '../models/ConstraintLock.js';

const CONSTRAINT_LOCK_ID = 'event-publication-constraint';
const LOCK_TTL_MS = 15_000;
const WAIT_TIMEOUT_MS = 10_000;
const POLL_INTERVAL_MS = 20;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Run `task` while holding the database-backed event constraint lock.
 *
 * Acquisition is atomic: an expired or missing lock can be claimed by exactly
 * one caller (findOneAndUpdate on the lock document, or a unique `_id` insert
 * when no document exists). Other callers poll until the lock is released or
 * expires. The lock is always released in `finally`.
 */
export async function withConstraintLock(task) {
  const token = crypto.randomUUID();
  const startedAt = Date.now();

  for (;;) {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + LOCK_TTL_MS);
    let acquired = null;

    try {
      acquired = await ConstraintLock.findOneAndUpdate(
        { _id: CONSTRAINT_LOCK_ID, expiresAt: { $lte: now } },
        { $set: { token, expiresAt } },
        { returnDocument: 'after' },
      ).lean();
    } catch (error) {
      if (error?.code !== 11000) throw error;
    }

    if (!acquired) {
      try {
        const created = await ConstraintLock.create({
          _id: CONSTRAINT_LOCK_ID,
          token,
          expiresAt,
        });
        acquired = created.toObject();
      } catch (error) {
        if (error?.code !== 11000) throw error;
        acquired = null;
      }
    }

    if (acquired?.token === token) break;

    if (Date.now() - startedAt >= WAIT_TIMEOUT_MS) {
      throw new AppError(
        503,
        'The event constraint lock is busy. Please try again in a few seconds.',
      );
    }
    await wait(POLL_INTERVAL_MS);
  }

  try {
    return await task();
  } finally {
    await ConstraintLock.deleteOne({ _id: CONSTRAINT_LOCK_ID, token }).catch(() => {});
  }
}
