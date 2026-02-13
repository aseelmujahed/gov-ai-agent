// voice.controller.ts
import { Request, Response } from "express";
import { convertToPcm } from "./audioConverter";
import { textToSpeech } from "./textToSpeech";
import { prisma } from "../db/prisma";

const REGION = process.env.AZURE_SPEECH_REGION!;
const AZURE_KEY = process.env.AZURE_SPEECH_KEY!;
const DECISION_URL = "http://localhost:4000/decision/next";

export async function handleSpeechToText(req: Request, res: Response) {
    try {
        if (!Buffer.isBuffer(req.body)) {
            return res.status(400).json({ error: "Invalid audio buffer" });
        }

        // 1️⃣ تحويل الصوت إلى PCM
        const pcmBuffer = await convertToPcm(req.body);
        console.log("🎧 PCM duration approx:", pcmBuffer.length / 32000, "sec");

        // 2️⃣ Azure STT
        const azureResponse = await fetch(
            `https://${REGION}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=ar-JO`,
            {
                method: "POST",
                headers: {
                    "Ocp-Apim-Subscription-Key": AZURE_KEY,
                    "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
                },
                body: new Uint8Array(pcmBuffer),
            }
        );

        if (!azureResponse.ok) {
            const errText = await azureResponse.text();
            console.error("❌ Azure error:", errText);
            return res.status(azureResponse.status).json({ error: "Azure STT failed" });
        }

        const result = await azureResponse.json();

        const text =
            result.DisplayText ||
            result.NBest?.[0]?.Display ||
            result.NBest?.[0]?.Lexical ||
            "";

        console.log("🧠 STT Result:", text);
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
let voiceOutputMode: "speaker" | "earpiece" = "earpiece";

try {
  const session = await prisma.voiceSession.findUnique({
    where: { id: sessionId },
    select: { voiceOutputMode: true },
  });

  if (session?.voiceOutputMode) {
    voiceOutputMode = session.voiceOutputMode as "speaker" | "earpiece";
  }
} catch {
  console.warn("⚠️ Failed to fetch session voice mode");
}

        console.log("🎙️ VOICE STT → DECISION", {
            sessionId,
            text,
        });


        const decisionResponse = await fetch(DECISION_URL, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, sessionId }),
        });

        if (!decisionResponse.ok) {
            const errText = await decisionResponse.text();
            console.error("❌ Decision engine error:", errText);
            return res
                .status(decisionResponse.status)
                .json({ error: "Decision engine failed" });
        }

        const decisionResult = await decisionResponse.json();
        // console.log("🧭 Decision:", decisionResult);
        console.log("🧭 DECISION RESULT FROM STT", {
            sessionId: decisionResult.sessionId,
            stage: decisionResult.stage,
            message: decisionResult.message,
        });

        // 4️⃣ تحويل رسالة القرار إلى صوت
        const audioBuffer = await textToSpeech(decisionResult.message);

        // 5️⃣ نرجّع كل شيء للفرونت
        return res.json({
            ok: true,
            sessionId: decisionResult.sessionId ?? sessionId,
            stage: decisionResult.stage,
            message: decisionResult.message,
            audioBase64: audioBuffer.toString("base64"),
              voiceOutputMode, // 🔵 مهم للفرونت

        });

    } catch (err) {
        console.error("❌ STT error", err);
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



