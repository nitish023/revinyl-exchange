# Part 10 (Nitish, week 11): production, phones, README and the demo

**Goal:** anyone can open reVINYL from a link, on a laptop or a phone, find an account to try it with, and follow a
demo that shows it well.

## As built

- **Production:** https://revinyl.onrender.com, a Render Blueprint (`render.yaml`) on `main`, so every merge deploys.
  The database is Neon (Oregon, next to Render), reached by its direct connection string because the migrations take
  a session advisory lock that Neon's pooler can't hold. It was filled once from a laptop with `db:seed`,
  `db:simulate` and `db:check`. The README says how.
- **Clocks:** Render's server and Neon's database keep separate clocks, so anything that asks "what happened
  today/this week" either asks the database (`now()` in SQL, the front page) or counts everything recorded so far
  (today's net worth). Both had failing tests on a Mac whose Docker VM clock ran ahead, and both are fixed.
- **Phones:** every page checked at 390px wide: nothing runs off the side. On touch screens every control is at least
  44px tall (`@media (pointer: coarse)`), so "Log out", the price chips and the quiet buttons are easy to hit. Mouse
  users keep the compact newspaper look.
- **Demo:** the README lists the demo accounts and what each is good for, and [docs/DEMO.md](../DEMO.md) is a
  six-minute walkthrough with a fallback for each thing that can go wrong. `npm run db:reset` now brings back the
  First Shelf too, so a local demo matches the live site.
- **Fixes from reviews:** a buyer no longer inherits the seller's headline and notes when a trade completes (the
  grade, sleeve, flags and photos stay, because they describe the record). The First Shelf shows the cheapest copy
  that plays well (VG or better) before a rougher one, and the front page shows people's WANTED ads before the bots'.
