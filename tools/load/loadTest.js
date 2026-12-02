/**
 * The load test (Part 23): many traders at once, then proof nothing went wrong.
 *
 *   npm run test:load                         # 40 traders for 20 seconds
 *   npm run test:load -- --traders 80 --seconds 60
 *
 * It starts the real app on a fresh database (e2e/server.js: the demo seed, saved Discogs
 * answers, no rate limits), signs traders up, gives each an API key (Part 21) and five
 * copies, and lets them all trade on the same pressing at once with signed requests: wanted
 * ads, listings, cancels and reads of the market, as fast as the server answers. One
 * pressing is the hardest case: every order on it takes its turn in that pressing's book.
 *
 * Then it checks the work: every exchange rule (money never made or lost, holds, copies,
 * the ledger, the event log...) and that replaying the event log (Part 22) gives exactly
 * the book in the database. Prints throughput and latency per kind of request, and writes
 * them to reports/load.json.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import pg from 'pg';
import { Timeline } from '../../shared/replay.js';
import { loadReplay } from '../../server/src/analytics/replay.js';
import { findBrokenRules } from '../../server/src/orders/exchangeRules.js';
import { createTrader } from '../trader/client.js';

const { values } = parseArgs({
  options: {
    traders: { type: 'string', default: '40' },
    seconds: { type: 'string', default: '20' },
    port: { type: 'string', default: '4180' },
  },
});
const TRADERS = Number(values.traders);
const SECONDS = Number(values.seconds);
const PORT = Number(values.port);
const BASE = `http://localhost:${PORT}`;
const RELEASE = 249504;
const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://revinyl:revinyl@localhost:5433/revinyl_e2e';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const dollars = (cents) => (cents / 100).toFixed(2);

/** Start the app and wait until it answers. */
async function startServer() {
  const server = spawn(process.execPath, ['e2e/server.js'], {
    env: { ...process.env, E2E_PORT: String(PORT), E2E_DATABASE_URL: DATABASE_URL },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  for (let i = 0; i < 100; i += 1) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return server;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  server.kill();
  throw new Error('The server didn’t start');
}

/** Sign a trader up in the browser's way, then make their key and fill their crate. */
async function newTrader(i) {
  const name = `load${String(i).padStart(3, '0')}`;
  const response = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      email: `${name}@example.com`,
      displayName: name,
      password: 'crate digging 77',
    }),
  });
  if (!response.ok) throw new Error(`Sign-up failed: ${response.status}`);
  const cookie = response.headers.get('set-cookie').split(';')[0];
  const made = await fetch(`${BASE}/api/api-keys`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ name: 'load test', scopes: ['trade'] }),
  }).then((r) => r.json());
  const trader = createTrader({
    baseUrl: BASE,
    keyId: made.key.keyId,
    privateKey: made.privateKey,
  });
  const copies = [];
  for (let c = 0; c < 5; c += 1) {
    const grade = 4 + Math.floor(Math.random() * 5);
    const { copy } = await trader.post('/api/crate', {
      releaseId: RELEASE,
      grade,
      sleeveGrade: grade,
    });
    copies.push(copy.id);
  }
  return { name, trader, copies };
}

const stats = new Map();
function record(kind, ms, outcome) {
  const entry = stats.get(kind) ?? { times: [], ok: 0, refused: 0, failed: 0 };
  entry.times.push(ms);
  entry[outcome] += 1;
  stats.set(kind, entry);
}

/** One request, timed. A 4xx is the exchange saying no (no cash, copy already listed): fine. */
async function timed(kind, run) {
  const started = performance.now();
  try {
    await run();
    record(kind, performance.now() - started, 'ok');
  } catch (error) {
    const outcome = error.status >= 400 && error.status < 500 ? 'refused' : 'failed';
    record(kind, performance.now() - started, outcome);
    if (outcome === 'failed')
      console.error(`[load] ${kind}: ${error.status ?? ''} ${error.message}`);
  }
}

