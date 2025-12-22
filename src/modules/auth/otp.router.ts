import { Router } from 'express';
import { z } from 'zod';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';

import { prisma } from '../../db/prisma.js';
import { validateBody } from '../../middlewares/validate.js';
import { HttpError } from '../../middlewares/errorHandler.js';
import { env } from '../../config/env.js';

export const authRouter = Router();

const RequestOtpSchema = z.object({
  nationalId: z.string().min(5),
  phoneNumber: z.string().min(7)
});

const VerifyOtpSchema = z.object({
  phoneNumber: z.string().min(7),
  otp: z.string().length(6)
});

function generateOtp(): string {
  const n = crypto.randomInt(0, 1_000_000);
  return n.toString().padStart(6, '0');
}

function signUserToken(payload: { userId: string }) {
  // استخدم env.JWT_SECRET عشان يتطابق مع middleware requireUser
  return jwt.sign({ ...payload, role: 'user' }, env.JWT_SECRET, { expiresIn: '7d' });
}

// POST /auth/request-otp
authRouter.post('/request-otp', validateBody(RequestOtpSchema), async (req, res, next) => {
  try {
    const { nationalId, phoneNumber } = req.body;

    // 1) find existing user by phone OR nationalId
    const existing = await prisma.user.findFirst({
      where: { OR: [{ phoneNumber }, { nationalId }] }
    });

    // 2) create or update user (لأن User.id بدون default في schema)
    const user = existing
      ? await prisma.user.update({
          where: { id: existing.id },
          data: {
            phoneNumber: existing.phoneNumber ?? phoneNumber,
            nationalId: existing.nationalId ?? nationalId
          }
        })
      : await prisma.user.create({
          data: {
            id: crypto.randomUUID(),
            phoneNumber,
            nationalId,
            preferredLanguage: 'ar'
          }
        });

    // 3) create otp request
    const otp = generateOtp();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    // optional: delete previous non-verified OTPs for same user
    await prisma.otpRequest.deleteMany({
      where: { userId: user.id, isVerified: false }
    });

    const otpReq = await prisma.otpRequest.create({
      data: {
        id: crypto.randomUUID(), // لأن OtpRequest.id بدون default بالـ schema
        userId: user.id,
        otpCode: otp, // DEV plain
        expiresAt,
        isVerified: false
      },
      select: { id: true, expiresAt: true }
    });

    // DEV: اطبع وارجع otp للتجربة
    const isDev = env.NODE_ENV !== 'production';
    if (isDev) {
      console.log(`[DEV OTP] phone=${phoneNumber} otp=${otp} otpRequestId=${otpReq.id}`);
    }

    return res.json({
      otpRequestId: otpReq.id,
      expiresAt: otpReq.expiresAt,
      ...(isDev ? { otp } : {})
    });
  } catch (err) {
    next(err);
  }
});

// POST /auth/verify-otp
authRouter.post('/verify-otp', validateBody(VerifyOtpSchema), async (req, res, next) => {
  try {
    const { phoneNumber, otp } = req.body;
    const now = new Date();

    const user = await prisma.user.findFirst({ where: { phoneNumber } });
    if (!user) return next(new HttpError(404, 'User not found'));

    const otpReq = await prisma.otpRequest.findFirst({
      where: {
        userId: user.id,
        isVerified: false,
        expiresAt: { gt: now }
      },
      orderBy: { createdAt: 'desc' }
    });

    if (!otpReq) return next(new HttpError(400, 'OTP expired or not found'));
    if (otpReq.otpCode !== otp) return next(new HttpError(400, 'OTP invalid'));

    await prisma.otpRequest.update({
      where: { id: otpReq.id },
      data: { isVerified: true }
    });

    const token = signUserToken({ userId: user.id });

    return res.json({
      token,
      user: {
        id: user.id,
        phoneNumber: user.phoneNumber,
        nationalId: user.nationalId
      }
    });
  } catch (err) {
    next(err);
  }
});
