// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../lib/api.js';
import { accountSection, eventText } from './accountSecurity.js';

vi.mock('../lib/api.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    api: {
      accountSecurity: vi.fn(),
      endSession: vi.fn(),
      signOutOthers: vi.fn(),
      changePassword: vi.fn(),
    },
  };
});

const settle = async () => {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const AT = '2026-12-01T17:51:00.000Z';
const session = (id, device, current = false) => ({
  id,
  current,
  device,
  signedInAt: AT,
  lastSeenAt: AT,
});
const security = (sessions, events = []) => ({ security: { sessions, events } });

function render() {
  const element = accountSection({ signal: new AbortController().signal });
  document.body.replaceChildren(element);
  return element;
}
const rows = (element) =>
  [...element.querySelectorAll('tbody tr')].map((tr) => tr.querySelector('td').textContent);
const button = (element, text) =>
  [...element.querySelectorAll('button')].find((b) => b.textContent === text);

beforeEach(() => vi.clearAllMocks());

describe('your account', () => {
  it('lists your sessions, this device first with no sign-out button', async () => {
    api.accountSecurity.mockResolvedValue(
      security([session(2, 'Chrome on macOS', true), session(1, 'Safari on iPhone')]),
    );
    const element = render();
    await settle();
    expect(rows(element)).toEqual(['Chrome on macOS', 'Safari on iPhone']);
    expect(element.querySelector('tbody tr').textContent).toContain('This device');
    expect(button(element, 'Sign out')).toBeTruthy();
    expect(button(element, 'Sign out everywhere else')).toBeTruthy();
  });

  it('signs out another device and reloads the list', async () => {
    api.accountSecurity
      .mockResolvedValueOnce(
        security([session(2, 'Chrome on macOS', true), session(1, 'Safari on iPhone')]),
      )
      .mockResolvedValueOnce(security([session(2, 'Chrome on macOS', true)]));
    api.endSession.mockResolvedValue(null);
    const element = render();
    await settle();
    button(element, 'Sign out').click();
    await settle();
    expect(api.endSession).toHaveBeenCalledWith(1);
    expect(rows(element)).toEqual(['Chrome on macOS']);
    expect(element.querySelector('[role=status]').textContent).toBe('Signed out Safari on iPhone.');
    // Nothing else to sign out of.
    expect(button(element, 'Sign out everywhere else')).toBeUndefined();
  });

  it('warns about wrong passwords in the recent activity', async () => {
    api.accountSecurity.mockResolvedValue(
      security(
        [session(2, 'Chrome on macOS', true)],
        [
          { kind: 'wrong_password', device: 'A script', at: AT },
          { kind: 'wrong_password', device: 'A script', at: AT },
          { kind: 'signed_in', device: 'Chrome on macOS', at: AT },
        ],
      ),
    );
    const element = render();
    await settle();
    const warning = element.querySelector('.security-warning');
    expect(warning.hidden).toBe(false);
    expect(warning.textContent).toMatch(/^2 wrong passwords were tried/);
    expect(element.querySelectorAll('.security-events li.is-warning')).toHaveLength(2);
  });

  it('checks a new password in the browser first, then shows the server’s answer', async () => {
    api.accountSecurity.mockResolvedValue(security([session(2, 'Chrome on macOS', true)]));
    const element = render();
    await settle();
    const form = element.querySelector('form');
    const fill = (current, next) => {
      form.querySelector('[name=currentPassword]').value = current;
      form.querySelector('[name=newPassword]').value = next;
      form.dispatchEvent(new Event('submit', { cancelable: true }));
    };

    fill('blue train 1957', 'password1');
    await settle();
    expect(api.changePassword).not.toHaveBeenCalled();
    expect(form.querySelector('#field-newPassword-feedback').textContent).toMatch(/attackers/);

    api.changePassword.mockRejectedValueOnce(
      new ApiError(400, 'WRONG_PASSWORD', 'That isn’t your current password', {
        currentPassword: 'That isn’t your current password',
      }),
    );
    fill('not it', 'giant steps 1960');
    await settle();
    expect(form.querySelector('#field-currentPassword-feedback').textContent).toBe(
      'That isn’t your current password',
    );

    api.changePassword.mockResolvedValueOnce(null);
    fill('blue train 1957', 'giant steps 1960');
    await settle();
    expect(api.changePassword).toHaveBeenLastCalledWith({
      currentPassword: 'blue train 1957',
      newPassword: 'giant steps 1960',
    });
    expect(element.querySelector('[role=status]').textContent).toBe(
      'Password changed. Your other devices are signed out.',
    );
  });

  it('reads each kind of event', () => {
    expect(eventText({ kind: 'password_changed', device: 'Firefox on Linux', at: AT })).toMatch(
      /^Password changed · Firefox on Linux · Dec 1/,
    );
  });
});
