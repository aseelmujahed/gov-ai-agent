import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

import { prisma } from '../../db/prisma.js';
import { validateBody } from '../../middlewares/validate.js';
import { HttpError } from '../../middlewares/errorHandler.js';
import { env } from '../../config/env.js';
import { sendOTP } from '../notifications/sms.service.js';
import { extractSessionIdFromRequest, linkVoiceSessionToUser } from './voiceSessionLink.js';

export const authRouter = Router();

// ✅ اعتبر UNKNOWN كأنه “فاضي”
const isMissing = (v?: string | null) => !v || v === 'UNKNOWN';
// ✅ يسمح عربي/إنجليزي + فواصل داخلية اختيارية (' أو - أو ـ) بشرط ما تكون بالبداية/النهاية وما تتكرر
const NameTokenRegex =
  /^[\p{Script=Arabic}A-Za-z]+(?:[’'ـ-][\p{Script=Arabic}A-Za-z]+)*$/u;

// كلمات لازم “تلتحم” مع اللي بعدها وتتحسب كلمة وحدة
const Joiners = new Set([
  "عبد",
  "ابن",
  "بن",
  "بنت",
  "ال",
  "آل",
  "الامام" // اختياري إذا عندك حالات خاصة
]);

function normalizeArabicToken(s: string) {
  return s
    .trim()
    .toLowerCase()
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");
}

// يدمج: عبد + الله => عبدالله  |  ابن + سينا => ابنسينا  |  بنت + محمد => بنتمحمد
function mergeJoiners(parts: string[]) {
  const out: string[] = [];

  for (let i = 0; i < parts.length; i++) {
    const cur = parts[i];
    const next = parts[i + 1];

    const curNorm = normalizeArabicToken(cur);

    if (Joiners.has(curNorm) && next) {
      // ✅ دمج بدون مسافة (كلمة وحدة)
      out.push(cur + next);
      i++; // تخطى next لأنه اندمج
      continue;
    }

    out.push(cur);
  }

  return out;
}

function parseName(fullName: string) {
  const raw = String(fullName ?? "").trim();

  if (!raw) {
    throw new HttpError(400, "Full name is required", undefined, "FULLNAME_EMPTY", "fullName");
  }

  // split words + filter
  let parts = raw.split(/\s+/).filter(Boolean);

  // ✅ 1) دمج عبد/ابن/بن/بنت/ال/آل...
  parts = mergeJoiners(parts);

  // ✅ 2) الآن طبق قواعد العدد بعد الدمج
  if (parts.length < 4) {
    throw new HttpError(400, "Full name must be at least 4 words", undefined, "FULLNAME_WORDS_TOO_FEW", "fullName");
  }

  if (parts.length > 5) {
    throw new HttpError(400, "Full name must not exceed 5 words", undefined, "FULLNAME_WORDS_TOO_MANY", "fullName");
  }

  // ✅ 3) إذا 5 كلمات: دمج آخر كلمتين كـ familyName (زي ما عندك)
  let normalizedParts = parts;
  if (parts.length === 5) {
    normalizedParts = [parts[0], parts[1], parts[2], `${parts[3]} ${parts[4]}`];
  }

  // ✅ 4) فحص كل جزء (مع مراعاة إنه familyName ممكن يكون كلمتين)
  for (const p of normalizedParts) {
    if (/\d/.test(p)) {
      throw new HttpError(400, "Name has numbers", undefined, "FULLNAME_HAS_NUMBERS", "fullName");
    }

    const tokenForRegex = p.replace(/\s+/g, ""); // شيل المسافة إذا familyName فيها كلمتين
    if (!NameTokenRegex.test(tokenForRegex)) {
      if (/[’'ـ-]{2,}/.test(p) || /^[’'ـ-]/.test(p) || /[’'ـ-]$/.test(p)) {
        throw new HttpError(400, "Bad separator in name", undefined, "FULLNAME_BAD_SEPARATOR", "fullName");
      }
      throw new HttpError(400, "Name has symbols", undefined, "FULLNAME_HAS_SYMBOLS", "fullName");
    }
  }

  const [firstName, secondName, thirdName, familyName] = normalizedParts;
  return { firstName, secondName, thirdName, familyName };
}



function generateOtp(): string {
  const n = crypto.randomInt(0, 1_000_000);
  return n.toString().padStart(6, '0');
}

function signUserToken(payload: { userId: string }) {
  return jwt.sign({ ...payload, role: 'user' }, env.JWT_SECRET, { expiresIn: '7d' });
}

// =========================
// OTP Security
// =========================
const OTP_MAX_FAILED_ATTEMPTS = 3;
const OTP_LOCK_DURATION_MS = 15 * 60 * 1000; // 15 minutes

function assertNotOtpLocked(user: { otpLockedUntil: Date | null }): void {
  if (user.otpLockedUntil && user.otpLockedUntil > new Date()) {
    const remainingMs = user.otpLockedUntil.getTime() - Date.now();
    const remainingSeconds = Math.ceil(remainingMs / 1000);
    const remainingMinutes = Math.ceil(remainingMs / 60000);
    throw new HttpError(
      429,
      `Too many failed attempts. Please try again after ${remainingMinutes} minutes.`,
      { lockedUntil: user.otpLockedUntil.toISOString(), remainingSeconds },
      'OTP_LOCKED'
    );
  }
}

async function assertOtpRequestRateLimit(userId: string): Promise<void> {
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
  const count = await prisma.otpRequest.count({
    where: {
      userId,
      createdAt: { gt: oneHourAgo }
    }
  });
  if (count >= env.OTP_MAX_ATTEMPTS_PER_HOUR) {
    throw new HttpError(429, 'Too many OTP requests. Please try again later.', undefined, 'OTP_RATE_LIMIT');
  }
}

// =========================
// Schemas
// =========================
const SignupRequestOtpSchema = z.object({
  nationalId: z.string().min(5),
  phoneNumber: z.string().min(7),
  fullName: z.string().trim().min(3) // ✅ required
});

const LoginRequestOtpSchema = z.object({
  nationalId: z.string().min(5),
  phoneNumber: z.string().min(7)
});

const VerifyOtpSchema = z.object({
  phoneNumber: z.string().min(7),
  otp: z.string().min(1),
  sessionId: z.string().trim().min(1).optional()
});

// =========================
// POST /auth/signup/request-otp
// أول مرة فقط: لازم fullName + إذا موجود يرجع 409
// =========================
authRouter.post('/signup/request-otp', validateBody(SignupRequestOtpSchema), async (req, res, next) => {
  try {
    const { nationalId, phoneNumber, fullName } = req.body;
const { firstName, secondName, thirdName, familyName } = parseName(fullName);

    // ✅ تحقق: إذا اليوزر موجود مسبقاً (بنفس الرقم أو الهوية) => ممنوع signup
    const existing = await prisma.user.findFirst({
      where: { OR: [{ phoneNumber }, { nationalId }] }
    });

    // if (existing) {
    //   return next(new HttpError(409, 'User already exists. Please login.'));
    // }
    if (existing) {
  return next(new HttpError(409, 'User already exists. Please login.', undefined, 'USER_EXISTS'));
}


    // ✅ create user
    const user = await prisma.user.create({
      data: {
        id: crypto.randomUUID(),
        phoneNumber,
        nationalId,
        firstName,
        secondName,
        thirdName,
        familyName,
        preferredLanguage: 'ar'
      }
    });

    // create otp request
    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await prisma.otpRequest.deleteMany({
      where: { userId: user.id, isVerified: false }
    });

    const otpReq = await prisma.otpRequest.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        otpCode: otp,
        expiresAt,
        isVerified: false
      },
      select: { id: true, expiresAt: true }
    });

    const isDev = env.NODE_ENV !== 'production';
    if (isDev) {
      console.log(`[DEV OTP SIGNUP] phone=${phoneNumber} otp=${otp} otpRequestId=${otpReq.id}`);
    }

    // Send OTP via SMS (non-blocking: a failure logs but doesn't break the response)
    sendOTP(phoneNumber, otp).catch((err) => {
      console.error('[SMS] Failed to send signup OTP:', err?.message ?? err);
    });

    return res.json({
      otpRequestId: otpReq.id,
      expiresAt: otpReq.expiresAt,
      ...(isDev ? { otp } : {})
    });
  } catch (err) {
    next(err);
  }
});

