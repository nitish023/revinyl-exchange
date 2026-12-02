# Part 9 (Sauransh): security pass and accessibility pass, with mutation testing

**Goal:** go through the whole site as an attacker and as someone who can't use a mouse or can't see the screen, fix
what turns up, and leave checks behind so it stays fixed. The stretch goal, mutation testing, measures how good the
tests themselves are.

## Security: what was there, what was added

Already in place from earlier parts: scrypt password hashes, session tokens stored only as SHA-256 hashes, httpOnly
SameSite=Lax cookies, a same-origin check on every write (CSRF), helmet's security headers and content security policy,
per-address rate limits on logging in and writing, a 10 kB JSON limit, photo types read from the bytes, and parameterised
SQL everywhere.

| Threat                                                          | Defence added in Part 9                                                                                                                                                                                                                                              | Checked by                                                                   |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Password guessing spread over many addresses                    | Each email gets 5 wrong passwords, then a wait that doubles from 30 s to 15 min. Kept per email whether or not it has an account, so it doesn't reveal who signed up. Attempts on one email take turns under an advisory lock, so a burst can't slip past the count. | `accountSecurity.int.test.js` (incl. 10 parallel guesses: exactly 5 checked) |
| Easy passwords                                                  | NIST 800-63B style: no symbol rules, but common passwords with decoration ("Password123!"), runs of keys or numbers, one thing repeated, and passwords built on your name or email are refused, in the form and on the server.                                       | `passwordStrength.test.js`                                                   |
| A stolen session, or someone who knew the old password          | **Your account** in the Listening Room lists every session by device and last use; sign one out, or all others. Changing your password needs the current one and signs out every other session (and closes their live connections).                                  | `accountSecurity.int.test.js`, `accountSecurity.test.js` (client)            |
| Not noticing an attack                                          | A security log per account (sign-ins, wrong passwords, password changes, sign-outs), with a warning when wrong passwords were tried.                                                                                                                                 | same                                                                         |
| A new route that forgets the login check                        | A test walks every route Express knows: each one is either on a short list of public routes or checks for a login, and every guarded route answers 401 without one.                                                                                                  | `security.int.test.js`                                                       |
| One trader touching another's things (IDOR)                     | (Already enforced in each service.) A test has a third trader try 13 things on another's copies, photos, ads, trades, auctions and sessions: every one is refused and nothing changes.                                                                               | `security.int.test.js`                                                       |
| SQL injection creeping in later                                 | A custom lint rule refuses `query()` text with values pasted in; only SCREAMING_CASE constants may be. The whole server passed it on day one.                                                                                                                        | `tools/eslint/noSqlInterpolation.test.js`, `npm run lint`                    |
| Private answers kept by a browser or proxy                      | Every API answer says `Cache-Control: no-store` unless a route says otherwise (ad photos may be cached).                                                                                                                                                             | `security.int.test.js`                                                       |
| Spending our shared Discogs allowance with made-up pressing ids | Ids Discogs doesn't know are remembered for 30 minutes; pressing lookups have a per-visitor limit; the whole API has a 600-a-minute ceiling per visitor.                                                                                                             | `catalog.int.test.js`, `rateLimit.test.js`                                   |
| A vulnerable package                                            | `npm audit` found **ws ≤ 8.22.2** (our WebSocket library) open to memory exhaustion by unbounded pongs (GHSA-37g9-w4hg-h9qr): updated to 8.23.1. CI now fails on any high-severity advisory in production packages.                                                  | CI                                                                           |
| Pages using the camera, microphone or location                  | `Permissions-Policy` turns them off.                                                                                                                                                                                                                                 | `security.int.test.js`                                                       |

The demo accounts keep the password `password123` so graders can log in; the new rules only apply to new passwords.

## Accessibility

**axe** (the engine behind Lighthouse's accessibility score) checks nine pages in a real Chrome against WCAG 2.2 A and
AA: the front page, search results, a pressing (logged out, and logged in with the ad forms), log in, sign up, the
Listening Room, bringing in a Discogs collection, and a missing page. All nine have **no problems**. A control test
plants an unlabelled input and expects axe to catch it, so a pass means something.

What axe can't judge was added and tested by hand in the browser tests:

- **Skip to the page:** the first Tab shows it; Enter jumps past the masthead.
- **Page changes** move focus to the new page and announce its title, as a full page load would.
- **Live market changes** are read out ("Market update: a new VG+ copy for sale at $42.00, a copy just sold for $40.00")
  through a polite live region; sighted visitors see the highlight.
- **Logging in with the keyboard alone.**

The keyboard test found a real bug: following the skip link's `#content` fires `popstate`, and the router redrew the
whole page, throwing away the focus it had just moved and reloading the data. The router now ignores a change of
fragment alone.

## Mutation testing

Stryker makes small changes to the code (a `<` becomes `<=`, a `+` becomes `-`, a line goes) and runs the tests against
each. A change no test notices "survives". It covers the matching engine, fees and payouts, fair value and suggested
prices, auctions, the password check and the statistics helpers.

| Run                           | Score     |
| ----------------------------- | --------- |
| First run                     | 81.0%     |
| After the new tests           | **96.5%** |
| Matching engine on its own    | 98.2%     |
| Fees and payouts on their own | 99.3%     |

What the survivors pointed at, and what was done:

- `median()` had no test of its own (even counts, unsorted input): added.
- A bid of exactly the reserve, seller levels that have the volume but not the sales, what the next level still needs:
  added.
- Suggested prices near the $1 and $10,000 order limits, and the 200% ceiling: added.
- Fair value: the fit is checked to minimise its own cost, the "better copies sold for less" branch, intervals being
  narrowest at the grades that sold, the spread blending, and the four-sale outlier rule: added.
- An id that isn't a number (`?before=abc`) got Zod's raw "received NaN" message: **fixed** with `textIdSchema`.
- Two pieces of code that couldn't change any result: **removed**.

The 23 that survive are mostly equivalent mutants, changes that can't alter a result (`b < 0` vs `b <= 0` when `b` is
exactly 0 gives the same line either way). CI fails under 90%.

## Running it

```bash
npm run test:e2e        # browser tests: builds the app and runs it on a fresh database (revinyl_e2e)
npm run test:mutation   # mutation testing, about 40 seconds; report in reports/mutation/mutation.html
npm run lint            # includes the SQL rule
```

CI (`.github/workflows/ci.yml`) runs lint, formatting, every test against Postgres, mutation testing, the build, the
package audit and the browser tests on every push and pull request.

## API

| Method | Path                                    | What it does                                                      |
| ------ | --------------------------------------- | ----------------------------------------------------------------- |
| GET    | `/api/account/security`                 | your sessions (device, signed in, last used) and recent events    |
| DELETE | `/api/account/sessions/:id`             | sign out one of your other sessions                               |
| POST   | `/api/account/sessions/sign-out-others` | sign out everywhere but here                                      |
| POST   | `/api/account/password`                 | `{ currentPassword, newPassword }`; signs out every other session |
