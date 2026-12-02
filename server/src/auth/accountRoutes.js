import { Router } from 'express';
import { changePasswordSchema, idParamSchema, passwordProblem } from '../../../shared/index.js';
import { withTransaction } from '../db/pool.js';
import { AppError } from '../errors.js';
import { rateLimiter } from '../http/rateLimit.js';
import {
  endOtherSessions,
  endSession,
  loadAccountSecurity,
  recordSecurityEvent,
} from './accountSecurity.js';
import { requireUser } from './middleware.js';
import { hashPassword, verifyPassword } from './passwords.js';
import { sessionIdFor } from './sessions.js';

/**
 * Part 9: your account's security, from the Listening Room.
 *
 * GET    /api/account/security                 your sessions and recent security events
 * DELETE /api/account/sessions/:id             sign out one of your other sessions -> 204
 * POST   /api/account/sessions/sign-out-others sign out everywhere but here -> { signedOut }
 * POST   /api/account/password                 { currentPassword, newPassword } -> 204, and
 *                                              every other session is signed out
 */
export function accountRouter(ctx, { rateLimit }) {
  const router = Router();
  // Changing a password checks the current one, so it gets the login page's limit.
  const tries = rateLimiter({ enabled: rateLimit, windowMs: 15 * 60_000, limit: 10 });

  /** Close the live connections of sessions that just ended, so their private updates stop. */
  const closeLive = (sessionIds) => sessionIds.forEach((id) => ctx.live.sessionEnded(id));

  router.get('/account/security', requireUser, async (req, res) => {
    res.json({ security: await loadAccountSecurity(ctx.pool, req.user.id, req.sessionToken) });
  });

  router.delete('/account/sessions/:id', requireUser, async (req, res) => {
    const { id } = idParamSchema.parse(req.params);
    const ended = await withTransaction(ctx.pool, async (client) => {
      const { rows } = await client.query('SELECT token_hash FROM sessions WHERE id = $1', [id]);
      if (rows[0]?.token_hash === sessionIdFor(req.sessionToken)) {
        throw new AppError(400, 'CURRENT_SESSION', 'To sign out here, use Log out');
      }
      const hash = await endSession(client, req.user.id, id);
      await recordSecurityEvent(client, req.user.id, 'signed_out_elsewhere', req.get('user-agent'));
      return hash;
    });
    closeLive([ended]);
    res.status(204).end();
  });

  router.post('/account/sessions/sign-out-others', requireUser, async (req, res) => {
    const ended = await withTransaction(ctx.pool, async (client) => {
      const hashes = await endOtherSessions(client, req.user.id, req.sessionToken);
      if (hashes.length) {
        await recordSecurityEvent(
          client,
          req.user.id,
          'signed_out_elsewhere',
          req.get('user-agent'),
        );
      }
      return hashes;
    });
    closeLive(ended);
    res.json({ signedOut: ended.length });
  });

  router.post('/account/password', requireUser, tries, async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body ?? {});
    const { rows } = await ctx.pool.query(
      'SELECT email, display_name, password_hash FROM users WHERE id = $1',
      [req.user.id],
    );
    const account = rows[0];
    if (!(await verifyPassword(currentPassword, account.password_hash))) {
      throw new AppError(400, 'WRONG_PASSWORD', 'That isn’t your current password', {
        currentPassword: 'That isn’t your current password',
      });
    }
    // The form can't know the account's name and email; check them here.
    const problem = passwordProblem(newPassword, {
      email: account.email,
      displayName: account.display_name,
    });
    if (problem) throw new AppError(400, 'WEAK_PASSWORD', problem, { newPassword: problem });
    const passwordHash = await hashPassword(newPassword);
    const ended = await withTransaction(ctx.pool, async (client) => {
      await client.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
        req.user.id,
        passwordHash,
      ]);
      // Whoever knew the old password may be signed in somewhere: sign them out.
      const hashes = await endOtherSessions(client, req.user.id, req.sessionToken);
      await recordSecurityEvent(client, req.user.id, 'password_changed', req.get('user-agent'));
      return hashes;
    });
    closeLive(ended);
    res.status(204).end();
  });

  return router;
}
