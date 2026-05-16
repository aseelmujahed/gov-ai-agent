import { Request, Response } from "express";
import { convertToPcm } from "./audioConverter";
import { speechToText } from "./speechToText";
import { textToSpeech, textToSpeechUrl } from "./textToSpeech";
import { saveAudioFile } from "../modules/audio/audioFileManager";
import { prisma } from "../db/prisma";
import { resetContext } from "../modules/decision/conversation.state";
import {
  extractAuthTokenFromRequest,
  getOptionalAuthenticatedRequestUser,
  linkVoiceSessionToUser,
} from "../modules/auth/voiceSessionLink.js";

const DECISION_URL = "http://localhost:4000/decision/next";

/**
 * Constructs the base URL from the request.
 * Example: http://localhost:3000
 */
function getBaseUrl(req: Request): string {
  const protocol = req.protocol || 'http';
  const host = req.get('host') || 'localhost:3000';
  return `${protocol}://${host}`;
}

/**
 * Converts a base64-encoded audio buffer to a file URL.
 * Used when decision router returns audioBase64 — we convert it to a file
 * and return the URL instead to avoid large JSON payloads.
 */
function convertBase64AudioToUrl(audioBase64: string, baseUrl: string): string {
  const audioBuffer = Buffer.from(audioBase64, 'base64');
  const filename = saveAudioFile(audioBuffer);
  return `${baseUrl}/audio/${filename}`;
}

export async function handleSpeechToText(req: Request, res: Response) {
    // ─── Pipeline timer ────────────────────────────────────────────────────────
    const requestStart = Date.now();
    const label = `[PERF] [${Date.now()}]`; // unique label per request

    try {
        if (!Buffer.isBuffer(req.body)) {
            return res.status(400).json({ error: "Invalid audio buffer" });
        }

        const sessionId =
            typeof req.query.sessionId === "string" && req.query.sessionId.trim()
                ? req.query.sessionId.trim()
                : null;

        if (!sessionId) {
            return res.status(400).json({
                ok: false,
                error: "sessionId is required",
            });
        }

        const authenticatedUser = getOptionalAuthenticatedRequestUser(req, "/voice/stt");
        if (authenticatedUser) {
          await linkVoiceSessionToUser({
            sessionId,
            userId: authenticatedUser.userId,
            source: "/voice/stt",
          });
        }

        console.log(`\n${"─".repeat(60)}`);
        console.log(`${label} ⏱ Pipeline started  | body: ${req.body.length} bytes`);

        // ── 1. FFmpeg conversion ───────────────────────────────────────────────
        console.time(`${label} 1_FFMPEG`);
        const pcmBuffer = await convertToPcm(req.body);
        console.timeEnd(`${label} 1_FFMPEG`);
        console.log(`${label} 1_FFMPEG | PCM size: ${pcmBuffer.length} bytes (~${(pcmBuffer.length / 32000).toFixed(2)}s audio)`);

        // ── 2. STT + DB in parallel ────────────────────────────────────────────
        console.time(`${label} 2_STT+DB`);
        const [text, sessionRecord] = await Promise.all([
            speechToText(pcmBuffer),
            prisma.voiceSession
                .findUnique({ where: { id: sessionId }, select: { voiceOutputMode: true } })
                .catch(() => null),
        ]);
        console.timeEnd(`${label} 2_STT+DB`);
        console.log(`${label} 2_STT  | transcript: "${text}"`);

        // Resolve voice output mode from the parallel DB result
        let voiceOutputMode: "speaker" | "earpiece" = "earpiece";
        if (sessionRecord?.voiceOutputMode) {
            voiceOutputMode = sessionRecord.voiceOutputMode as "speaker" | "earpiece";
        }

        // ── 3. Decision engine ─────────────────────────────────────────────────
        console.log("🧠 STT Result:", text);
        console.log("🎙️ VOICE STT → DECISION", { sessionId, text });
        console.time(`${label} 3_DECISION`);
        const forwardedAuthToken = extractAuthTokenFromRequest(req);
        const decisionResponse = await fetch(DECISION_URL, {
            method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(forwardedAuthToken ? { Authorization: `Bearer ${forwardedAuthToken}` } : {}),
          },
            body: JSON.stringify({ text, sessionId }),
        });

        if (!decisionResponse.ok) {
            console.timeEnd(`${label} 3_DECISION`);
            const errText = await decisionResponse.text();
            console.error("❌ Decision engine error:", errText);
            return res
                .status(decisionResponse.status)
                .json({ error: "Decision engine failed" });
        }

        const decisionResult = await decisionResponse.json();
        console.log("🧭 DECISION RESULT FROM STT", {
            sessionId: decisionResult.sessionId,
            stage: decisionResult.stage,
            message: decisionResult.message,
        });
        
        
      
        console.timeEnd(`${label} 3_DECISION`);
        console.log(`${label} 3_DECISION | stage: ${decisionResult.stage} | reply length: ${decisionResult.message?.length ?? 0} chars`);

        // ── 4. TTS → URL ──────────────────────────────────────────────────────
        // Convert audio (base64 or fresh TTS) to a file URL for the frontend.
        // This avoids large JSON payloads that stress the React Native bridge.
        console.time(`${label} 4_TTS`);
        let audioUrl: string;
        const baseUrl = getBaseUrl(req);
        
        if (decisionResult.audioBase64) {
            // Decision router returned base64 audio — convert it to a file URL
            audioUrl = convertBase64AudioToUrl(decisionResult.audioBase64, baseUrl);
            console.log(`${label} 4_TTS | converted decision router audioBase64 to URL`);
        } else {
            // No audio from decision router — generate fresh TTS and save to disk
            audioUrl = await textToSpeechUrl(decisionResult.message, baseUrl);
        }
        console.timeEnd(`${label} 4_TTS`);
        console.log(`${label} 4_TTS | audio URL: ${audioUrl}`);

        // ── 5. Serialize + respond ─────────────────────────────────────────────
        console.time(`${label} 5_SERIALIZE`);
        const responsePayload = {
            ok: true,
            sessionId: decisionResult.sessionId ?? sessionId,
            stage: decisionResult.stage,
            message: decisionResult.message,
            audioUrl,
            voiceOutputMode,
          terminalIntent: decisionResult.terminalIntent,
        };
        console.timeEnd(`${label} 5_SERIALIZE`);

        const totalMs = Date.now() - requestStart;
        console.log(`${label} ✅ TOTAL pipeline: ${totalMs}ms`);
        console.log(`${"─".repeat(60)}\n`);

        return res.json(responsePayload);

    } catch (err) {
        const totalMs = Date.now() - requestStart;
        console.error(`${label} ❌ Pipeline FAILED after ${totalMs}ms`, err);
        return res.status(500).json({ error: "Speech recognition failed" });
    }
}

