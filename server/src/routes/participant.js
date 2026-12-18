import express from 'express';
import { requireRole } from '../middleware/auth.js';
import { Event } from '../models/Event.js';
import { AppError } from '../lib/errors.js';
import { getOpenEvents, requireFestivalConfig } from '../services/festivalService.js';
import { toFestivalDto, toUserDto } from '../services/dto.js';
import {
  createTeamEntry,
  createWorkshopEntry,
  listParticipantEntries,
  withdrawEntryAsParticipant,
} from '../services/registrationService.js';
import {
  acceptInvitation,
  createTeam,
  declineInvitation,
  getMyTeamByEvent,
  inviteToTeam,
  leaveTeam,
  listMyInvitations,
  listMyTeams,
  revokeInvitation,
  transferCaptain,
} from '../services/teamService.js';
import {
  listNoticesForUser,
  markAllNoticesRead,
  markNoticeRead,
} from '../services/noticeService.js';

export function createParticipantRouter({ profileId }) {
  const router = express.Router();
  const participantOnly = requireRole('participant');

  // GET /api/participant/dashboard — open events, allowance, entries, teams,
  // invitation counts and unread notices for the signed-in participant.
  router.get('/dashboard', participantOnly, async (req, res) => {
    const config = await requireFestivalConfig();
    const [openEvents, entryData, teamData, invitationData, noticeData] = await Promise.all([
      getOpenEvents(config.clockAt),
      listParticipantEntries(req.currentUser),
      listMyTeams(req.currentUser),
      listMyInvitations(req.currentUser),
      listNoticesForUser(req.currentUser._id),
    ]);

    res.json({
      festival: toFestivalDto({ ...config, profileId }),
      profile: toUserDto(req.currentUser),
      openEvents,
      allowance: entryData.allowance,
      entries: entryData.entries,
      teams: teamData.teams,
      invitations: invitationData,
      notices: {
        unreadCount: noticeData.unreadCount,
        totalItems: noticeData.totalItems,
        latest: noticeData.notices.slice(0, 5),
      },
    });
  });

  // Registration entries (workshop individual entries and team entries).
  router.post('/events/:code/entries', participantOnly, async (req, res) => {
    const code = String(req.params.code || '').trim().toUpperCase();
    const event = await Event.findOne({ code, published: true }, 'format').lean();
    if (!event) throw new AppError(404, 'Event not found.');
    const body = req.body ?? {};
    const result =
      event.format === 'Competition'
        ? await createTeamEntry(req.currentUser, code, body)
        : await createWorkshopEntry(req.currentUser, code, body);
    res.status(201).json(result);
  });

  router.get('/entries', participantOnly, async (req, res) => {
    res.json(await listParticipantEntries(req.currentUser));
  });

  router.post('/entries/:id/withdraw', participantOnly, async (req, res) => {
    res.json(await withdrawEntryAsParticipant(req.currentUser, req.params.id, req.body ?? {}));
  });

  // Teams and invitations.
  router.get('/teams', participantOnly, async (req, res) => {
    res.json(await listMyTeams(req.currentUser));
  });

  router.post('/teams', participantOnly, async (req, res) => {
    const result = await createTeam(req.currentUser, req.body);
    res.status(201).json(result);
  });

  router.get('/teams/:code', participantOnly, async (req, res) => {
    res.json(await getMyTeamByEvent(req.currentUser, req.params.code));
  });

  router.post('/teams/:code/invitations', participantOnly, async (req, res) => {
    const result = await inviteToTeam(req.currentUser, req.params.code, req.body);
    res.status(201).json(result);
  });

  router.post('/teams/:code/captain', participantOnly, async (req, res) => {
    res.json(await transferCaptain(req.currentUser, req.params.code, req.body));
  });

  router.post('/teams/:code/leave', participantOnly, async (req, res) => {
    res.json(await leaveTeam(req.currentUser, req.params.code));
  });

  router.get('/invitations', participantOnly, async (req, res) => {
    res.json(await listMyInvitations(req.currentUser));
  });

  router.post('/invitations/:id/accept', participantOnly, async (req, res) => {
    res.json(await acceptInvitation(req.currentUser, req.params.id));
  });

  router.post('/invitations/:id/decline', participantOnly, async (req, res) => {
    res.json(await declineInvitation(req.currentUser, req.params.id));
  });

  router.post('/invitations/:id/revoke', participantOnly, async (req, res) => {
    res.json(await revokeInvitation(req.currentUser, req.params.id));
  });

  // Notices.
  router.get('/notices', participantOnly, async (req, res) => {
    res.json(await listNoticesForUser(req.currentUser._id));
  });

  router.post('/notices/read-all', participantOnly, async (req, res) => {
    const config = await requireFestivalConfig();
    res.json(await markAllNoticesRead(req.currentUser._id, config.clockAt));
  });

  router.post('/notices/:id/read', participantOnly, async (req, res) => {
    const config = await requireFestivalConfig();
    res.json(await markNoticeRead(req.currentUser._id, req.params.id, config.clockAt));
  });

  return router;
}
