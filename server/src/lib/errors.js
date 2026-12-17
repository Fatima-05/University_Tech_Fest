/**
 * Error type carrying an HTTP status code and a safe, user-facing message.
 * Route handlers throw these; the central error handler turns them into JSON.
 */
export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    if (details !== undefined) this.details = details;
  }
}
