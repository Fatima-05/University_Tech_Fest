import express from 'express';
import { User } from '../models/User.js';
import { AppError } from '../lib/errors.js';
import { requireJsonObject, requiredText } from '../lib/validation.js';
import { requireRole } from '../middleware/auth.js';
import { toUserDto } from '../services/dto.js';

const EDITABLE_PROFILE_FIELDS = new Set(['name', 'university']);

export function createProfileRouter() {
  const router = express.Router();

  router.get('/', requireRole('participant'), (req, res) => {
    res.json({ user: toUserDto(req.currentUser) });
  });

  // PATCH /api/profile — participants may change their name and university only.
  router.patch('/', requireRole('participant'), async (req, res) => {
    const body = requireJsonObject(req.body);
    const keys = Object.keys(body);

    if (keys.length === 0) {
      throw new AppError(400, 'Provide a name or university to update.');
    }

    const disallowed = keys.filter((key) => !EDITABLE_PROFILE_FIELDS.has(key));
    if (disallowed.length > 0) {
      throw new AppError(400, 'Only name and university can be changed.');
    }

    const updates = {};
    if (Object.prototype.hasOwnProperty.call(body, 'name')) {
      updates.name = requiredText(body.name, 'Name', { max: 100 });
    }
    if (Object.prototype.hasOwnProperty.call(body, 'university')) {
      updates.university = requiredText(body.university, 'University', { max: 150 });
    }

    const updated = await User.findByIdAndUpdate(
      req.currentUser._id,
      { $set: updates },
      { returnDocument: 'after', runValidators: true },
    ).lean();

    if (!updated) {
      throw new AppError(401, 'Please sign in to continue.');
    }

    res.json({ message: 'Profile updated.', user: toUserDto(updated) });
  });

  return router;
}
