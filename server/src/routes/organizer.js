import express from 'express';
import { requireRole } from '../middleware/auth.js';
import {
  createOrganizerEvent,
  getOrganizerDashboard,
  getOrganizerEvent,
  listOrganizerEvents,
  publishOrganizerEvent,
  unpublishOrganizerEvent,
  updateOrganizerEvent,
} from '../services/organizerService.js';
import {
  getOrganizerEventEntries,
  withdrawEntryAsOwner,
} from '../services/registrationService.js';

/**
 * Organizer-only routes. Every handler also verifies ownership for a single
 * event, so one organizer can never edit, publish or unpublish another's event.
 */
export function createOrganizerRouter({ profileId }) {
  const router = express.Router();

  router.get('/dashboard', requireRole('organizer'), async (req, res) => {
    res.json(await getOrganizerDashboard(req.currentUser, profileId));
  });

  router.get('/events', requireRole('organizer'), async (req, res) => {
    res.json(await listOrganizerEvents(req.currentUser, req.query, profileId));
  });

  router.post('/events', requireRole('organizer'), async (req, res) => {
    const result = await createOrganizerEvent(req.currentUser, req.body);
    res.status(201).json(result);
  });

  router.get('/events/:code', requireRole('organizer'), async (req, res) => {
    res.json(await getOrganizerEvent(req.currentUser, req.params.code, profileId));
  });

  router.patch('/events/:code', requireRole('organizer'), async (req, res) => {
    res.json(await updateOrganizerEvent(req.currentUser, req.params.code, req.body));
  });

  router.post('/events/:code/publish', requireRole('organizer'), async (req, res) => {
    res.json(await publishOrganizerEvent(req.currentUser, req.params.code));
  });

  router.post('/events/:code/unpublish', requireRole('organizer'), async (req, res) => {
    res.json(await unpublishOrganizerEvent(req.currentUser, req.params.code));
  });

  // Owner-only entry overview: capacity, occupancy, vacancies, queue size,
  // ordered claims with blockers, rosters and entry status.
  router.get('/events/:code/entries', requireRole('organizer'), async (req, res) => {
    res.json(await getOrganizerEventEntries(req.currentUser, req.params.code));
  });

  // Owner withdrawal of an entry; a reason is mandatory.
  router.post('/events/:code/entries/:entryId/withdraw', requireRole('organizer'), async (req, res) => {
    res.json(
      await withdrawEntryAsOwner(
        req.currentUser,
        req.params.code,
        req.params.entryId,
        req.body,
      ),
    );
  });

  return router;
}
