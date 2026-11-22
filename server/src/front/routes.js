import { Router } from 'express';
import { loadFront } from './frontRepo.js';

/**
 * GET /api/front: the front page (lead record, First Shelf, newest WANTED ads). Public and
 * the same for everyone. The reVINYL 30 index beside it is GET /api/index (Part 18).
 */
export function frontRouter(ctx) {
  const router = Router();
  router.get('/front', async (_req, res) => {
    res.json({ front: await loadFront(ctx.pool) });
  });
  return router;
}
