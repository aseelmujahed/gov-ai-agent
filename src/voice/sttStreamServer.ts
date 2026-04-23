// sttStreamServer.ts
// WebSocket server: phones send raw PCM audio chunks → Google gRPC Streaming STT
// → partial/final JSON transcripts back to the client in real time.
//
// Path:   ws://<host>/voice/stream?sessionId=<id>
// Input:  binary WebSocket frames  (LINEAR16 PCM 16 kHz mono, 128 ms chunks)
// Output: JSON frames             { type: 'partial'|'final'|'error'|'ready', transcript? }
//
// Latency strategy (three layers):
//   1. singleUtterance:true       — Google runs its own VAD; finalizes on silence
//   2. END_OF_SINGLE_UTTERANCE    — backend calls recognizeStream.end() immediately
//      event handling               when Google detects speech end → zero waiting
//   3. Frontend RMS-VAD           — mic stops sending silence chunks early
//      (in useStreamingRecorder)    so Google receives silence → detects end faster

import { IncomingMessage } from "http";
import { Server as HttpServer }  from "http";
import { WebSocketServer, WebSocket } from "ws";
import { SpeechClient, protos } from "@google-cloud/speech";
import { STT_STREAM_CONFIG, SHORT_PHRASE_SHORTCUTS } from "./sttStreamConfig.js";

type StreamingRecognitionConfig = protos.google.cloud.speech.v1.IStreamingRecognitionConfig;

const speechClient = new SpeechClient();

// ─── Types ────────────────────────────────────────────────────────────────────

interface ClientMessage {
  type: "STOP";
}

