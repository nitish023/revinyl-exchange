/**
 * The ledger (double-entry bookkeeping): the request for a page of your statement, shared
 * by the browser and the server. Spec: docs/parts/part-11-ledger.md.
 */
import { z } from 'zod';
import { blankAsMissing, textIdSchema } from './orders.js';

/** GET /api/wallet/statement?before= (the journal id to page back from; empty for the newest). */
export const statementQuerySchema = z.object({
  before: z.preprocess(
    blankAsMissing,
    textIdSchema('“before” must be a positive whole number').optional(),
  ),
});
