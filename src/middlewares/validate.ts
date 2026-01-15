import type { NextFunction, Request, Response } from 'express';
import type { ZodSchema, ZodIssue } from 'zod';
import { HttpError } from './errorHandler.js';

function pickFirstIssue(issues: ZodIssue[]) {
  return issues[0];
}

function mapZodIssue(issue: ZodIssue) {
  const field = String(issue.path?.[0] ?? '');
  const codeBase = field ? field.toUpperCase() : 'VALIDATION';
  const isMissing = issue.code === 'invalid_type' && (issue as any).received === 'undefined';

  if (field === 'nationalId') {
    return {
      field,
      code: 'NATIONAL_ID_REQUIRED',
      message: 'رقم الهوية مطلوب.'
    };
  }

  if (field === 'phoneNumber') {
    return {
      field,
      code: 'PHONE_REQUIRED',
      message: 'رقم الجوال مطلوب.'
    };
  }

  if (field === 'fullName') {
    return {
      field,
      code: 'FULLNAME_REQUIRED',
      message: 'الاسم الكامل مطلوب.'
    };
  }

  // fallback
  return {
    field: field || undefined,
    code: isMissing ? `${codeBase}_REQUIRED` : 'VALIDATION_FAILED',
    message: 'بيانات غير صحيحة، تأكد من المدخلات.'
  };
}

export function validateBody(schema: ZodSchema) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      const first = pickFirstIssue(parsed.error.issues);
      const mapped = mapZodIssue(first);

      return next(
        new HttpError(
          400,
          mapped.message,
          { issues: parsed.error.format() },
          mapped.code,
          mapped.field
        )
      );
    }
    req.body = parsed.data;
    next();
  };
}
