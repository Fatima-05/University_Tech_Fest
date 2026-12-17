import { AppError } from './errors.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function requireJsonObject(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new AppError(400, 'Request body must be a JSON object.');
  }
  return body;
}

/**
 * Trim a required text field and enforce a sensible maximum length.
 */
export function requiredText(value, label, { max = 200 } = {}) {
  if (typeof value !== 'string') {
    throw new AppError(400, `${label} is required.`);
  }
  const trimmed = value.trim();
  if (!trimmed) {
    throw new AppError(400, `${label} is required.`);
  }
  if (trimmed.length > max) {
    throw new AppError(400, `${label} must be at most ${max} characters.`);
  }
  return trimmed;
}

/**
 * Trim and lowercase an email address; reject malformed addresses.
 */
export function normalizeEmail(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Email is required.');
  }
  const email = value.trim().toLowerCase();
  if (!email) {
    throw new AppError(400, 'Email is required.');
  }
  if (email.length > 254 || !EMAIL_RE.test(email)) {
    throw new AppError(400, 'Enter a valid email address.');
  }
  return email;
}

/**
 * Password policy: at least 6 characters, at most 128. Passwords are not trimmed.
 */
export function validatePassword(value, { requiredMessage = 'Password is required.' } = {}) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new AppError(400, requiredMessage);
  }
  if (value.length < 6) {
    throw new AppError(400, 'Password must be at least 6 characters long.');
  }
  if (value.length > 128) {
    throw new AppError(400, 'Password must be at most 128 characters long.');
  }
  return value;
}

export function normalizeAcademicDivision(value) {
  if (typeof value !== 'string') {
    throw new AppError(400, 'Academic division must be A, B or C.');
  }
  const division = value.trim().toUpperCase();
  if (!['A', 'B', 'C'].includes(division)) {
    throw new AppError(400, 'Academic division must be A, B or C.');
  }
  return division;
}

/**
 * Read a single string value from Express query params, rejecting arrays/objects.
 */
export function queryString(value, label) {
  if (value === undefined) return '';
  if (typeof value !== 'string') {
    throw new AppError(400, `${label} must be a single value.`);
  }
  return value;
}
