# Part 22 (Sauransh): the market event log and market replay

**Goal:** be able to say what any pressing's market looked like at any moment, from one source of truth that can't be
quietly rewritten, and let people wind it back and watch it.

## The event log (migration 017, `market_events`)

Every change to a book is one of three events:

| Event    | Recorded                                                                     |
| -------- | ---------------------------------------------------------------------------- |
| `opened` | an ad went up: its side, price and grade (the copy's, or the WANTED minimum) |
| `closed` | an ad came down, and how: filled, cancelled or expired                       |
| `traded` | a sale: its price and grade                                                  |

**Triggers on `orders` and `trades` write them**, not the application. The market is written from three places (the
order service, auction settlement and the demo seed), and a trigger can't be forgotten by a fourth. Ads written already
closed (an auction's settled orders, the seed's history) get both events at once. The migration backfilled the history
already in the database, oldest first.

Like the ledger (Part 11), the log is **append-only**: a trigger refuses any `UPDATE` or `DELETE`.

## Checked like the money is

A new exchange rule, **`eventLog`**, checks the log against the orders and trades: every ad opened exactly once,
closed exactly once (the way the order actually ended) unless it's still up, and every sale logged once. It runs after
every market test and in `npm run db:check`. The recovery tests break the data on purpose to prove it bites:

- an order rewritten from cancelled to filled is caught (the log remembers "cancelled");
- a wanted ad taken down with the log's trigger switched off is caught.

And the strongest check: **replaying the log gives the live book exactly**, on the demo's month of history for any
window (1, 7, 30 and 90 days), and after random mixes of listings, wanted ads, sales and cancels (a fast-check
property). The log isn't a copy that might drift: it's provably the same market.

## Replay (`shared/replay.js`)

The book at time t is the ads opened by t and not yet closed. `Timeline` folds the events in order; to keep dragging
instant on a busy pressing it keeps a **snapshot** of the book every 256 events (the standard event-sourcing technique),
so any moment is the nearest snapshot plus at most 256 events, found by binary search. A property test checks the
snapshots never change an answer: for random histories up to 768 events and random moments, `at(t)` equals a plain
fold from the start.

`GET /api/releases/:id/replay?days=30` sends the book as it stood when the window opens (rebuilt from the log) and every
event since, as compact arrays (`[atMs, 'o', orderId, 'b', priceCents, grade]`). A window over 20,000 events starts
at the oldest one kept.

## On the page

**Market replay** sits at the bottom of a pressing's page. It loads only when opened. Then: a slider over the last 30
days (it tells screen readers its date), Play at an hour, a day or a week a second, both sides of the book at that
moment, the gap between the best wanted ad and the cheapest copy, sales so far, and a ticker of what happened just
before ("The $22.00 NM copy came off sale", "A VG+ copy sold for $16.89").

## Tests

`shared/replay.test.js` (the book, the ticker, the snapshot property, snapshot edges), `replay.int.test.js` (the live
book from the demo history for every window, the random-trading property, the events of one sale, edits refused,
the query checked), the two tampering cases in `recovery.int.test.js`, and `marketReplay.test.js` for the page (opens
on demand, dragging, playing with a hand-stepped clock, an empty month, the wording).
