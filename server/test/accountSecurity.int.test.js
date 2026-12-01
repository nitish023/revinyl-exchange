import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { FREE_FAILURES } from '../src/auth/accountSecurity.js';
import { createTestContext, resetDatabase } from './helpers.js';

const ctx = createTestContext();
const app = createApp(ctx, { rateLimit: false });

const LAPTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0.0.0 Safari/537.36';
const PHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) Version/18.1 Mobile/15E148 Safari/604.1';
const mingus = { email: 'mingus@example.com', displayName: 'mingus', password: 'blue train 1957' };

const cookieOf = (response) =>
  response.headers['set-cookie']?.find((c) => c.startsWith('revinyl_session='))?.split(';')[0];

const login = (password = mingus.password, userAgent = LAPTOP) =>
  request(app)
    .post('/api/auth/login')
    .set('User-Agent', userAgent)
    .send({ email: mingus.email, password });

beforeEach(async () => {
  await resetDatabase(ctx.pool);
  await request(app).post('/api/auth/register').set('User-Agent', LAPTOP).send(mingus).expect(201);
});
afterAll(() => ctx.pool.end());

describe('wrong passwords for one account', () => {
  it('after five, each new try has to wait, even with the right password', async () => {
    for (let i = 0; i < FREE_FAILURES; i += 1) await login('wrong guess').expect(401);
    const throttled = await login().expect(429);
    expect(throttled.body.error).toEqual({
      code: 'ACCOUNT_THROTTLED',
      message: 'Too many wrong passwords for this email. Try again in 30 seconds.',
    });
    // Once the wait is over, the right password works and the count starts again.
    await ctx.pool.query("UPDATE login_failures SET locked_until = now() - interval '1 second'");
    await login().expect(200);
    const { rows } = await ctx.pool.query('SELECT * FROM login_failures');
    expect(rows).toEqual([]);
  });

  it('throttles an email with no account the same way, so it doesn’t give away who signed up', async () => {
    const tryUnknown = () =>
      request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'x' });
    for (let i = 0; i < FREE_FAILURES; i += 1) await tryUnknown().expect(401);
    expect((await tryUnknown().expect(429)).body.error.code).toBe('ACCOUNT_THROTTLED');
  });

  it('counts a burst of parallel guesses one at a time', async () => {
    const results = await Promise.all(
      Array.from({ length: FREE_FAILURES + 5 }, () => login('wrong guess')),
    );
    const statuses = results.map((response) => response.status).sort();
    // Exactly five got to check a password; the rest found the email waiting.
    expect(statuses.filter((status) => status === 401)).toHaveLength(FREE_FAILURES);
    expect(statuses.filter((status) => status === 429)).toHaveLength(5);
  });

  it('shows the owner each wrong password in their security log', async () => {
    await login('wrong guess', PHONE).expect(401);
    const cookie = cookieOf(await login());
    const { body } = await request(app).get('/api/account/security').set('Cookie', cookie);
    expect(body.security.events.map((event) => [event.kind, event.device])).toEqual([
      ['signed_in', 'Chrome on macOS'],
      ['wrong_password', 'Safari on iPhone'],
      ['signed_in', 'Chrome on macOS'],
    ]);
  });
});

