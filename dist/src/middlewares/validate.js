import { HttpError } from './errorHandler.js';
export function validateBody(schema) {
    return (req, _res, next) => {
        const parsed = schema.safeParse(req.body);
        if (!parsed.success) {
            return next(new HttpError(400, 'Validation failed', parsed.error.format()));
        }
        req.body = parsed.data;
        next();
    };
}
