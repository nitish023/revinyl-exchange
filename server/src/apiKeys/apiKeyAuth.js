/**
 * Checking a signed API request (Part 21). Spec: docs/parts/part-21-trading-api.md.
 *
 * In this order, so nothing is written for a request that isn't genuine:
 *   1. the four headers are there and well formed;
 *   2. the key exists and isn't revoked;
 *   3. the timestamp is within 30 seconds of now (an old captured request is refused);
 *   4. the signature checks out against the key's public half, over the method, the path
 *      and query, the timestamp, the nonce and a hash of the body;
 *   5. the nonce hasn't been seen (a request captured and resent at once is refused).
 * Then the request acts as the key's owner, limited to the key's scopes.
 */
import {
  API_HEADERS,
  CLOCK_SKEW_MS,
  KEY_ID_PATTERN,
  NONCE_PATTERN,
  signingText,
} from '../../../shared/index.js';
import { AppError } from '../errors.js';
import { sha256Hex, verifySignature } from './signing.js';

/** How long a nonce is remembered: longer than any timestamp that's still accepted. */
const NONCE_MEMORY = '2 minutes';
/** How stale a key's "last used" may get before a request refreshes it. */
const USED_REFRESH_MS = 60_000;

const refused = (code, message) => new AppError(401, code, message);

/**
 * Routes a key may never use, whatever its scopes: anything about the account itself, its
 * keys, or its password, and photo uploads (whose bodies aren't read until after this check).
 * A stolen key can trade, but can't lock its owner out or make more keys.
 */
const BROWSER_ONLY = [
  /^\/api\/auth\//,
  /^\/api\/account\//,
  /^\/api\/api-keys/,
  /^\/api\/crate\/\d+\/photos/,
  /^\/api\/collection\//,
];

/**
 * Who a signed request is from. Returns null when the request isn't signed (no key header),
 * so the cookie session is used instead. Throws 401 when it is signed but doesn't check out.
 * @param {import('pg').Pool} pool
 * @param {import('express').Request} req
 * @returns {Promise<null | { user: { id: number, email: string, displayName: string },
 *   apiKey: { id: number, keyId: string, scopes: string[] } }>}
 */
export async function authenticateApiKey(pool, req, now = Date.now()) {
  const keyId = req.get(API_HEADERS.key);
  if (keyId === undefined) return null;
  const timestamp = req.get(API_HEADERS.timestamp) ?? '';
  const nonce = req.get(API_HEADERS.nonce) ?? '';
  const signature = req.get(API_HEADERS.signature) ?? '';
  if (
    !KEY_ID_PATTERN.test(keyId) ||
    !/^\d{1,15}$/.test(timestamp) ||
    !NONCE_PATTERN.test(nonce) ||
    !signature
  ) {
    throw refused(
      'BAD_SIGNATURE',
      'A signed request needs X-Revinyl-Key, X-Revinyl-Timestamp, X-Revinyl-Nonce and X-Revinyl-Signature',
    );
  }

  const { rows } = await pool.query(
    `SELECT k.id, k.key_id, k.public_key, k.scopes, k.last_used_at,
            u.id AS user_id, u.email, u.display_name
       FROM api_keys k JOIN users u ON u.id = k.user_id
      WHERE k.key_id = $1 AND k.revoked_at IS NULL`,
    [keyId],
  );
  const key = rows[0];
  if (!key) throw refused('UNKNOWN_KEY', 'That API key doesn’t exist or was revoked');

  if (Math.abs(now - Number(timestamp)) > CLOCK_SKEW_MS) {
    throw refused('STALE_REQUEST', 'The request’s timestamp is more than 30 seconds from ours');
  }

  const text = signingText({
    timestamp,
    nonce,
    method: req.method,
    path: req.originalUrl,
    bodyHash: sha256Hex(req.rawBody),
  });
  if (!verifySignature(key.public_key, text, signature)) {
    throw refused('BAD_SIGNATURE', 'The signature doesn’t match this request');
  }

  const { rowCount } = await pool.query(
    `INSERT INTO api_nonces (api_key_id, nonce) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [key.id, nonce],
  );
  if (rowCount === 0)
    throw refused('REPLAYED', 'That nonce was already used: sign each request afresh');

  // Housekeeping for this key, off the request's path.
  void pool
    .query(`DELETE FROM api_nonces WHERE api_key_id = $1 AND seen_at < now() - $2::interval`, [
      key.id,
      NONCE_MEMORY,
    ])
    .catch(() => {});
  if (!key.last_used_at || now - key.last_used_at.getTime() > USED_REFRESH_MS) {
    await pool.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [key.id]);
  }

  return {
    user: { id: Number(key.user_id), email: key.email, displayName: key.display_name },
    apiKey: { id: Number(key.id), keyId: key.key_id, scopes: key.scopes },
  };
}

/**
 * After authenticate: a key may only read with the read scope, only write with trade, and
 * never touch the account itself.
 * @type {import('express').RequestHandler}
 */
export function enforceKeyScopes(req, _res, next) {
  if (!req.apiKey) return next();
  if (BROWSER_ONLY.some((pattern) => pattern.test(req.originalUrl))) {
    return next(
      new AppError(403, 'BROWSER_ONLY', 'API keys can’t be used for this: use the website'),
    );
  }
  const reading = req.method === 'GET' || req.method === 'HEAD';
  const needed = reading ? 'read' : 'trade';
  if (!req.apiKey.scopes.includes(needed)) {
    return next(new AppError(403, 'KEY_SCOPE', `This API key doesn’t have the ${needed} scope`));
  }
  next();
}
