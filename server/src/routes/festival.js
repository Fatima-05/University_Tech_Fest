import express from 'express';
import { getHomeData, getPublicFestival, requireFestivalConfig } from '../services/festivalService.js';

export function createFestivalRouter({ config }) {
  const router = express.Router();

  // Public festival metadata (title, dates, profile ID, stored clock).
  router.get('/festival', async (_req, res) => {
    const festivalConfig = await requireFestivalConfig();
    res.json({ festival: getPublicFestival(festivalConfig, config.profileId) });
  });

  // Home page data: festival metadata, total published events and next deadlines.
  router.get('/home', async (_req, res) => {
    const festivalConfig = await requireFestivalConfig();
    res.json(await getHomeData(festivalConfig, config.profileId));
  });

  return router;
}
