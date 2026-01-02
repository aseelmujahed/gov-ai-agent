import { v4 as uuid } from 'uuid';
export function requestContext(req, res, next) {
    const rid = req.header('x-request-id') ?? uuid();
    req.requestId = rid;
    res.setHeader('x-request-id', rid);
    next();
}
