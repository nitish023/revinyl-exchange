/**
 * Turning away passwords that are easy to guess (Part 9), shared by the sign-up form and the
 * server. Following NIST SP 800-63B: no rules about symbols or capitals (they push people to
 * "Password1!"), just a minimum length and a check against passwords attackers try first.
 */

/**
 * Words at the heart of the passwords attackers try first (from the published lists of the
 * most common leaked passwords), plus this site's own name. A password made of one of them
 * with digits or symbols around it ("Password123!", "qwerty2024") is turned away.
 *
 * The list is data, not logic, so mutation testing (Part 9) doesn't blank out its words.
 */
// Stryker disable ArrayDeclaration,StringLiteral: a word list, tested by example
const COMMON_WORDS = Object.freeze([
  'password',
  'passw0rd',
  'p@ssword',
  'p@ssw0rd',
  'qwerty',
  'qwertyuiop',
  'asdfgh',
  'asdfghjkl',
  'zxcvbnm',
  'azerty',
  'letmein',
  'welcome',
  'iloveyou',
  'admin',
  'administrator',
  'login',
  'abc',
  'abcdef',
  'abcdefgh',
  'monkey',
  'dragon',
  'football',
  'baseball',
  'basketball',
  'soccer',
  'superman',
  'batman',
  'princess',
  'sunshine',
  'shadow',
  'master',
  'trustno',
  'whatever',
  'starwars',
  'pokemon',
  'freedom',
  'secret',
  'computer',
  'internet',
  'samsung',
  'google',
  'michael',
  'jennifer',
  'jordan',
  'charlie',
  'hello',
  'hunter',
  'killer',
  'cheese',
  'flower',
  'summer',
  'winter',
  'changeme',
  'default',
  'test',
  'testing',
  'user',
  'guest',
  'revinyl',
  'vinyl',
  'records',
  'record',
]);
// Stryker restore ArrayDeclaration,StringLiteral

/** Runs along the keyboard or the number line, and their reverses. */
const SEQUENCES = [
  '0123456789',
  'abcdefghijklmnopqrstuvwxyz',
  'qwertyuiop',
  'asdfghjkl',
  'zxcvbnm',
];

const isSequence = (text) =>
  text.length >= 4 &&
  SEQUENCES.some((run) => run.includes(text) || [...run].reverse().join('').includes(text));

/** "aaaaaaaa", "abababab", "123123123": one short piece repeated. */
function isRepeated(text) {
  for (let size = 1; size <= text.length / 2; size += 1) {
    if (text.length % size === 0 && text.slice(0, size).repeat(text.length / size) === text) {
      return true;
    }
  }
  return false;
}

/** What's left of a password without digits and symbols at either end, in lower case. */
const core = (password) =>
  password
    .toLowerCase()
    .replace(/^[^a-z]+/, '')
    .replace(/[^a-z]+$/, '');

/**
 * Why a password is too easy to guess, or null if it's fine. Length limits are the schema's
 * job; this looks at what the password is made of.
 * @param {string} password
 * @param {{ email?: string, displayName?: string }} [account] the account it's for, if known
 * @returns {string | null}
 */
export function passwordProblem(password, account = {}) {
  const lower = password.toLowerCase();
  const squeezed = lower.replace(/\s+/g, '');
  if (isRepeated(squeezed))
    return 'That password is one thing repeated. Try a few unrelated words.';
  if (isSequence(squeezed) || /^\d+$/.test(squeezed)) {
    return 'That password is a run of keys or numbers. Try a few unrelated words.';
  }
  const word = core(squeezed);
  if (COMMON_WORDS.includes(word) || isSequence(word) || isRepeated(word)) {
    return 'That password is one of the first ones attackers try. Try a few unrelated words.';
  }
  const personal = [account.displayName, account.email?.split('@')[0]]
    .map((part) => part?.trim().toLowerCase())
    .filter((part) => part && part.length >= 3);
  if (personal.some((part) => squeezed.includes(part))) {
    return 'Your password shouldn’t contain your name or email.';
  }
  return null;
}
