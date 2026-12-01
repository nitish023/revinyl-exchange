/**
 * The Express app: security headers, JSON parsing, the API routes, and in
 * production the built client from client/dist.
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import { alertsRouter } from './alerts/routes.js';
import { enforceKeyScopes } from './apiKeys/apiKeyAuth.js';
import { apiKeysRouter } from './apiKeys/routes.js';
import { accountRouter } from './auth/accountRoutes.js';
import { authenticate } from './auth/middleware.js';
import { analyticsRouter } from './analytics/routes.js';
import { auctionsRouter } from './auctions/routes.js';
import { authRouter } from './auth/routes.js';
import { catalogRouter } from './catalog/routes.js';
import { collectionRouter } from './collection/routes.js';
import { crateRouter } from './crate/routes.js';
import { errorHandler, notFound } from './errors.js';
import { frontRouter } from './front/routes.js';
import { rateLimiter } from './http/rateLimit.js';
import { sameOrigin } from './http/sameOrigin.js';
import { ledgerRouter } from './ledger/routes.js';
import { marketRouter } from './market/routes.js';
import { ordersRouter } from './orders/routes.js';
import { roomRouter } from './room/routes.js';
import { sellersRouter } from './sellers/routes.js';
import { tradesRouter } from './trades/routes.js';

const CLIENT_DIST = fileURLToPath(new URL('../../client/dist/', import.meta.url));

/**
 * @param {import('./context.js').AppContext} ctx
 * @param {{ rateLimit?: boolean }} [options] tests pass rateLimit: false
 */
export function createApp(ctx, { rateLimit = true } = {}) {
  const app = express();
  // Render terminates HTTPS at its proxy; trust it so secure cookies and req.ip work.
  if (ctx.config.isProduction) app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Render already serves HTTPS; this would break testing production mode over http.
          upgradeInsecureRequests: null,
          // Record covers load straight from Discogs' image host; data: is the paper texture.
          imgSrc: ["'self'", 'data:', 'https://i.discogs.com'],
        },
      },
    }),
  );
  // Part 9: no camera, microphone, location or payment APIs for anything on our pages.
  app.use((_req, res, next) => {
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    next();
  });
  app.use(
    express.json({
      limit: '10kb',
      // Part 21: a signed API request signs a hash of the exact bytes sent.
      verify: (req, _res, bytes) => {
        req.rawBody = bytes;
      },
    }),
  );

  app.get('/api/health', async (_req, res) => {
    const database = await ctx.pool
      .query('SELECT 1')
      .then(() => true)
      .catch(() => false);
    res.status(database ? 200 : 503).json({ ok: database, database });
  });

  // Part 9: API answers are about one person (wallets, sessions) or change by the second
  // (the market), so no browser or proxy may keep a copy. A route can say otherwise: ad
  // photos do.
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  app.use('/api', authenticate(ctx.pool), sameOrigin, enforceKeyScopes);
  // A ceiling for any one visitor across the whole API, well above what a person clicking
  // around needs: the routes that write or cost something have tighter limits of their own.
  app.use('/api', rateLimiter({ enabled: rateLimit, windowMs: 60_000, limit: 600, perUser: true }));
  app.use('/api', authRouter(ctx, { rateLimit }));
  app.use('/api', accountRouter(ctx, { rateLimit }));
  app.use('/api', apiKeysRouter(ctx, { rateLimit }));
  app.use('/api', catalogRouter(ctx, { rateLimit }));
  app.use('/api', marketRouter(ctx));
  app.use('/api', analyticsRouter(ctx, { rateLimit }));
  app.use('/api', auctionsRouter(ctx, { rateLimit }));
  app.use('/api', crateRouter(ctx, { rateLimit }));
  app.use('/api', ordersRouter(ctx, { rateLimit }));
  app.use('/api', tradesRouter(ctx, { rateLimit }));
  app.use('/api', collectionRouter(ctx, { rateLimit }));
  app.use('/api', roomRouter(ctx));
  app.use('/api', ledgerRouter(ctx));
  app.use('/api', sellersRouter(ctx));
  app.use('/api', frontRouter(ctx));
  app.use('/api', alertsRouter(ctx, { rateLimit }));
  app.use('/api', (_req, _res, next) => next(notFound('Endpoint')));

  if (ctx.config.isProduction && existsSync(CLIENT_DIST)) {
    app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
    // Every other path is a page in the client's router.
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: CLIENT_DIST }));
  }

  app.use(errorHandler);
  return app;
}
