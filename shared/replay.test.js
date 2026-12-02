import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { SNAPSHOT_EVERY, Timeline } from './replay.js';

const opened = (at, id, side, priceCents, grade = 6) => [
  at,
  'o',
  id,
  side === 'bid' ? 'b' : 'a',
  priceCents,
  grade,
];
const closed = (at, id) => [at, 'c', id];
const sale = (at, id, priceCents, grade = 6) => [at, 't', id, priceCents, grade];

describe('Timeline.at', () => {
  const timeline = new Timeline({
    from: 0,
    to: 100,
    start: [{ orderId: 1, side: 'ask', priceCents: 3000, grade: 7 }],
    events: [
      opened(10, 2, 'bid', 2000),
      opened(20, 3, 'ask', 2500),
      closed(30, 3),
      closed(30, 2),
      sale(30, 1, 2500),
      opened(40, 4, 'bid', 2100, 5),
    ],
  });

  it('starts from the book when the window opens', () => {
    expect(timeline.at(0)).toEqual({
      bids: [],
      asks: [{ orderId: 1, side: 'ask', priceCents: 3000, grade: 7 }],
      sales: 0,
      lastSale: null,
      eventsSoFar: 0,
    });
  });

  it('adds ads as they open, best first, and takes them away as they close', () => {
    const at25 = timeline.at(25);
    expect(at25.bids.map((ad) => ad.priceCents)).toEqual([2000]);
    expect(at25.asks.map((ad) => ad.priceCents)).toEqual([2500, 3000]);
    // At 30 the $25 copy sold and both of those ads came down.
    const at30 = timeline.at(30);
    expect(at30.bids).toEqual([]);
    expect(at30.asks.map((ad) => ad.orderId)).toEqual([1]);
    expect(at30.lastSale).toEqual({ tradeId: 1, priceCents: 2500, grade: 6, at: 30 });
    expect(timeline.at(1000)).toMatchObject({
      sales: 1,
      eventsSoFar: 6,
      bids: [{ orderId: 4, grade: 5 }],
    });
  });

  it('lists what happened between two moments, newest first', () => {
    expect(timeline.between(20, 30).map((event) => event[1])).toEqual(['t', 'c', 'c']);
    expect(timeline.between(0, 100, 2)).toEqual([opened(40, 4, 'bid', 2100, 5), sale(30, 1, 2500)]);
  });
});

describe('snapshots', () => {
  /** The book at t by folding every event from the start: slow, obviously right. */
  function naive(start, events, t) {
    const book = new Map(start.map((ad) => [ad.orderId, ad]));
    let sales = 0;
    for (const event of events) {
      if (event[0] > t) break;
      if (event[1] === 'o') {
        book.set(event[2], {
          orderId: event[2],
          side: event[3] === 'b' ? 'bid' : 'ask',
          priceCents: event[4],
          grade: event[5],
        });
      } else if (event[1] === 'c') book.delete(event[2]);
      else sales += 1;
    }
    return { ids: [...book.keys()].sort((a, b) => a - b), sales };
  }

  /** A random but valid history: ads open, some close later, sales happen. */
  const history = fc
    .array(
      fc.tuple(
        fc.integer({ min: 0, max: 3 }),
        fc.integer({ min: 100, max: 9000 }),
        fc.integer({ min: 1, max: 8 }),
      ),
      {
        minLength: 0,
        maxLength: SNAPSHOT_EVERY * 3,
      },
    )
    .map((steps) => {
      const events = [];
      const open = [];
      let id = 100;
      steps.forEach(([choice, price, grade], i) => {
        const at = i * 10;
        if (choice <= 1 || open.length === 0) {
          id += 1;
          open.push(id);
          events.push(opened(at, id, choice === 0 ? 'bid' : 'ask', price, grade));
        } else if (choice === 2) {
          events.push(closed(at, open.splice(price % open.length, 1)[0]));
        } else {
          events.push(sale(at, i, price, grade));
        }
      });
      return events;
    });

  it('give the same book as folding every event, at every moment', () => {
    fc.assert(
      fc.property(
        history,
        fc.array(fc.integer({ min: -5, max: SNAPSHOT_EVERY * 30 + 5 }), {
          minLength: 1,
          maxLength: 8,
        }),
        (events, moments) => {
          const start = [{ orderId: 1, side: 'bid', priceCents: 500, grade: 4 }];
          const timeline = new Timeline({ start, events, from: 0, to: events.length * 10 });
          for (const t of moments) {
            const book = timeline.at(t);
            const ids = [...book.bids, ...book.asks].map((ad) => ad.orderId).sort((a, b) => a - b);
            expect({ ids, sales: book.sales }).toEqual(naive(start, events, t));
          }
        },
      ),
      { numRuns: 150 },
    );
  });

  it('keep one snapshot per 256 events, and get the edges right', () => {
    const events = Array.from({ length: SNAPSHOT_EVERY * 2 }, (_, i) =>
      opened(i, i + 1, 'ask', 1000 + i),
    );
    const timeline = new Timeline({ start: [], events, from: 0, to: events.length });
    expect(timeline.snapshots).toHaveLength(3);
    for (const t of [
      SNAPSHOT_EVERY - 2,
      SNAPSHOT_EVERY - 1,
      SNAPSHOT_EVERY,
      SNAPSHOT_EVERY * 2 - 1,
    ]) {
      expect(timeline.at(t).asks).toHaveLength(t + 1);
    }
  });
});
