# reVINYL

A record exchange printed like a 1960s newspaper. Every vinyl pressing has its own market: sellers run FOR SALE ads
for the copies they own, buyers run WANTED ads with a price and the lowest condition grade they'll accept, and the
exchange matches them. Play money only.

CS375 Web Development, Drexel, Fall 2026. Team Vibe Coders on Tilt: Nitish Chawla and Sauransh Bhardwaj.

**Live site: https://revinyl.onrender.com** (Render's free plan sleeps after 15 quiet minutes, so the first visit can
take up to a minute to wake it.)

## Try it

Log in with any demo account. The password is `password123` for all of them.

| Account                    | What it's good for                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------- |
| `groovegarden@example.com` | A seller: copies on the shelf, FOR SALE ads running, a seller level and a fee               |
| `latenight@example.com`    | A buyer: WANTED ads with money set aside, and copies to sell                                |
| `paperlantern@example.com` | A second person to trade with (log in from a private window)                                |
| `collector01@example.com`  | One of 24 collectors from the 90 days of simulated history (`collector01` to `collector24`) |

Or sign up: every new account starts with $2,000 of play money. Three trading bots (`desk_marlowe`, `desk_okafor`,
`desk_sato`) trade on the site every 30 seconds and are labelled as bots wherever they appear. They can't log in.

[docs/DEMO.md](docs/DEMO.md) is a six-minute walkthrough of the main features, in order.

## What it does

- **Every pressing is its own market.** The 1977 original and a 2020 reissue are different records with different
  prices. Search the Discogs catalog, open a pressing, and read its classifieds: FOR SALE ads grouped by condition
  grade (cheapest first) and WANTED ads (highest first).
- **A matching engine** fills a WANTED ad the moment a good-enough copy is listed at or under its price, at the
  resting ad's price, oldest first at equal prices. "Buy this copy" and "Sell to them" take one ad directly.
- **Trades** go ship, then received (the seller is paid, less a fee) or refunded. Money is held while a WANTED ad
  runs, and every movement is written to a double-entry ledger.
- **Live updates** over a WebSocket: the classifieds and the Market Report change as people trade.
- **Market data:** fair value per grade with a range, the chance of selling at a price, daily price candles, the
  depth of the book, wash-trade detection, and the reVINYL 30, an index of the whole market.
- **Selling tools:** seller levels with lower fees, ads that expire, repricing rules, and sealed-bid auctions.
- **The Listening Room:** your shelf, wanted ads, trades, statement, seller standing and portfolio, and an import of
  your public Discogs collection.
- **The front page:** this week's most traded record, A First Shelf of five records for new collectors, the reVINYL
  30 and the newest WANTED ads.

## Stack

- **Front end:** plain HTML, CSS and JavaScript modules, no framework. Vite bundles it.
- **Back end:** Node.js 22 and Express 5, PostgreSQL through `pg` (plain SQL), Zod for validation, `ws` for live
  updates.
- **Data:** release details and cover art from the [Discogs API](https://www.discogs.com/developers). reVINYL is not
  affiliated with Discogs. Prices only ever come from trades on reVINYL.
- **Hosting:** Render (web service) and Neon (Postgres), both free plans.
- **Tests:** Vitest (unit, browser with happy-dom, and API integration with Supertest), fast-check for property-based
  tests.

## Run it locally

You need Node 22 or newer and Docker (Docker Desktop, or Colima on a Mac).

```bash
git clone https://github.com/nitish023/revinyl-exchange.git
cd revinyl-exchange
npm install
cp .env.example .env     # then add a Discogs token: discogs.com > Settings > Developers
npm run db:up            # Postgres on port 5433, plus a separate test database
npm run db:reset         # demo traders, the First Shelf and 90 days of simulated history
npm run dev              # API on :3000, site on http://localhost:5173
```

Search and new pressings need `DISCOGS_TOKEN`; without it the demo records still work. The server creates and updates
the database tables on start, checks they add up, rebuilds the order books and starts the bots (`BOTS=off` in `.env`
turns them off).

If `npm run db:up` says it can't connect to Docker, start Docker first (`colima start`, or open Docker Desktop).

## Tests and checks

```bash
npm test                 # shared, server and browser unit tests (no database)
npm run test:integration # the API against the test database (needs db:up)
npm run test:all         # both
npm run test:e2e         # browser tests in Chrome: whole trades, alerts, the API, accessibility
npm run test:mutation    # mutation testing (Stryker), about 40 seconds
npm run test:load        # 40 traders at once for 20 s, then every rule checked (Part 23)
npm run lint
npm run format
npm run db:check         # check the dev database still adds up (money, holds, copies, trades)
npm run simulate         # the market with and without a market maker, side by side
npm run trader -- 249504 # an outside market maker over the signed API (needs an API key, Part 21)
npm run db:seed          # demo traders and the First Shelf, without the simulated history
npm run db:simulate      # add 90 days of simulated market history (once, after db:seed)
npm run db:reset         # start the dev database over: demo seed plus simulated history
```

## Production

```bash
npm run build && NODE_ENV=production npm start   # serves client/dist from Express
```

The live site runs from `render.yaml` as a Render Blueprint on `main`: every merge to `main` deploys. In the Render
dashboard set `DATABASE_URL` (Neon's direct connection string, not the pooled one, ending in `?sslmode=verify-full`)
and `DISCOGS_TOKEN`. To fill a new production database, run these once from a laptop with the Neon string in
`DATABASE_URL`:

```bash
npm run db:seed && npm run db:simulate && npm run db:check
```

`db:reset` refuses to run in production: the ledger is append-only there on purpose.

## Project layout

```
shared/             rules used by both the browser and the server (grades, orders, fees, schemas)
server/src/         the Express app:
  auth/ catalog/      accounts and sessions; Discogs
  market/ orders/     the matching engine, order books, the WebSocket hub
  trades/ ledger/     the trade lifecycle; double-entry bookkeeping
  analytics/          fair value, history, the index, portfolios, surveillance
  auctions/ bots/ sim/  sealed-bid auctions; market-making bots; the market simulation
  front/ room/        the front page; the Listening Room
  db/                 the pool, migrations runner, seed and reset
server/migrations/  numbered SQL files, applied in order on start
server/test/        API integration tests
client/             index.html, src/ (pages, components, lib), styles.css
docs/               project rules, the build plan, a brief for each part, and the demo script
```

See [docs/PROJECT.md](docs/PROJECT.md) for the rules we follow and the build plan.
