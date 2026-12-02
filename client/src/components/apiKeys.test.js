// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../lib/api.js';
import { apiKeysSection, keyLine } from './apiKeys.js';

vi.mock('../lib/api.js', async (importOriginal) => {
  const original = await importOriginal();
  return {
    ...original,
    api: { apiKeys: vi.fn(), createApiKey: vi.fn(), revokeApiKey: vi.fn() },
  };
});

const settle = async () => {
  for (let i = 0; i < 6; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};
const key = (id, overrides = {}) => ({
  id,
  keyId: `rvk_${'a'.repeat(19)}${id}`,
  name: `bot ${id}`,
  scopes: ['read', 'trade'],
  createdAt: '2026-12-01T12:00:00.000Z',
  lastUsedAt: null,
  revokedAt: null,
  ...overrides,
});
const PRIVATE = '-----BEGIN PRIVATE KEY-----\nMC4CAQAwBQYDK2VwBCIEIG\n-----END PRIVATE KEY-----\n';

function render() {
  const element = apiKeysSection({ signal: new AbortController().signal });
  document.body.replaceChildren(element);
  return element;
}
const submit = (form) => form.dispatchEvent(new Event('submit', { cancelable: true }));

beforeEach(() => {
  vi.clearAllMocks();
  api.apiKeys.mockResolvedValue({ keys: [] });
});

describe('trading API keys', () => {
  it('describes a key in a line', () => {
    expect(keyLine(key(1))).toBe('Can read and trade · never used');
    expect(keyLine(key(1, { scopes: ['read'], lastUsedAt: '2026-12-01T18:00:00.000Z' }))).toBe(
      'Can read only · last used Dec 1, 2026',
    );
    expect(keyLine(key(1, { revokedAt: '2026-12-02T18:00:00.000Z' }))).toBe('Revoked Dec 2, 2026');
  });

  it('makes a key and shows its private half once, with a download', async () => {
    api.createApiKey.mockResolvedValue({ key: key(3), privateKey: PRIVATE });
    const element = render();
    await settle();
    element.querySelector('#apikey-name').value = 'pricing bot';
    element.querySelector('input[type=checkbox]').checked = false;
    submit(element.querySelector('form'));
    await settle();
    expect(api.createApiKey).toHaveBeenCalledWith({ name: 'pricing bot', scopes: ['read'] });
    expect(element.querySelector('.api-secret-key').textContent).toBe(PRIVATE);
    expect(element.querySelector('.api-secret').textContent).toContain('can’t be shown again');
    expect(element.querySelector('.api-secret code').textContent).toBe(key(3).keyId);
  });

  it('sends your own public key when you paste one, and shows no secret then', async () => {
    api.createApiKey.mockResolvedValue({ key: key(4) });
    const element = render();
    await settle();
    element.querySelector('#apikey-name').value = 'mine';
    element.querySelector('textarea').value =
      '-----BEGIN PUBLIC KEY-----\nMCowBQ\n-----END PUBLIC KEY-----';
    submit(element.querySelector('form'));
    await settle();
    expect(api.createApiKey.mock.calls[0][0].publicKey).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    expect(element.querySelector('.api-secret')).toBeNull();
  });

  it('needs a name before asking the server', async () => {
    const element = render();
    await settle();
    submit(element.querySelector('form'));
    await settle();
    expect(api.createApiKey).not.toHaveBeenCalled();
    expect(element.querySelector('#apikey-name-feedback').textContent).toMatch(/Name the key/);
  });

  it('revokes after a second press', async () => {
    api.apiKeys
      .mockResolvedValueOnce({ keys: [key(5)] })
      .mockResolvedValueOnce({ keys: [key(5, { revokedAt: '2026-12-02T18:00:00.000Z' })] });
    api.revokeApiKey.mockResolvedValue(null);
    const element = render();
    await settle();
    const revoke = [...element.querySelectorAll('button')].find((b) => b.textContent === 'Revoke');
    revoke.click();
    expect(api.revokeApiKey).not.toHaveBeenCalled();
    revoke.click();
    await settle();
    expect(api.revokeApiKey).toHaveBeenCalledWith(5);
    expect(element.textContent).toContain('Revoked Dec 2, 2026');
  });
});
