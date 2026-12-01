/**
 * Part 8: the front page (GET /api/front), read from trades and ads made through the real
 * order service. Every test leaves the exchange consistent (Part 7's rules).
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { mapRelease } from '../src/catalog/discogsMapping.js';
import releaseFixture from '../src/catalog/fixtures/release-249504.json' with { type: 'json' };
import { upsertRelease } from '../src/catalog/releasesRepo.js';
import { FIRST_SHELF } from '../src/front/firstShelf.js';
import { loadFirstShelf, loadFront } from '../src/front/frontRepo.js';
import { createTestContext, expectExchangeConsistent, resetDatabase } from './helpers.js';
import { NM, RELEASE, traders, VG, VG_PLUS } from './traders.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });
const { signUp, addCopy, placeBid, query } = traders(ctx, app);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

/** Two more pressings, cached as if from Discogs (the fake Discogs only knows 249504). */
const SECOND = 1001;
const THIRD = 1002;

async function cacheRelease(id, title, extra = {}) {
  await upsertRelease(ctx.pool, { ...mapRelease(releaseFixture), id, title, ...extra }, new Date());
}

let seller;
let buyer;

beforeEach(async () => {
  await resetDatabase(ctx.pool);
  ctx.orders.books.clear();
  await cacheRelease(RELEASE, 'Never Gonna Give You Up');
  await cacheRelease(SECOND, 'Second Record');
  await cacheRelease(THIRD, 'Third Record');
  seller = await signUp('seller');
  buyer = await signUp('buyer');
});
afterEach(() => expectExchangeConsistent(ctx));
afterAll(() => ctx.pool.end());

/** List a copy and have the buyer take it: one sale. Returns the trade id. */
async function sale(releaseId, price, grade = VG_PLUS) {
  const copy = await addCopy(seller, { releaseId, grade });
  await seller.post('/api/orders', { side: 'ask', copyId: copy.id, price }).expect(201);
  const { body } = await placeBid(buyer, price, grade, { releaseId }).expect(201);
  return body.trade.id;
}

/** Move a trade back in time, out of this week. */
const backdate = (tradeId, days) =>
  query(`UPDATE trades SET created_at = now() - make_interval(days => $2) WHERE id = $1`, [
    tradeId,
    days,
  ]);

describe('the lead record', () => {
  it('is missing on an empty exchange, and so is everything else', async () => {
    await resetDatabase(ctx.pool);
    const { body } = await request(app).get('/api/front').expect(200);
    expect(body.front).toMatchObject({ lead: null, firstShelf: [], wanted: [] });
    expect(Date.parse(body.front.asOf)).not.toBeNaN();
  });

  it('is the pressing that sold most this week, with the facts to write it from', async () => {
    await sale(RELEASE, '12', VG);
    await sale(SECOND, '20', NM);
    await sale(SECOND, '24', NM);
    await sale(SECOND, '15');
    // Still for sale: two copies; and a WANTED ad below them.
    const nm = await addCopy(seller, { releaseId: SECOND, grade: NM });
    await seller.post('/api/orders', { side: 'ask', copyId: nm.id, price: '30' }).expect(201);
    const vg = await addCopy(seller, { releaseId: SECOND, grade: VG });
    await seller.post('/api/orders', { side: 'ask', copyId: vg.id, price: '9' }).expect(201);
    await placeBid(buyer, '8', VG, { releaseId: SECOND }).expect(201);

    const { body } = await request(app).get('/api/front').expect(200);
    expect(body.front.lead).toEqual({
      reason: 'sales',
      release: expect.objectContaining({ id: SECOND, title: 'Second Record' }),
      weekSales: 3,
      // The last sale was VG+; there's no VG+ sale before it to compare with.
      lastSale: { price: '15.00', grade: VG_PLUS, change: null },
      forSale: { count: 2, cheapest: { price: '9.00', grade: VG } },
      wanted: { count: 1, best: { price: '8.00', minGrade: VG } },
      photo: null,
    });
  });

  it('breaks a tie with the pressing that sold most recently, and skips refunds', async () => {
    await backdate(await sale(SECOND, '20'), 2);
    await backdate(await sale(THIRD, '20'), 1);
    const refunded = await sale(RELEASE, '20');
    await seller.post(`/api/trades/${refunded}/cancel`).expect(200);
    expect((await loadFront(ctx.pool)).lead.release.id).toBe(THIRD);
  });

  it('counts a sale the database stamped a moment ahead of this server’s clock', async () => {
    const trade = await sale(SECOND, '20');
    // As if the database's clock ran a second ahead of the server's.
    await query(`UPDATE trades SET created_at = now() + interval '1 second' WHERE id = $1`, [
      trade,
    ]);
    const { lead } = await loadFront(ctx.pool);
    expect(lead).toMatchObject({ reason: 'sales', weekSales: 1, release: { id: SECOND } });
    expect(lead.lastSale).toMatchObject({ price: '20.00' });
  });

  it('says how much the last sale moved against the same grade', async () => {
    await sale(SECOND, '20', NM);
    await sale(SECOND, '17.50', NM);
    const { lead } = await loadFront(ctx.pool);
    expect(lead.lastSale).toEqual({ price: '17.50', grade: NM, change: '-2.50' });
  });

  it('credits the seller for a photo of a copy that’s for sale', async () => {
    await sale(SECOND, '20');
    const copy = await addCopy(seller, { releaseId: SECOND });
    await seller.upload(`/api/crate/${copy.id}/photos`, PNG, 'image/png').expect(201);
    await seller.post('/api/orders', { side: 'ask', copyId: copy.id, price: '30' }).expect(201);
    const { lead } = await loadFront(ctx.pool);
    expect(lead.photo).toEqual({ url: `/api/copies/${copy.id}/photos/1`, seller: 'seller' });
    await request(app).get(lead.photo.url).expect(200);
  });

  it('is the pressing with the most ads in a week with no sales', async () => {
    await backdate(await sale(RELEASE, '20'), 20);
    await placeBid(buyer, '5', VG, { releaseId: THIRD }).expect(201);
    await placeBid(buyer, '6', VG, { releaseId: THIRD }).expect(201);
    await placeBid(buyer, '7', VG, { releaseId: SECOND }).expect(201);
    expect((await loadFront(ctx.pool)).lead).toMatchObject({
      reason: 'ads',
      release: { id: THIRD },
      weekSales: 0,
      lastSale: null,
      wanted: { count: 2, best: { price: '6.00', minGrade: VG } },
    });
  });
});