export async function updateVoiceMode(req: Request, res: Response) {
  try {
    const { sessionId, mode } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: "sessionId is required" });
    }

    if (!["speaker", "earpiece"].includes(mode)) {
      return res.status(400).json({
        error: "mode must be 'speaker' or 'earpiece'",
      });
    }

    const session = await prisma.voiceSession.upsert({
      where: { id: sessionId },
      update: { voiceOutputMode: mode },
      create: {
        id: sessionId,
        sessionStatus: "ACTIVE",
        voiceOutputMode: mode,
      },
      select: {
        id: true,
        voiceOutputMode: true,
      },
    });

    const authenticatedUser = getOptionalAuthenticatedRequestUser(req, "/voice/mode");
    if (authenticatedUser) {
      await linkVoiceSessionToUser({
        sessionId,
        userId: authenticatedUser.userId,
        source: "/voice/mode",
      });
    }

    return res.json({
      ok: true,
      voiceOutputMode: session.voiceOutputMode,
    });

  } catch (err) {
    console.error("❌ Failed to update voice mode:", err);
    return res.status(500).json({
      error: "Failed to update voice mode",
    });
  }
}

export async function createVoiceSession(req: Request, res: Response) {
  try {
    const { sessionId } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: "sessionId is required" });
    }

    // upsert: create if not exists, leave unchanged if already exists
    await prisma.voiceSession.upsert({
      where: { id: sessionId },
      create: {
        id: sessionId,
        sessionStatus: "ACTIVE",
        voiceOutputMode: "earpiece",
      },
      update: {}, // no-op if already exists
    });

    const authenticatedUser = getOptionalAuthenticatedRequestUser(req, "/voice/session");
    if (authenticatedUser) {
      await linkVoiceSessionToUser({
        sessionId,
        userId: authenticatedUser.userId,
        source: "/voice/session",
      });
    }

    console.log(`✅ Voice session ${sessionId} created in DB`);
    return res.status(201).json({ ok: true, sessionId });

  } catch (err) {
    console.error("❌ Failed to create voice session:", err);
    return res.status(500).json({ error: "Failed to create voice session" });
  }
}

export async function completeVoiceSession(req: Request, res: Response) {
  try {
    const { sessionId } = req.body;

    if (!sessionId) {
      return res.status(400).json({ error: "sessionId is required" });
    }

    await prisma.voiceSession.updateMany({
      where: { id: sessionId },
      data: { sessionStatus: "COMPLETED" },
    });

    resetContext(sessionId);

    console.log(`✅ Voice session ${sessionId} marked as COMPLETED`);
    return res.json({ ok: true });

  } catch (err) {
    console.error("❌ Failed to complete voice session:", err);
    return res.status(500).json({ error: "Failed to complete voice session" });
  }
}
