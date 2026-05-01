import type { Request } from 'express';
import jwt from 'jsonwebtoken';

import { env } from '../../config/env.js';
import { prisma } from '../../db/prisma.js';

type LinkVoiceSessionInput = {
  sessionId?: string | null;
  userId: string;
  source: string;
};

type AuthenticatedRequestUser = {
  userId: string;
  token: string;
};

function normalizeSessionId(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function headerValue(req: Request, headerName: string): string | null {
  const value = req.header(headerName);
  return normalizeSessionId(value);
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization') ?? req.header('Authorization');
  if (!header) {
    return null;
  }

  const match = /^Bearer\s+(.+)$/.exec(header);
  return match?.[1]?.trim() ?? null;
}

export function extractAuthTokenFromRequest(req: Request): string | null {
  return extractBearerToken(req) ?? normalizeSessionId(req.body?.authToken);
}

export function getOptionalAuthenticatedRequestUser(
  req: Request,
  source: string,
): AuthenticatedRequestUser | null {
  const token = extractAuthTokenFromRequest(req);
  if (!token) {
    return null;
  }

  try {
    const payload = jwt.verify(token, env.JWT_SECRET) as { userId?: string };
    if (!payload.userId) {
      console.warn(`[VOICE SESSION LINK] Token missing userId (${source})`);
      return null;
    }

    return {
      userId: payload.userId,
      token,
    };
  } catch (error) {
    console.warn(`[VOICE SESSION LINK] Invalid auth token (${source})`, {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export function extractSessionIdFromRequest(req: Request): string | null {
  return (
    normalizeSessionId(req.body?.sessionId) ??
    normalizeSessionId(req.query?.sessionId) ??
    headerValue(req, 'x-session-id') ??
    headerValue(req, 'session-id') ??
    headerValue(req, 'sessionId')
  );
}

export async function linkVoiceSessionToUser({ sessionId, userId, source }: LinkVoiceSessionInput) {
  if (!sessionId) {
    console.error(`[VOICE SESSION LINK] Missing sessionId after authentication (${source})`, { userId });
    return { linked: false, reason: 'missing-session-id' as const };
  }

  const existingSession = await prisma.voiceSession.findUnique({
    where: { id: sessionId },
    select: { id: true, userId: true },
  });

  if (existingSession?.userId === userId) {
    return { linked: true, reason: 'already-linked' as const };
  }

  if (existingSession?.userId && existingSession.userId !== userId) {
    console.warn(`[VOICE SESSION LINK] Skipping overwrite for linked session (${source})`, {
      sessionId,
      existingUserId: existingSession.userId,
      attemptedUserId: userId,
    });
    return { linked: false, reason: 'conflicting-user-id' as const };
  }

  if (!existingSession) {
    await prisma.voiceSession.create({
      data: {
        id: sessionId,
        userId,
        sessionStatus: 'ACTIVE',
        voiceOutputMode: 'earpiece',
      },
    });

    return { linked: true, reason: 'created-and-linked' as const };
  }

  await prisma.voiceSession.update({
    where: { id: sessionId },
    data: { userId },
  });

  return { linked: true, reason: 'linked' as const };
}