describe('the First Shelf', () => {
  it('is in our order, only the picks we have cached, with the cheapest copy', async () => {
    const [first, second, third] = FIRST_SHELF;
    await cacheRelease(third.releaseId, 'Third Pick');
    await cacheRelease(first.releaseId, 'First Pick', { year: 1959 });
    const copy = await addCopy(seller, { releaseId: first.releaseId, grade: NM });
    await seller.post('/api/orders', { side: 'ask', copyId: copy.id, price: '64' }).expect(201);

    const picks = await loadFirstShelf(ctx.pool);
    expect(picks.map((pick) => [pick.release.title, pick.head, pick.cheapest])).toEqual([
      ['First Pick', first.head, { price: '64.00', grade: NM }],
      ['Third Pick', third.head, null],
    ]);
    expect(picks[0].release.year).toBe(1959);
    expect(picks.some((pick) => pick.release.id === second.releaseId)).toBe(false);
  });
});

describe('the First Shelf’s price', () => {
  it('is the cheapest copy that plays well, VG or better, before a rougher one', async () => {
    const [pick] = FIRST_SHELF;
    await cacheRelease(pick.releaseId, 'First Pick');
    const list = async (grade, price) => {
      const copy = await addCopy(seller, { releaseId: pick.releaseId, grade });
      await seller.post('/api/orders', { side: 'ask', copyId: copy.id, price }).expect(201);
    };
    await list(4, '5'); // G+
    expect((await loadFirstShelf(ctx.pool))[0].cheapest).toEqual({ price: '5.00', grade: 4 });
    await list(VG_PLUS, '20');
    await list(VG, '25');
    expect((await loadFirstShelf(ctx.pool))[0].cheapest).toEqual({
      price: '20.00',
      grade: VG_PLUS,
    });
  });
});

describe('the newest WANTED ads', () => {
  it('show the buyer’s trades, never their name', async () => {
    await sale(SECOND, '20');
    await placeBid(buyer, '5', VG, { releaseId: THIRD, note: 'Any copy that plays' }).expect(201);
    await placeBid(buyer, '6', NM, { releaseId: SECOND }).expect(201);
    const { body } = await request(app).get('/api/front').expect(200);
    expect(body.front.wanted).toEqual([
      expect.objectContaining({
        release: expect.objectContaining({ id: SECOND, title: 'Second Record' }),
        price: '6.00',
        minGrade: NM,
        buyer: { trades: 0, bot: false },
      }),
      expect.objectContaining({
        release: expect.objectContaining({ id: THIRD }),
        note: 'Any copy that plays',
      }),
    ]);
    expect(JSON.stringify(body.front.wanted)).not.toMatch(/"buyer"\s*:\s*"|buyer@|"name"/);
  });

  it('say when the buyer is a trading bot', async () => {
    const [bot] = await ctx.bots.ensureBots();
    await ctx.orders.place(
      { id: bot.id },
      { side: 'bid', releaseId: THIRD, price: '4', minGrade: VG },
    );
    const { wanted } = await loadFront(ctx.pool);
    expect(wanted[0].buyer).toEqual({ trades: 0, bot: true });
  });

  it('put people’s ads before the bots’, even older ones', async () => {
    await placeBid(buyer, '5', VG, { releaseId: THIRD }).expect(201);
    const [bot] = await ctx.bots.ensureBots();
    await ctx.orders.place(
      { id: bot.id },
      { side: 'bid', releaseId: SECOND, price: '4', minGrade: VG },
    );
    const { wanted } = await loadFront(ctx.pool);
    expect(wanted.map((ad) => ad.buyer.bot)).toEqual([false, true]);
  });
});
