import express from 'express';
import { User } from '../models/User.js';
import { AppError } from '../lib/errors.js';
import {
  normalizeAcademicDivision,
  normalizeEmail,
  requireJsonObject,
  requiredText,
  validatePassword,
} from '../lib/validation.js';
import { toUserDto } from '../services/dto.js';
import { hashPassword, verifyPassword } from '../services/authService.js';

function regenerateSession(req) {
  return new Promise((resolve, reject) => {
    req.session.regenerate((error) => (error ? reject(error) : resolve()));
  });
}

function saveSession(req) {
  return new Promise((resolve, reject) => {
    req.session.save((error) => (error ? reject(error) : resolve()));
  });
}

function destroySession(req) {
  return new Promise((resolve, reject) => {
    req.session.destroy((error) => (error ? reject(error) : resolve()));
  });
}

export function sessionCookieOptions(config) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: config.isProduction,
  };
}

export function createAuthRouter({ config }) {
  const router = express.Router();

  // POST /api/auth/register — public registration always creates participants.
  router.post('/register', async (req, res) => {
    const body = requireJsonObject(req.body);

    if (
      Object.prototype.hasOwnProperty.call(body, 'role') &&
      body.role !== 'participant'
    ) {
      throw new AppError(400, 'Public registration creates participant accounts only.');
    }

    const name = requiredText(body.name, 'Name', { max: 100 });
    const email = normalizeEmail(body.email);
    const password = validatePassword(body.password);
    const university = requiredText(body.university, 'University', { max: 150 });
    const academicDivision = normalizeAcademicDivision(body.academicDivision);

    const existing = await User.findOne({ email }).lean();
    if (existing) {
      throw new AppError(409, 'An account with this email already exists.');
    }

    const passwordHash = await hashPassword(password);

    try {
      const user = await User.create({
        name,
        email,
        passwordHash,
        role: 'participant',
        university,
        academicDivision,
      });
      res.status(201).json({
        message: 'Account created. Please sign in.',
        user: toUserDto(user),
      });
    } catch (error) {
      if (error?.code === 11000) {
        // Handles two simultaneous registrations with the same normalized email.
        throw new AppError(409, 'An account with this email already exists.');
      }
      throw error;
    }
  });

  // POST /api/auth/login — session sign-in by email and password.
  router.post('/login', async (req, res) => {
    const body = requireJsonObject(req.body);

    if (
      typeof body.email !== 'string' ||
      !body.email.trim() ||
      typeof body.password !== 'string' ||
      body.password.length === 0
    ) {
      throw new AppError(400, 'Email and password are required.');
    }

    const email = normalizeEmail(body.email);
    const user = await User.findOne({ email }).select('+passwordHash');
    const isValid = user ? await verifyPassword(body.password, user.passwordHash) : false;

    if (!user || !isValid) {
      throw new AppError(401, 'Invalid email or password.');
    }

    // Replace any existing session id to prevent session fixation.
    await regenerateSession(req);
    req.session.userId = String(user._id);
    await saveSession(req);

    res.json({
      message: 'Signed in.',
      user: toUserDto(user),
    });
  });

  // POST /api/auth/logout — destroys the server-side session and clears the cookie.
  router.post('/logout', async (req, res) => {
    await destroySession(req);
    res.clearCookie(config.sessionCookieName, sessionCookieOptions(config));
    res.json({ message: 'Signed out.' });
  });

  // GET /api/auth/me — current session identity (or null when signed out).
  router.get('/me', (req, res) => {
    res.json({ user: req.currentUser ? toUserDto(req.currentUser) : null });
  });

  return router;
}
