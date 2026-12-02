/**
 * Sign up and log in rules, shared by the forms and the server so both give the
 * same messages.
 */
import { z } from 'zod';
import { passwordProblem } from './passwordStrength.js';

export const DISPLAY_NAME_MIN = 3;
export const DISPLAY_NAME_MAX = 24;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

const email = z
  .string({ error: 'Enter your email' })
  .trim()
  .toLowerCase()
  .min(1, 'Enter your email')
  .max(254, 'That email is too long')
  .pipe(z.email({ error: 'Enter a valid email address' }));

/**
 * A new password: long enough, not too long to hash, and not one of the first ones attackers
 * try (shared/passwordStrength.js). Whether it contains the person's name is checked on the
 * whole form, once the name is known.
 */
function newPassword(missingMessage) {
  return z
    .string({ error: missingMessage })
    .min(PASSWORD_MIN, `Password needs at least ${PASSWORD_MIN} characters`)
    .max(PASSWORD_MAX, `Password can be at most ${PASSWORD_MAX} characters`)
    .superRefine((password, context) => {
      const problem = passwordProblem(password);
      if (problem) context.addIssue({ code: 'custom', message: problem });
    });
}

/** Adds "don't use your name or email" to a form with a password and the account's details. */
const notPersonal = (field) => (values, context) => {
  const problem = passwordProblem(values[field], values);
  if (problem) context.addIssue({ code: 'custom', path: [field], message: problem });
};

export const registerSchema = z
  .object({
    email,
    displayName: z
      .string({ error: 'Pick a display name' })
      .trim()
      .min(DISPLAY_NAME_MIN, `Display name needs at least ${DISPLAY_NAME_MIN} characters`)
      .max(DISPLAY_NAME_MAX, `Display name can be at most ${DISPLAY_NAME_MAX} characters`)
      .regex(/^[A-Za-z0-9_-]+$/, 'Use only letters, numbers, - and _'),
    password: newPassword('Choose a password'),
  })
  .superRefine(notPersonal('password'));

export const loginSchema = z.object({
  email,
  password: z.string({ error: 'Enter your password' }).min(1, 'Enter your password'),
});

/**
 * Changing your password (Part 9) needs the current one, so someone who finds you logged in
 * can't lock you out. The new one follows the sign-up rules.
 */
export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ error: 'Enter your current password' })
      .min(1, 'Enter your current password'),
    newPassword: newPassword('Choose a new password'),
  })
  .refine((values) => values.newPassword !== values.currentPassword, {
    path: ['newPassword'],
    message: 'Pick a password you aren’t using now',
  });

/**
 * What the API sends about a user. Never includes the password hash or email of others.
 * @typedef {{ id: number, email: string, displayName: string }} User
 */
