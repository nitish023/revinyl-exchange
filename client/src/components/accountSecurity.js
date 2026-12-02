/**
 * "Your account" in the Listening Room (Part 9): where you're signed in, what happened to
 * your account lately, and changing your password. Spec: docs/parts/part-9-security.md.
 */
import { changePasswordSchema } from '../../../shared/index.js';
import { h, replaceChildren } from '../dom.js';
import { api, isAbortError } from '../lib/api.js';
import { errorsFromUnknown } from '../lib/forms.js';
import { actionButton } from './actionButton.js';
import { authForm } from './authForm.js';

const WHEN = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** What each security event says, and whether it's worth a second look. */
const EVENTS = {
  signed_in: { text: 'Signed in', warn: false },
  wrong_password: { text: 'Wrong password tried', warn: true },
  password_changed: { text: 'Password changed', warn: false },
  signed_out_elsewhere: { text: 'Signed out other devices', warn: false },
  api_key_created: { text: 'API key made', warn: false },
  api_key_revoked: { text: 'API key revoked', warn: false },
};

/** "Signed in · Chrome on macOS · Dec 1, 5:51 PM" */
export function eventText(event) {
  const kind = EVENTS[event.kind] ?? { text: event.kind };
  return `${kind.text} · ${event.device} · ${WHEN.format(new Date(event.at))}`;
}

/** @param {{ signal: AbortSignal }} options the page's signal */
export function accountSection({ signal }) {
  const status = h('p', { class: 'room-none', role: 'status' }, 'Checking your sessions…');
  const sessions = h('tbody');
  const events = h('ul', { class: 'security-events' });
  const warning = h('p', { class: 'security-warning', hidden: true });
  const others = h('div', { class: 'security-others' });

  async function load(message = '') {
    try {
      const { security } = await api.accountSecurity(signal);
      if (signal.aborted) return;
      replaceChildren(sessions, ...security.sessions.map(sessionRow));
      replaceChildren(
        events,
        ...security.events.map((event) =>
          h('li', { class: EVENTS[event.kind]?.warn ? 'is-warning' : null }, eventText(event)),
        ),
      );
      const wrong = security.events.filter((event) => event.kind === 'wrong_password').length;
      warning.hidden = wrong === 0;
      warning.textContent =
        wrong === 0
          ? ''
          : `${wrong === 1 ? 'A wrong password was' : `${wrong} wrong passwords were`} tried ` +
            'on your account lately. If that wasn’t you, change your password below.';
      const elsewhere = security.sessions.some((session) => !session.current);
      replaceChildren(
        others,
        elsewhere
          ? actionButton({
              label: 'Sign out everywhere else',
              run: () => api.signOutOthers(),
              done: 'Signed out of your other devices.',
              onDone: (text) => void load(text),
            })
          : null,
      );
      status.textContent = message;
    } catch (error) {
      if (isAbortError(error) || signal.aborted) return;
      status.textContent = errorsFromUnknown(error).message ?? 'We couldn’t load your sessions.';
    }
  }

  function sessionRow(session) {
    return h(
      'tr',
      {},
      h('td', {}, session.device),
      h('td', {}, WHEN.format(new Date(session.signedInAt))),
      h('td', {}, WHEN.format(new Date(session.lastSeenAt))),
      h(
        'td',
        {},
        session.current
          ? h('span', { class: 'security-here' }, 'This device')
          : actionButton({
              label: 'Sign out',
              run: () => api.endSession(session.id),
              done: `Signed out ${session.device}.`,
              onDone: (text) => void load(text),
            }),
      ),
    );
  }

  const passwordForm = authForm({
    schema: changePasswordSchema,
    submitLabel: 'Change password',
    fields: [
      {
        name: 'currentPassword',
        label: 'Current password',
        type: 'password',
        autocomplete: 'current-password',
      },
      {
        name: 'newPassword',
        label: 'New password',
        type: 'password',
        autocomplete: 'new-password',
        hint: 'At least 8 characters. Your other devices will be signed out.',
      },
    ],
    onSubmit: async (values) => {
      await api.changePassword(values);
      passwordForm.reset();
      await load('Password changed. Your other devices are signed out.');
    },
  });

  void load();

  return h(
    'section',
    { class: 'room-account', 'aria-labelledby': 'account-title' },
    h(
      'div',
      { class: 'section-head section-head--small' },
      h('h2', { id: 'account-title' }, 'Your account'),
      h('p', {}, 'Where you’re signed in, and what happened lately'),
    ),
    warning,
    h(
      'table',
      { class: 'ledger-table security-sessions' },
      h('caption', { class: 'visually-hidden' }, 'Devices signed in to your account'),
      h(
        'thead',
        {},
        h(
          'tr',
          {},
          [
            'Device',
            'Signed in',
            'Last used',
            h('span', { class: 'visually-hidden' }, 'Action'),
          ].map((name) => h('th', { scope: 'col' }, name)),
        ),
      ),
      sessions,
    ),
    others,
    status,
    h('h3', { class: 'label' }, 'Recent activity'),
    events,
    h(
      'details',
      { class: 'security-password' },
      h('summary', {}, 'Change your password'),
      passwordForm,
    ),
  );
}
