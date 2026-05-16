import type { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger.js';

// ✅ optional: Prisma unique error
type PrismaKnownError = { code?: string; meta?: any };

export class HttpError extends Error {
  status: number;
  code?: string;
  field?: string;
  details?: unknown;

  constructor(
    status: number,
    message: string,
    details?: unknown,
    code?: string,
    field?: string
  ) {
    super(message);
    this.status = status;
    this.details = details;
    this.code = code;
    this.field = field;
  }
}

// ✅ helper لتوحيد شكل الرد
function sendError(res: Response, status: number, code: string, message: string, field?: string, details?: unknown) {
  return res.status(status).json({
    ok: false,
    code,
    field,
    message,
    ...(details ? { details } : {})
  });
}

// ✅ رسالة عربية ديناميكية لحالة قفل OTP
function formatOtpLockMessageArabic(remainingSeconds: number): string {
  if (remainingSeconds <= 0) return 'تم تجاوز عدد المحاولات المسموح بها. يمكنك المحاولة الآن.';
  if (remainingSeconds < 60) {
    return `تم تجاوز عدد المحاولات المسموح بها. حاول مرة أخرى بعد ${remainingSeconds} ثانية.`;
  }
  const minutes = Math.ceil(remainingSeconds / 60);
  return `تم تجاوز عدد المحاولات المسموح بها. حاول مرة أخرى بعد ${minutes} دقيقة.`;
}

// ✅ ترجمة/صياغة رسائل واضحة حسب code
function messageFor(code: string, fallback: string) {
  const map: Record<string, string> = {
    // ===== Body validation =====
    NATIONAL_ID_REQUIRED: 'رقم الهوية مطلوب.',
    PHONE_REQUIRED: 'رقم الجوال مطلوب.',
    FULLNAME_REQUIRED: 'الاسم الكامل مطلوب.',
    VALIDATION_FAILED: 'بيانات غير صحيحة، تأكد من المدخلات.',

    // ===== Full name =====
    FULLNAME_EMPTY: 'الاسم الكامل مطلوب.',
    FULLNAME_WORDS_TOO_FEW: 'الاسم الكامل لازم يكون 4 كلمات على الأقل.',
    FULLNAME_WORDS_TOO_MANY: 'الاسم الكامل لازم لا يتجاوز 5 كلمات.',
    FULLNAME_HAS_NUMBERS: 'الاسم لا يجب أن يحتوي على أرقام.',
    FULLNAME_HAS_SYMBOLS: 'الاسم لا يجب أن يحتوي على رموز. استخدم حروف فقط.',
    FULLNAME_BAD_SEPARATOR: "لا يجوز تكرار الفاصل أو وضعه في بداية/نهاية الكلمة.",

    // ===== Auth flow =====
    USER_EXISTS: "رقم الهوية أو رقم الهاتف مسجل مسبقًا لحساب آخر.",
    USER_NOT_FOUND: 'الحساب غير موجود. استخدم التسجيل أولاً.',
    PROFILE_NAME_INCOMPLETE: 'الملف الشخصي ناقص (الاسم غير مكتمل).',

    // ===== OTP =====
    OTP_EXPIRED: 'رمز التحقق منتهي أو غير موجود. اطلب رمز جديد.',
    OTP_INVALID: 'رمز التحقق غير صحيح.',
    OTP_RATE_LIMIT: 'تم تجاوز الحد المسموح به من طلبات الرمز. يرجى المحاولة لاحقاً.'
  };

  return map[code] ?? fallback;
}

export function notFound(req: Request, res: Response) {
  return sendError(res, 404, 'NOT_FOUND', `Route not found: ${req.method} ${req.path}`);
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  // ✅ Prisma unique constraint (مثلاً إذا صار race condition)
  const pe = err as PrismaKnownError;
  if (pe?.code === 'P2002') {
    // meta.target غالبًا array مثل ['phoneNumber'] أو ['nationalId']
    const target = Array.isArray(pe?.meta?.target) ? pe.meta.target[0] : undefined;
    if (target === 'phoneNumber') {
      return sendError(res, 409, 'PHONE_EXISTS', messageFor('USER_EXISTS', 'رقم الجوال مستخدم مسبقًا.'), 'phoneNumber');
    }
    if (target === 'nationalId') {
      return sendError(res, 409, 'NATIONAL_ID_EXISTS', messageFor('USER_EXISTS', 'رقم الهوية مستخدم مسبقًا.'), 'nationalId');
    }
    return sendError(res, 409, 'DUPLICATE', 'بيانات مكررة.');
  }

  if (err instanceof HttpError) {
    const code = err.code ?? 'HTTP_ERROR';
    let msg = messageFor(code, err.message);

    // ✅ OTP_LOCKED: build dynamic Arabic message from remainingSeconds in details
    if (code === 'OTP_LOCKED') {
      const d = err.details as { remainingSeconds?: number; lockedUntil?: string } | undefined;
      const remainingSeconds = d?.remainingSeconds ??
        (d?.lockedUntil ? Math.ceil((new Date(d.lockedUntil).getTime() - Date.now()) / 1000) : 0);
      msg = formatOtpLockMessageArabic(Math.max(0, remainingSeconds));
    }

    return sendError(res, err.status, code, msg, err.field, err.details);
  }

  logger.error({ err, path: req.path, method: req.method }, 'Unhandled error');
  return sendError(res, 500, 'INTERNAL_SERVER_ERROR', 'حدث خطأ غير متوقع. حاول مرة ثانية.');
}
