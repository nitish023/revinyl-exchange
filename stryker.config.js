/**
 * Mutation testing (Part 9): Stryker makes small changes to the code ("mutants": < becomes
 * <=, a + becomes a -, a line is removed) and runs the tests against each one. A mutant
 * the tests don't notice ("survived") is a change in behaviour no test would catch.
 *
 *   npm run test:mutation      report in reports/mutation/mutation.html
 *
 * It covers the code where a quiet mistake costs money or trust: matching, fees and
 * payouts, the ledger's balance check, fair value, auctions and password checks.
 * @type {import('@stryker-mutator/api/core').PartialStrykerOptions}
 */
export default {
  testRunner: 'vitest',
  vitest: { configFile: 'tools/mutation/vitest.config.js' },
  mutate: [
    'server/src/market/orderBook.js',
    'shared/fees.js',
    'shared/ledger.js',
    'shared/pricing.js',
    'shared/auctions.js',
    'shared/passwordStrength.js',
    'server/src/analytics/stats.js',
    'server/src/analytics/fairValue.js',
  ],
  reporters: ['clear-text', 'html', 'progress'],
  htmlReporter: { fileName: 'reports/mutation/mutation.html' },
  coverageAnalysis: 'perTest',
  // Part 9 took it from 81% to 96.5%; under 90% fails the run (and CI). What survives is
  // mostly "equivalent" mutants that can't change a result (docs/parts/part-9-security.md).
  thresholds: { high: 95, low: 90, break: 90 },
  tempDirName: '.stryker-tmp',
  cleanTempDir: 'always',
};
