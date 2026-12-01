import { describe, expect, it } from 'vitest';
import { changePasswordSchema, registerSchema } from './auth.js';
import { passwordProblem } from './passwordStrength.js';
import { fieldErrors } from './validation.js';

describe('passwordProblem', () => {
  it.each([
    'password',
    'Password123!',
    'P@ssw0rd2024',
    'qwerty123',
    'Monkey2026',
    '!!letmein!!',
    'revinyl2026',
    'Vinyl1234',
  ])('turns away a common password with decoration: %s', (password) => {
    expect(passwordProblem(password)).toMatch(/first ones attackers try/);
  });

  it.each(['12345678', '87654321', 'abcdefgh', 'hgfedcba', 'asdfghjkl', '20261201'])(
    'turns away runs of keys and numbers: %s',
    (password) => {
      expect(passwordProblem(password)).toMatch(/run of keys or numbers/);
    },
  );

  it.each(['aaaaaaaa', 'abababab', '123123123', 'xyz xyz xyz'])(
    'turns away one thing repeated: %s',
    (password) => {
      expect(passwordProblem(password)).toMatch(/repeated/);
    },
  );

  it('turns away a password built on the name or email', () => {
    const account = { email: 'mingus@example.com', displayName: 'crate_digger' };
    expect(passwordProblem('crate_digger!!', account)).toMatch(/name or email/);
    expect(passwordProblem('I am Mingus 1959', account)).toMatch(/name or email/);
    expect(passwordProblem('blue train 1957', account)).toBeNull();
  });

  it.each(['correct horse', 'blue train 1957', 'Tr0mbone-Sunday', 'kind of blue in mono'])(
    'accepts a password that isn’t on the lists: %s',
    (password) => {
      expect(passwordProblem(password)).toBeNull();
    },
  );
});

describe('the forms', () => {
  const signUp = {
    email: 'mingus@example.com',
    displayName: 'mingus',
    password: 'blue train 1957',
  };

  it('sign up names the password field for a weak or personal password', () => {
    expect(registerSchema.safeParse(signUp).success).toBe(true);
    const weak = registerSchema.safeParse({ ...signUp, password: 'Password1!' });
    expect(fieldErrors(weak.error).password).toMatch(/attackers/);
    const personal = registerSchema.safeParse({ ...signUp, password: 'mingus forever' });
    expect(fieldErrors(personal.error)).toEqual({
      password: 'Your password shouldn’t contain your name or email.',
    });
  });

  it('a new password must be strong and different from the current one', () => {
    const same = changePasswordSchema.safeParse({
      currentPassword: 'blue train 1957',
      newPassword: 'blue train 1957',
    });
    expect(fieldErrors(same.error).newPassword).toMatch(/aren’t using now/);
    const weak = changePasswordSchema.safeParse({
      currentPassword: 'blue train 1957',
      newPassword: 'qwerty2026',
    });
    expect(fieldErrors(weak.error).newPassword).toMatch(/attackers/);
    expect(
      changePasswordSchema.parse({ currentPassword: 'x', newPassword: 'giant steps 1960' }),
    ).toEqual({ currentPassword: 'x', newPassword: 'giant steps 1960' });
  });
});
