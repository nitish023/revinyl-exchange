/**
 * The cryptography behind the trading API (Part 21): Ed25519 keys and signatures, from
 * Node's built-in crypto. Ed25519 (RFC 8032) is what SSH and many exchanges use: small keys,
 * fast, and no choices to get wrong (no curves, paddings or hash functions to pick).
 */
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, verify } from 'node:crypto';

const KEY_ID_LETTERS = 'abcdefghijklmnopqrstuvwxyz0123456789';

/** A new key id: "rvk_" and 20 random letters and digits (about 103 bits). */
export function newKeyId() {
  let id = 'rvk_';
  while (id.length < 24) {
    // 256 isn't a multiple of 36: bytes from 252 up would make the first letters likelier,
    // so they're skipped (rejection sampling).
    for (const byte of randomBytes(24)) {
      if (byte < 252 && id.length < 24) id += KEY_ID_LETTERS[byte % 36];
    }
  }
  return id;
}

/** Hex SHA-256 of a request body (an empty body hashes the empty string). */
export const sha256Hex = (body) =>
  createHash('sha256')
    .update(body ?? '')
    .digest('hex');

/** A fresh Ed25519 key pair, both halves as PEM text. */
export function generateKeyPair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKey, privateKey };
}

/**
 * The PEM text of an Ed25519 public key, normalised, or null if `pem` isn't one (an RSA or
 * EC key, a private key, or not a key at all).
 * @param {string} pem
 */
export function ed25519PublicKey(pem) {
  // createPublicKey would happily derive a public key from a pasted *private* key; refuse
  // that outright, since the whole point is that we never hold the private half.
  if (!/^-----BEGIN PUBLIC KEY-----/.test(pem.trim())) return null;
  try {
    const key = createPublicKey(pem);
    if (key.asymmetricKeyType !== 'ed25519') return null;
    return key.export({ type: 'spki', format: 'pem' });
  } catch {
    return null;
  }
}

/**
 * Whether `signature` (base64url) is the key's signature of `text`. Never throws: a
 * malformed signature is simply not a valid one.
 */
export function verifySignature(publicKeyPem, text, signature) {
  try {
    return verify(null, Buffer.from(text), publicKeyPem, Buffer.from(signature, 'base64url'));
  } catch {
    return false;
  }
}
