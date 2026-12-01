import { generateKeyPairSync, sign } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { KEY_ID_PATTERN, signingText } from '../../../shared/index.js';
import {
  ed25519PublicKey,
  generateKeyPair,
  newKeyId,
  sha256Hex,
  verifySignature,
} from './signing.js';

describe('key ids', () => {
  it('look like rvk_ and 20 letters and digits, and don’t repeat', () => {
    const ids = new Set(Array.from({ length: 500 }, newKeyId));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(KEY_ID_PATTERN);
  });

  it('use every letter and digit about equally (no bias towards the first ones)', () => {
    const counts = new Map();
    for (let i = 0; i < 2_000; i += 1) {
      for (const letter of newKeyId().slice(4)) counts.set(letter, (counts.get(letter) ?? 0) + 1);
    }
    expect(counts.size).toBe(36);
    // 40,000 letters over 36: about 1,111 each.
    for (const count of counts.values()) expect(Math.abs(count - 1111)).toBeLessThan(150);
  });
});

describe('signatures', () => {
  const { publicKey, privateKey } = generateKeyPair();
  const text = signingText({
    timestamp: '1',
    nonce: 'n'.repeat(16),
    method: 'get',
    path: '/api/wallet',
    bodyHash: sha256Hex(''),
  });

  it('signs the method in capitals, one part per line', () => {
    expect(text).toBe(`1\n${'n'.repeat(16)}\nGET\n/api/wallet\n${sha256Hex('')}`);
    expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('accepts the key’s own signature of the text, and nothing else', () => {
    const good = sign(null, Buffer.from(text), privateKey).toString('base64url');
    expect(verifySignature(publicKey, text, good)).toBe(true);
    expect(verifySignature(publicKey, `${text} `, good)).toBe(false);
    const other = generateKeyPair();
    expect(verifySignature(other.publicKey, text, good)).toBe(false);
    expect(verifySignature(publicKey, text, 'not base64 !!')).toBe(false);
    expect(verifySignature('not a key', text, good)).toBe(false);
  });

  it('only takes Ed25519 public keys', () => {
    expect(ed25519PublicKey(publicKey)).toBe(publicKey);
    expect(ed25519PublicKey(privateKey)).toBeNull();
    const ec = generateKeyPairSync('ec', {
      namedCurve: 'P-256',
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    expect(ed25519PublicKey(ec.publicKey)).toBeNull();
    expect(
      ed25519PublicKey('-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----'),
    ).toBeNull();
  });
});
