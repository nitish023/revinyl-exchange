# Part 20 (Sauransh): price alerts and notices

**Goal:** let the market come to you. Instead of checking a pressing every day, a trader says what they're waiting
for, and reVINYL tells them the moment it happens, live if they're on the site, and in their Notices if they aren't.

## Two kinds of alert

| Kind       | Who it's for | "Tell me when…"                                                                |
| ---------- | ------------ | ------------------------------------------------------------------------------ |
| `for_sale` | a buyer      | a copy of this grade **or better** is listed at **or under** my price          |
| `wanted`   | a seller     | someone wants a copy of **my copy's grade** (or worse) at **or over** my price |

An alert goes off **once**, on the best matching ad from someone else (the cheapest good-enough copy, or the highest
offer the copy is good enough for), then stays in the list as "Went off". An ad that's already up when the alert is set
counts, so an alert never waits for something that's already there. Your own ads never set off your alerts. Each
trader may have 20 active alerts.

An ad that crosses the book and trades at once is never "open", so it doesn't set off an alert: there's nothing left to
buy. (The browser test found this the honest way: its first listing sold to a seeded wanted ad before any alert could
see it.)

## How it works (`server/src/alerts/alertService.js`)

- **When:** `LiveUpdates` gained `onMarketChanged(listener)`. Every part of the server already calls
  `ctx.live.marketChanged(releaseId)` after a commit that changes a pressing's market (Part 4's rule), so alerts hear
  about every new ad, from people, bots, auctions and repricing alike, without any of that code knowing alerts exist.
- **One statement:** a CTE matches every active alert on the pressing to its best open ad (`DISTINCT ON` the alert,
  ordered by price), an `UPDATE` marks those alerts triggered, and an `INSERT` writes their notices. No round trips
  and no window between reading and writing.
- **Exactly once:** checks for one pressing run one at a time (a change during a check runs one more afterwards, however
  many arrived). Even two checks at once can't double up: the `UPDATE` waits for the other's row lock and then re-reads
  `status = 'active'` (Postgres re-checks the condition on the newest row version), and a unique index allows one notice
  per alert besides. A test lists four matching copies at once and gets one notice.
- **Live:** each new notice goes to its owner's open tabs as `{ type: 'notice', notice }` over the existing WebSocket.
- **Exchange rule `alertNotices`:** every alert that went off has exactly one notice, to its owner, about the ad that
  set it off; checked after every alert test and by `npm run db:check`.

## In the browser

- **A pressing's page:** a "Price alert" coupon (what to watch for, the grade, the price) and your alerts on that
  pressing, with Remove. Setting an alert that's already true says so.
- **The masthead:** "Notices" with the unread count; screen readers hear "Notices, 2 unread", and a new notice is read
  out as it arrives.
- **`/notices`:** what your alerts found, newest first, each linking to the pressing. Opening it marks them read; one
  that arrives while it's open joins the top.
- **The Listening Room:** "Your price alerts" across every pressing.

## API

| Method | Path                     | What it does                                                              |
| ------ | ------------------------ | ------------------------------------------------------------------------- |
| GET    | `/api/alerts?releaseId=` | your alerts (active first, then the last 20 closed)                       |
| POST   | `/api/alerts`            | `{ releaseId, kind, price, grade }` → `{ alert }`, maybe already gone off |
| DELETE | `/api/alerts/:id`        | remove an active alert (409 if it already went off)                       |
| GET    | `/api/notices`           | your last 50 notices and the unread count                                 |
| POST   | `/api/notices/read`      | `{ upTo }`: everything up to that notice is read → `{ unread }`           |

## Tests

`alerts.int.test.js` (both kinds, grade and price edges, an ad already up, your own ads ignored, four matching ads at
once send one notice, remove, privacy, read up to a notice, the 20-alert limit, validation, and the exchange rule
catching a missing notice), client tests for the form, the list and the Notices page, and `e2e/alerts.spec.js`: two
browsers, one sets an alert and the other lists a copy, and the first sees "Notices, 1 unread" without reloading.
