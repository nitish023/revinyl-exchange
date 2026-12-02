import { unauthorized } from '../errors.js';
import { authenticateApiKey } from '../apiKeys/apiKeyAuth.js';
import { touchSession } from './accountSecurity.js';
import { findSession, readCookie, SESSION_COOKIE } from './sessions.js';

/**
 * Sets req.user to the logged-in user, or null. Runs on every API request. A request signed
 * with an API key (Part 21) also gets req.apiKey.
 * @param {import('pg').Pool} pool
 * @returns {import('express').RequestHandler}
 */
export function authenticate(pool) {
  return async (req, _res, next) => {
    try {
      // Part 21: a signed request acts as its key's owner, and its cookies are ignored.
      const signed = await authenticateApiKey(pool, req);
      if (signed) {
        req.sessionToken = null;
        req.user = signed.user;
        req.apiKey = signed.apiKey;
        return next();
      }
      req.sessionToken = readCookie(req.get('cookie'), SESSION_COOKIE);
      const session = await findSession(pool, req.sessionToken);
      req.user = session?.user ?? null;
      // "Last used", for the list of your sessions (Part 9).
      if (session) await touchSession(pool, req.sessionToken, session.lastSeenAt);
      next();
    } catch (error) {
      next(error);
    }
  };
}

/** Put in front of routes that need a logged-in user. Answers 401 otherwise. */
export function requireUser(req, _res, next) {
  next(req.user ? undefined : unauthorized());
}