// =========================
// POST /auth/login/request-otp
// Login فقط: بدون fullName + إذا مش موجود يرجع 404
// =========================
authRouter.post('/login/request-otp', validateBody(LoginRequestOtpSchema), async (req, res, next) => {
  try {
    const { nationalId, phoneNumber } = req.body;
    console.log("PHONE FROM FRONT:", phoneNumber);

    // ✅ أدق: لازم تطابق الهوية + الرقم معاً
    const user = await prisma.user.findFirst({
      where: { nationalId, phoneNumber }
    });

    
    if (!user) {
  return next(new HttpError(404, 'User not found. Please signup first.', undefined, 'USER_NOT_FOUND'));
}

    // ✅ Check OTP lock and request rate limit
    try {
      assertNotOtpLocked(user);
      await assertOtpRequestRateLimit(user.id);
    } catch (e) {
      return next(e);
    }

    // ✅ (اختياري لكن ممتاز): إذا الاسم ناقص/UNKNOWN -> ممنوع login قبل ما يكمله
    // بما إنك قلت "يرفض اذا كان الاسم ناقص"
    const nameIncomplete =
      isMissing(user.firstName) ||
      isMissing(user.secondName) ||
      isMissing(user.thirdName) ||
      isMissing(user.familyName);

if (nameIncomplete) {
  return next(new HttpError(400, 'Profile name is incomplete.', undefined, 'PROFILE_NAME_INCOMPLETE'));
}

    // create otp request
    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);

    await prisma.otpRequest.deleteMany({
      where: { userId: user.id, isVerified: false }
    });

    const otpReq = await prisma.otpRequest.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        otpCode: otp,
        expiresAt,
        isVerified: false
      },
      select: { id: true, expiresAt: true }
    });

    const isDev = env.NODE_ENV !== 'production';
    if (isDev) {
      console.log(`[DEV OTP LOGIN] phone=${phoneNumber} otp=${otp} otpRequestId=${otpReq.id}`);
    }

    // Send OTP via SMS (non-blocking: a failure logs but doesn't break the response)
    sendOTP(phoneNumber, otp).catch((err) => {
      console.error('[SMS] Failed to send login OTP:', err?.message ?? err);
    });

    return res.json({
      otpRequestId: otpReq.id,
      expiresAt: otpReq.expiresAt,
      ...(isDev ? { otp } : {})
    });
  } catch (err) {
    next(err);
  }
});

