import crypto from 'node:crypto';

export function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash, salt };
}

export function verifyPassword(password, salt, expectedHash) {
  const actual = Buffer.from(hashPassword(password, salt).hash, 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  return (
    actual.length === expected.length && crypto.timingSafeEqual(actual, expected)
  );
}

export function newSessionToken() {
  return crypto.randomBytes(32).toString('hex');
}

export function validateUsername(username) {
  if (typeof username !== 'string') return 'Username is required.';
  const trimmed = username.trim();
  if (!/^[\p{L}\p{N}_-]{2,16}$/u.test(trimmed)) {
    return 'Username must be 2-16 letters, numbers, underscores, or hyphens.';
  }
  return null;
}

export function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 6) {
    return 'Password must be at least 6 characters.';
  }
  if (password.length > 72) return 'Password cannot exceed 72 characters.';
  return null;
}
