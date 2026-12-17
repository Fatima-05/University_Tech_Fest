import express from 'express';
import { requireRole } from '../middleware/auth.js';
import {
  advanceFestivalClock,
  createAdminUser,
  getAdminDashboard,
  listAdminUsers,
  updateFestivalSettings,
} from '../services/adminService.js';

export function createAdminRouter({ config }) {
  const router = express.Router();

  router.get('/dashboard', requireRole('admin'), async (_req, res) => {
    res.json(await getAdminDashboard(config.profileId));
  });

  router.patch('/festival', requireRole('admin'), async (req, res) => {
    res.json(await updateFestivalSettings(req.body, config.profileId));
  });

  router.post('/clock', requireRole('admin'), async (req, res) => {
    res.json(await advanceFestivalClock(req.body, config.profileId));
  });

  router.get('/users', requireRole('admin'), async (req, res) => {
    res.json(await listAdminUsers(req.query));
  });

  router.post('/users', requireRole('admin'), async (req, res) => {
    const result = await createAdminUser(req.body);
    res.status(201).json(result);
  });

  return router;
}
