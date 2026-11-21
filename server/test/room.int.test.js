/**
 * Part 6: the Listening Room, read from the demo market (src/db/seed.js). For release
 * 249504 the demo prices work out to: asks NM $24 (secondspin), VG+ $20 (harbormaster),
 * VG+ $21 (paperlantern), VG $12 (latenight), G+ $7 (groovegarden); wanted ads NM $22
 * (latenight), VG+ $17 (secondspin), VG $10 (harbormaster).
 */
import request from 'supertest';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { withTransaction } from '../src/db/pool.js';
import { DEMO_PASSWORD, DEMO_TRADERS, FIXTURE_RELEASE_ID, seedDemo } from '../src/db/seed.js';
import { postJournal, tradeJournals } from '../src/ledger/ledger.js';
import { createTestContext, expectExchangeConsistent, resetDatabase } from './helpers.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });

beforeEach(async () => {
  await resetDatabase(ctx.pool);
  ctx.orders.books.clear();
  await seedDemo(ctx.pool);
});
// Part 7: every test must leave the exchange adding up, books and database alike.
afterEach(() => expectExchangeConsistent(ctx));
afterAll(() => ctx.pool.end());

async function roomOf(name) {
  const login = await request(app)
    .post('/api/auth/login')
    .send({ email: `${name}@example.com`, password: DEMO_PASSWORD })
    .expect(200);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  const { body } = await request(app).get('/api/room').set('Cookie', cookie).expect(200);
  return body.room;
}

const idOf = async (name) =>
  (await ctx.pool.query('SELECT id FROM users WHERE display_name = $1', [name])).rows[0].id;

it('needs a login', async () => {
  await request(app).get('/api/room').expect(401);
});

describe('the shelf', () => {
  it('shows my copies newest first, with an open ad’s price', async () => {
    const room = await roomOf('groovegarden');
    const copies = room.shelf.filter((item) => item.kind === 'copy');
    expect(copies.map((copy) => [copy.condition, copy.status, copy.ask?.price ?? null])).toEqual([
      ['G+/G+', 'listed', '7.00'],
      ['VG/VG', 'in_crate', null],
    ]);
    expect(copies[0].release).toMatchObject({
      id: FIXTURE_RELEASE_ID,
      title: 'Never Gonna Give You Up',
    });
  });

  it('shows a record I bought as on its way, and the seller’s copy as sold', async () => {
    const buyer = await idOf('groovegarden');
    // Buys harbormaster's $20 VG+ copy.
    await ctx.orders.place(
      { id: buyer },
      { side: 'bid', releaseId: FIXTURE_RELEASE_ID, price: '20', minGrade: 6 },
    );

    const mine = await roomOf('groovegarden');
    expect(mine.shelf[0]).toMatchObject({
      kind: 'incoming',
      condition: 'VG+/VG+',
      tradeStatus: 'awaiting_shipment',
      price: '20.00',
    });

    const theirs = await roomOf('harbormaster');
    const sold = theirs.shelf.find((item) => item.kind === 'copy' && item.status === 'in_trade');
    expect(sold).toMatchObject({ tradeStatus: 'awaiting_shipment', ask: null });
  });

  it('puts a record I bought first once it arrives, though the seller added it days ago', async () => {
    const buyer = await idOf('groovegarden');
    const seller = await idOf('harbormaster');
    // harbormaster's $20 VG+ copy has been in their crate for 5 days.
    const { trade } = await ctx.orders.place(
      { id: buyer },
      { side: 'bid', releaseId: FIXTURE_RELEASE_ID, price: '20', minGrade: 6 },
    );
    await ctx.trades.ship({ id: seller }, trade.id);
    await ctx.trades.received({ id: buyer }, trade.id);

    const copies = (await roomOf('groovegarden')).shelf.filter((item) => item.kind === 'copy');
    expect(copies.map((copy) => copy.condition)).toEqual(['VG+/VG+', 'G+/G+', 'VG/VG']);
  });
});

describe('copy details', () => {
  it('include what the owner wrote, the flags and the photos', async () => {
    const owner = await idOf('groovegarden');
    const [{ id }] = (
      await ctx.pool.query(
        `UPDATE copies SET headline = 'Played twice.', notes = 'Quiet.', flags = '{warp}'
          WHERE owner_id = $1 AND status = 'in_crate' RETURNING id`,
        [owner],
      )
    ).rows;
    await ctx.pool.query(
      `INSERT INTO copy_photos (copy_id, position, content_type, bytes)
       VALUES ($1, 2, 'image/png', '\\x89504e47')`,
      [id],
    );
    const copy = (await roomOf('groovegarden')).shelf.find((item) => item.copyId === id);
    expect(copy).toMatchObject({
      headline: 'Played twice.',
      notes: 'Quiet.',
      flags: ['warp'],
      photos: [{ position: 2, url: `/api/copies/${id}/photos/2` }],
    });
  });
});