interface ServerMessage {
  type: "partial" | "final" | "error" | "ready";
  transcript?: string;
  message?: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function send(ws: WebSocket, payload: ServerMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function isShortPhrase(transcript: string): boolean {
  const trimmed = transcript.trim().replace(/[.،!؟]$/, "");
  return SHORT_PHRASE_SHORTCUTS.some((phrase) => trimmed === phrase);
}

// ─── Per-connection streaming session ─────────────────────────────────────────

function createSttSession(ws: WebSocket, sessionId: string) {
  let recognizeStream: ReturnType<SpeechClient["streamingRecognize"]> | null = null;
  let restartTimer: NodeJS.Timeout | undefined;
  let isDestroyed = false;
  let utteranceEnded = false; // true after Google sends END_OF_SINGLE_UTTERANCE

  function openStream() {
    if (isDestroyed) return;
    utteranceEnded = false;

    console.log(`[STT-WS] [${sessionId}] Opening gRPC StreamingRecognize`);

    const streamingConfig: StreamingRecognitionConfig = {
      config: {
        encoding: "LINEAR16",
        sampleRateHertz: STT_STREAM_CONFIG.config.sampleRateHertz,
        languageCode: STT_STREAM_CONFIG.config.languageCode,
        alternativeLanguageCodes: STT_STREAM_CONFIG.config.alternativeLanguageCodes,
        model: STT_STREAM_CONFIG.config.model,
        useEnhanced: STT_STREAM_CONFIG.config.useEnhanced,
        enableAutomaticPunctuation: STT_STREAM_CONFIG.config.enableAutomaticPunctuation,
        audioChannelCount: STT_STREAM_CONFIG.config.audioChannelCount,
      },
      // ── Latency-critical settings ─────────────────────────────────────────
      // singleUtterance: Google performs its own VAD. As soon as it detects
      // end-of-speech it emits END_OF_SINGLE_UTTERANCE then the final result.
      // Without this, Google waits indefinitely for the stream to close.
      singleUtterance: STT_STREAM_CONFIG.singleUtterance,
      interimResults:  STT_STREAM_CONFIG.interimResults,
      // enableVoiceActivityEvents: fires SPEECH_ACTIVITY_BEGIN / SPEECH_ACTIVITY_END
      // giving us a chance to call recognizeStream.end() even earlier.
      enableVoiceActivityEvents: STT_STREAM_CONFIG.enableVoiceActivityEvents,
    };

    recognizeStream = speechClient.streamingRecognize(streamingConfig);

    recognizeStream.on("data", (data: any) => {
      if (isDestroyed) return;

      // ── Voice activity events (may appear together with a transcript result)
      const eventType: string | undefined = data?.speechEventType;

      if ((eventType === "END_OF_SINGLE_UTTERANCE" || eventType === "SPEECH_ACTIVITY_END") && !utteranceEnded) {
        utteranceEnded = true;
        console.log(`[STT-WS] [${sessionId}] ${eventType} → ending gRPC write stream`);
        // Signal Google: no more audio. Triggers immediate finalization.
        try { recognizeStream?.end(); } catch { /* ignore */ }
        // NOTE: do NOT return here — Google often sends the final transcript
        // in the same data object as END_OF_SINGLE_UTTERANCE. Returning early
        // would drop it and leave the client stuck at 'listening'.
      }

      // ── Transcript results (process even after END_OF_SINGLE_UTTERANCE) ────
      const result = data?.results?.[0];
      if (!result) return;

      const transcript: string = result.alternatives?.[0]?.transcript ?? "";
      const isFinal: boolean   = result.isFinal ?? false;

      if (!transcript) return;

      console.log(
        `[STT-WS] [${sessionId}] ${isFinal ? "FINAL" : "partial"}: "${transcript}"`
      );

      if (isFinal) {
        send(ws, { type: "final", transcript });
        if (isShortPhrase(transcript)) {
          console.log(`[STT-WS] [${sessionId}] Short phrase → closing session`);
        }
      } else {
        send(ws, { type: "partial", transcript });
      }
    });

    recognizeStream.on("error", (err: Error) => {
      if (isDestroyed) return;
      const code = (err as any).code;
      // Code 11 = DEADLINE_EXCEEDED (60 s hard limit hit) → restart transparently
      if (code === 11 || err.message?.includes("exceeded maximum")) {
        console.log(`[STT-WS] [${sessionId}] Stream time limit → restarting`);
        restartStream();
        return;
      }
      console.error(`[STT-WS] [${sessionId}] STT error:`, err.message);
      send(ws, { type: "error", message: err.message });
    });

    recognizeStream.on("end", () => {
      if (isDestroyed) return;
      console.log(`[STT-WS] [${sessionId}] gRPC stream ended (normal)`);
      // Cancel the proactive restart timer — the stream ended naturally
      // (singleUtterance completed). Leaving the timer running would cause
      // an infinite restart loop when no final transcript was received.
      if (restartTimer) {
        clearTimeout(restartTimer);
        restartTimer = undefined;
        console.log(`[STT-WS] [${sessionId}] Proactive restart timer cancelled (natural end)`);
      }
    });

    // Safety: proactively restart before Google's 60 s hard limit.
    // Only applies to long-running streams — skip if utterance already ended.
    if (restartTimer) clearTimeout(restartTimer);
    restartTimer = setTimeout(() => {
      if (!isDestroyed && !utteranceEnded) {
        console.log(`[STT-WS] [${sessionId}] Proactive restart at 55 s`);
        restartStream();
      }
    }, STT_STREAM_CONFIG.MAX_STREAM_DURATION_MS);
  }

  function restartStream() {
    // Never restart after an utterance has been detected as complete.
    // singleUtterance:true streams end themselves — restarting creates
    // a zombie stream that gets no audio and loops every 55 s.
    if (utteranceEnded) {
      console.log(`[STT-WS] [${sessionId}] restartStream skipped — utterance already ended`);
      return;
    }
    if (recognizeStream) {
      try { recognizeStream.destroy(); } catch { /* ignore */ }
      recognizeStream = null;
    }
    openStream();
  }

  function writeChunk(chunk: Buffer) {
    if (isDestroyed || !recognizeStream) return;
    // If utterance already ended, discard — Google won't process trailing silence
    if (utteranceEnded) return;
    recognizeStream.write(chunk);
  }

  function destroySession() {
    if (isDestroyed) return;
    isDestroyed = true;

    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = undefined;
    }
    if (recognizeStream) {
      // end() > destroy(): lets Google emit any buffered final result before close
      try { recognizeStream.end(); }   catch { /* ignore */ }
      try { recognizeStream.destroy(); } catch { /* ignore */ }
      recognizeStream = null;
    }
    console.log(`[STT-WS] [${sessionId}] Session destroyed`);
  }

  function endAudio() {
    if (isDestroyed || !recognizeStream) return;
    console.log(`[STT-WS] [${sessionId}] END_AUDIO → calling recognizeStream.end()`);
    // Gracefully end the write side — Google will finalize and emit the final result
    try { recognizeStream.end(); } catch { /* ignore */ }
  }

  openStream();
  return { writeChunk, destroySession, endAudio };
}

// ─── WebSocket server factory ─────────────────────────────────────────────────

export function attachSttStreamServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ server: httpServer, path: "/voice/stream" });

  console.log("[STT-WS] WebSocket server attached at /voice/stream");

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const url = new URL(req.url ?? "/", "ws://localhost");
    const sessionId = url.searchParams.get("sessionId") ?? `anon_${Date.now()}`;

    console.log(`[STT-WS] Client connected | sessionId=${sessionId}`);
    send(ws, { type: "ready" });

    const { writeChunk, destroySession, endAudio } = createSttSession(ws, sessionId);

    ws.on("message", (data, isBinary) => {
      if (isBinary && Buffer.isBuffer(data)) {
        writeChunk(data as Buffer);
        return;
      }
      try {
        const msg = JSON.parse(data.toString()) as { type: string };
        if (msg.type === "STOP") {
          console.log(`[STT-WS] [${sessionId}] Client STOP`);
          destroySession();
          ws.close(1000, "Client stopped");
        } else if (msg.type === "END_AUDIO") {
          // Mic has stopped — end gRPC write side so Google finalizes immediately
          endAudio();
        }
      } catch { /* ignore */ }
    });

    ws.on("close", (code, reason) => {
      console.log(`[STT-WS] [${sessionId}] WS closed code=${code} reason=${reason.toString()}`);
      destroySession();
    });

    ws.on("error", (err) => {
      console.error(`[STT-WS] [${sessionId}] WS error:`, err.message);
      destroySession();
    });
  });
}
