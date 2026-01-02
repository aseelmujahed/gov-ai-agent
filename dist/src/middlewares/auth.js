import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { HttpError } from './errorHandler.js';
export function requireUser(req, _res, next) {
    const token = extractBearer(req);
    if (!token)
        return next(new HttpError(401, 'Missing Authorization Bearer token'));
    try {
        const payload = jwt.verify(token, env.JWT_SECRET);
        req.user = payload;
        next();
    }
    catch {
        next(new HttpError(401, 'Invalid or expired token'));
    }
}
export function requireAdmin(req, _res, next) {
    const token = extractBearer(req);
    if (!token)
        return next(new HttpError(401, 'Missing Authorization Bearer token'));
    try {
        const payload = jwt.verify(token, env.JWT_SECRET);
        if (payload.role !== 'admin' && payload.role !== 'superadmin') {
            return next(new HttpError(403, 'Admin role required'));
        }
        req.admin = payload;
        next();
    }
    catch {
        next(new HttpError(401, 'Invalid or expired token'));
    }
}
function extractBearer(req) {
    const h = req.header('authorization') ?? req.header('Authorization');
    if (!h)
        return null;
    const m = /^Bearer\s+(.+)$/.exec(h);
    return m?.[1] ?? null;
}
