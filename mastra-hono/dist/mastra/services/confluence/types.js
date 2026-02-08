/**
 * Confluence Service Type Definitions
 * Migrated and extended from doc_types.ts
 */
// Custom error classes
export class ConfluenceError extends Error {
    statusCode;
    response;
    constructor(message, statusCode, response) {
        super(message);
        this.statusCode = statusCode;
        this.response = response;
        this.name = 'ConfluenceError';
        Error.captureStackTrace(this, this.constructor);
    }
}
export class ThrottledError extends ConfluenceError {
    retryAfter;
    constructor(message = 'Request was throttled', retryAfter) {
        super(message, 429);
        this.retryAfter = retryAfter;
        this.name = 'ThrottledError';
    }
}
export class UnauthorizedError extends ConfluenceError {
    constructor(message = 'Unauthorized') {
        super(message, 401);
        this.name = 'UnauthorizedError';
    }
}
export class NotFoundError extends ConfluenceError {
    constructor(message = 'Resource not found') {
        super(message, 404);
        this.name = 'NotFoundError';
    }
}
export class ForbiddenError extends ConfluenceError {
    constructor(message = 'Forbidden') {
        super(message, 403);
        this.name = 'ForbiddenError';
    }
}
export class InternalServerError extends ConfluenceError {
    constructor(message = 'Internal server error') {
        super(message, 500);
        this.name = 'InternalServerError';
    }
}
export class BadRequestError extends ConfluenceError {
    constructor(message = 'Bad request') {
        super(message, 400);
        this.name = 'BadRequestError';
    }
}
