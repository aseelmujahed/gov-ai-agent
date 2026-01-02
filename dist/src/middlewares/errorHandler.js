import { logger } from '../utils/logger.js';
export class HttpError extends Error {
    status;
    details;
    constructor(status, message, details) {
        super(message);
        this.status = status;
        this.details = details;
    }
}
export function notFound(req, res) {
    res.status(404).json({ error: 'NOT_FOUND', message: `Route not found: ${req.method} ${req.path}` });
}
export function errorHandler(err, req, res, _next) {
    if (err instanceof HttpError) {
        return res.status(err.status).json({ error: 'HTTP_ERROR', message: err.message, details: err.details });
    }
    logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
    return res.status(500).json({ error: 'INTERNAL_SERVER_ERROR', message: 'Something went wrong' });
}
