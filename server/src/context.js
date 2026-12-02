/**
 * Everything the routes share: settings, the database pool and services.
 * Tests build their own context with a fake Discogs (server/test/helpers.js).
 */
import { AlertService } from './alerts/alertService.js';
import { PricingService } from './analytics/pricingService.js';
import { AuctionService } from './auctions/auctionService.js';
import { BotService } from './bots/botService.js';
import { CatalogService } from './catalog/catalogService.js';
import { DiscogsClient } from './catalog/discogsClient.js';
import { RateWindow } from './catalog/rateWindow.js';
import { CollectionImport } from './collection/importService.js';
import { createPool } from './db/pool.js';
import { sessionFromCookie } from './auth/sessions.js';
import { MarketHub } from './market/hub.js';
import { loadMarket } from './market/marketRepo.js';
import { OrderService } from './orders/orderService.js';
import { TradeService } from './trades/tradeService.js';

/**
 * @typedef {object} AppContext
 * @property {import('./config.js').Config} config
 * @property {import('pg').Pool} pool
 * @property {CatalogService} catalog
 * @property {import('./market/live.js').LiveUpdates} live tells browsers what changed. Here it's
 *   the WebSocket hub; index.js attaches it to the HTTP server.
 * @property {OrderService} orders places and cancels orders, and keeps each pressing's book
 * @property {TradeService} trades ships, completes and refunds trades
 * @property {CollectionImport} collection previews and imports Discogs collections
 * @property {PricingService} pricing fair value per grade and the chance of selling (Part 13)
 * @property {AuctionService} auctions sealed-bid second-price auctions (Part 16)
 * @property {BotService} bots the market-making bots (Part 19)
 * @property {AlertService} alerts price alerts and notices (Part 20)
 */

/** @param {import('./config.js').Config} config @returns {AppContext} */
export function createContext(config) {
  const pool = createPool(config.DATABASE_URL);
  const discogs = new DiscogsClient({
    token: config.DISCOGS_TOKEN,
    userAgent: config.DISCOGS_USER_AGENT,
    limiter: new RateWindow({
      limit: config.DISCOGS_REQUESTS_PER_MINUTE,
      windowMs: 60_000,
      maxWaitMs: 5_000,
    }),
  });
  const catalog = new CatalogService({
    pool,
    source: discogs,
    maxAgeMs: config.CATALOG_MAX_AGE_HOURS * 3_600_000,
  });
  if (!discogs.hasToken)
    console.warn('[catalog] DISCOGS_TOKEN is not set: record search is disabled');
  const live = new MarketHub({
    loadMarket: (releaseId) => loadMarket(pool, releaseId),
    authenticate: sessionFromCookie(pool),
    trustProxy: config.isProduction,
  });
  const orders = new OrderService({ pool, catalog, live });
  const trades = new TradeService({ pool, live });
  const pricing = new PricingService({ pool });
  return {
    config,
    pool,
    catalog,
    live,
    orders,
    trades,
    collection: new CollectionImport({ pool, source: discogs }),
    pricing,
    auctions: new AuctionService({ pool, live }),
    bots: new BotService({ pool, orders, trades, pricing }),
    alerts: new AlertService({ pool, live, catalog }),
  };
}
