import express from 'express';
import { requireRole } from '../middleware/auth.js';
import { toUserDto } from '../services/dto.js';

export function createJudgeRouter() {
  const router = express.Router();

  // Judges can sign in and view their own account identity only.
  router.get('/identity', requireRole('judge'), (req, res) => {
    res.json({ user: toUserDto(req.currentUser) });
  });

  return router;
}
