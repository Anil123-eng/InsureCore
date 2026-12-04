import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { ok } from '../../lib/http.js';
import { getDashboard } from './service.js';

export const dashboardRouter = Router();
dashboardRouter.use(authenticate);

dashboardRouter.get('/', async (req, res) => ok(res, await getDashboard(req.auth!)));
