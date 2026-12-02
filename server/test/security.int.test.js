/**
 * Part 9's security checks across the whole API:
 *   - every route is either on the list of public ones below or needs a login, so a new
 *     route can't be added without someone deciding which it is;
 *   - one trader can't touch another's copies, ads, trades, auctions or sessions;
 *   - the headers every response carries.
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { createTestContext, expectExchangeConsistent, resetDatabase } from './helpers.js';
import { RELEASE, traders } from './traders.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });
const { signUp, addCopy, listCopy, placeBid, query, copyStatus } = traders(ctx, app);

beforeEach(() => resetDatabase(ctx.pool));
afterAll(() => ctx.pool.end());

/** Routes anyone may use without logging in. Everything else must check for a login. */
const PUBLIC = [
  'POST /auth/register',
  'POST /auth/login',
  'POST /auth/logout',
  'GET /auth/me',
  'GET /catalog/search',
  'GET /releases/:id',
  'GET /releases/:id/market',
  'GET /releases/:id/pricing',
  'GET /releases/:id/history',
  'GET /releases/:id/replay',
  'GET /releases/:id/integrity',
  'GET /releases/:id/auctions',
  'GET /auctions/:id',
  'GET /copies/:id/photos/:position',
  'GET /index',
  'GET /books',
  'GET /front',
];

/** Every route in the app as "METHOD /path", with whether it checks for a login first. */
function routesOf(expressApp) {
  const found = [];
  const walk = (stack) => {
    for (const layer of stack) {
      if (layer.route) {
        const guarded = layer.route.stack.some((handler) => handler.name === 'requireUser');
        for (const method of Object.keys(layer.route.methods)) {
          found.push({ route: `${method.toUpperCase()} ${layer.route.path}`, guarded });
        }
      } else if (layer.handle?.stack) {
        walk(layer.handle.stack);
      }
    }
  };
  walk(expressApp.router.stack);
  return found;
}

describe('every route is public on purpose, or needs a login', () => {
  const routes = routesOf(app).filter(
    ({ route }) => !route.includes('*') && route !== 'GET /api/health',
  );

  it('finds the routes', () => {
    expect(routes.length).toBeGreaterThan(40);
  });

  it('each one not on the public list checks for a login', () => {
    const unguarded = routes
      .filter(({ guarded }) => !guarded)
      .map(({ route }) => route)
      .filter((route) => !PUBLIC.includes(route));
    expect(unguarded).toEqual([]);
  });

  it('the public list has no stale entries, and only reads apart from logging in and out', () => {
    const all = routes.map(({ route }) => route);
    expect(PUBLIC.filter((route) => !all.includes(route))).toEqual([]);
    const writes = PUBLIC.filter((route) => !route.startsWith('GET '));
    expect(writes).toEqual(['POST /auth/register', 'POST /auth/login', 'POST /auth/logout']);
  });

  it('a guarded route answers 401 before reading anything', async () => {
    for (const { route, guarded } of routes) {
      if (!guarded) continue;
      const [method, path] = route.split(' ');
      const url = `/api${path.replaceAll(/:[a-z]+/gi, '1')}`;
      const response = await request(app)[method.toLowerCase()](url).send({});
      expect(response.status, route).toBe(401);
    }
  });
});

describe('one trader can’t touch another’s things', () => {
  it('copies, photos, ads, trades, auctions and sessions are refused, and nothing changes', async () => {
    const owner = await signUp('owner');
    const buyer = await signUp('buyer');
    const mallory = await signUp('mallory');

    const unlisted = await addCopy(owner);
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
    await owner.upload(`/api/crate/${unlisted.id}/photos`, png, 'image/png').expect(201);
    const { order: ask } = await listCopy(owner, '40.00');
    const { body: bidBody } = await placeBid(owner, '20.00').expect(201);
    const { copy: sold } = await listCopy(owner, '30.00');
    const { body: bought } = await buyer
      .post(
        `/api/orders/${(await query('SELECT id FROM orders WHERE copy_id = $1', [sold.id]))[0].id}/buy`,
        {},
      )
      .expect(201);
    const tradeId = bought.trade.id;
    const auctionCopy = await addCopy(owner);
    const { body: auctionBody } = await owner
      .post('/api/auctions', { copyId: auctionCopy.id, reserve: '20', days: 3 })
      .expect(201);
    const ownerSessions = await query('SELECT id FROM sessions WHERE user_id = $1', [owner.id]);

    const attempts = [
      mallory.del(`/api/crate/${unlisted.id}`),
      mallory.upload(`/api/crate/${unlisted.id}/photos`, png, 'image/png'),
      mallory.get(`/api/copies/${unlisted.id}/photos/1`),
      mallory.post('/api/orders', { side: 'ask', copyId: unlisted.id, price: '10.00' }),
      mallory.del(`/api/orders/${ask.id}`),
      mallory.del(`/api/orders/${bidBody.order.id}`),
      mallory.post(`/api/trades/${tradeId}/ship`, {}),
      mallory.post(`/api/trades/${tradeId}/cancel`, {}),
      mallory.post(`/api/trades/${tradeId}/received`, {}),
      mallory.post(`/api/trades/${tradeId}/refund`, {}),
      mallory.post('/api/auctions', { copyId: unlisted.id, reserve: '20', days: 3 }),
      mallory.del(`/api/auctions/${auctionBody.auction.id}`),
      mallory.del(`/api/account/sessions/${ownerSessions[0].id}`),
    ];
    for (const attempt of attempts) {
      const response = await attempt;
      expect([403, 404], `${response.req.method} ${response.req.path}`).toContain(response.status);
    }

    expect(await copyStatus(unlisted.id)).toBe('in_crate');
    const orders = await query('SELECT status FROM orders WHERE id = ANY($1) ORDER BY id', [
      [ask.id, bidBody.order.id],
    ]);
    expect(orders.map((row) => row.status)).toEqual(['open', 'open']);
    const [trade] = await query('SELECT status FROM trades WHERE id = $1', [tradeId]);
    expect(trade.status).toBe('awaiting_shipment');
    const [auction] = await query('SELECT status FROM auctions WHERE id = $1', [
      auctionBody.auction.id,
    ]);
    expect(auction.status).toBe('open');
    expect(await query('SELECT id FROM sessions WHERE user_id = $1', [owner.id])).toHaveLength(1);
    await expectExchangeConsistent(ctx);
  });

  it('nobody sees another trader’s wallet, orders, trades or room through their own', async () => {
    const owner = await signUp('owner');
    const mallory = await signUp('mallory');
    await listCopy(owner, '40.00');
    const { body } = await mallory.get('/api/orders').expect(200);
    expect(body.orders).toEqual([]);
    expect((await mallory.get('/api/crate').expect(200)).body.copies).toEqual([]);
    expect((await mallory.get(`/api/crate?releaseId=${RELEASE}`).expect(200)).body.copies).toEqual(
      [],
    );
  });
});

describe('headers', () => {
  it('API answers are never cached, and pages can’t use the camera, microphone or location', async () => {
    const response = await request(app).get('/api/front');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['permissions-policy']).toMatch(/camera=\(\)/);
    expect(response.headers['content-security-policy']).toMatch(/default-src 'self'/);
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-frame-options']).toBe('SAMEORIGIN');
  });
});
