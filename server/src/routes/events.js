import express from 'express';
import { listPublicEvents, getEventDetailsByCode } from '../services/eventService.js';
import { requireFestivalConfig } from '../services/festivalService.js';

export function createEventsRouter() {
  const router = express.Router();

  // Public catalog: search, format/state filters, sorting and pagination.
  router.get('/', async (req, res) => {
    const config = await requireFestivalConfig();
    res.json(await listPublicEvents(config, req.query));
  });

  // Public Event Details. Drafts are rejected for everyone except owner/admin.
  router.get('/:code', async (req, res) => {
    const config = await requireFestivalConfig();
    const event = await getEventDetailsByCode(req.params.code, req.currentUser, config);
    res.json({ event });
  });

  return router;
}
