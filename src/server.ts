import { createServer } from 'http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initVoiceGateway } from './ws/voice.gateway.js';
import { logger } from './utils/logger.js';
import { startRemindersWorker } from './workers/remindersWorker.js';

startRemindersWorker();


const app = createApp();
const server = createServer(app);

initVoiceGateway(server);

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, 'Server listening');
});
