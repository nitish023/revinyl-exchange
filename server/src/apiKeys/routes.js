import { Router } from 'express';
import { createApiKeySchema, idParamSchema, MAX_API_KEYS } from '../../../shared/index.js';
import { recordSecurityEvent } from '../auth/accountSecurity.js';
import { requireUser } from '../auth/middleware.js';
import { withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { rateLimiter } from '../http/rateLimit.js';
import { ed25519PublicKey, generateKeyPair, newKeyId } from './signing.js';

/**
 * Part 21: your API keys, managed from the website only (a key can't make or revoke keys).
 *
 * GET    /api/api-keys       your keys, newest first (never a private key: we don't have them)
 * POST   /api/api-keys       { name, scopes, publicKey? } -> 201 { key, privateKey? }
 *                            privateKey only when we made the pair, shown this once
 * DELETE /api/api-keys/:id   revoke -> 204; requests signed with it stop working at once
 */
export function apiKeysRouter(ctx, { rateLimit }) {
  const router = Router();
  const writes = rateLimiter({
    enabled: rateLimit,
    windowMs: 15 * 60_000,
    limit: 20,
    perUser: true,
  });

  const toKey = (row) => ({
    id: Number(row.id),
    keyId: row.key_id,
    name: row.name,
    scopes: row.scopes,
    createdAt: row.created_at.toISOString(),
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
    revokedAt: row.revoked_at?.toISOString() ?? null,
  });

  router.get('/api-keys', requireUser, async (req, res) => {
    const { rows } = await ctx.pool.query(
      `SELECT * FROM api_keys WHERE user_id = $1
        ORDER BY revoked_at IS NOT NULL, created_at DESC, id DESC LIMIT 50`,
      [req.user.id],
    );
    res.json({ keys: rows.map(toKey) });
  });

  router.post('/api-keys', requireUser, writes, async (req, res) => {
    const input = createApiKeySchema.parse(req.body ?? {});
    let publicKey;
    let privateKey;
    if (input.publicKey) {
      publicKey = ed25519PublicKey(input.publicKey);
      if (!publicKey) {
        throw new AppError(400, 'BAD_PUBLIC_KEY', 'That isn’t an Ed25519 public key', {
          publicKey: 'That isn’t an Ed25519 public key',
        });
      }
    } else {
      ({ publicKey, privateKey } = generateKeyPair());
    }
    const row = await withTransaction(ctx.pool, async (client) => {
      await client.query('SELECT 1 FROM users WHERE id = $1 FOR NO KEY UPDATE', [req.user.id]);
      const { rows: counted } = await client.query(
        'SELECT count(*)::int AS active FROM api_keys WHERE user_id = $1 AND revoked_at IS NULL',
        [req.user.id],
      );
      if (counted[0].active >= MAX_API_KEYS) {
        throw new AppError(
          409,
          'KEY_LIMIT',
          `You can have up to ${MAX_API_KEYS} keys. Revoke one first.`,
        );
      }
      const { rows } = await client.query(
        `INSERT INTO api_keys (user_id, key_id, name, public_key, scopes)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [req.user.id, newKeyId(), input.name, publicKey, input.scopes],
      );
      await recordSecurityEvent(client, req.user.id, 'api_key_created', req.get('user-agent'));
      return rows[0];
    });
    // The private half goes to the browser once and is forgotten here.
    res.status(201).json({ key: toKey(row), ...(privateKey ? { privateKey } : {}) });
  });

  router.delete('/api-keys/:id', requireUser, writes, async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    await withTransaction(ctx.pool, async (client) => {
      const { rowCount } = await client.query(
        `UPDATE api_keys SET revoked_at = now()
          WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
        [id, req.user.id],
      );
      if (rowCount === 0) throw new AppError(404, 'NOT_FOUND', 'That key was already revoked');
      await recordSecurityEvent(client, req.user.id, 'api_key_revoked', req.get('user-agent'));
    });
    res.status(204).end();
  });

  return router;
}
