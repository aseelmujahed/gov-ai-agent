import type { Server as HttpServer } from 'http';
import { WebSocketServer } from 'ws';
import { v4 as uuid } from 'uuid';
import { prisma } from '../db/prisma.js';
import { logger } from '../utils/logger.js';
import { sendToRasa } from '../modules/rasa/rasa.client.js';
import { DeterministicHashEmbedding } from '../modules/semantic/embeddingProvider.js';
import { semanticSearchServices } from '../modules/semantic/semanticSearch.js';

type IncomingMessage =
  | { type: 'START_CALL'; userId?: string }
  | { type: 'AUDIO_CHUNK'; sessionId: string; format: string; data: string }
  | { type: 'FINAL_TRANSCRIPT'; sessionId: string; text: string }
  | { type: 'END_CALL'; sessionId: string };

type OutgoingMessage =
  | { type: 'CALL_STARTED'; sessionId: string }
  | { type: 'BOT_TEXT'; sessionId: string; text: string; meta?: unknown }
  | { type: 'ERROR'; message: string; sessionId?: string };

export function initVoiceGateway(server: HttpServer) {
  const wss = new WebSocketServer({ server, path: '/voice' });

  wss.on('connection', (ws) => {
    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as IncomingMessage;
        if (!msg || typeof msg !== 'object' || !('type' in msg)) return;

        switch (msg.type) {
          case 'START_CALL': {
            const sessionId = uuid();
            await prisma.voiceSession.create({
              data: {
                id: sessionId,
                userId: msg.userId ?? null
              }
            });
            send(ws, { type: 'CALL_STARTED', sessionId });
            break;
          }
          case 'FINAL_TRANSCRIPT': {
            const sessionId = msg.sessionId;
            const text = msg.text?.trim();
            if (!text) return;

            await prisma.voiceSession.update({
              where: { id: sessionId },
              data: { transcript: text }
            });

            // 1) Send to Rasa
            let rasaText = '';
            try {
              const rasa = await sendToRasa({ senderId: sessionId, message: text });
              rasaText = rasa.responseText ?? '';
            } catch (e) {
              logger.warn({ err: e }, 'Rasa error (continuing with fallback)');
            }

            // 2) Semantic search for best matching service
            const provider = new DeterministicHashEmbedding(128);
            const results = await semanticSearchServices({ query: text, provider, topK: 5 });
            const threshold = 0.35;
            const best = results[0] ?? null;

            // 3) Decide response
            let reply = rasaText.trim();
            if (!reply) {
              if (!best) {
                reply = 'ما فهمت قصدك. ممكن تعيد صياغة الطلب؟';
              } else if (best.score < threshold) {
                reply = `هل تقصد خدمة: ${best.canonicalName}؟ إذا نعم احكي (نعم)، أو احكي تفاصيل أكثر.`;
              } else {
                reply = `تمام. الخدمة الأقرب هي: ${best.canonicalName}. هل بدك تحجز موعد؟`;
              }
            }

            await prisma.voiceSession.update({
              where: { id: sessionId },
              data: {
                matchedServiceId: best?.serviceId ?? null
              }
            });

            send(ws, {
              type: 'BOT_TEXT',
              sessionId,
              text: reply,
              meta: {
                transcript: text,
                threshold,
                best,
                results
              }
            });

            break;
          }
          case 'AUDIO_CHUNK': {
            // Placeholder: integrate Azure STT streaming here.
            // For now we just acknowledge.
            send(ws, { type: 'BOT_TEXT', sessionId: msg.sessionId, text: 'Audio chunk received (STT streaming not wired yet).' });
            break;
          }
          case 'END_CALL': {
            await prisma.voiceSession.update({ where: { id: msg.sessionId }, data: { status: 'CLOSED' } });
            send(ws, { type: 'BOT_TEXT', sessionId: msg.sessionId, text: 'تم إنهاء المكالمة.' });
            break;
          }
        }
      } catch (e) {
        logger.warn({ err: e }, 'WS message error');
        send(ws, { type: 'ERROR', message: 'Invalid message' });
      }
    });
  });

  logger.info('Voice gateway WS: /voice');
}

function send(ws: any, msg: OutgoingMessage) {
  ws.send(JSON.stringify(msg));
}
