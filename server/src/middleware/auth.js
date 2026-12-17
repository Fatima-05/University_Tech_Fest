import mongoose from 'mongoose';
import { User } from '../models/User.js';

/**
 * Resolve the signed-in user from the server-side session for every request.
 * Role and identity always come from the database record, never from the client.
 */
export function loadCurrentUser() {
  return async function loadCurrentUserMiddleware(req, _res, next) {
    req.currentUser = null;
    const userId = req.session?.userId;
    if (userId && mongoose.isValidObjectId(userId)) {
      const user = await User.findById(userId).lean();
      if (user) req.currentUser = user;
    }
    next();
  };
}

export function requireAuth(req, res, next) {
  if (!req.currentUser) {
    return res.status(401).json({ message: 'Please sign in to continue.' });
  }
  return next();
}

/**
 * Require one of the listed roles. Unauthenticated callers get 401; signed-in
 * callers with the wrong role get 403 and a clear reason.
 */
export function requireRole(...roles) {
  return function requireRoleMiddleware(req, res, next) {
    if (!req.currentUser) {
      return res.status(401).json({ message: 'Please sign in to continue.' });
    }
    if (!roles.includes(req.currentUser.role)) {
      return res.status(403).json({
        message: 'Your account does not have permission to access this resource.',
      });
    }
    return next();
  };
}
