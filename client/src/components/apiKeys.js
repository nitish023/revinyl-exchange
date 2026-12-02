/**
 * "Trading API keys" in the Listening Room (Part 21): keys for your own programs to trade
 * with. Making one shows its private half once, to copy or download; reVINYL keeps only the
 * public half. Spec: docs/parts/part-21-trading-api.md.
 */
import { createApiKeySchema } from '../../../shared/index.js';
import { h, replaceChildren } from '../dom.js';
import { api, isAbortError } from '../lib/api.js';
import { errorsFromUnknown } from '../lib/forms.js';
import { actionButton } from './actionButton.js';
import { couponForm } from './couponForm.js';

const WHEN = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** "Can read and trade · last used Dec 1" */
export function keyLine(key) {
  const can = key.scopes.includes('trade') ? 'Can read and trade' : 'Can read only';
  const used = key.lastUsedAt ? `last used ${WHEN.format(new Date(key.lastUsedAt))}` : 'never used';
  return key.revokedAt ? `Revoked ${WHEN.format(new Date(key.revokedAt))}` : `${can} · ${used}`;
}

/** The private key, once: shown, with a button that saves it as a .pem file. */
function secretBox(key, privateKey) {
  const download = h('button', { class: 'button', type: 'button' }, 'Download the key file');
  download.addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([privateKey], { type: 'application/x-pem-file' }));
    const link = h('a', { href: url, download: `revinyl-${key.keyId}.pem` });
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  });
  return h(
    'div',
    { class: 'api-secret', role: 'status' },
    h(
      'p',
      { class: 'api-secret-warning' },
      'Save this private key now. reVINYL doesn’t keep it, so it can’t be shown again.',
    ),
    h('p', {}, 'Key id: ', h('code', {}, key.keyId)),
    h(
      'pre',
      { class: 'api-secret-key', tabindex: '0', 'aria-label': 'Your private key' },
      privateKey,
    ),
    download,
  );
}

/** @param {{ signal: AbortSignal }} options the page's signal */
export function apiKeysSection({ signal }) {
  const list = h('div');
  const secret = h('div');
  const status = h('p', { class: 'coupon-flash', role: 'status' });

  async function load(message = '') {
    try {
      const { keys } = await api.apiKeys(signal);
      if (signal.aborted) return;
      replaceChildren(
        list,
        keys.length
          ? h(
              'ul',
              { class: 'alert-list' },
              keys.map((key) =>
                h(
                  'li',
                  { class: key.revokedAt ? 'alert-item is-cancelled' : 'alert-item' },
                  h(
                    'span',
                    {},
                    h('b', {}, key.name),
                    ' ',
                    h('code', {}, key.keyId),
                    h('br'),
                    keyLine(key),
                  ),
                  key.revokedAt
                    ? null
                    : actionButton({
                        label: 'Revoke',
                        confirm: 'Revoke: sure?',
                        run: () => api.revokeApiKey(key.id),
                        done: `Revoked ${key.name}. Programs using it stop working now.`,
                        onDone: (text) => {
                          replaceChildren(secret);
                          void load(text);
                        },
                      }),
                ),
              ),
            )
          : h('p', { class: 'room-none' }, 'No keys yet.'),
      );
      status.textContent = message;
    } catch (error) {
      if (isAbortError(error) || signal.aborted) return;
      status.textContent = errorsFromUnknown(error).message ?? 'We couldn’t load your keys.';
    }
  }

  const name = h('input', {
    class: 'input',
    type: 'text',
    autocomplete: 'off',
    placeholder: 'my pricing bot',
  });
  const trade = h('input', { type: 'checkbox', checked: true });
  const scopes = h('label', { class: 'choice' }, trade, ' It may trade too (not only read)');
  const publicKey = h('textarea', {
    class: 'input',
    rows: '3',
    placeholder: '-----BEGIN PUBLIC KEY-----',
  });
  const form = couponForm({
    id: 'apikey',
    title: 'New API key',
    intro:
      'For your own programs. Each request they send is signed with the key, so a stolen request can’t be changed or sent again.',
    fields: [
      { name: 'name', label: 'Name', control: name },
      { name: 'scopes', label: 'What it may do', control: scopes, group: true },
      {
        name: 'publicKey',
        label: 'Your own public key (optional)',
        control: publicKey,
        hint: 'Leave empty and we’ll make a key pair. Paste an Ed25519 public key to keep the private half to yourself.',
      },
    ],
    submitLabel: 'Make the key',
    schema: createApiKeySchema,
    collect: () => ({
      name: name.value,
      scopes: trade.checked ? ['read', 'trade'] : ['read'],
      ...(publicKey.value.trim() ? { publicKey: publicKey.value } : {}),
    }),
    onSubmit: async (values) => {
      const { key, privateKey } = await api.createApiKey(values);
      name.value = '';
      publicKey.value = '';
      replaceChildren(secret, privateKey ? secretBox(key, privateKey) : null);
      await load();
      return privateKey ? 'Key made.' : 'Key made with your public key.';
    },
  });

  void load();
  return h(
    'section',
    { class: 'room-api-keys', 'aria-labelledby': 'api-keys-title' },
    h(
      'div',
      { class: 'section-head section-head--small' },
      h('h2', { id: 'api-keys-title' }, 'Trading API keys'),
      h('p', {}, 'Trade from your own programs'),
    ),
    h('div', { class: 'api-keys-grid' }, form.element, h('div', {}, secret, status, list)),
  );
}
