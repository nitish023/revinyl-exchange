/**
 * Part 22: the event log, replayed, gives the live book, whatever happened and however far
 * back the window starts.
 */
import fc from 'fast-check';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { Timeline } from '../../shared/index.js';
import { createApp } from '../src/app.js';
import { loadReplay } from '../src/analytics/replay.js';
import { seedDemo } from '../src/db/seed.js';
import { createTestContext, expectExchangeConsistent, resetDatabase } from './helpers.js';
import { NM, RELEASE, traders, VG, VG_PLUS } from './traders.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });
const { signUp, listCopy, placeBid, query } = traders(ctx, app);

beforeEach(() => resetDatabase(ctx.pool));
afterAll(async () => {
  await ctx.alerts.idle();
  await ctx.pool.end();
});

/** The open ads as the database has them right now, in the timeline's shape. */
async function liveBook() {
  const rows = await query(
    `SELECT o.id, o.side, o.price_cents,
            CASE WHEN o.side = 'ask' THEN c.grade ELSE o.min_grade END AS grade
       FROM orders o LEFT JOIN copies c ON c.id = o.copy_id
      WHERE o.release_id = $1 AND o.status = 'open'`,
    [RELEASE],
  );
  return rows
    .map((row) => ({
      orderId: Number(row.id),
      side: row.side,
      priceCents: row.price_cents,
      grade: row.grade,
    }))
    .sort((a, b) => a.orderId - b.orderId);
}

const replayedBook = (replay) => {
  const book = new Timeline(replay).at(replay.to);
  return [...book.bids, ...book.asks].sort((a, b) => a.orderId - b.orderId);
};

describe('replaying the event log', () => {
  it('gives the live book after the demo’s month of history, for any window', async () => {
    await seedDemo(ctx.pool);
    const live = await liveBook();
    expect(live.length).toBeGreaterThan(3);
    for (const days of [1, 7, 30, 90]) {
      expect(replayedBook(await loadReplay(ctx.pool, RELEASE, { days }))).toEqual(live);
    }
    await expectExchangeConsistent(ctx);
  });

  it('gives the live book after any mix of ads, sales and cancels (property)', async () => {
    const [ana, ben] = [await signUp('ana'), await signUp('ben')];
    await fc.assert(
      fc.asyncProperty(
        fc.array(
          fc.record({
            who: fc.constantFrom(ana, ben),
            what: fc.constantFrom('list', 'bid', 'cancel'),
            dollars: fc.integer({ min: 10, max: 40 }),
            grade: fc.constantFrom(VG, VG_PLUS, NM),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        async (steps) => {
          for (const { who, what, dollars, grade } of steps) {
            if (what === 'list') await listCopy(who, `${dollars}.00`, grade);
            else if (what === 'bid') await placeBid(who, `${dollars}.00`, grade);
            else {
              const [open] = await query(
                "SELECT id FROM orders WHERE user_id = $1 AND status = 'open' ORDER BY id LIMIT 1",
                [who.id],
              );
              if (open) await who.del(`/api/orders/${open.id}`).expect(200);
            }
          }
          expect(replayedBook(await loadReplay(ctx.pool, RELEASE))).toEqual(await liveBook());
        },
      ),
      { numRuns: 8 },
    );
    await expectExchangeConsistent(ctx);
  });

  it('records each sale and when each ad came and went', async () => {
    const [seller, buyer] = [await signUp('seller'), await signUp('buyer')];
    const { order: ask } = await listCopy(seller, '30.00', NM);
    await placeBid(buyer, '35.00', VG_PLUS).expect(201);
    const { body } = await request(app).get(`/api/releases/${RELEASE}/replay?days=1`).expect(200);
    const kinds = body.replay.events.map((event) => event[1]);
    // The ask opens; the bid opens, meets it, both close, and the sale is logged.
    expect(kinds).toEqual(['o', 'o', 'c', 'c', 't']);
    expect(body.replay.events[0]).toEqual([expect.any(Number), 'o', ask.id, 'a', 3000, NM]);
    expect(body.replay.events[4]).toEqual([expect.any(Number), 't', expect.any(Number), 3000, NM]);
    const timeline = new Timeline(body.replay);
    expect(timeline.at(body.replay.to)).toMatchObject({ bids: [], asks: [], sales: 1 });
  });

  it('refuses to be rewritten', async () => {
    const seller = await signUp('seller');
    await listCopy(seller, '30.00');
    await expect(ctx.pool.query('UPDATE market_events SET price_cents = 1')).rejects.toThrow(
      /append-only/,
    );
    await expect(ctx.pool.query('DELETE FROM market_events')).rejects.toThrow(/append-only/);
  });

  it('checks how far back you ask for', async () => {
    await request(app).get(`/api/releases/${RELEASE}/replay?days=91`).expect(400);
    await request(app).get(`/api/releases/${RELEASE}/replay?days=abc`).expect(400);
    const { body } = await request(app).get(`/api/releases/${RELEASE}/replay`).expect(200);
    expect(body.replay.to - body.replay.from).toBeCloseTo(30 * 86_400_000, -4);
  });
});