/** A trader's loop: act, act, act, until the time is up. Prices sit around $15-$30. */
async function trade({ trader, copies }, until) {
  while (Date.now() < until) {
    const roll = Math.random();
    if (roll < 0.35) {
      await timed('wanted ad', () =>
        trader.post('/api/orders', {
          side: 'bid',
          releaseId: RELEASE,
          price: dollars(1500 + Math.floor(Math.random() * 1200)),
          minGrade: 4 + Math.floor(Math.random() * 5),
        }),
      );
    } else if (roll < 0.65) {
      await timed('listing', () =>
        trader.post('/api/orders', {
          side: 'ask',
          copyId: pick(copies),
          price: dollars(1800 + Math.floor(Math.random() * 1500)),
        }),
      );
    } else if (roll < 0.8) {
      await timed('cancel', async () => {
        const { orders } = await trader.get(`/api/orders?status=open&releaseId=${RELEASE}`);
        if (orders.length) await trader.delete(`/api/orders/${pick(orders).id}`);
      });
    } else {
      await timed('read market', () => trader.get(`/api/releases/${RELEASE}/market`));
    }
  }
}

const percentile = (sorted, p) =>
  sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];

const server = await startServer();
let exitCode = 0;
try {
  console.log(`[load] signing up ${TRADERS} traders with keys and copies…`);
  const traders = [];
  for (let i = 0; i < TRADERS; i += 8) {
    traders.push(
      ...(await Promise.all(
        Array.from({ length: Math.min(8, TRADERS - i) }, (_, j) => newTrader(i + j)),
      )),
    );
  }

  console.log(`[load] ${TRADERS} traders trading at once for ${SECONDS} seconds…`);
  const started = Date.now();
  const until = started + SECONDS * 1000;
  await Promise.all(traders.map((t) => trade(t, until)));
  const elapsed = (Date.now() - started) / 1000;

  const pool = new pg.Pool({ connectionString: DATABASE_URL });
  const broken = await findBrokenRules(pool);
  const replay = await loadReplay(pool, RELEASE, { days: 1 });
  const replayed = new Timeline(replay).at(replay.to);
  const replayedIds = [...replayed.bids, ...replayed.asks]
    .map((ad) => ad.orderId)
    .sort((a, b) => a - b);
  const { rows: open } = await pool.query(
    "SELECT id FROM orders WHERE release_id = $1 AND status = 'open' ORDER BY id",
    [RELEASE],
  );
  const { rows: made } = await pool.query(
    'SELECT count(*)::int AS trades FROM trades WHERE created_at >= $1',
    [new Date(started)],
  );
  await pool.end();
  const replayMatches =
    JSON.stringify(replayedIds) === JSON.stringify(open.map((row) => Number(row.id)));

  const rows = [...stats].map(([kind, entry]) => {
    const sorted = [...entry.times].sort((a, b) => a - b);
    return {
      kind,
      requests: sorted.length,
      perSecond: Math.round(sorted.length / elapsed),
      p50: Math.round(percentile(sorted, 50)),
      p95: Math.round(percentile(sorted, 95)),
      p99: Math.round(percentile(sorted, 99)),
      ok: entry.ok,
      refused: entry.refused,
      failed: entry.failed,
    };
  });
  const total = rows.reduce((sum, row) => sum + row.requests, 0);
  const failed = rows.reduce((sum, row) => sum + row.failed, 0);
  console.table(rows);
  console.log(
    `[load] ${total} signed requests in ${elapsed.toFixed(1)} s: ${Math.round(total / elapsed)} a second, ` +
      `${made[0].trades} trades, ${failed} failed.`,
  );
  console.log(
    broken.length
      ? `[load] BROKEN RULES:\n${broken.map((b) => ` ${b.rule}: ${b.detail}`).join('\n')}`
      : '[load] Every exchange rule holds.',
  );
  console.log(
    replayMatches
      ? '[load] Replaying the event log gives exactly the book in the database.'
      : '[load] THE REPLAYED BOOK DIFFERS FROM THE DATABASE.',
  );

  mkdirSync('reports', { recursive: true });
  writeFileSync(
    'reports/load.json',
    JSON.stringify(
      {
        traders: TRADERS,
        seconds: elapsed,
        total,
        trades: made[0].trades,
        rows,
        broken,
        replayMatches,
      },
      null,
      2,
    ),
  );
  if (failed > 0 || broken.length > 0 || !replayMatches) exitCode = 1;
} catch (error) {
  console.error(`[load] ${error.message}`);
  exitCode = 1;
} finally {
  server.kill('SIGTERM');
}
process.exit(exitCode);
