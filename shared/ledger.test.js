import { describe, expect, it } from 'vitest';
import { statementQuerySchema } from './ledger.js';
import { fieldErrors } from './validation.js';

describe('statementQuerySchema', () => {
  it('pages back from a journal id, or starts at the newest', () => {
    expect(statementQuerySchema.parse({ before: '42' })).toEqual({ before: 42 });
    expect(statementQuerySchema.parse({ before: '' })).toEqual({});
    expect(statementQuerySchema.parse({})).toEqual({});
  });

  it.each(['0', '-1', '1.5', 'abc'])('refuses before=%s, saying why', (before) => {
    const result = statementQuerySchema.safeParse({ before });
    expect(fieldErrors(result.error)).toEqual({
      before: '“before” must be a positive whole number',
    });
  });
});
