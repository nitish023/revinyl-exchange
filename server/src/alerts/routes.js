import { Router } from 'express';
import {
  alertsQuerySchema,
  createAlertSchema,
  idParamSchema,
  readNoticesSchema,
} from '../../../shared/index.js';
import { requireUser } from '../auth/middleware.js';
import { rateLimiter } from '../http/rateLimit.js';

/**
 * Part 20: price alerts and notices.
 *
 * GET    /api/alerts?releaseId=   your alerts (active first, then recent ones that closed)
 * POST   /api/alerts              { releaseId, kind, price, grade } -> 201 { alert }, which is
 *                                 already "triggered" if a matching ad is up
 * DELETE /api/alerts/:id          stop watching -> 204
 * GET    /api/notices             your last 50 notices and how many are unread
 * POST   /api/notices/read        { upTo } -> { unread }
 */
export function alertsRouter(ctx, { rateLimit }) {
  const router = Router();
  const writes = rateLimiter({ enabled: rateLimit, windowMs: 60_000, limit: 30, perUser: true });

  router.get('/alerts', requireUser, async (req, res) => {
    const { releaseId } = alertsQuerySchema.parse(req.query);
    res.json({ alerts: await ctx.alerts.list(req.user.id, releaseId) });
  });

  router.post('/alerts', requireUser, writes, async (req, res) => {
    const input = createAlertSchema.parse(req.body ?? {});
    res.status(201).json({ alert: await ctx.alerts.create(req.user.id, input) });
  });

  router.delete('/alerts/:id', requireUser, writes, async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    await ctx.alerts.cancel(req.user.id, id);
    res.status(204).end();
  });

  router.get('/notices', requireUser, async (req, res) => {
    res.json(await ctx.alerts.notices(req.user.id));
  });

  router.post('/notices/read', requireUser, async (req, res) => {
    const { upTo } = readNoticesSchema.parse(req.body ?? {});
    res.json({ unread: await ctx.alerts.markRead(req.user.id, upTo) });
  });

  return router;
}