// =========================
// POST /auth/verify-otp
// (مشترك للـ signup + login)
// =========================
authRouter.post('/verify-otp', validateBody(VerifyOtpSchema), async (req, res, next) => {
  try {
    const { phoneNumber, otp } = req.body;
    // sanitize OTP: remove any non-digit characters (points, letters, spaces, etc.)
    const sanitizedOtp = String(otp).replace(/\D/g, '');
    const now = new Date();

    const user = await prisma.user.findFirst({ where: { phoneNumber } });
    if (!user) return next(new HttpError(404, 'User not found'));

    // ✅ Check if user is temporarily locked due to too many failed attempts
    try {
      assertNotOtpLocked(user);
    } catch (e) {
      return next(e);
    }

    const otpReq = await prisma.otpRequest.findFirst({
      where: {
        userId: user.id,
        isVerified: false,
        expiresAt: { gt: now }
      },
      orderBy: { createdAt: 'desc' }
    });
    console.log('otp:', otpReq?.otpCode);
    console.log('input otp:', sanitizedOtp);
    // if (!otpReq) return next(new HttpError(400, 'OTP expired or not found'));

    // if (sanitizedOtp.length !== 6) return next(new HttpError(400, 'OTP invalid'));
    // if (otpReq.otpCode !== sanitizedOtp) return next(new HttpError(400, 'OTP invalid'));
if (!otpReq) return next(new HttpError(400, 'OTP expired or not found', undefined, 'OTP_EXPIRED'));

if (sanitizedOtp.length !== 6) return next(new HttpError(400, 'OTP invalid', undefined, 'OTP_INVALID'));
if (otpReq.otpCode !== sanitizedOtp) {
  const updated = await prisma.otpRequest.update({
    where: { id: otpReq.id },
    data: { failedAttempts: { increment: 1 } }
  });
  if (updated.failedAttempts >= OTP_MAX_FAILED_ATTEMPTS) {
    const lockUntil = new Date(Date.now() + OTP_LOCK_DURATION_MS);
    await prisma.user.update({
      where: { id: user.id },
      data: { otpLockedUntil: lockUntil }
    });
    const remainingSeconds = Math.ceil(OTP_LOCK_DURATION_MS / 1000);
    return next(new HttpError(
      429,
      `Too many failed attempts. Please try again after 15 minutes.`,
      { lockedUntil: lockUntil.toISOString(), remainingSeconds },
      'OTP_LOCKED'
    ));
  }
  return next(new HttpError(400, 'OTP invalid', undefined, 'OTP_INVALID'));
}

    await prisma.otpRequest.update({
      where: { id: otpReq.id },
      data: { isVerified: true }
    });

    // ✅ Clear OTP lock on successful verification
    if (user.otpLockedUntil) {
      await prisma.user.update({
        where: { id: user.id },
        data: { otpLockedUntil: null }
      });
    }

    await linkVoiceSessionToUser({
      sessionId: extractSessionIdFromRequest(req),
      userId: user.id,
      source: '/auth/verify-otp'
    });

    const token = signUserToken({ userId: user.id });

    return res.json({
      token,
      user: {
        id: user.id,
        phoneNumber: user.phoneNumber,
        nationalId: user.nationalId,
        firstName: user.firstName,
        secondName: user.secondName,
        thirdName: user.thirdName,
        familyName: user.familyName,
        fullName: `${user.firstName} ${user.secondName} ${user.thirdName} ${user.familyName}`
      }
    });
  } catch (err) {
    next(err);
  }
});
