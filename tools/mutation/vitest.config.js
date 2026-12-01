import { defineConfig } from 'vitest/config';

// Mutation testing (stryker.config.js) runs only the fast tests that need no database: it
// runs them again for every mutant, so the integration tests would take hours.
export default defineConfig({
  test: {
    include: ['shared/**/*.test.js', 'server/src/**/*.test.js'],
    environment: 'node',
  },
});
