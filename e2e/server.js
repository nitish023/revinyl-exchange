/**
 * The real app for the browser tests (Part 9, playwright.config.js): the built client and
 * the API on one port, as in production, over a database made fresh each run with the demo
 * seed, and the saved Discogs responses instead of Discogs. No network needed, so it runs
 * the same on a laptop and in CI.
 *
 *   E2E_DATABASE_URL  defaults to the local Docker Postgres, database revinyl_e2e (created
 *                     here if it doesn't exist; never the development or test database)
 *   E2E_PORT          defaults to 4173
 */
import pg from 'pg';
import { createApp } from '../server/src/app.js';
import { loadConfig } from '../server/src/config.js';
import { createContext } from '../server/src/context.js';
import { migrate } from '../server/src/db/migrate.js';
import { TABLES } from '../server/src/db/reset.js';
import { FIXTURE_RELEASE_ID, seedDemo } from '../server/src/db/seed.js';
import { recoverExchange } from '../server/src/recovery.js';
import { FakeCatalogSource } from '../server/test/fakeDiscogs.js';

const DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://revinyl:revinyl@localhost:5433/revinyl_e2e';
const PORT = Number(process.env.E2E_PORT ?? 4173);

/** Create the browser tests' database on first use, from the server's maintenance database. */
async function ensureDatabase(url) {
  const target = new URL(url);
  const name = target.pathname.slice(1);
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`Unexpected database name: ${name}`);
  const maintenance = new URL(url);
  maintenance.pathname = '/postgres';
  const client = new pg.Client({ connectionString: maintenance.href });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    // The name is checked above; CREATE DATABASE can't take it as a parameter.
    if (!rowCount) await client.query(`CREATE DATABASE "${name}"`); // eslint-disable-line revinyl/no-sql-interpolation
  } finally {
    await client.end();
  }
}

await ensureDatabase(DATABASE_URL);
const config = loadConfig({
  NODE_ENV: 'production',
  DATABASE_URL,
  PORT: String(PORT),
  BOTS: 'off',
});
const ctx = createContext(config);
const discogs = new FakeCatalogSource();
ctx.catalog.source = discogs;
ctx.collection.source = discogs;

await migrate(ctx.pool);
await ctx.pool.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
await seedDemo(ctx.pool, {
  releaseIds: [FIXTURE_RELEASE_ID],
  ensureRelease: (id) => ctx.catalog.ensureRelease(id),
});
await recoverExchange(ctx);

// Many sign-ups from one address in a few seconds: the rate limits would get in the way.
const server = createApp(ctx, { rateLimit: false }).listen(PORT, () => {
  console.log(`[e2e] reVINYL on http://localhost:${PORT}`);
});
ctx.live.attach(server);

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.once(signal, () => {
    ctx.live.close();
    server.close(() => ctx.pool.end().finally(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3_000).unref();
  });
}
