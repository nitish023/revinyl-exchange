# Part 8 (Nitish, week 10): the front page

**Goal:** the site looks alive the moment someone opens it. The front page leads with the record people are trading,
suggests five records to start with, and shows the reVINYL 30 and the newest WANTED ads.

**Done when:** `GET /api/front` works from our own data, the front page follows the FrontPageAiry board,
`npm run test:all` and `npm run lint` pass, and the PR is reviewed and merged with a merge commit.

**What moved:** the plan had demo bots and a reVINYL 30 chart in this part. Part 18 (the reVINYL 30 index) and Part 19
(market-making bots) cover both, so this part uses them: the index sits beside the WANTED ads on the front page, and
Sauransh's bots keep the market moving.

## As built

### `GET /api/front` (`server/src/front/frontRepo.js`)

| Part         | What it is                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `lead`       | The pressing that sold most in the last 7 days, or in a week with no sales the one with the most open ads; null when empty |
| `firstShelf` | The hand-picked records in `firstShelf.js`, in that order, each with its cheapest copy for sale. Only cached picks show    |
| `wanted`     | The 3 newest WANTED ads on the exchange. The buyer shows as a trade count or as a trading bot, never a name                |

- The lead carries facts, not words: sales this week (refunds don't count; ties go to the most recent sale), the last
  sale and how it moved against the sale of the same grade before it, how many copies are for sale and the cheapest,
  how many WANTED ads and the best, and a seller's photo of a copy that's for sale (credited to the seller, who signs
  their ads anyway) or null for the Discogs cover.
- The browser writes the story from those facts (`client/src/lib/front.js`): "Pink Moon Sells Seven Times This Week",
  "Five copies are for sale from $17, and four buyers are waiting with money set aside." Every sentence is something
  our data says.
- The front page never calls Discogs while someone waits. The server caches the First Shelf picks in the background
  when it starts (`cacheFirstShelf`), and a pick Discogs can't send yet just isn't shown.
- On an empty exchange the page falls back to the welcome banner and search box. If `/api/front` fails, the search
  box, the index and "How it works" still show.
- Migration 013 indexes `trades.created_at`, because the lead reads every pressing's last week by date.

### A First Shelf (`server/src/front/firstShelf.js`)

Five pressings for new collectors, each a specific Discogs release with our own one-line pitch: Kind Of Blue (Columbia
CL 1355, 1959), What's Going On (Tamla TS 310, 1971), Blue (Reprise MS 2038, 1971), Rumours (Warner Bros. BSK 3010, 1977) and Pink Moon (Island ILPS 9184, 1972). `npm run db:seed` now caches and seeds them too, so `npm run db:simulate`
gives them history and the bots trade them. Change a pick by changing its id and line there.

### Also in this PR

- The Listening Room's shelf is ordered by when you got each record: a record you bought counts from the day it
  arrived, not the day the seller added it (from the Part 5 review).

## Tests

- `server/test/front.int.test.js`: the lead's facts, ties, refunds, price change, seller photo and the quiet-week
  fallback; the First Shelf's order and cheapest copy; WANTED ads without names, and bots labelled. Every test checks
  the exchange rules afterwards (`expectExchangeConsistent`).
- `server/test/room.int.test.js`: a record you bought goes to the top of your shelf when it arrives.
- `client/src/lib/front.test.js` (the wording) and `client/src/pages/home.test.js` (the page).
