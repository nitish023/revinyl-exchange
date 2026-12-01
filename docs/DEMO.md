# Demo script (about six minutes)

A walkthrough of reVINYL for the final presentation, in the order that tells the story best: what it is, how a trade
happens, then what makes it more than a marketplace. Two people can split it: one drives, one talks.

## Before you start (5 minutes before)

1. Open **https://revinyl.onrender.com** and wait for it to load. The free plan sleeps after 15 quiet minutes, and
   waking it takes up to a minute. Keep the tab open so it stays awake.
2. Open a **private window** too, for the second trader.
3. Have these ready:
   - Main window: logged out.
   - Private window: logged in as `paperlantern@example.com` (password `password123`).
4. Optional: from a laptop with the Neon string in `DATABASE_URL`, run `npm run db:check` and confirm it prints
   "Everything adds up." That's a nice line to quote later.

## 1. The front page (45 seconds)

Main window, logged out, on the front page.

- "reVINYL is a record exchange printed like a 1960s newspaper. Every vinyl pressing has its own market, and
  everything is play money."
- Point at the **lead record**: "The headline is written from our own data: the record that sold most this week,
  its last sale and how it moved, and what's for sale right now."
- Scroll to **A First Shelf**: "Five records we picked for new collectors. Hover one and it turns to color, the record
  slides out, and the price shows."
- Scroll to **The reVINYL 30** and **Wanted**: "An index of the whole market, built like a stock index, and the newest
  buyers waiting with money set aside. The ones marked as bots are our market makers."

## 2. A pressing's market (90 seconds)

Click **Rumours** (in the First Shelf or the index).

- **Classifieds:** "Each copy for sale is its own ad, grouped by condition grade, cheapest first. Grades are the
  Goldmine scale record shops use. Below them are the WANTED ads."
- **Market Report:** "What it really sold for on reVINYL in the last 30 days, per grade. Never Discogs prices: only
  our own trades."
- **The Appraisal:** "A fair value for every grade, even ones that never sold, with an 80% range. It's a weighted
  regression where recent sales count more."
- **Price history and the book:** "Daily candles like a stock chart, and the depth chart for one grade at a time."
- Mention the live dot: "This page is live over a WebSocket. When anyone trades, it updates without a refresh."

## 3. Make a trade, live (2 minutes)

This is the part to rehearse.

1. Main window: **Log in** as `groovegarden@example.com` / `password123`, then go back to the Rumours page.
2. Scroll to **Run an ad**. In **Sell your copy**, pick a copy and look at the price help:
   - the suggested prices for its grade
   - what you'd be paid after the fee
   - the chance it sells

   Put it up at a price a little **under** the best WANTED ad for that grade. Say: "If a buyer is already waiting at
   this price or more, it matches immediately."

3. If it matched, the WANTED ad disappears in the private window at the same moment. If it didn't, switch to the
   private window (paperlantern), find groovegarden's ad and press **Buy this copy**.
4. Switch between the windows to walk the trade through:
   1. groovegarden presses **Ship it** in the Listening Room.
   2. paperlantern presses **It arrived**.
5. Say: "The money was held when the buyer committed, and only paid to the seller, less the fee, when the record
   arrived. Every dollar moved is in a double-entry ledger."

## 4. The Listening Room (60 seconds)

Main window (groovegarden) → **Listening Room**.

- The headline and lead paragraph: "Your own edition of the paper."
- **You as a seller:** "Fees drop as you sell more and as your trust score rises."
- **Your statement:** "Every movement of money, from the ledger, including the sale we just made."
- **Your portfolio:** "What your records are worth at fair value, what you paid, your gains, and net worth over 90
  days."
- **On your shelf:** the copy you sold is gone, and paperlantern's shelf now has it at the top.

## 5. Under the hood (45 seconds)

No clicking needed. Pick two or three:

- "The matching engine keeps one order book per pressing in memory, and every match is saved in one database
  transaction before the book changes. If the server restarts, it rebuilds the books from the database and checks
  nine rules, like money never being created or lost."
- "We test it with over 750 tests, including property-based tests that throw random order flow at it and check the
  rules still hold."
- "Sealed-bid auctions use second-price rules, so bidding what a record is worth to you is always your best move."
- "Plain JavaScript, HTML and CSS with no framework, an Express and Postgres back end, deployed on Render and Neon."

## If something goes wrong

- **The site is slow to load:** it was asleep. Wait a minute and keep talking about the idea.
- **A trade doesn't match:** the bots may have moved the price. Use **Buy this copy** from the second window instead.
- **Someone else is logged in as the same demo account:** it still works, but their ads show up too. Sign up a fresh
  account instead (every new account gets $2,000).