describe('your sessions', () => {
  it('lists each device, this one first, and signs out another one', async () => {
    const laptop = cookieOf(await login());
    const phone = cookieOf(await login(mingus.password, PHONE));
    const { body } = await request(app).get('/api/account/security').set('Cookie', laptop);
    const sessions = body.security.sessions;
    // The sign-up session, the laptop login and the phone.
    expect(sessions).toHaveLength(3);
    expect(sessions[0]).toMatchObject({ current: true, device: 'Chrome on macOS' });
    const onPhone = sessions.find((session) => session.device === 'Safari on iPhone');

    await request(app)
      .delete(`/api/account/sessions/${onPhone.id}`)
      .set('Cookie', laptop)
      .expect(204);
    const me = await request(app).get('/api/auth/me').set('Cookie', phone);
    expect(me.body.user).toBeNull();
    expect(ctx.live.endedSessions).toHaveLength(1);
  });

  it('won’t sign out this session from the list, or anyone else’s', async () => {
    const laptop = cookieOf(await login());
    const { body } = await request(app).get('/api/account/security').set('Cookie', laptop);
    const here = body.security.sessions.find((session) => session.current);
    const refused = await request(app)
      .delete(`/api/account/sessions/${here.id}`)
      .set('Cookie', laptop)
      .expect(400);
    expect(refused.body.error.code).toBe('CURRENT_SESSION');

    const other = await request(app)
      .post('/api/auth/register')
      .send({ email: 'monk@example.com', displayName: 'monk', password: 'round midnight' });
    const { body: theirs } = await request(app)
      .get('/api/account/security')
      .set('Cookie', cookieOf(other));
    await request(app)
      .delete(`/api/account/sessions/${theirs.security.sessions[0].id}`)
      .set('Cookie', laptop)
      .expect(404);
    await request(app).get('/api/auth/me').set('Cookie', cookieOf(other)).expect(200);
  });

  it('signs out everywhere else in one go', async () => {
    const laptop = cookieOf(await login());
    const phone = cookieOf(await login(mingus.password, PHONE));
    const response = await request(app)
      .post('/api/account/sessions/sign-out-others')
      .set('Cookie', laptop)
      .expect(200);
    expect(response.body).toEqual({ signedOut: 2 });
    expect((await request(app).get('/api/auth/me').set('Cookie', phone)).body.user).toBeNull();
    expect((await request(app).get('/api/auth/me').set('Cookie', laptop)).body.user).not.toBeNull();
  });

  it('notes when a session was last used, without writing on every request', async () => {
    const laptop = cookieOf(await login());
    await ctx.pool.query("UPDATE sessions SET last_seen_at = now() - interval '1 hour'");
    await request(app).get('/api/auth/me').set('Cookie', laptop);
    const { rows } = await ctx.pool.query(
      "SELECT count(*)::int AS fresh FROM sessions WHERE last_seen_at > now() - interval '1 minute'",
    );
    expect(rows[0].fresh).toBe(1);
  });
});

describe('changing your password', () => {
  const change = (cookie, body) =>
    request(app).post('/api/account/password').set('Cookie', cookie).send(body);

  it('needs the current password, and signs out every other session', async () => {
    const laptop = cookieOf(await login());
    const phone = cookieOf(await login(mingus.password, PHONE));
    const wrong = await change(laptop, {
      currentPassword: 'not it',
      newPassword: 'giant steps 1960',
    }).expect(400);
    expect(wrong.body.error.fields).toEqual({
      currentPassword: 'That isn’t your current password',
    });

    await change(laptop, {
      currentPassword: mingus.password,
      newPassword: 'giant steps 1960',
    }).expect(204);
    expect((await request(app).get('/api/auth/me').set('Cookie', phone)).body.user).toBeNull();
    expect((await request(app).get('/api/auth/me').set('Cookie', laptop)).body.user).not.toBeNull();
    await login(mingus.password).expect(401);
    await login('giant steps 1960').expect(200);
  });

  it('turns away a weak password, or one with your name in it', async () => {
    const laptop = cookieOf(await login());
    const weak = await change(laptop, {
      currentPassword: mingus.password,
      newPassword: 'Password2026',
    }).expect(400);
    expect(weak.body.error.fields.newPassword).toMatch(/attackers/);
    const personal = await change(laptop, {
      currentPassword: mingus.password,
      newPassword: 'MINGUS ah um 59',
    }).expect(400);
    expect(personal.body.error.fields).toEqual({
      newPassword: 'Your password shouldn’t contain your name or email.',
    });
  });

  it('needs you to be logged in', async () => {
    await request(app)
      .post('/api/account/password')
      .send({ currentPassword: 'x', newPassword: 'giant steps 1960' })
      .expect(401);
  });
});