describe('wanted ads', () => {
  it('say what the cheapest good-enough copy costs and how many others are waiting', async () => {
    const room = await roomOf('secondspin');
    expect(room.wanted).toEqual([
      expect.objectContaining({ price: '17.00', minGrade: 6, cheapest: '20.00', otherBuyers: 2 }),
    ]);
    // secondspin's own NM ask doesn't count as a copy for their own wanted ad.
  });

  it('say so when nothing good enough is for sale', async () => {
    const room = await roomOf('latenight'); // wants NM; the only NM copy is $24 from someone else
    expect(room.wanted[0]).toMatchObject({ minGrade: 7, cheapest: '24.00' });
    // Cancelled as OrderService does it: the ad closes and its copy goes back to the crate.
    await ctx.pool.query(
      `WITH cancelled AS (
         UPDATE orders SET status = 'cancelled', closed_at = now()
          WHERE side = 'ask' AND status = 'open' AND price_cents = 2400 RETURNING copy_id)
       UPDATE copies SET status = 'in_crate' WHERE id IN (SELECT copy_id FROM cancelled)`,
    );
    expect((await roomOf('latenight')).wanted[0].cheapest).toBeNull();
  });
});

describe('the ledger', () => {
  it('shows the latest 50 trades and says when there are more', async () => {
    expect((await roomOf('groovegarden')).ledgerMore).toBe(false);
    const [buyer, seller] = [await idOf('groovegarden'), await idOf('paperlantern')];
    // 50 more finished trades, written straight in: only the ledger reads them.
    const { rows: trades } = await ctx.pool.query(
      `WITH c AS (INSERT INTO copies (owner_id, release_id, grade)
                  SELECT $1, $3, 6 FROM generate_series(1, 50) RETURNING id),
            o AS (SELECT id AS copy_id, row_number() OVER () AS n FROM c),
            asks AS (INSERT INTO orders (user_id, release_id, side, price_cents, copy_id, status, closed_at)
                     SELECT $2, $3, 'ask', 1000, copy_id, 'filled', now() FROM o RETURNING id, copy_id),
            bids AS (INSERT INTO orders (user_id, release_id, side, price_cents, min_grade, status, closed_at)
                     SELECT $1, $3, 'bid', 1000, 6, 'filled', now() FROM o RETURNING id),
            paired AS (SELECT a.id AS ask_id, a.copy_id, b.id AS bid_id
                         FROM (SELECT *, row_number() OVER (ORDER BY id) AS n FROM asks) a
                         JOIN (SELECT *, row_number() OVER (ORDER BY id) AS n FROM bids) b USING (n))
       INSERT INTO trades (release_id, copy_id, grade, price_cents, bid_order_id, ask_order_id,
                           buyer_id, seller_id, status, shipped_at, settled_at)
       SELECT $3, copy_id, 6, 1000, bid_id, ask_id, $1, $2, 'completed', now(), now() FROM paired
       RETURNING *`,
      [buyer, seller, FIXTURE_RELEASE_ID],
    );
    // Their money moves through the ledger, as a real sale's would.
    await withTransaction(ctx.pool, async (client) => {
      for (const trade of trades) {
        await postJournal(client, tradeJournals.payment(trade));
        await postJournal(client, tradeJournals.payout(trade));
      }
    });
    const room = await roomOf('groovegarden');
    expect(room.ledger).toHaveLength(50);
    expect(room.ledgerMore).toBe(true);
  });

  it('lists every trade I was in, newest first, with my side', async () => {
    const room = await roomOf('groovegarden');
    expect(room.ledger.map((trade) => [trade.role, trade.price, trade.status])).toEqual([
      ['seller', '19.00', 'completed'],
      ['buyer', '10.00', 'completed'],
      ['seller', '17.00', 'completed'],
    ]);
  });
});

describe('the counter and the shelf’s value', () => {
  it('finds the best wanted ad one of my copies can fill', async () => {
    const room = await roomOf('groovegarden');
    expect(room.counter).toMatchObject({ price: '10.00', minGrade: 5, myGrade: 5 });
    expect(room.value).toEqual({ total: '10.00', copies: 1 });
  });

  it('is empty when nobody wants what I have', async () => {
    await ctx.pool.query(
      `UPDATE orders SET status = 'cancelled', closed_at = now() WHERE side = 'bid' AND status = 'open'`,
    );
    await ctx.pool.query('UPDATE users SET held_cents = 0');
    const room = await roomOf('groovegarden');
    expect(room.counter).toBeNull();
    expect(room.value).toBeNull();
  });
});

it('shows my wallet, and never another trader’s name or email', async () => {
  const room = await roomOf('groovegarden');
  expect(room.user.displayName).toBe('groovegarden');
  expect(Number(room.wallet.cash) - Number(room.wallet.held)).toBe(Number(room.wallet.spendable));
  const text = JSON.stringify(room);
  expect(text).not.toContain('@example.com');
  for (const other of DEMO_TRADERS.filter((name) => name !== 'groovegarden')) {
    expect(text).not.toContain(other);
  }
});
