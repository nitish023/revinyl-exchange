import { RuleTester } from 'eslint';
import { describe, it } from 'vitest';
import { noSqlInterpolation } from './noSqlInterpolation.js';

RuleTester.describe = describe;
RuleTester.it = it;
const tester = new RuleTester({ languageOptions: { ecmaVersion: 'latest', sourceType: 'module' } });

tester.run('no-sql-interpolation', noSqlInterpolation, {
  valid: [
    "db.query('SELECT * FROM users WHERE id = $1', [id])",
    'db.query(`SELECT * FROM users WHERE id = $1`, [id])',
    'pool.query(`${AUCTION_SELECT} WHERE a.id = $1`, [id])',
    "pool.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY`)",
    'db.query(`SELECT 1 LIMIT ${LEDGER_LIMIT + 1}`)',
    "db.query(`SELECT ${TRADE_COUNT('o.user_id')} FROM orders o`)",
    'cache.get(`key:${id}`)',
  ],
  invalid: [
    {
      code: 'db.query(`SELECT * FROM users WHERE id = ${id}`)',
      errors: [{ messageId: 'interpolated' }],
    },
    {
      code: "db.query('SELECT * FROM users WHERE name = ' + name)",
      errors: [{ messageId: 'interpolated' }],
    },
    {
      code: 'client.query(`SELECT 1 LIMIT ${LIMIT + req.query.n}`)',
      errors: [{ messageId: 'interpolated' }],
    },
    { code: 'db.query(`ORDER BY ${sort.column}`)', errors: [{ messageId: 'interpolated' }] },
    { code: 'db.query(`SELECT ${pick(req.body.field)}`)', errors: [{ messageId: 'interpolated' }] },
  ],
});
