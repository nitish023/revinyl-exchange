/**
 * The trading API (Part 21): what a signed request looks like, shared by the server, the
 * key form and the example trading client (tools/trader/). Spec:
 * docs/parts/part-21-trading-api.md.
 *
 * Every request carries four headers:
 *   X-Revinyl-Key        the key's id, e.g. rvk_k3j9...
 *   X-Revinyl-Timestamp  milliseconds since 1970, within 30 seconds of the server's clock
 *   X-Revinyl-Nonce      16 to 64 random letters, digits, - or _; never reused
 *   X-Revinyl-Signature  Ed25519 signature of signingText(...), base64url
 * The signed text covers the method, the path with its query, and a hash of the body, so a
 * captured request can't be pointed somewhere else, changed, or (thanks to the nonce and
 * the timestamp) sent again.
 */
import { z } from 'zod';

export const API_HEADERS = Object.freeze({
  key: 'x-revinyl-key',
  timestamp: 'x-revinyl-timestamp',
  nonce: 'x-revinyl-nonce',
  signature: 'x-revinyl-signature',
});

/** How far a request's timestamp may be from the server's clock, either way. */
export const CLOCK_SKEW_MS = 30_000;
/** Active keys one trader may have. */
export const MAX_API_KEYS = 5;
export const API_SCOPES = Object.freeze(['read', 'trade']);
export const NONCE_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;
export const KEY_ID_PATTERN = /^rvk_[a-z0-9]{20}$/;

/**
 * The exact text a request signs, one part per line.
 * @param {{ timestamp: string, nonce: string, method: string, path: string, bodyHash: string }} parts
 *   path: as sent, with the query ("/api/orders?status=open"); bodyHash: hex SHA-256 of the
 *   raw body (of the empty string when there's none)
 */
export function signingText({ timestamp, nonce, method, path, bodyHash }) {
  return [timestamp, nonce, method.toUpperCase(), path, bodyHash].join('\n');
}

/** POST /api/api-keys. `publicKey` (PEM, Ed25519) brings your own; otherwise we make one. */
export const createApiKeySchema = z.object({
  name: z
    .string({ error: 'Name the key, e.g. “my pricing bot”' })
    .trim()
    .min(1, 'Name the key, e.g. “my pricing bot”')
    .max(40, 'Keep the name under 40 characters'),
  scopes: z
    .array(z.enum(API_SCOPES, { error: 'Scopes are read and trade' }), {
      error: 'Pick what the key may do',
    })
    .min(1, 'Pick what the key may do')
    // A key that may trade may also read: placing an order without seeing the market
    // would be no use.
    .transform((scopes) =>
      [...new Set(scopes.includes('trade') ? [...scopes, 'read'] : scopes)].sort(),
    ),
  publicKey: z
    .string({ error: 'Paste an Ed25519 public key in PEM form' })
    .trim()
    .max(500, 'That doesn’t look like an Ed25519 public key')
    .regex(/^-----BEGIN PUBLIC KEY-----[\s\S]+-----END PUBLIC KEY-----$/, {
      error: 'Paste an Ed25519 public key in PEM form',
    })
    .optional(),
});
