import { createServer } from 'http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';
import { startRemindersWorker } from './workers/remindersWorker.js';
import { getGoogleAccessToken } from './voice/googleAuth.js';
import { parseIntent } from './modules/rasa/rasa.client.js';
import { attachSttStreamServer } from './voice/sttStreamServer.js';

startRemindersWorker();

const app = createApp();
const server = createServer(app);

// Attach the WebSocket streaming STT server on the same HTTP server.
// Clients connect to:  ws://<host>/voice/stream?sessionId=<id>
attachSttStreamServer(server);

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'Server listening');

  // ⚡ PRE-WARM: Fetch the Google OAuth2 token immediately after startup so
  // the first STT and TTS calls don't pay the ~2s cold-start refresh cost.
  // Fire-and-forget — failure is non-fatal (token will be fetched on demand).
  getGoogleAccessToken()
    .then(() => logger.info('[Warmup] Google auth token pre-warmed'))
    .catch((e: Error) => logger.warn({ err: e.message }, '[Warmup] Google token pre-warm failed'));

  // ⚡ PRE-WARM: Send a dummy intent parse to Rasa so its ML model is loaded
  // into memory before the first real user request. Without this, Rasa can
  // take 30–60s on cold start, blocking the entire decision pipeline.
  parseIntent('مرحبا')
    .then(() => logger.info('[Warmup] Rasa intent parser pre-warmed'))
    .catch((e: Error) => logger.warn({ err: e.message }, '[Warmup] Rasa pre-warm failed'));
});
