/**
 * `npm run db:reset`: start a local database over, for a demo. Every table is emptied (the
 * schema stays), then the demo seed (the fixture pressing and the First Shelf, Part 8) and
 * 90 days of simulated history (Part 19) go back in. The First Shelf is fetched from Discogs
 * again; a pick Discogs can't send right now is skipped.
 * It refuses to run in production: there, the ledger is append-only on purpose, and nothing
 * here should ever be wiped.
 */
import { pathToFileURL } from 'node:url';

/** Every table with data in it; schema_migrations stays, so the schema isn't rebuilt. */
export const TABLES = [
  'users',
  'sessions',
  'releases',
  'copies',
  'copy_photos',
  'orders',
  'trades',
  'ledger_journals',
  'ledger_entries',
  'book_versions',
  'auctions',
  'auction_bids',
  'login_failures',
  'security_events',
  'price_alerts',
  'notices',
  'api_keys',
  'api_nonces',
  'market_events',
];

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { loadConfig } = await import('../config.js');
  const { createContext } = await import('../context.js');
  const { cacheFirstShelf } = await import('../front/firstShelf.js');
  const { migrate } = await import('./migrate.js');
  const { seedDemo } = await import('./seed.js');
  const { simulateHistory } = await import('../sim/history.js');
  const config = loadConfig();
  if (config.isProduction) {
    console.error('db:reset refuses to run in production.');
    process.exit(1);
  }
  const ctx = createContext(config);
  const { pool } = ctx;
  try {
    await migrate(pool);
    // TRUNCATE skips the ledger's row triggers, which only guard against editing history.
    await pool.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    const releaseIds = await cacheFirstShelf(ctx.catalog);
    await seedDemo(pool, {
      releaseIds,
      ensureRelease: (id) => ctx.catalog.ensureRelease(id),
    });
    const simulated = await simulateHistory(pool);
    console.log(
      `Started over: the demo seed and ${simulated.sales} simulated sales over 90 days. ` +
        'Log in as groovegarden@example.com (password password123).',
    );
  } catch (error) {
    console.error(`Reset failed: ${error.message}`);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}
