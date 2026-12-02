/**
 * Market replay (Part 22): a pressing's order book at any moment, rebuilt from its event
 * log, shared by the server (which checks it against the live book) and the browser (which
 * scrubs through it). Spec: docs/parts/part-22-market-replay.md.
 *
 * The log is a list of events, oldest first: an ad opened, an ad closed, a sale. The book at
 * time t is the ads opened by t and not yet closed. Folding the whole log for every frame
 * would be slow on a busy pressing, so the timeline keeps a snapshot of the book every
 * SNAPSHOT_EVERY events (the usual event-sourcing trick): any moment is the nearest
 * snapshot before it plus at most that many events.
 */

import { z } from 'zod';

export const SNAPSHOT_EVERY = 256;

/** GET /api/releases/:id/replay?days= : how far back, 1 to 90 days (30 if left out). */
export const replayQuerySchema = z.object({
  days: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.coerce
      .number({ error: 'days must be a whole number from 1 to 90' })
      .int('days must be a whole number from 1 to 90')
      .min(1, 'days must be a whole number from 1 to 90')
      .max(90, 'days must be a whole number from 1 to 90')
      .default(30),
  ),
});

/**
 * One event as the API sends it, as a compact array:
 *   [atMs, 'o', orderId, side, priceCents, grade]   an ad opened ('b' bid, 'a' ask)
 *   [atMs, 'c', orderId]                            an ad closed
 *   [atMs, 't', tradeId, priceCents, grade]         a sale
 * @typedef {[number, 'o', number, 'b' | 'a', number, number] | [number, 'c', number]
 *   | [number, 't', number, number, number]} ReplayEvent
 */

/**
 * @typedef {object} BookAd
 * @property {number} orderId
 * @property {number} priceCents
 * @property {number} grade a FOR SALE ad's copy grade; a WANTED ad's minimum grade
 */

/** The ad an "opened" event describes. */
const adOf = (event) => ({
  orderId: event[2],
  side: event[3] === 'b' ? 'bid' : 'ask',
  priceCents: event[4],
  grade: event[5],
});

/** Apply one event to a book (a Map of open ads) and the running sale count. */
function apply(book, state, event) {
  const [at, kind, id] = event;
  if (kind === 'o') {
    book.set(id, {
      orderId: id,
      side: event[3] === 'b' ? 'bid' : 'ask',
      priceCents: event[4],
      grade: event[5],
    });
  } else if (kind === 'c') {
    book.delete(id);
  } else {
    state.sales += 1;
    state.lastSale = { tradeId: id, priceCents: event[3], grade: event[4], at };
  }
}

/** The largest index i with events[i] at or before t, or -1 (events are sorted by time). */
function lastIndexAtOrBefore(events, t) {
  let low = 0;
  let high = events.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (events[middle][0] <= t) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

export class Timeline {
  /**
   * @param {{ start: { orderId: number, side: 'bid' | 'ask', priceCents: number, grade: number }[],
   *   events: ReplayEvent[], from: number, to: number }} replay the book when the window
   *   opens, then every event in it, oldest first (from GET /api/releases/:id/replay)
   */
  constructor({ start, events, from, to }) {
    this.events = events;
    this.from = from;
    this.to = to;
    /** snapshots[k]: the book and sales after the first k × SNAPSHOT_EVERY events */
    this.snapshots = [];
    /** Every ad seen, open or not, so a closing can say which ad it was. */
    this.ads = new Map(start.map((ad) => [ad.orderId, ad]));
    for (const event of events) {
      if (event[1] === 'o') {
        this.ads.set(event[2], adOf(event));
      }
    }
    const book = new Map(start.map((ad) => [ad.orderId, { ...ad }]));
    const state = { sales: 0, lastSale: null };
    for (let i = 0; i <= events.length; i += 1) {
      if (i % SNAPSHOT_EVERY === 0) {
        this.snapshots.push({ book: new Map(book), sales: state.sales, lastSale: state.lastSale });
      }
      if (i < events.length) apply(book, state, events[i]);
    }
  }

  /**
   * The book at time t (ms): WANTED ads highest first and FOR SALE ads cheapest first (ties
   * oldest first), the sales so far in the window and the last one, and how many events
   * have happened.
   * @param {number} t
   */
  at(t) {
    const upTo = lastIndexAtOrBefore(this.events, t) + 1; // events applied
    const snapshotIndex = Math.floor(upTo / SNAPSHOT_EVERY);
    const snapshot = this.snapshots[snapshotIndex];
    const book = new Map(snapshot.book);
    const state = { sales: snapshot.sales, lastSale: snapshot.lastSale };
    for (let i = snapshotIndex * SNAPSHOT_EVERY; i < upTo; i += 1)
      apply(book, state, this.events[i]);
    const ads = [...book.values()];
    const bids = ads
      .filter((ad) => ad.side === 'bid')
      .sort((a, b) => b.priceCents - a.priceCents || a.orderId - b.orderId);
    const asks = ads
      .filter((ad) => ad.side === 'ask')
      .sort((a, b) => a.priceCents - b.priceCents || a.orderId - b.orderId);
    return { bids, asks, sales: state.sales, lastSale: state.lastSale, eventsSoFar: upTo };
  }

  /** The events after time a, up to and including b, newest first (for the ticker). */
  between(a, b, limit = 6) {
    const first = lastIndexAtOrBefore(this.events, a) + 1;
    const last = lastIndexAtOrBefore(this.events, b);
    const picked = [];
    for (let i = last; i >= first && picked.length < limit; i -= 1) picked.push(this.events[i]);
    return picked;
  }
}
