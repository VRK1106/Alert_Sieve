// An error with an HTTP status code. Throw it anywhere in a route or service;
// the central error handler turns it into a JSON response.
export class AppError extends Error {
  constructor(statusCode, message, details = undefined) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
  }
}
