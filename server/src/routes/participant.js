import express from 'express';
import { requireRole } from '../middleware/auth.js';
import { getOpenEvents, requireFestivalConfig } from '../services/festivalService.js';
import { toFestivalDto, toUserDto } from '../services/dto.js';

export function createParticipantRouter({ profileId }) {
  const router = express.Router();

  // GET /api/participant/dashboard — open events and the participant's own details.
  router.get('/dashboard', requireRole('participant'), async (req, res) => {
    const config = await requireFestivalConfig();
    const openEvents = await getOpenEvents(config.clockAt);

    res.json({
      festival: toFestivalDto({ ...config, profileId }),
      profile: toUserDto(req.currentUser),
      openEvents,
    });
  });

  return router;
}
