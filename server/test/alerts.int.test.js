/**
 * Part 20: price alerts and notices against the real database.
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_ACTIVE_ALERTS } from '../../shared/index.js';
import { createApp } from '../src/app.js';
import { findBrokenRules } from '../src/orders/exchangeRules.js';
import { createTestContext, expectExchangeConsistent, resetDatabase } from './helpers.js';
import { NM, RELEASE, traders, VG, VG_PLUS } from './traders.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });
const { signUp, listCopy, placeBid } = traders(ctx, app);

beforeEach(async () => {
  await ctx.alerts.idle();
  await resetDatabase(ctx.pool);
  ctx.live.messages.length = 0;
});
// Every test ends with the exchange's rules, including Part 20's: one notice per alert that
// went off, about the ad that set it off.
afterEach(async () => {
  await ctx.alerts.idle();
  await expectExchangeConsistent(ctx);
});
afterAll(async () => {
  await ctx.alerts.idle();
  await ctx.pool.end();
});

const watch = (user, body) =>
  user.post('/api/alerts', { releaseId: RELEASE, kind: 'for_sale', grade: VG_PLUS, ...body });
const noticesTo = (user) =>
  ctx.live.messages.filter((m) => m.userId === user.id && m.message.type === 'notice');

describe('a buyer’s alert: a copy listed at or under a price', () => {
  it('goes off for the first good-enough copy at the price, and tells the buyer at once', async () => {
    const [buyer, seller] = [await signUp('buyer'), await signUp('seller')];
    const { body } = await watch(buyer, { price: '40.00' }).expect(201);
    expect(body.alert).toMatchObject({
      kind: 'for_sale',
      price: '40.00',
      grade: VG_PLUS,
      status: 'active',
    });

    // Too dear, then not good enough: nothing yet.
    await listCopy(seller, '45.00', VG_PLUS);
    await listCopy(seller, '30.00', VG);
    await ctx.alerts.idle();
    expect(noticesTo(buyer)).toEqual([]);

    const { order } = await listCopy(seller, '39.00', NM);
    await ctx.alerts.idle();
    const [sent] = noticesTo(buyer);
    expect(sent.message.notice).toMatchObject({
      alertKind: 'for_sale',
      orderId: order.id,
      price: '39.00',
      grade: NM,
      release: { id: RELEASE },
      read: false,
    });

    const { body: inbox } = await buyer.get('/api/notices').expect(200);
    expect(inbox.unread).toBe(1);
    expect(inbox.notices).toHaveLength(1);
    const { body: alerts } = await buyer.get('/api/alerts').expect(200);
    expect(alerts.alerts[0]).toMatchObject({ status: 'triggered', orderId: order.id });
    await expectExchangeConsistent(ctx);
  });

  it('goes off at once if a matching copy is already up, picking the cheapest', async () => {
    const [buyer, seller] = [await signUp('buyer'), await signUp('seller')];
    await listCopy(seller, '35.00', VG_PLUS);
    const { order: cheapest } = await listCopy(seller, '32.00', NM);
    await ctx.alerts.idle();
    const { body } = await watch(buyer, { price: '40.00' }).expect(201);
    expect(body.alert).toMatchObject({ status: 'triggered', orderId: cheapest.id });
    expect(noticesTo(buyer)).toHaveLength(1);
  });

  it('ignores your own ads', async () => {
    const buyer = await signUp('buyer');
    await listCopy(buyer, '20.00', NM);
    const { body } = await watch(buyer, { price: '40.00' }).expect(201);
    expect(body.alert.status).toBe('active');
  });

  it('goes off once, however many matching ads arrive together', async () => {
    const [buyer, seller] = [await signUp('buyer'), await signUp('seller')];
    await watch(buyer, { price: '40.00' }).expect(201);
    await Promise.all([30, 31, 32, 33].map((dollars) => listCopy(seller, `${dollars}.00`, NM)));
    await ctx.alerts.idle();
    // And checking again by hand finds nothing more to do.
    expect(await ctx.alerts.check(RELEASE)).toBe(0);
    expect(noticesTo(buyer)).toHaveLength(1);
    const { rows } = await ctx.pool.query('SELECT count(*)::int AS n FROM notices');
    expect(rows[0].n).toBe(1);
  });
});

describe('a seller’s alert: someone wanting a copy at or over a price', () => {
  it('goes off for a WANTED ad at the price that my grade is good enough for', async () => {
    const [seller, buyer] = [await signUp('seller'), await signUp('buyer')];
    await watch(seller, { kind: 'wanted', price: '50.00', grade: VG_PLUS }).expect(201);

    await placeBid(buyer, '45.00', VG).expect(201); // not enough money
    await placeBid(buyer, '60.00', NM).expect(201); // wants better than my copy
    await ctx.alerts.idle();
    expect(noticesTo(seller)).toEqual([]);

    await placeBid(buyer, '55.00', VG_PLUS).expect(201);
    await ctx.alerts.idle();
    expect(noticesTo(seller).map((m) => m.message.notice)).toMatchObject([
      { alertKind: 'wanted', price: '55.00', grade: VG_PLUS },
    ]);
  });
});

describe('managing alerts and notices', () => {
  it('removes an active alert, but not one that already went off', async () => {
    const [buyer, seller] = [await signUp('buyer'), await signUp('seller')];
    const { body: first } = await watch(buyer, { price: '10.00' }).expect(201);
    await buyer.del(`/api/alerts/${first.alert.id}`).expect(204);
    await listCopy(seller, '9.00', NM);
    await ctx.alerts.idle();
    expect(noticesTo(buyer)).toEqual([]);

    const { body: second } = await watch(buyer, { price: '10.00' }).expect(201);
    expect(second.alert.status).toBe('triggered');
    const refused = await buyer.del(`/api/alerts/${second.alert.id}`).expect(409);
    expect(refused.body.error.message).toBe('That alert has already gone off');
  });

  it('keeps alerts and notices private to their owner', async () => {
    const [owner, other, seller] = [
      await signUp('owner'),
      await signUp('other'),
      await signUp('sella'),
    ];
    const { body } = await watch(owner, { price: '10.00' }).expect(201);
    await other.del(`/api/alerts/${body.alert.id}`).expect(404);
    expect((await other.get('/api/alerts').expect(200)).body.alerts).toEqual([]);
    await listCopy(seller, '9.00', NM);
    await ctx.alerts.idle();
    expect((await other.get('/api/notices').expect(200)).body).toEqual({ notices: [], unread: 0 });
  });

  it('marks notices read up to one, and filters alerts by pressing', async () => {
    const [buyer, seller] = [await signUp('buyer'), await signUp('seller')];
    await watch(buyer, { price: '40.00' }).expect(201);
    await watch(buyer, { kind: 'wanted', price: '1.00', grade: NM }).expect(201);
    await listCopy(seller, '39.00', NM);
    await placeBid(seller, '5.00', VG).expect(201);
    await ctx.alerts.idle();
    const { body } = await buyer.get('/api/notices').expect(200);
    expect(body.unread).toBe(2);
    const [newest, oldest] = body.notices;
    expect((await buyer.post('/api/notices/read', { upTo: oldest.id }).expect(200)).body).toEqual({
      unread: 1,
    });
    expect((await buyer.post('/api/notices/read', { upTo: newest.id }).expect(200)).body).toEqual({
      unread: 0,
    });
    expect((await buyer.get(`/api/alerts?releaseId=${RELEASE}`)).body.alerts).toHaveLength(2);
    expect((await buyer.get('/api/alerts?releaseId=1')).body.alerts).toEqual([]);
  });

  it(`allows ${MAX_ACTIVE_ALERTS} active alerts at once`, async () => {
    const buyer = await signUp('buyer');
    for (let i = 0; i < MAX_ACTIVE_ALERTS; i += 1) {
      await watch(buyer, { price: `${i + 1}.00` }).expect(201);
    }
    const refused = await watch(buyer, { price: '99.00' }).expect(409);
    expect(refused.body.error.code).toBe('ALERT_LIMIT');
  });

  it('checks what it’s given', async () => {
    const buyer = await signUp('buyer');
    const bad = await buyer
      .post('/api/alerts', { releaseId: RELEASE, kind: 'sometimes', price: 'lots', grade: 9 })
      .expect(400);
    expect(Object.keys(bad.body.error.fields).sort()).toEqual(['grade', 'kind', 'price']);
    await request(app).get('/api/notices').expect(401);
  });
});

it('the exchange rules notice an alert that went off without telling anyone', async () => {
  const [buyer, seller] = [await signUp('buyer'), await signUp('seller')];
  await listCopy(seller, '9.00', NM);
  await watch(buyer, { price: '10.00' }).expect(201);
  const client = await ctx.pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM notices');
    const broken = await findBrokenRules(client);
    expect(broken.map((problem) => problem.rule)).toEqual(['alertNotices']);
    expect(broken[0].detail).toMatch(/has 0 notices/);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
