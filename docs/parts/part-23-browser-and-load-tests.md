# Part 23 (Sauransh): browser tests of whole journeys, and a load test

**Goal:** prove the site works the way people use it, in a real browser and with many people at once, not only one
function or one request at a time.

## Browser tests (Playwright, `e2e/`)

`npm run test:e2e` builds the client and starts the real app on a fresh database with the demo seed and saved
Discogs answers (`e2e/server.js`), so it needs no network. Locally it drives the Chrome on the machine; CI installs
Chromium. 17 tests:

| Test                    | What a person does                                                                                                                                                                                                                         |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `tradeFlow.spec.js`     | Two people sign up. One adds a Mint copy and lists it at $35; the other, already on the page, sees the ad arrive live and buys it; the seller ships; the buyer confirms it arrived; the statements show −$35.00 and +$30.80 (the 12% fee). |
| `alerts.spec.js`        | A buyer sets a price alert; another trader lists a matching copy from a second browser; the buyer sees "Notices, 1 unread" without reloading.                                                                                              |
| `tradingApi.spec.js`    | A key made in the Listening Room trades from a program; the ad appears on the open page live; revoking the key stops the program.                                                                                                          |
| `accessibility.spec.js` | axe on ten pages (WCAG 2.2 AA), a control test that proves axe bites, the skip link, focus on page changes, logging in by keyboard alone.                                                                                                  |

### What they found

- **A stale Listening Room.** If a sale committed while the seller's room was loading, the sale's live message went out
  before the room's live connection had opened, and the room stayed without its "Ship it" button until reloaded. The room
  now loads again whenever its connection comes up (first time and after a drop). A client test pins it.
- **The exchange being right when the test was wrong, three times.** The alert test's first listings sold instantly to
  seeded wanted ads, so no ad was ever open to set off the alert. Correct: there was nothing left to buy. The test now
  lists inside the gap between the best wanted ad and the cheapest copy.
- **The skip link bug** (Part 9) and the forms' own checks (the sleeve grade is required; paying out asks first).

## The load test (`tools/load/loadTest.js`)

`npm run test:load -- --traders 40 --seconds 20` starts the app on a fresh database, signs up the traders, gives each
an API key (Part 21) and five copies, then lets them all trade **on the same pressing at once**, as fast as the server
answers: wanted ads (35%), listings (30%), cancels (15%) and reads of the market (20%), every one a signed request.
One pressing is the hardest case, since every order on it takes its turn in that pressing's book.

Then it checks the work: **every exchange rule** (money never made or lost, held cash, copies, the ledger, fees, the
event log…) and that **replaying the event log gives exactly the book in the database** (Part 22).

Results on a MacBook (Apple Silicon), local Postgres in Docker:

| Run                    | Requests | Per second | Trades | Failed | Write p50 | Write p95 | Rules | Replay |
| ---------------------- | -------- | ---------- | ------ | ------ | --------- | --------- | ----- | ------ |
| 40 traders, 20 seconds | 4,566    | 226        | 161    | 0      | ~200 ms   | ~310 ms   | hold  | exact  |
| 1 trader, 10 seconds   | 796      | 80         | 5      | 0      | 9–21 ms   | 16–33 ms  | hold  | exact  |

How to read it: a write on its own takes 9 to 21 ms (checking the Ed25519 signature, recording the nonce, matching,
posting to the ledger, the event-log triggers). Under 40-way contention the median is about 200 ms, and that's the wait
in the pressing's line, not slowness: about 185 writes a second go through one book, so each takes ~5.4 ms of the
book's time, and with ~37 traders ahead of you that's ~200 ms (Little's law, L = λW: 40 ≈ 185 × 0.2). Reads don't wait
in the line (p50 9 ms). "Refused" requests (listing a copy that's already listed, a wanted ad without the cash) are the
exchange correctly saying no; "failed" (a 5xx or a dropped connection) is what must be zero, and was.

CI runs 20 traders for 10 seconds on every pull request, so "the rules hold under load" is checked every time.
